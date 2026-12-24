// Vercel Edge Middleware: 家リンクへのクローラーアクセスを、
// 静的ファイル (public/index.html) の配信より前に /api/ogp へ
// 振り分ける。vercel.json の rewrites は静的ファイルが存在する
// パス ("/" と "/index.html") では Vercel 本番で発火しないため
// (2026-12-24 本番検証で確認、PR #30/#31 でも解消せず)、
// ルーティングより前に動く Middleware で振り分ける。
// 通常ブラウザのUAでは何もせず、そのままアプリが開く。
import { isCrawlerUa } from './crawler-ua.js';

export const config = {
  matcher: ['/', '/index.html'],
};

export default function middleware(req) {
  const ua = req.headers.get('user-agent') || '';
  if (!isCrawlerUa(ua)) return undefined;
  const url = new URL(req.url);
  const dest = new URL('/api/ogp', url.origin);
  // ?building= 等のクエリはそのまま引き継ぐ (/api/ogp が読む)。
  dest.search = url.search;
  return new Response(null, {
    headers: { 'x-middleware-rewrite': dest.toString() },
  });
}
