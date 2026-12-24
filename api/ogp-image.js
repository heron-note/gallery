// Vercel Function: GET /api/ogp-image?building=01
// 家の個別OGP画像 (撮影ステージで登録した外観写真) の実物を返す。
// 未登録・空き家・家が無い場合は 404。og:image のURLとして
// /api/ogp が返す先。
import { getStore } from './_store.js';

function fail(res, status, msg) {
  if (typeof res.status === 'function' && typeof res.send === 'function') {
    res.status(status).send(msg);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') {
      res.setHeader?.('Allow', 'GET');
      return fail(res, 405, 'method-not-allowed');
    }
    const url = new URL(req.url || '/', 'http://localhost');
    const building = url.searchParams.get('building') || '';
    if (!/^\d{2,3}$/.test(building)) return fail(res, 404, 'not-found');
    const store = await getStore();
    if (!store || store.kind === 'none') return fail(res, 404, 'not-found');
    const result = await store.getState();
    const state = result && result.state;
    const room = state && state.rooms ? state.rooms[building] : null;
    const dataUrl = room && room.ogpImage;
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
  } catch (err) {
    console.error('gallery ogp-image error:', err && err.message);
    return fail(res, 500, 'server-error');
  }
}
