// 共有モジュール: GET /api/preview?url=<展示リンク> の実体 (入口は api/index.js)。
// リンク先ページの og:image を取得して画像そのものを返す。
// 額縁のテクスチャと拡大表示に使う (ブラウザから直接読めないCORS回避)。
// SSRF対策: 許可ホストのみ、httpsのみ。
//
// キャッシュは stale-while-revalidate 方式 (2026-12-24、へろん確定仕様):
// - キャッシュがあれば、まずそれを即座に返す。表示側を待たせない。
// - 鮮度 (PREVIEW_FRESH_MS) を過ぎていたら、裏でリンク先を取り直し、
//   新しい画像が取れたらキャッシュを差し替える (次回から新しい方)。
// - キャッシュが無い時だけ、従来どおり同期で取りに行く。
// 実物はサーバー側 (Neon の preview_cache / ローカルはメモリ) に貯める。
// CDN にも s-maxage + stale-while-revalidate を付け、二重に効かせる。
import { createHash } from 'node:crypto';
import { getStore } from './_store.js';

const ALLOWED_HOSTS = new Set([
  'note.com', 'www.note.com',
  'youtube.com', 'www.youtube.com', 'youtu.be',
  'x.com', 'twitter.com',
  'instagram.com', 'www.instagram.com',
  'facebook.com', 'www.facebook.com'
]);

// この時間内はキャッシュをそのまま使い、裏の取り直しもしない。
export const PREVIEW_FRESH_MS = 60 * 60 * 1000; // 1時間
// これより大きい画像は配信するがキャッシュには貯めない (容量配慮)。
// 実測の展示画像は 0.28〜0.55MB なので通常は全て入る。
const PREVIEW_CACHE_MAX_BYTES = 2 * 1024 * 1024;
const CACHE_CONTROL_VALUE =
  'public, max-age=300, s-maxage=86400, stale-while-revalidate=604800';

function fail(res, status, msg) {
  if (typeof res.status === 'function') { res.status(status).send(msg); return; }
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(msg);
}

function sendImage(res, type, buf, cacheState) {
  const headers = {
    'Content-Type': type,
    'Cache-Control': CACHE_CONTROL_VALUE,
    'X-Gallery-Preview-Cache': cacheState,
  };
  if (typeof res.status === 'function' && typeof res.send === 'function') {
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    res.status(200).send(buf);
    return;
  }
  res.writeHead(200, headers);
  res.end(buf);
}

function previewError(status, msg) {
  const e = new Error(msg);
  e.previewStatus = status;
  e.previewMessage = msg;
  return e;
}

// リンク先ページから og:image の画像実物を取りに行く (従来処理)。
// 失敗は previewError (404/502) か、素の例外 (呼び出し側で 502 にする)。
async function fetchOriginImage(u) {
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
  if (!m) throw previewError(404, 'no og:image');
  const imgUrl = new URL(m[1].replace(/&amp;/g, '&'), u).toString();
  const img = await fetch(imgUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; gallery-preview/1.0)' },
    redirect: 'follow'
  });
  if (!img.ok) throw previewError(502, 'image fetch failed');
  const type = img.headers.get('content-type') || 'image/jpeg';
  if (!type.startsWith('image/')) throw previewError(502, 'not an image');
  const buf = Buffer.from(await img.arrayBuffer());
  if (buf.length > 8 * 1024 * 1024) throw previewError(502, 'image too large');
  return { type, buf };
}

/* ---- 裏での取り直し (stale-while-revalidate の revalidate 側) ---- */
const revalidating = new Map(); // urlHash -> Promise

let waitUntilPromise = null;
async function scheduleBackground(task) {
  // Vercel 上では waitUntil で応答後も処理を生かす。取れない環境
  // (ローカルサーバー等) では、そのまま流す (プロセスが生き続ける)。
  if (!waitUntilPromise) {
    waitUntilPromise = import('@vercel/functions')
      .then((m) => (typeof m.waitUntil === 'function' ? m.waitUntil : null))
      .catch(() => null);
  }
  const waitUntil = await waitUntilPromise;
  if (waitUntil) { waitUntil(task); return; }
  task.catch(() => {});
}

function revalidateInBackground(store, urlHash, u) {
  if (revalidating.has(urlHash)) return; // 同時取り直しは1本にまとめる
  const task = (async () => {
    try {
      const { type, buf } = await fetchOriginImage(u);
      if (buf.length <= PREVIEW_CACHE_MAX_BYTES) {
        await store.putPreviewCache({
          urlHash, url: u.toString(), contentType: type,
          dataBase64: buf.toString('base64'), fetchedAt: Date.now(),
        });
      }
    } catch (e) {
      // 取り直し失敗時は古いキャッシュを残す (表示は止めない)。
    } finally {
      revalidating.delete(urlHash);
    }
  })();
  revalidating.set(urlHash, task);
  scheduleBackground(task);
}

// テスト用: 進行中の裏取り直しが全部終わるまで待つ。
export async function flushPreviewRevalidations() {
  await Promise.allSettled([...revalidating.values()]);
}

export default async function handler(req, res) {
  const q = new URL(req.url, 'http://localhost').searchParams;
  const target = q.get('url') || '';
  let u;
  try { u = new URL(target); } catch (e) { return fail(res, 400, 'bad url'); }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) {
    return fail(res, 400, 'host not allowed');
  }
  const urlHash = createHash('sha256').update(u.toString()).digest('hex');

  // キャッシュが使えるストアか (無い/落ちている場合は従来動作に落とす)。
  let store = null;
  try { store = await getStore(); } catch (e) { store = null; }
  const cacheable = !!(store && store.kind !== 'none' &&
    typeof store.getPreviewCache === 'function' &&
    typeof store.putPreviewCache === 'function');

  let cached = null;
  if (cacheable) {
    try { cached = await store.getPreviewCache(urlHash); } catch (e) { cached = null; }
  }
  if (cached && cached.dataBase64) {
    // まずキャッシュを即座に返す。鮮度を過ぎていたら裏で取り直す。
    const buf = Buffer.from(cached.dataBase64, 'base64');
    const stale = Date.now() - (Number(cached.fetchedAt) || 0) > PREVIEW_FRESH_MS;
    if (stale) revalidateInBackground(store, urlHash, u);
    return sendImage(res, cached.contentType || 'image/jpeg', buf, stale ? 'stale' : 'hit');
  }

  // キャッシュが無い時だけ同期で取りに行く (従来動作)。
  try {
    const { type, buf } = await fetchOriginImage(u);
    if (cacheable && buf.length <= PREVIEW_CACHE_MAX_BYTES) {
      try {
        await store.putPreviewCache({
          urlHash, url: u.toString(), contentType: type,
          dataBase64: buf.toString('base64'), fetchedAt: Date.now(),
        });
      } catch (e) { /* キャッシュ保存の失敗で表示は止めない */ }
    }
    return sendImage(res, type, buf, 'miss');
  } catch (e) {
    if (e && e.previewStatus) return fail(res, e.previewStatus, e.previewMessage);
    return fail(res, 502, 'preview failed');
  }
}
