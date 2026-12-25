// 共有モジュール: GET /api/asset?name=<ファイル名> の実体 (入口は api/index.js)。
// 部屋01の展示画像とBGM実ファイルを配信する (_asset-data.js のbase64を復号)。
import { ASSETS } from './_asset-data.js';

export default function handler(req, res) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const name = q.get('name') || '';
  const asset = ASSETS[name];
  if (!asset) {
    if (typeof res.status === 'function') { res.status(404).send('not found'); return; }
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found'); return;
  }
  const buf = Buffer.from(asset.data, 'base64');
  const headers = {
    'Content-Type': asset.type,
    'Content-Length': String(buf.length),
    'Cache-Control': 'public, max-age=86400'
  };
  if (typeof res.status === 'function' && typeof res.send === 'function') {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.status(200).send(buf);
    return;
  }
  res.writeHead(200, headers);
  res.end(buf);
}
