// 部屋設定MCP: POST /api/mcp (JSON-RPC 2.0 / MCP tools)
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
export async function fetchNoteArticles(rawUrl, limit, fetchImpl) {
  const url = validateNoteUrl(rawUrl);
  if (!url) return { error: 'invalid-note-url' };
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(url, {
    headers: { 'User-Agent': 'gallery-room-mcp/1.0 (public page reader)' },
    redirect: 'follow',
  });
  // リダイレクト先も note.com 内だけ許す
  if (res.url && !validateNoteUrl(res.url) &&
      !/^https:\/\/(www\.)?note\.com\//.test(res.url)) {
    return { error: 'redirect-outside-note' };
  }
  if (!res.ok) return { error: 'note-fetch-failed', status: res.status };
  const html = await res.text();
  if (html.length > 4 * 1024 * 1024) return { error: 'note-page-too-large' };
  return parseNoteHtml(html, url, limit);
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
  { name: 'set_furniture', description: '家具配置を丸ごと差し替える (配列 {id,x,z,ry} 最大24。空配列で家具なし)',
    inputSchema: { type: 'object', required: ['furniture'], properties: {
      roomId: roomArg, floor: { type: 'integer' },
      furniture: { type: 'array' } } } },
  { name: 'set_house_name_sign', description: '家の名前と看板を変える',
    inputSchema: { type: 'object', properties: {
      roomId: roomArg, name: { type: 'string' }, sign: { type: 'string' } } } },
  { name: 'set_floors', description: '階数を変える (1-3。減築しても上の階の展示は保持)',
    inputSchema: { type: 'object', required: ['floors'], properties: {
      roomId: roomArg, floors: { type: 'integer' } } } },
  { name: 'note_latest_articles',
    description: 'noteのプロフィール/マガジン/記事URLから最新記事 (タイトル・URL・公開日・サムネイル) を取得する。公開情報のみ',
    inputSchema: { type: 'object', required: ['url'], properties: {
      url: { type: 'string' }, limit: { type: 'integer' } } } },
  { name: 'preview_note_exhibits',
    description: 'note最新記事を展示枠へ入れた場合の「今の展示→新しい展示」対応を確認する (変更しない)',
    inputSchema: { type: 'object', required: ['url'], properties: {
      roomId: roomArg, url: { type: 'string' }, limit: { type: 'integer' },
      floor: { type: 'integer' }, startIndex: { type: 'integer' },
      keepIndexes: { type: 'array', items: { type: 'integer' },
        description: '上書きしない固定枠のindex' } } } },
  { name: 'apply_note_exhibits',
    description: 'note最新記事を展示枠へまとめて差し替える。confirm=true が必要。keepIndexes の枠は上書きしない',
    inputSchema: { type: 'object', required: ['url', 'confirm'], properties: {
      roomId: roomArg, url: { type: 'string' }, limit: { type: 'integer' },
      floor: { type: 'integer' }, startIndex: { type: 'integer' },
      keepIndexes: { type: 'array', items: { type: 'integer' } },
      confirm: { type: 'boolean' } } } },
];
const WRITE_TOOLS = new Set(['set_exhibit', 'set_bgm', 'set_exterior',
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

export async function callMcpTool(store, auth, name, args, opts = {}) {
  args = args && typeof args === 'object' ? args : {};
  if (WRITE_TOOLS.has(name) && auth.scope !== 'write') {
    return { error: 'read-only-token' };
  }
  // note取得は家の権限と独立 (公開情報)。差し替えは下で権限を検証する。
  if (name === 'note_latest_articles') {
    return fetchNoteArticles(args.url, args.limit, opts.fetchImpl);
  }
  const account = auth.accountId ? await store.getAccountById(auth.accountId) : null;
  if (!auth.superuser && (!account || account.status !== 'active')) {
    return { error: 'forbidden' };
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
      return { houses: accounts.filter((a) => a.roomId).map((a) => ({
        roomId: a.roomId, address: ADDRESS_BY_ROOM.get(a.roomId) || '',
        owner: a.displayName, status: a.status })) };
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
        next: { title: article.title, url: article.url,
          imageUrl: article.thumbnailUrl || '',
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
        imageUrl: row.next.imageUrl, dataUrl: '',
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
    space.exterior = { ...(space.exterior || {}),
      ...(args.exterior && typeof args.exterior === 'object' ? args.exterior : {}) };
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
    const furniture = Array.isArray(args.furniture) ? args.furniture : [];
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
    sanitized.owner = assigned.displayName;
  } else if (!auth.superuser) {
    return { error: 'forbidden' };
  }
  await store.putSpace('room', roomId, sanitized);
  // 操作記録: 誰が・いつ・どの家に何をしたか (note差し替えは出典も)
  const actor = auth.superuser ? 'MCP (スーパーユーザー)'
    : 'MCP (' + (account ? account.displayName : '') + ')';
  await store.recordAudit({
    actor, actorAccountId: auth.accountId || null,
    action: 'mcp-' + name.replace(/_/g, '-'),
    account: assigned || account, detail,
  }).catch(() => { /* 記録失敗で操作は止めない */ });
  const after = (await store.getState()).state;
  return { ok: true, roomId, detail,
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
      reply({
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        isError: !!result.error,
      });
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
