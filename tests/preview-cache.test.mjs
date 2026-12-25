// 展示プレビュー画像のサーバー側キャッシュ (stale-while-revalidate):
// キャッシュがあれば即座に返し、鮮度 (1時間) を過ぎていたら裏で
// 取り直して差し替える。表示側を待たせないことが仕様の芯。
// キャッシュが無い時だけ従来どおり同期取得し、失敗時の応答
// (404 no og:image / 502 / 非200+OGPメタの利用) は従来を維持する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

delete process.env.DATABASE_URL;
delete process.env.VERCEL;
const {
  default: handler, PREVIEW_FRESH_MS, flushPreviewRevalidations,
} = await import('../api/_preview.js');
const { getStore, createMemoryStore } = await import('../api/_store.js');

const PAGE_URL = 'https://note.com/testuser/n/n123';
const hashOf = (u) => createHash('sha256').update(u).digest('hex');

/* ---- リンク先 (origin) のスタブ ---- */
const origin = {
  pageHtml: '<html><head><meta property="og:image" ' +
    'content="https://cdn.example.com/img.jpg"></head></html>',
  pageStatus: 200,
  failPage: false,
  imageBytes: new TextEncoder().encode('IMG-V1'),
  pageCalls: 0,
  imageCalls: 0,
};
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const s = String(url);
  if (s.startsWith('https://cdn.example.com/')) {
    origin.imageCalls += 1;
    return {
      ok: true, status: 200,
      headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
      arrayBuffer: async () => origin.imageBytes.slice().buffer,
    };
  }
  origin.pageCalls += 1;
  if (origin.failPage) throw new Error('network down');
  return {
    ok: origin.pageStatus < 400, status: origin.pageStatus,
    text: async () => origin.pageHtml,
  };
};

function mockRes() {
  return {
    statusCode: null, headers: {}, body: null,
    writeHead(status, headers) {
      this.statusCode = status;
      Object.assign(this.headers, headers || {});
    },
    end(body) { this.body = body; },
  };
}
async function callPreview(target) {
  const res = mockRes();
  await handler(
    { url: '/api/preview?url=' + encodeURIComponent(target), method: 'GET' }, res);
  return res;
}
const bodyText = (res) => Buffer.from(res.body).toString();

try {
  // 1回目: キャッシュなし → 同期取得してキャッシュに貯める (miss)
  {
    const res = await callPreview(PAGE_URL);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['X-Gallery-Preview-Cache'], 'miss');
    assert.equal(bodyText(res), 'IMG-V1');
    assert.equal(origin.pageCalls, 1);
    assert.equal(origin.imageCalls, 1);
    assert.ok(res.headers['Cache-Control'].includes('s-maxage=86400'),
      'CDN向け s-maxage が付く');
    assert.ok(res.headers['Cache-Control'].includes('stale-while-revalidate'),
      'CDN向け stale-while-revalidate が付く');
  }

  // 2回目: キャッシュから即座に返す (hit)。リンク先へは行かない
  {
    const res = await callPreview(PAGE_URL);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['X-Gallery-Preview-Cache'], 'hit');
    assert.equal(bodyText(res), 'IMG-V1');
    assert.equal(origin.pageCalls, 1, 'キャッシュ表示ではリンク先を取り直さない');
    assert.equal(origin.imageCalls, 1);
  }

  // 鮮度切れ: 古いキャッシュを即座に返し (stale)、裏で取り直して差し替える
  const store = await getStore();
  const urlHash = hashOf(PAGE_URL);
  {
    const entry = await store.getPreviewCache(urlHash);
    assert.ok(entry, 'キャッシュが貯まっている');
    await store.putPreviewCache({
      urlHash, url: entry.url, contentType: entry.contentType,
      dataBase64: entry.dataBase64,
      fetchedAt: Date.now() - PREVIEW_FRESH_MS - 5000,
    });
    origin.imageBytes = new TextEncoder().encode('IMG-V2');
    const res = await callPreview(PAGE_URL);
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['X-Gallery-Preview-Cache'], 'stale');
    assert.equal(bodyText(res), 'IMG-V1', '表示は古いキャッシュのまま即座に返す');
    await flushPreviewRevalidations();
    const updated = await store.getPreviewCache(urlHash);
    assert.equal(Buffer.from(updated.dataBase64, 'base64').toString(), 'IMG-V2',
      '裏の取り直しでキャッシュが差し替わる');
    const res2 = await callPreview(PAGE_URL);
    assert.equal(res2.headers['X-Gallery-Preview-Cache'], 'hit');
    assert.equal(bodyText(res2), 'IMG-V2', '次回から新しい画像が出る');
  }

  // 裏の取り直しが失敗しても、古いキャッシュは残る
  {
    const entry = await store.getPreviewCache(urlHash);
    await store.putPreviewCache({
      urlHash, url: entry.url, contentType: entry.contentType,
      dataBase64: entry.dataBase64,
      fetchedAt: Date.now() - PREVIEW_FRESH_MS - 5000,
    });
    origin.failPage = true;
    const res = await callPreview(PAGE_URL);
    assert.equal(res.headers['X-Gallery-Preview-Cache'], 'stale');
    assert.equal(bodyText(res), 'IMG-V2');
    await flushPreviewRevalidations();
    origin.failPage = false;
    const kept = await store.getPreviewCache(urlHash);
    assert.equal(Buffer.from(kept.dataBase64, 'base64').toString(), 'IMG-V2',
      '取り直し失敗時はキャッシュを消さない');
  }

  // og:image が無いページは従来どおり 404
  {
    origin.pageHtml = '<html><head><title>none</title></head></html>';
    const res = await callPreview('https://note.com/testuser/n/n404');
    assert.equal(res.statusCode, 404);
    assert.equal(res.body, 'no og:image');
  }

  // 非200でも og:image があれば使う (20261224-stage3 の修正を維持)
  {
    origin.pageHtml = '<html><head><meta property="og:image" ' +
      'content="https://cdn.example.com/img.jpg"></head></html>';
    origin.pageStatus = 404;
    const res = await callPreview('https://note.com/other/n/n999');
    assert.equal(res.statusCode, 200);
    assert.equal(bodyText(res), 'IMG-V2');
    origin.pageStatus = 200;
  }

  // 許可ホスト以外は従来どおり 400
  {
    const res = await callPreview('https://example.com/x');
    assert.equal(res.statusCode, 400);
  }
} finally {
  globalThis.fetch = realFetch;
}

