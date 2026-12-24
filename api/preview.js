// Vercel Function: GET /api/preview?url=<展示リンク>
// リンク先ページの og:image を取得して画像そのものを返す。
// 額縁のテクスチャと拡大表示に使う (ブラウザから直接読めないCORS回避)。
// SSRF対策: 許可ホストのみ、httpsのみ。

const ALLOWED_HOSTS = new Set([
  'note.com', 'www.note.com',
  'youtube.com', 'www.youtube.com', 'youtu.be',
  'x.com', 'twitter.com',
  'instagram.com', 'www.instagram.com',
  'facebook.com', 'www.facebook.com'
]);

function fail(res, status, msg) {
  if (typeof res.status === 'function') { res.status(status).send(msg); return; }
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

export default async function handler(req, res) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const target = q.get('url') || '';
  let u;
  try { u = new URL(target); } catch (e) { return fail(res, 400, 'bad url'); }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) {
    return fail(res, 400, 'host not allowed');
  }
  try {
    const page = await fetch(u.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; gallery-preview/1.0)' },
      redirect: 'follow'
    });
    // ステータスが 200 でなくても、本文に og:image があれば使う。
    // note はアカウントによってサーバー側取得へ 404 を返しながら
    // OGP メタだけ入ったページを返すことがあり、そのままでは
    // 展示のOGP画像が永久に取れない (家01の heron_sub 記事で実測)。
    // 判定は og:image の有無で行い、無い場合だけ従来どおり失敗にする。
    const html = (await page.text()).slice(0, 512 * 1024);
    const m = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)
      || html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i);
    if (!m) return fail(res, 404, 'no og:image');
    const imgUrl = new URL(m[1].replace(/&amp;/g, '&'), u).toString();
    const img = await fetch(imgUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; gallery-preview/1.0)' },
      redirect: 'follow'
    });
    if (!img.ok) return fail(res, 502, 'image fetch failed');
    const type = img.headers.get('content-type') || 'image/jpeg';
    if (!type.startsWith('image/')) return fail(res, 502, 'not an image');
    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) return fail(res, 502, 'image too large');
    if (typeof res.status === 'function' && typeof res.send === 'function') {
      res.setHeader('Content-Type', type);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.status(200).send(buf);
      return;
    }
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' });
    res.end(buf);
  } catch (e) {
    return fail(res, 502, 'preview failed');
  }
}
