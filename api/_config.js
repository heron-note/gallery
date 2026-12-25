// 共有モジュール: GET /api/config の実体。公開してよい設定だけ返す
// (クライアントIDは公開値)。入口は api/index.js の単一
// ディスパッチャ (rewrite: /api/config -> /api/index?__path=config)。
export default function handler(req, res) {
  const body = {
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    appleClientId: process.env.APPLE_CLIENT_ID || '',
    appleRedirectUri: process.env.APPLE_REDIRECT_URI || '',
    facebookConfigured: !!(process.env.FACEBOOK_APP_ID &&
      process.env.FACEBOOK_APP_SECRET)
  };
  if (typeof res.status === 'function') { res.status(200).json(body); return; }
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
