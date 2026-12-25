// 共有モジュール: GET /api/config の実体。公開してよい設定だけ返す
// (クライアントIDは公開値)。Vercel の関数数上限 (Hobby 12個) 対策で
// 単独エンドポイントにはせず api/state.js に同梱し、vercel.json の
// rewrite (/api/config -> /api/state?__ep=config) で振り分ける。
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
