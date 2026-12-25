// 共有モジュール: GET /api/ogp-image?building=01 の実体。
// 入口は api/index.js の単一ディスパッチャ (rewrite:
// /api/ogp-image -> /api/index?__path=ogp-image)。
// 家の個別OGP画像 (登録された内観写真) の実物を返す。
// 登録は /api/ogp 経由だけ (撮影ステージの手作業 / 通常アプリの
// 自動撮影)。
// 未登録・空き家・家が無い場合は 404。og:image のURLとして
// /api/ogp が返す先。
// GET /api/ogp-image?common=1
// サイト共通OGP画像 (api/_common-ogp.js の実物) を返す。
// index.html の静的 og:image と、個別OGPのフォールバック先。
import { getStore, isCurrentOgpHash } from './_store.js';
import { COMMON_OGP_IMAGE_DATA_URL } from './_common-ogp.js';

function fail(res, status, msg) {
  if (typeof res.status === 'function' && typeof res.send === 'function') {
    res.status(status).send(msg);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

function sendDataUrlImage(res, dataUrl) {
  const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/
    .exec(String(dataUrl || ''));
  if (!m) return fail(res, 404, 'not-found');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) return fail(res, 404, 'not-found');
  if (typeof res.status === 'function' && typeof res.send === 'function') {
    res.setHeader('Content-Type', m[1]);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(buf);
    return;
  }
  res.writeHead(200, {
    'Content-Type': m[1], 'Cache-Control': 'public, max-age=3600',
  });
  res.end(buf);
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      res.setHeader?.('Allow', 'GET');
      return fail(res, 405, 'method-not-allowed');
    }
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.searchParams.has('common')) {
      return sendDataUrlImage(res, COMMON_OGP_IMAGE_DATA_URL);
    }
    const building = url.searchParams.get('building') || '';
    if (!/^\d{2,3}$/.test(building)) return fail(res, 404, 'not-found');
    const store = await getStore();
    if (!store || store.kind === 'none') return fail(res, 404, 'not-found');
    const result = await store.getState();
    const state = result && result.state;
    const room = state && state.rooms ? state.rooms[building] : null;
    // 旧パイプライン版の登録は未登録として扱い、配信しない (404)。
    // 次にオーナーが家を開いたときに現行方式で撮り直される。
    return sendDataUrlImage(res, room && isCurrentOgpHash(room.ogpHash)
      ? room.ogpImage : null);
  } catch (err) {
    console.error('gallery ogp-image error:', err && err.message);
    return fail(res, 500, 'server-error');
  }
}
