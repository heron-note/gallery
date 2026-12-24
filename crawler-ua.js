// SNS・リンクプレビューのクローラー判定 (依存なしの共有モジュール)。
// 利用側: middleware.js (Vercel Edge Middleware: 静的ファイル配信より
// 前にクローラーを /api/ogp へ振り分ける) と api/ogp.js (再export)、
// server.mjs (ローカル確認用、api/ogp.js 経由)。
// ブラウザのUAにはこれらの語は含まれないため、通常アクセスは
// 振り分けない。
export const CRAWLER_UA_PATTERN = new RegExp([
  'twitterbot', 'facebookexternalhit', 'facebookcatalog', 'slackbot',
  'discordbot', 'telegrambot', 'whatsapp', 'linkedinbot', 'pinterest',
  'googlebot', 'bingbot', 'duckduckbot', 'applebot', 'embedly',
  'iframely', 'skypeuripreview', 'vkshare', 'redditbot', 'line/',
  'yahoo', 'mastodon', 'bluesky', 'misskey',
].join('|'), 'i');
export function isCrawlerUa(ua) {
  return CRAWLER_UA_PATTERN.test(String(ua || ''));
}
