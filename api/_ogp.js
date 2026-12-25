// 共有モジュール: 家ごとの個別OGP (/api/ogp の実体)。
// 入口は api/index.js の単一ディスパッチャ (詳細はそちら)。
// GET  /api/ogp?building=01
//   SNSクローラー向けに、その家の og:title / og:description /
//   og:image を含む最小HTMLを返す。クローラー振り分けは
//   middleware.js (Vercel Edge Middleware、User-Agent判定) と
//   server.mjs 側 (ローカル確認用) で行い、通常のブラウザには
//   従来どおりアプリ (index.html) が開く。vercel.json の rewrites
//   は静的ファイルが存在するパスでは Vercel 本番で発火しない
//   ため使わない (2026-12-24 本番検証で確認)。
//   OGP画像が未登録の家・空き家・家が無い場合は共通OGPへ
//   フォールバックする (共通画像は api/_ogp-image.js が
//   ?common=1 で返すサイト共通OGP画像)。
// POST /api/ogp { building, image, hash? }
//   個別OGP画像の登録。書き込みはこの経路だけで、対象は
//   ogpImage / ogpHash フィールドのみ。権限は家の編集と同じ
//   (スーパーユーザー / 自分の家のアカウント)。
//   登録元は2つ: 撮影ステージ (?stage=photo) の手作業ボタンと、
//   通常アプリの自動撮影 (オーナーが自分の家を開いている間に
//   裏で標準視点を撮影する)。hash は撮影時点の配置ハッシュで、
//   自動撮影が「配置が変わったか」を判定するために一緒に保存
//   する。手作業登録でも現在の配置ハッシュを送れば対で残る。
import { getStore, isCurrentOgpHash } from './_store.js';
import { readBody, requireSession, send } from './_auth.js';

export const COMMON_OGP = {
  title: '3D展示室',
  description: '歩き回れる3D展示室。中央公園と通りに家が並び、家の中が展示室になります。',
  // サイト共通OGP画像の配信パス (実物は api/_common-ogp.js、
  // 配信は api/_ogp-image.js をこのファイルから振り分け)。
  // index.html の静的 og:image も本番ドメインの絶対URLで
  // 同じ先を指す。
  image: '/api/ogp-image?common=1',
};

// SNS・リンクプレビューのクローラー判定は依存なしの共有
// モジュール crawler-ua.js が正本 (middleware.js と共用)。
// ここでは従来の import 元として再exportする。
export { CRAWLER_UA_PATTERN, isCrawlerUa } from '../crawler-ua.js';

export function validBuildingId(v) {
  return /^\d{2,3}$/.test(String(v || ''));
}

export function validOgpHash(v) {
  return /^[a-z0-9-]{1,64}$/i.test(String(v || ''));
}

export function validOgpImage(v) {
  const s = String(v || '');
  if (!s || s.length > 2 * 1024 * 1024 + 128) return false;
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
}

export function escapeHtmlAttr(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function buildOgpHtml({ title, description, pageUrl, imageUrl }) {
  const t = escapeHtmlAttr(title);
  const d = escapeHtmlAttr(description);
  const u = escapeHtmlAttr(pageUrl);
  const img = imageUrl ? escapeHtmlAttr(imageUrl) : '';
  return '<!DOCTYPE html>\n<html lang="ja">\n<head>\n<meta charset="utf-8">\n' +
    '<title>' + t + '</title>\n' +
    '<meta name="description" content="' + d + '">\n' +
    '<meta property="og:type" content="website">\n' +
    '<meta property="og:title" content="' + t + '">\n' +
    '<meta property="og:description" content="' + d + '">\n' +
    '<meta property="og:url" content="' + u + '">\n' +
    (img
      ? '<meta property="og:image" content="' + img + '">\n' +
        '<meta name="twitter:card" content="summary_large_image">\n'
      : '<meta name="twitter:card" content="summary">\n') +
    '<meta name="twitter:title" content="' + t + '">\n' +
    '<meta name="twitter:description" content="' + d + '">\n' +
    (img ? '<meta name="twitter:image" content="' + img + '">\n' : '') +
    '</head>\n<body>\n' +
    '<p><a href="' + u + '">' + t + '</a></p>\n' +
    // クローラーはJSを実行しない。人間が開いた場合はアプリへ送る。
    '<script>location.replace(' + JSON.stringify(pageUrl) + ');</script>\n' +
    '</body>\n</html>\n';
}

function requestOrigin(req) {
  const h = (req && req.headers) || {};
  const first = (v) => String(v || '').split(',')[0].trim();
  const proto = first(h['x-forwarded-proto']) || 'https';
  const host = first(h['x-forwarded-host']) || first(h.host) ||
    'gallery-ruby-seven.vercel.app';
  return proto + '://' + host;
}

function sendHtml(res, status, html) {
  if (typeof res.status === 'function' && typeof res.send === 'function') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(status).send(html);
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
  });
  res.end(html);
}

