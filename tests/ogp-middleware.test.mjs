// クローラー振り分け Middleware (middleware.js) の回帰テスト。
// 背景: vercel.json の rewrites (UA条件) は、静的ファイルが存在
// する "/" と "/index.html" では Vercel 本番で発火せず、家ごとの
// 個別OGPが SNS に拾われなかった (2026-12-24 本番検証、
// PR #30/#31 でも解消せず)。振り分けはルーティングより前に
// 動く Edge Middleware が担う。このテストは Middleware の
// 実挙動 (クローラー→ /api/ogp へ rewrite、ブラウザ→素通り) を
// 関数レベルで固定する。Vercel 実環境での発火確認は develop
// プレビューでの curl 確認を別途行う (STOP_release.md 参照)。
import assert from 'node:assert/strict';
import middleware, { config } from '../middleware.js';
import { isCrawlerUa } from '../crawler-ua.js';
import { isCrawlerUa as isCrawlerUaViaOgp } from '../api/_ogp.js';

const CRAWLERS = [
  'Twitterbot/1.0',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Discordbot/2.0; +https://discordapp.com',
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Line/1.0',
];
const BROWSERS = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  '',
];

// --- matcher: ルートと index.html だけが対象 ---
assert.deepEqual([...config.matcher].sort(), ['/', '/index.html']);
console.log('middleware matcher checks ok');

// --- クローラー判定は crawler-ua.js と api/_ogp.js で一致する ---
for (const ua of [...CRAWLERS, ...BROWSERS]) {
  assert.equal(isCrawlerUa(ua), isCrawlerUaViaOgp(ua),
    'isCrawlerUa の判定が一致する: ' + ua);
}
console.log('crawler ua consistency checks ok');

// --- クローラー: /api/ogp へ rewrite し、クエリを引き継ぐ ---
for (const ua of CRAWLERS) {
  const res = middleware(new Request(
    'https://example.com/?building=01', { headers: { 'user-agent': ua } }));
  assert.ok(res instanceof Response, 'crawler は Response を返す: ' + ua);
  assert.equal(res.headers.get('x-middleware-rewrite'),
    'https://example.com/api/ogp?building=01');
}
// クエリ無しでも /api/ogp へ (共通OGPフォールバックは /api/ogp 側)。
{
  const res = middleware(new Request('https://example.com/', {
    headers: { 'user-agent': 'Twitterbot/1.0' },
  }));
  assert.equal(res.headers.get('x-middleware-rewrite'),
    'https://example.com/api/ogp');
}
console.log('middleware crawler rewrite checks ok');

// --- ブラウザ: 素通り (undefined) でアプリが開く ---
for (const ua of BROWSERS) {
  const res = middleware(new Request(
    'https://example.com/?building=01', { headers: { 'user-agent': ua } }));
  assert.equal(res, undefined, 'browser は素通りする: ' + ua);
}
console.log('middleware browser pass-through checks ok');
console.log('ALL OK');
