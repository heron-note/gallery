// ローカル確認用サーバー (本番は Vercel が public/ と api/ を配信する)
// 使い方: npm start  -> http://localhost:3000
// DATABASE_URL が環境にあれば Neon へ、無ければ seed + localStorage フォールバックで動く。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import dispatchHandler from './api/index.js';
import ogpHandler, { isCrawlerUa } from './api/_ogp.js';

// /api/<name> は本番 (vercel.json の rewrites) と同じく、単一
// ディスパッチャ api/index.js へ __path マーカー付きで渡す。
// 本番の振り分けそのものをローカルでも検証できる。

const root = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const port = Number(process.env.PORT || 3000);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const apiMatch = /^\/api\/([a-z][a-z0-9-]*)$/.exec(url.pathname);
  if (apiMatch) {
    const q = url.search ? url.search.slice(1) : '';
    req.url = '/api/index?__path=' + apiMatch[1] + (q ? '&' + q : '');
    await dispatchHandler(req, res);
    return;
  }
  // 家リンクへのクローラーアクセスは個別OGPのHTMLを返す
  // (Vercel では middleware.js の Edge Middleware が同じ
  // 振り分けをする。vercel.json の rewrites は静的ファイルが
  // あるパスでは本番で発火しないため使わない)。
  // 通常ブラウザは従来どおり index.html のアプリを開く。
  if (req.method === 'GET' &&
      (url.pathname === '/' || url.pathname === '/index.html') &&
      isCrawlerUa(req.headers && req.headers['user-agent'])) {
    await ogpHandler(req, res);
    return;
  }
  let path = decodeURIComponent(url.pathname);
  if (path === '/') path = '/index.html';
  const file = normalize(join(root, path));
  if (!file.startsWith(root)) { res.writeHead(403); res.end('forbidden'); return; }
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    // SPA 的フォールバック: 不明パスは index.html (ただし拡張子付きは 404)
    if (extname(path)) { res.writeHead(404); res.end('not found'); return; }
    const data = await readFile(join(root, 'index.html'));
    res.writeHead(200, { 'Content-Type': types['.html'] });
    res.end(data);
  }
});
server.listen(port, () => console.log('gallery-app local: http://localhost:' + port));