// ストア単体: 保存・読み出しと掃除 (30日超の削除 / 最新300件まで)
{
  const s = createMemoryStore();
  await s.putPreviewCache({
    urlHash: 'h1', url: 'https://note.com/a', contentType: 'image/png',
    dataBase64: Buffer.from('X').toString('base64'), fetchedAt: Date.now(),
  });
  const got = await s.getPreviewCache('h1');
  assert.equal(got.contentType, 'image/png');
  assert.equal(Buffer.from(got.dataBase64, 'base64').toString(), 'X');
  await s.putPreviewCache({
    urlHash: 'old', url: 'https://note.com/old', contentType: 'image/png',
    dataBase64: Buffer.from('Y').toString('base64'),
    fetchedAt: Date.now() - 31 * 24 * 3600 * 1000,
  });
  await s.putPreviewCache({
    urlHash: 'h2', url: 'https://note.com/b', contentType: 'image/png',
    dataBase64: Buffer.from('Z').toString('base64'), fetchedAt: Date.now(),
  });
  assert.equal(await s.getPreviewCache('old'), null, '30日より古いものは掃除される');
  for (let i = 0; i < 305; i += 1) {
    await s.putPreviewCache({
      urlHash: 'bulk' + i, url: 'https://note.com/' + i, contentType: 'image/png',
      dataBase64: Buffer.from('B').toString('base64'), fetchedAt: Date.now() + i,
    });
  }
  assert.ok(s.previewCache.size <= 300, 'キャッシュは最大300件に収まる');
}

// ソース確認: Neon 側にも同じ受け口とテーブルがある
{
  const src = readFileSync(new URL('../api/_store.js', import.meta.url), 'utf8');
  const neon = src.slice(src.indexOf('class NeonStore'), src.indexOf('class MemoryStore'));
  assert.ok(neon.includes('CREATE TABLE IF NOT EXISTS preview_cache'),
    'Neon に preview_cache テーブルがある');
  assert.ok(neon.includes('async getPreviewCache(urlHash)'), 'Neon getPreviewCache');
  assert.ok(neon.includes('async putPreviewCache(entry)'), 'Neon putPreviewCache');
  const previewSrc = readFileSync(new URL('../api/_preview.js', import.meta.url), 'utf8');
  assert.ok(previewSrc.includes('stale-while-revalidate'), 'preview は SWR 方式');
  assert.ok(previewSrc.includes('revalidateInBackground'), '裏取り直しの実装がある');
}

console.log('preview-cache tests passed');