async function loadRoom(store, building) {
  if (!store || store.kind === 'none') return null;
  const result = await store.getState();
  const state = result && result.state;
  return state && state.rooms ? state.rooms[building] || null : null;
}

export default async function handler(req, res) {
  try {
    const store = await getStore();
    if (req.method === 'POST') {
      const { session } = await requireSession(store, req);
      if (!session || session.status !== 'valid') {
        send(res, 401, { ok: false, reason: 'login-required' });
        return;
      }
      let body = null;
      try {
        body = await readBody(req, 3 * 1024 * 1024);
      } catch (e) {
        send(res, 413, { ok: false, reason: 'payload-too-large' });
        return;
      }
      const building = body && body.building;
      const image = body && body.image;
      // 撮影時点の配置ハッシュ。形式が違うもの・旧パイプライン版の
      // ものは「不明」として空で保存し、自動撮影が次回入室時に
      // 現行方式で撮り直せるようにする。
      const hash = validOgpHash(body && body.hash) &&
        isCurrentOgpHash(body.hash) ? String(body.hash) : '';
      if (!validBuildingId(building)) {
        send(res, 400, { ok: false, reason: 'invalid-building' });
        return;
      }
      if (!validOgpImage(image)) {
        send(res, 400, { ok: false, reason: 'invalid-image' });
        return;
      }
      const account = session.account;
      const ownRoom = !!account && account.status === 'active' &&
        account.roomId === building;
      if (!session.superuser && !ownRoom) {
        send(res, 403, { ok: false, reason: 'forbidden' });
        return;
      }
      if (store.kind === 'none' ||
          typeof store.setRoomOgpImage !== 'function') {
        send(res, 503, { ok: false, reason: 'no-database' });
        return;
      }
      const updated = await store.setRoomOgpImage(building, image, hash);
      if (!updated) {
        send(res, 404, { ok: false, reason: 'not-found' });
        return;
      }
      send(res, 200, { ok: true, building, hash });
      return;
    }
    if (req.method !== 'GET') {
      res.setHeader?.('Allow', 'GET, POST');
      send(res, 405, { ok: false, reason: 'method-not-allowed' });
      return;
    }
    const url = new URL(req.url || '/', 'http://localhost');
    const building = url.searchParams.get('building') || '';
    const room = validBuildingId(building)
      ? await loadRoom(store, building) : null;
    const origin = requestOrigin(req);
    const pageUrl = origin + '/?building=' +
      encodeURIComponent(validBuildingId(building) ? building : '01');
    let title = COMMON_OGP.title;
    let description = COMMON_OGP.description;
    // 個別OGP未登録の家・空き家・家が無い場合は共通OGP画像。
    let imageUrl = origin + COMMON_OGP.image;
    if (room && room.occupied) {
      const name = String(room.sign || room.name || '').trim() ||
        ('家' + building);
      title = name + ' | ' + COMMON_OGP.title;
      description = name + '。' + COMMON_OGP.description;
      // 旧パイプライン版の登録は未登録として扱い、共通OGPへ
      // フォールバックする (タイトル・説明は家別のまま)。
      if (room.ogpImage && isCurrentOgpHash(room.ogpHash)) {
        imageUrl = origin + '/api/ogp-image?building=' + building;
      }
    }
    sendHtml(res, 200, buildOgpHtml({ title, description, pageUrl, imageUrl }));
  } catch (err) {
    console.error('gallery ogp error:', err && err.message);
    if (req.method === 'POST') {
      send(res, 500, { ok: false, reason: 'server-error' });
      return;
    }
    // クローラー向けは失敗しても共通OGPだけは返す。
    try {
      const origin = requestOrigin(req);
      sendHtml(res, 200, buildOgpHtml({
        title: COMMON_OGP.title, description: COMMON_OGP.description,
        pageUrl: origin + '/', imageUrl: origin + COMMON_OGP.image,
      }));
    } catch (e) {
      send(res, 500, { ok: false, reason: 'server-error' });
    }
  }
}
