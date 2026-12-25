// ローカル確認用サーバー (本番は Vercel が public/ と api/ を配信する)
// 使い方: npm start  -> http://localhost:3000
// DATABASE_URL が環境にあれば Neon へ、無ければ seed + localStorage フォールバックで動く。
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import handler from './api/state.js';
import previewHandler from './api/preview.js';
import assetHandler from './api/asset.js';
import multiHandler from './api/multi.js';
import profileHandler from './api/profile.js';
import accountsHandler from './api/accounts.js';
import mcpHandler from './api/mcp.js';
import ogpHandler, { isCrawlerUa } from './api/ogp.js';

// 関数数上限対策で統合したエンドポイントは、本番では vercel.json の
// rewrites が __ep マーカー付きでホスト側の関数へ振り分ける。
// ローカルでも同じ経路を通すため、ここで req.url を書き換えてから
// ホスト側ハンドラを呼ぶ (本番の振り分けそのものを検証できる)。
function rewrittenUrl(url, destPath, ep) {
  const q = url.search ? url.search.slice(1) : '';
  return destPath + '?__ep=' + ep + (q ? '&' + q : '');
}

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
  if (url.pathname === '/api/state') { await handler(req, res); return; }
  if (url.pathname === '/api/preview') { await previewHandler(req, res); return; }
  if (url.pathname === '/api/asset') { assetHandler(req, res); return; }
  if (url.pathname === '/api/multi') { await multiHandler(req, res); return; }
  if (url.pathname === '/api/profile') { await profileHandler(req, res); return; }
  if (url.pathname === '/api/config') { req.url = rewrittenUrl(url, '/api/state', 'config'); await handler(req, res); return; }
  if (url.pathname === '/api/accounts') { await accountsHandler(req, res); return; }
  if (url.pathname === '/api/mcp') { await mcpHandler(req, res); return; }
  if (url.pathname === '/api/facebook') { req.url = rewrittenUrl(url, '/api/accounts', 'facebook'); await accountsHandler(req, res); return; }
  if (url.pathname === '/api/ogp') { await ogpHandler(req, res); return; }
  if (url.pathname === '/api/ogp-image') { req.url = rewrittenUrl(url, '/api/ogp', 'image'); await ogpHandler(req, res); return; }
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
