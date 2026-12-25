// 共有モジュール: 部屋設定MCP POST /api/mcp (JSON-RPC 2.0 / MCP tools) の実体 (入口は api/index.js)。
// 認証は専用トークン (Authorization: Bearer mcp_...) のみ。
// パスワードやメールアドレスは受け取らない。トークンはユーザー管理画面で
// 発行・失効し、平文は保存しない (ハッシュのみ)。
// 権限は既存アカウント権限と一致: 入居者は自分の家だけ、
// スーパーユーザートークンは全家。scope=read は読むだけ。
// 入力検証は既存保存処理 (sanitizeSpace / mergePreservedSpace) と共通。
import {
  getStore, sanitizeDbError, sanitizeSpace, stripHeavyState,
} from './_store.js';
import { bearerToken, readBody, send } from './_auth.js';
import { buildTownPlots } from '../public/town-layout.js';
import { AVATAR_CATALOG, EMOTES } from '../public/avatar-catalog.js';
import {
  accountUserKey, playerNameForAccount, playerNamesForAccounts, sanitizeProfile,
} from './_auth.js';

const ADDRESS_BY_ROOM = new Map(buildTownPlots().map((p) => [p.roomId, p.address]));
const clone = (v) => JSON.parse(JSON.stringify(v));

/* ---------------- note 公開情報の取得 ---------------- */
// 取得先は note.com の公開ページだけに限定する (SSRF防止)。
export function validateNoteUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  if (u.hostname !== 'note.com' && u.hostname !== 'www.note.com') return null;
  if (u.username || u.password || u.port) return null;
  // プロフィール / マガジン / 記事 の形だけ許す
  if (!/^\/[A-Za-z0-9_-]+(\/(n|m)\/[A-Za-z0-9_-]+)?\/?$/.test(u.pathname) &&
      !/^\/[A-Za-z0-9_-]+\/magazines\/?$/.test(u.pathname)) return null;
  u.search = ''; u.hash = '';
  return u.toString();
}
const decodeEntities = (s) => String(s || '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'");
// 公開ページHTMLから記事一覧を解釈する (固定応答データでテスト可能)。
// __NEXT_DATA__ のJSONと og メタ、記事リンクから拾う。
export function parseNoteHtml(html, sourceUrl, limit) {
  const max = Math.min(24, Math.max(1, Math.trunc(limit) || 8));
  const found = new Map();
  const add = (a) => {
    if (!a || !a.url || !a.title) return;
    let url;
    try { url = new URL(a.url, 'https://note.com'); } catch { return; }
    if (url.hostname !== 'note.com' && url.hostname !== 'www.note.com') return;
    if (!/\/n\/[A-Za-z0-9_-]+/.test(url.pathname)) return;
    url.search = ''; url.hash = '';
    const key = url.toString();
    const prev = found.get(key) || {};
    found.set(key, {
      title: String(a.title).trim().slice(0, 160),
      url: key,
      publishedAt: a.publishedAt || prev.publishedAt || null,
      thumbnailUrl: a.thumbnailUrl || prev.thumbnailUrl || '',
    });
  };
  const walk = (node, depth) => {
    if (!node || depth > 14 || found.size >= 200) return;
    if (Array.isArray(node)) { node.forEach((n) => walk(n, depth + 1)); return; }
    if (typeof node !== 'object') return;
    const key = node.key || node.noteKey || node.id;
    const title = node.name || node.title;
    if (typeof key === 'string' && /^n[0-9a-f]{10,}$/i.test(key) && title) {
      const user = node.user && (node.user.urlname || node.user.username);
      add({
        title,
        url: user ? '/' + user + '/n/' + key : '/n/' + key,
        publishedAt: node.publishAt || node.publishedAt || node.createdAt || null,
        thumbnailUrl: node.eyecatch || node.thumbnailUrl ||
          (node.eyecatch && node.eyecatch.url) || '',
      });
    }
    for (const v of Object.values(node)) walk(v, depth + 1);
  };
  const nextData = String(html).match(
    /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (nextData) {
    try { walk(JSON.parse(nextData[1]), 0); } catch { /* 下のリンク拾いへ */ }
  }
  // 記事リンク + 近くのタイトル/画像 (JSONが無い場合の補助)
  const linkRe = /<a[^>]+href="(\/[A-Za-z0-9_-]+\/n\/[A-Za-z0-9_-]+)"[^>]*>([\s\S]{0,600}?)<\/a>/g;
  let m;
  while ((m = linkRe.exec(String(html))) && found.size < 200) {
    const inner = m[2];
    const img = inner.match(/<img[^>]+src="([^"]+)"/);
    const text = decodeEntities(inner.replace(/<[^>]+>/g, ' ')).trim()
      .replace(/\s+/g, ' ');
    if (text) add({ title: text, url: m[1], thumbnailUrl: img ? img[1] : '' });
  }
  // 単一記事ページ: og:title / og:image
  if (!found.size) {
    const og = (prop) => {
      const mm = String(html).match(new RegExp(
        '<meta[^>]+property="og:' + prop + '"[^>]+content="([^"]*)"'));
      return mm ? decodeEntities(mm[1]) : '';
    };
    if (og('title')) {
      add({ title: og('title'), url: sourceUrl, thumbnailUrl: og('image') });
    }
  }
  const articles = [...found.values()]
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')))
    .slice(0, max);
  return { sourceUrl, articles };
}
// creators公開API (プロフィール) の応答を記事一覧に解釈する。
export function parseNoteContentsApi(json, sourceUrl, limit) {
  const max = Math.min(24, Math.max(1, Math.trunc(limit) || 8));
  const contents = (json && json.data && Array.isArray(json.data.contents))
    ? json.data.contents : [];
  const articles = contents
    .filter((c) => c && c.name && c.key &&
      (!c.status || c.status === 'published'))
    .map((c) => ({
      title: String(c.name).trim().slice(0, 160),
      url: 'https://note.com/' +
        ((c.user && c.user.urlname) || '') + '/n/' + c.key,
      publishedAt: c.publishAt || c.createdAt || null,
      thumbnailUrl: c.eyecatch || '',
    }))
    .filter((a) => a.title && /\/n\/[A-Za-z0-9_-]+$/.test(a.url));
  articles.sort((x, y) =>
    String(y.publishedAt || '').localeCompare(String(x.publishedAt || '')));
  return { sourceUrl, articles: articles.slice(0, max),
    isLastPage: !!(json && json.data && json.data.isLastPage) };
}
// マガジン公開API (v3) の応答を記事一覧に解釈する。
export function parseNoteMagazineApi(json, sourceUrl, limit) {
  const max = Math.min(24, Math.max(1, Math.trunc(limit) || 8));
  const notes = (json && json.data && Array.isArray(json.data.notes))
    ? json.data.notes : [];
  const articles = notes
    .filter((c) => c && c.name && c.key &&
      (!c.status || c.status === 'published'))
    .map((c) => ({
      title: String(c.name).trim().slice(0, 160),
      url: 'https://note.com/' +
        ((c.user && c.user.urlname) || '') + '/n/' + c.key,
      publishedAt: c.publish_at || c.added_at || null,
      thumbnailUrl: c.eyecatch_url || '',
    }))
    .filter((a) => a.title && /\/n\/[A-Za-z0-9_-]+$/.test(a.url));
  articles.sort((x, y) =>
    String(y.publishedAt || '').localeCompare(String(x.publishedAt || '')));
  return { sourceUrl, articles: articles.slice(0, max) };
}
const NOTE_FETCH_HEADERS = {
  'User-Agent': 'gallery-room-mcp/1.0 (public page reader)' };
async function fetchNoteText(doFetch, target) {
  const res = await doFetch(target, {
    headers: NOTE_FETCH_HEADERS, redirect: 'follow' });
  // リダイレクト先も note.com 内だけ許す
  if (res.url && !validateNoteUrl(res.url) &&
      !/^https:\/\/(www\.)?note\.com\//.test(res.url)) {
    return { error: 'redirect-outside-note' };
  }
  if (!res.ok) return { error: 'note-fetch-failed', status: res.status };
  const text = await res.text();
  if (text.length > 4 * 1024 * 1024) return { error: 'note-page-too-large' };
  return { text };
}
export async function fetchNoteArticles(rawUrl, limit, fetchImpl) {
  const url = validateNoteUrl(rawUrl);
  if (!url) return { error: 'invalid-note-url' };
  const doFetch = fetchImpl || fetch;
  const max = Math.min(24, Math.max(1, Math.trunc(limit) || 8));
  const seg = new URL(url).pathname.split('/').filter(Boolean);
  // プロフィール /<user>: creators公開API (ページ送りで必要数まで)
  if (seg.length === 1) {
    const user = seg[0];
    const all = [];
    let lastPage = false;
    for (let page = 1; page <= 5 && all.length < max && !lastPage; page++) {
      const apiUrl = 'https://note.com/api/v2/creators/' +
        encodeURIComponent(user) + '/contents?kind=note&page=' + page;
      const got = await fetchNoteText(doFetch, apiUrl);
      if (got.error) return got;
      let json;
      try { json = JSON.parse(got.text); } catch {
        return { error: 'note-parse-failed', sourceUrl: url };
      }
      const part = parseNoteContentsApi(json, url, max);
      all.push(...part.articles);
      lastPage = part.isLastPage;
    }
    const seen = new Set();
    const articles = all.filter((a) =>
      !seen.has(a.url) && seen.add(a.url)).slice(0, max);
    // 0件は成功扱いにしない (拾えなかったことを結果で示す)
    if (!articles.length) {
      return { error: 'note-articles-not-found', sourceUrl: url };
    }
    return { sourceUrl: url, articles };
  }
  // マガジン /<user>/m/<key>: マガジン公開API (v3)
  if (seg.length === 3 && seg[1] === 'm') {
    const apiUrl = 'https://note.com/api/v3/magazines/' +
      encodeURIComponent(seg[2]) + '/notes';
    const got = await fetchNoteText(doFetch, apiUrl);
    if (got.error) return got;
    let json;
    try { json = JSON.parse(got.text); } catch {
      return { error: 'note-parse-failed', sourceUrl: url };
    }
    const parsed = parseNoteMagazineApi(json, url, max);
    if (!parsed.articles.length) {
      return { error: 'note-articles-not-found', sourceUrl: url };
    }
    return parsed;
  }
  // 記事単体 /<user>/n/<key> と マガジン一覧 /<user>/magazines:
  // ページHTMLから拾う (単体は og メタ、一覧は記事リンク)。
  const got = await fetchNoteText(doFetch, url);
  if (got.error) return got;
  const parsed = parseNoteHtml(got.text, url, max);
  if (!parsed.articles.length) {
    return { error: 'note-articles-not-found', sourceUrl: url };
  }
  return parsed;
}

/* ---------------- MCP ツール定義 ---------------- */
const roomArg = { type: 'string', description: '家番号 (例 "01")。省略時は自分の家' };
export const MCP_TOOLS = [
  { name: 'list_my_houses', description: '操作できる家の一覧と設定概要を読む',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'get_house', description: '家の設定 (展示・BGM・外観・内装・家具・名前・看板・階数) を読む',
    inputSchema: { type: 'object', properties: { roomId: roomArg } } },
  { name: 'set_exhibit', description: '展示枠を差し替える/追加する/外す (floor 1-3, index 0-7)。clear=trueで外す',
    inputSchema: { type: 'object', required: ['index'], properties: {
      roomId: roomArg, floor: { type: 'integer' }, index: { type: 'integer' },
      title: { type: 'string' }, url: { type: 'string' },
      imageUrl: { type: 'string' }, color: { type: 'string' },
      clear: { type: 'boolean' } } } },
  { name: 'set_bgm', description: 'BGMを変える (title/url。空で止める)',
    inputSchema: { type: 'object', properties: {
      roomId: roomArg, floor: { type: 'integer' },
      title: { type: 'string' }, url: { type: 'string' } } } },
  { name: 'set_exterior', description: '外観を変える (preset/wallColor/roofColor/roofStyle/wallMaterial/roofMaterial/options/shape/parts)。未知IDは弾くか丸める',
    inputSchema: { type: 'object', properties: {
      roomId: roomArg, exterior: { type: 'object' } } } },
  { name: 'set_interior', description: '内装を変える (floorMaterial/wallMaterial/wallColor)。家具は set_furniture',
    inputSchema: { type: 'object', properties: {
      roomId: roomArg, floor: { type: 'integer' },
      floorMaterial: { type: 'string' }, wallMaterial: { type: 'string' },
      wallColor: { type: 'string' } } } },
  { name: 'set_furniture', description: '家具配置を丸ごと差し替える (配列 {id,x,z,ry} 最大24。空配列で家具なし。座標は現在の家寸法、標準14m×16mで x -7〜7、z -8〜8)',
    inputSchema: { type: 'object', required: ['furniture'], properties: {
      roomId: roomArg, floor: { type: 'integer' },
      furniture: { type: 'array' } } } },
  { name: 'set_house_name_sign', description: '家の名前と看板を変える',
    inputSchema: { type: 'object', properties: {
      roomId: roomArg, name: { type: 'string' }, sign: { type: 'string' } } } },
  { name: 'set_floors', description: '階数を変える (1-3。減築しても上の階の展示は保持)',
    inputSchema: { type: 'object', required: ['floors'], properties: {
      roomId: roomArg, floors: { type: 'integer' } } } },
  { name: 'list_catalog', description: '選べる家具・バリエーションとキャラ設定の選択肢を、名前と小さな見本画像つきで読む (category: furniture/avatar、fieldで絞り込み)',
    inputSchema: { type: 'object', properties: {
      category: { type: 'string', enum: ['furniture', 'avatar'] },
      field: { type: 'string', description: '家具IDまたはキャラ設定項目 (例 chair, hairStyle)' },
    } } },
  { name: 'get_catalog_image', description: '家具バリエーションまたはキャラ設定の見本画像を1件取得する',
    inputSchema: { type: 'object', properties: {
      category: { type: 'string', enum: ['furniture', 'avatar'] },
      id: { type: 'string', description: '家具IDまたはキャラ設定項目' },
      variant: { type: 'string', description: 'バリエーションIDまたは選択肢ID' },
    }, required: ['category', 'id', 'variant'] } },
  { name: 'get_avatar', description: 'キャラ設定とエモート並びを読む',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'set_avatar', description: 'キャラ設定を変更する (name/hairStyle/topStyle/bottomType/headAccessory/eyewear/earAccessory/neckAccessory/carryAccessory/shoeType/bodyType/facePattern/色など)。指定した項目だけ変える',
    inputSchema: { type: 'object', properties: {
      avatar: { type: 'object' } }, required: ['avatar'] } },
  { name: 'set_emote_order', description: 'エモートの並び順を変更する (ID配列)',
    inputSchema: { type: 'object', properties: {
      emoteOrder: { type: 'array', items: { type: 'string' } } },
      required: ['emoteOrder'] } },
  { name: 'note_latest_articles',
    description: 'noteのプロフィール/マガジン/記事URLから最新記事 (タイトル・URL・公開日・サムネイル) を取得する。公開情報のみ',
    inputSchema: { type: 'object', required: ['url'], properties: {
      url: { type: 'string' }, limit: { type: 'integer' } } } },
  { name: 'preview_note_exhibits',
    description: 'note最新記事を展示枠へ入れた場合の「今の展示→新しい展示」対応を確認する (変更しない)。展示に入るのはタイトルとURLだけで、画像は表示時にリンク先のOGPで取得される',
    inputSchema: { type: 'object', required: ['url'], properties: {
      roomId: roomArg, url: { type: 'string' }, limit: { type: 'integer' },
      floor: { type: 'integer' }, startIndex: { type: 'integer' },
      keepIndexes: { type: 'array', items: { type: 'integer' },
        description: '上書きしない固定枠のindex' } } } },
  { name: 'apply_note_exhibits',
    description: 'note最新記事を展示枠へまとめて差し替える。confirm=true が必要。keepIndexes の枠は上書きしない。展示にはタイトルとURLだけを入れ、画像は保存しない (表示時にOGPで取得)',
    inputSchema: { type: 'object', required: ['url', 'confirm'], properties: {
      roomId: roomArg, url: { type: 'string' }, limit: { type: 'integer' },
      floor: { type: 'integer' }, startIndex: { type: 'integer' },
      keepIndexes: { type: 'array', items: { type: 'integer' } },
      confirm: { type: 'boolean' } } } },
];
const WRITE_TOOLS = new Set(['set_avatar', 'set_emote_order','set_exhibit', 'set_bgm', 'set_exterior',
  'set_interior', 'set_furniture', 'set_house_name_sign', 'set_floors',
  'apply_note_exhibits']);

function floorDataOf(space, floor) {
  if (floor <= 1) return space;
  space.building = space.building || { v: 1, floors: 1, upper: {} };
  space.building.upper = space.building.upper || {};
  if (!space.building.upper[String(floor)]) {
    space.building.upper[String(floor)] = {
      wallColor: '', interior: null,
      bgm: { title: '', url: '', dataUrl: '' },
      exhibits: Array.from({ length: 8 }, () => ({
        title: '', url: '', imageUrl: '', dataUrl: '', color: '#c9d6e8' })),
    };
  }
  return space.building.upper[String(floor)];
}
const clampFloor = (v) => Math.min(3, Math.max(1, Math.trunc(Number(v)) || 1));
const clampIndex = (v) => Math.min(7, Math.max(0, Math.trunc(Number(v)) || 0));


const FURNITURE_CATALOG_MCP = {
  rug: ['ラグ', [['round-red','丸・赤','#c97b63','#e8c9a0'],['square-blue','四角・青','#5a7a9e','#cfe0ee'],['oval-green','楕円・緑','#6a9a72','#e2efdc']]],
  table: ['テーブル', [['wood','木の四角','#c9a06a','#a87f5c'],['round-white','丸・白','#f2ead8','#b8a888'],['glass','ガラス','#bfe3ee','#6a7885']]],
  chair: ['椅子', [['wood','木','#b87a4e','#8a6544'],['cushion-red','赤クッション','#c94f6d','#8a6544'],['white','白','#f5f0e6','#b8a888']]],
  sofa: ['ソファ', [['green','緑布','#5a9e8a','#4a8a76'],['leather','茶革','#9a6a4a','#7a5238'],['blue','青布','#5a7a9e','#46627e']]],
  plant: ['観葉植物', [['green','緑','#6a9a62','#b87a4e'],['flower','花つき','#f28bb4','#c97b63'],['tall','背が高い','#4a7a52','#6a5138']]],
  lamp: ['ランプ', [['warm','暖色','#ffd9a0','#46525f'],['white','白','#ffffff','#8a949e'],['paper','和紙','#fff3df','#8a6544']]],
  bookshelf: ['本棚', [['wood','木','#8a6544','#a87f5c'],['white','白','#f5f0e6','#d8cbb2'],['dark','濃い木','#5a4232','#7a5c44']]],
  bed: ['ベッド', [['blue','青','#7fb3d5','#a87f5c'],['pink','ピンク','#f2b8c6','#b87a4e'],['check','チェック緑','#8ab88a','#8a6544']]],
};
const escXml = (v) => String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;');
function catalogSvg(title, subtitle, color, accent, kind) {
  const shape = kind === 'rug'
    ? `<ellipse cx="120" cy="92" rx="82" ry="48" fill="${color}"/><ellipse cx="120" cy="92" rx="52" ry="28" fill="${accent}"/>`
    : kind === 'table'
    ? `<rect x="42" y="62" width="156" height="18" rx="8" fill="${color}"/><rect x="58" y="80" width="12" height="62" fill="${accent}"/><rect x="170" y="80" width="12" height="62" fill="${accent}"/>`
    : kind === 'chair'
    ? `<rect x="82" y="34" width="76" height="72" rx="10" fill="${color}"/><rect x="72" y="104" width="96" height="18" rx="8" fill="${color}"/><rect x="82" y="122" width="10" height="42" fill="${accent}"/><rect x="148" y="122" width="10" height="42" fill="${accent}"/>`
    : kind === 'sofa'
    ? `<rect x="34" y="70" width="172" height="62" rx="18" fill="${color}"/><rect x="46" y="42" width="148" height="52" rx="16" fill="${accent}"/>`
    : kind === 'plant'
    ? `<path d="M92 112h56l-8 52H100z" fill="${accent}"/><circle cx="120" cy="72" r="42" fill="${color}"/><circle cx="86" cy="92" r="28" fill="${color}"/><circle cx="154" cy="92" r="28" fill="${color}"/>`
    : kind === 'lamp'
    ? `<path d="M88 34h64l18 58H70z" fill="${color}"/><rect x="116" y="92" width="8" height="58" fill="${accent}"/><rect x="88" y="150" width="64" height="10" rx="5" fill="${accent}"/>`
    : kind === 'bookshelf'
    ? `<rect x="58" y="24" width="124" height="140" fill="${color}"/><rect x="72" y="42" width="18" height="42" fill="#c94f6d"/><rect x="96" y="42" width="18" height="42" fill="#4a7a9e"/><rect x="120" y="42" width="18" height="42" fill="#e8a13a"/><rect x="72" y="102" width="18" height="42" fill="#5a9e7a"/><rect x="96" y="102" width="18" height="42" fill="#7a6ac9"/><rect x="120" y="102" width="18" height="42" fill="${accent}"/>`
    : kind === 'bed'
    ? `<rect x="34" y="82" width="172" height="54" rx="12" fill="${color}"/><rect x="34" y="48" width="28" height="88" rx="10" fill="${accent}"/><rect x="70" y="66" width="52" height="28" rx="12" fill="#ffffff"/>`
    : `<circle cx="120" cy="62" r="38" fill="#ffe3c2"/><path d="M62 164c8-48 34-70 58-70s50 22 58 70z" fill="${color}"/><circle cx="106" cy="60" r="5" fill="#333"/><circle cx="134" cy="60" r="5" fill="#333"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="200" viewBox="0 0 240 200"><rect width="240" height="200" fill="#fff8ec"/>${shape}<text x="120" y="188" text-anchor="middle" font-family="sans-serif" font-size="15" fill="#333">${escXml(title)} ${escXml(subtitle)}</text></svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}
export function catalogEntries(category, field) {
  if (category === 'furniture') {
    return Object.entries(FURNITURE_CATALOG_MCP)
      .filter(([id]) => !field || id === field)
      .flatMap(([id, [label, variants]]) => variants.map(([variant, vlabel, color, accent]) => ({
        category, id, label, variant, variantLabel: vlabel, color, accent,
        image: catalogSvg(label, vlabel, color, accent, id),
      })));
  }
  if (category === 'avatar') {
    const colors = ['#7fb3d5','#f2b8c6','#8ab88a','#f2d5a8','#b8a8e8','#f28bb4'];
    const catalog = { ...AVATAR_CATALOG,
      emoteOrder: EMOTES.filter((e) => !e.hidden).map((e) => [e.id, e.label]) };
    return Object.entries(catalog)
      .filter(([id]) => !field || id === field)
      .flatMap(([id, options], fi) => options.map(([variant, label], i) => ({
        category, id, label: id, variant, variantLabel: label,
        image: catalogSvg(id, label, colors[(fi + i) % colors.length], '#8a6544', 'avatar'),
      })));
  }
  return [];
}

export async function callMcpTool(store, auth, name, args, opts = {}) {
  args = args && typeof args === 'object' ? args : {};
  if (WRITE_TOOLS.has(name) && auth.scope !== 'write') {
    return { error: 'read-only-token' };
  }
  // note取得は家の権限と独立 (公開情報)。差し替えは下で権限を検証する。
  if (name === 'list_catalog') {
    const category = args.category === 'avatar' ? 'avatar' : 'furniture';
    const entries = catalogEntries(category, String(args.field || ''));
    return { category, count: entries.length, entries };
  }
  if (name === 'get_catalog_image') {
    const entry = catalogEntries(args.category, String(args.id || ''))
      .find((e) => e.variant === args.variant);
    if (!entry) return { error: 'catalog-not-found' };
    const { image, ...meta } = entry;
    return { ...meta, _mcpImage: {
      data: image.split(',')[1], mimeType: 'image/svg+xml' } };
  }
  if (name === 'note_latest_articles') {
    return fetchNoteArticles(args.url, args.limit, opts.fetchImpl);
  }
  const account = auth.accountId ? await store.getAccountById(auth.accountId) : null;
  if (!auth.superuser && (!account || account.status !== 'active')) {
    return { error: 'forbidden' };
  }
  if (['get_avatar', 'set_avatar', 'set_emote_order'].includes(name)) {
    const targetAccountId = auth.superuser && args.accountId
      ? String(args.accountId) : auth.accountId;
    if (!targetAccountId) return { error: 'account-required' };
    if (!auth.superuser && targetAccountId !== auth.accountId) {
      return { error: 'forbidden' };
    }
    const userKey = accountUserKey(targetAccountId);
    const current = sanitizeProfile(await store.getProfile(userKey)) ||
      sanitizeProfile({});
    if (name === 'get_avatar') return { profile: current };
    const next = name === 'set_avatar'
      ? sanitizeProfile({ ...current,
          avatar: { ...current.avatar, ...(args.avatar || {}) } })
      : sanitizeProfile({ ...current, emoteOrder: args.emoteOrder });
    await store.putProfile(userKey, next);
    return { ok: true, before: current, profile: next };
  }
  const state = (await store.getState()).state;
  const canAccess = (roomId) => auth.superuser ||
    (account && account.roomId === roomId);
  const resolveRoom = () => {
    const roomId = String(args.roomId || (account && account.roomId) || '')
      .padStart(2, '0');
    if (!/^\d{2,3}$/.test(roomId)) return { error: 'invalid-room' };
    if (!canAccess(roomId)) return { error: 'forbidden' };
    return { roomId };
  };
  const houseView = (roomId) => {
    const space = (state.rooms || {})[roomId] || null;
    return {
      roomId, address: ADDRESS_BY_ROOM.get(roomId) || '',
      space: space ? stripHeavyState({ rooms: { [roomId]: clone(space) } })
        .rooms[roomId] : null,
    };
  };
  if (name === 'list_my_houses') {
    if (auth.superuser) {
      const accounts = await store.listAccounts();
      const names = await playerNamesForAccounts(store, accounts);
      return { houses: accounts.filter((a) => a.roomId).map((a) => ({
        roomId: a.roomId, address: ADDRESS_BY_ROOM.get(a.roomId) || '',
        owner: names.get(a.accountId) || '', status: a.status })) };
    }
    return { houses: account.roomId ? [houseView(account.roomId)] : [] };
  }
  const resolved = resolveRoom();
  if (resolved.error) return resolved;
  const { roomId } = resolved;
  if (name === 'get_house') return houseView(roomId);

  // note展示の対応表 (preview / apply 共通)
  const noteMapping = async () => {
    const fetched = await fetchNoteArticles(args.url, args.limit, opts.fetchImpl);
    if (fetched.error) return fetched;
    const floor = clampFloor(args.floor);
    const start = clampIndex(args.startIndex);
    const keep = new Set((Array.isArray(args.keepIndexes) ? args.keepIndexes : [])
      .map(clampIndex));
    const space = clone((state.rooms || {})[roomId] || {});
    const fd = floorDataOf(space, floor);
    const mapping = [];
    let slot = start;
    for (const article of fetched.articles) {
      while (slot <= 7 && keep.has(slot)) slot++;
      if (slot > 7) break;
      const current = (fd.exhibits || [])[slot] || {};
      mapping.push({
        floor, index: slot,
        current: { title: current.title || '', url: current.url || '' },
        // 展示に入れるのは title と url だけ。画像は保存せず、
        // 表示時にリンク先の og:image を取得する (元の仕様)。
        next: { title: article.title, url: article.url,
          publishedAt: article.publishedAt },
      });
      slot++;
    }
    return { sourceUrl: fetched.sourceUrl, roomId, floor,
      keepIndexes: [...keep], mapping };
  };
  if (name === 'preview_note_exhibits') return noteMapping();

  // ここから変更系: 現在の設定を土台に部分変更し、既存の検証を通す
  const space = clone((state.rooms || {})[roomId] || {});
  const beforeSpace = clone(space);
  const detail = { roomId, tool: name };
  if (name === 'apply_note_exhibits') {
    if (args.confirm !== true) return { error: 'confirm-required' };
    const mapped = await noteMapping();
    if (mapped.error) return mapped;
    const fd = floorDataOf(space, mapped.floor);
    for (const row of mapped.mapping) {
      const prev = fd.exhibits[row.index] || {};
      fd.exhibits[row.index] = {
        title: row.next.title, url: row.next.url,
        imageUrl: '', dataUrl: '',
        color: prev.color || '#7fb3d5',
      };
    }
    detail.noteUrl = mapped.sourceUrl;
    detail.applied = mapped.mapping.length;
    detail.indexes = mapped.mapping.map((r) => r.index);
  } else if (name === 'set_exhibit') {
    const fd = floorDataOf(space, clampFloor(args.floor));
    const index = clampIndex(args.index);
    if (args.clear === true) {
      const prev = fd.exhibits[index] || {};
      fd.exhibits[index] = { title: '', url: '', imageUrl: '', dataUrl: '',
        color: prev.color || '#c9d6e8' };
    } else {
      const prev = fd.exhibits[index] || {};
      fd.exhibits[index] = {
        title: args.title !== undefined ? String(args.title) : (prev.title || ''),
        url: args.url !== undefined ? String(args.url) : (prev.url || ''),
        imageUrl: args.imageUrl !== undefined ? String(args.imageUrl)
          : (prev.imageUrl || ''),
        dataUrl: args.imageUrl !== undefined ? '' : (prev.dataUrl || ''),
        hasDataUrl: args.imageUrl !== undefined ? false : prev.hasDataUrl === true,
        color: args.color || prev.color || '#7fb3d5',
      };
    }
    detail.floor = clampFloor(args.floor); detail.index = index;
    detail.clear = args.clear === true;
  } else if (name === 'set_bgm') {
    const fd = floorDataOf(space, clampFloor(args.floor));
    fd.bgm = { title: String(args.title || ''), url: String(args.url || ''),
      dataUrl: '', hasDataUrl: false };
    detail.floor = clampFloor(args.floor);
  } else if (name === 'set_exterior') {
    const extIn = args.exterior && typeof args.exterior === 'object'
      ? args.exterior : {};
    // MCPで今指定された形・部品は現在の家寸法の座標として扱う
    space.exterior = { ...(space.exterior || {}), ...extIn, v: 3,
      shape: extIn.shape && typeof extIn.shape === 'object'
        ? { ...extIn.shape, v: 2 }
        : (space.exterior && space.exterior.shape) };
    detail.keys = Object.keys(args.exterior || {});
  } else if (name === 'set_interior') {
    const floor = clampFloor(args.floor);
    if (floor <= 1) {
      space.interior = { ...(space.interior || {}) };
      if (args.floorMaterial !== undefined) space.interior.floorMaterial = args.floorMaterial;
      if (args.wallMaterial !== undefined) space.interior.wallMaterial = args.wallMaterial;
      if (args.wallColor !== undefined) space.wallColor = args.wallColor;
    } else {
      const fd = floorDataOf(space, floor);
      fd.interior = { ...(fd.interior || space.interior || {}) };
      if (args.floorMaterial !== undefined) fd.interior.floorMaterial = args.floorMaterial;
      if (args.wallMaterial !== undefined) fd.interior.wallMaterial = args.wallMaterial;
      if (args.wallColor !== undefined) fd.wallColor = args.wallColor;
    }
    detail.floor = floor;
  } else if (name === 'set_furniture') {
    const floor = clampFloor(args.floor);
    const furniture = (Array.isArray(args.furniture) ? args.furniture : [])
      .map((f) => (f && typeof f === 'object' ? { ...f, v: 2 } : f));
    if (floor <= 1) {
      space.interior = { ...(space.interior || {}), furniture };
    } else {
      const fd = floorDataOf(space, floor);
      fd.interior = { ...(fd.interior || space.interior || {}), furniture };
    }
    detail.floor = floor; detail.count = furniture.length;
  } else if (name === 'set_house_name_sign') {
    if (args.name !== undefined) space.name = String(args.name);
    if (args.sign !== undefined) space.sign = String(args.sign);
  } else if (name === 'set_floors') {
    space.building = { ...(space.building || { v: 1, upper: {} }),
      floors: clampFloor(args.floors) };
    detail.floors = space.building.floors;
  } else {
    return { error: 'unknown-tool' };
  }
  const sanitized = sanitizeSpace(space);
  if (!sanitized) return { error: 'invalid-space' };
  // 入居中・オーナーは割り当てで固定 (解放・再割り当ては管理画面から)
  const accounts = await store.listAccounts();
  const assigned = accounts.find((a) => a.roomId === roomId && a.status !== 'released');
  if (assigned) {
    sanitized.occupied = true;
    sanitized.owner = await playerNameForAccount(store, assigned);
  } else if (!auth.superuser) {
    return { error: 'forbidden' };
  }
  await store.putSpace('room', roomId, sanitized);
  // 操作記録: 誰が・いつ・どの家に何をしたか (note差し替えは出典も)
  const actor = auth.superuser ? 'MCP (スーパーユーザー)'
    : 'MCP (' + (account
      ? (await playerNameForAccount(store, account)) || account.loginId : '') + ')';
  await store.recordAudit({
    actor, actorAccountId: auth.accountId || null,
    action: 'mcp-' + name.replace(/_/g, '-'),
    account: assigned || account, detail,
    targetDisplayName: (assigned || account)
      ? (await playerNameForAccount(store, assigned || account)) || null : null,
  }).catch(() => { /* 記録失敗で操作は止めない */ });
  const after = (await store.getState()).state;
  return { ok: true, roomId, detail,
    before: stripHeavyState({ rooms: { [roomId]: beforeSpace } }).rooms[roomId],
    space: stripHeavyState({ rooms: { [roomId]: clone(after.rooms[roomId]) } })
      .rooms[roomId] };
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader?.('Allow', 'POST');
      send(res, 405, { jsonrpc: '2.0', id: null,
        error: { code: -32000, message: 'POST only' } });
      return;
    }
    const store = await getStore();
    if (store.kind === 'none') {
      send(res, 503, { jsonrpc: '2.0', id: null,
        error: { code: -32000, message: 'no-database' } });
      return;
    }
    const auth = await store.verifyMcpToken(bearerToken(req));
    if (!auth) {
      send(res, 401, { jsonrpc: '2.0', id: null,
        error: { code: -32001, message: 'invalid or expired MCP token' } });
      return;
    }
    const body = await readBody(req, 256 * 1024);
    const id = body && body.id !== undefined ? body.id : null;
    const method = body && body.method;
    const reply = (result) => send(res, 200, { jsonrpc: '2.0', id, result });
    if (method === 'initialize') {
      reply({
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'gallery-room-settings', version: '1.0.0' },
      });
      return;
    }
    if (method === 'notifications/initialized' || method === 'ping') {
      reply({});
      return;
    }
    if (method === 'tools/list') {
      reply({ tools: MCP_TOOLS });
      return;
    }
    if (method === 'tools/call') {
      const params = body.params || {};
      const result = await callMcpTool(store, auth, params.name, params.arguments);
      const { _mcpImage, ...rest } = result || {};
      const content = [{ type: 'text', text: JSON.stringify(rest, null, 2) }];
      if (_mcpImage) content.push({ type: 'image',
        data: _mcpImage.data, mimeType: _mcpImage.mimeType });
      reply({ content, isError: !!result.error });
      return;
    }
    send(res, 200, { jsonrpc: '2.0', id,
      error: { code: -32601, message: 'method not found' } });
  } catch (err) {
    console.error('gallery mcp error:', sanitizeDbError(err));
    send(res, 500, { jsonrpc: '2.0', id: null,
      error: { code: -32603, message: 'server-error' } });
  }
}
