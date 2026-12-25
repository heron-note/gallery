// サイト共通OGP (静的メタ + 共通画像 + 個別OGPフォールバック) の回帰テスト。
// 実アカウント・実DBは使わない (メモリストア + ローカルサーバー)。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMMON_OGP } from '../api/_ogp.js';
import { COMMON_OGP_IMAGE_DATA_URL } from '../api/_common-ogp.js';

const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const bootJs = readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8');
const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const PROD = 'https://gallery-ruby-seven.vercel.app';
const COMMON_PATH = '/api/ogp-image?common=1';

// --- index.html の静的OGPメタ ---
{
  assert.ok(indexHtml.includes('<meta property="og:type" content="website">'));
  assert.ok(indexHtml.includes('<meta property="og:title" content="3D展示室">'));
  assert.ok(indexHtml.includes(
    '<meta property="og:description" content="' + COMMON_OGP.description + '">'));
  assert.ok(indexHtml.includes('<meta property="og:url" content="' + PROD + '/">'));
  assert.ok(indexHtml.includes(
    '<meta property="og:image" content="' + PROD + COMMON_PATH + '">'),
    'og:image は本番ドメインの絶対URLで共通画像を指す');
  assert.ok(indexHtml.includes('<meta name="twitter:card" content="summary_large_image">'));
  assert.ok(indexHtml.includes(
    '<meta name="twitter:image" content="' + PROD + COMMON_PATH + '">'));
  console.log('index ogp meta checks ok');
}

// --- 共通OGPの定義と画像実物 ---
function jpegSize(buf) {
  assert.equal(buf[0], 0xff);
  assert.equal(buf[1], 0xd8, 'JPEG SOI');
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker === 0xc0 || marker === 0xc2) {
      return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error('SOF not found');
}
let commonBytes;
{
  assert.equal(COMMON_OGP.title, '3D展示室');
  assert.equal(COMMON_OGP.image, COMMON_PATH);
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/
    .exec(COMMON_OGP_IMAGE_DATA_URL);
  assert.ok(m, '共通画像は JPEG の data URL');
  commonBytes = Buffer.from(m[1], 'base64');
  assert.deepEqual(jpegSize(commonBytes), { width: 1200, height: 630 },
    '共通OGP画像は 1200x630');
  // public/ogp.jpg (差し替え時の原稿) と埋め込み実物が一致する。
  const fileBytes = readFileSync(new URL('../public/ogp.jpg', import.meta.url));
  assert.ok(fileBytes.equals(commonBytes),
    'public/ogp.jpg と api/_common-ogp.js の実物が一致する');
  console.log('common ogp image checks ok');
}

// --- 版数の統一 (entry / boot / app / 依存モジュール) ---
{
  const versions = new Set();
  for (const m of indexHtml.matchAll(/\?v=([0-9a-z-]+)/g)) versions.add(m[1]);
  const bootVersion = /const VERSION = '([^']+)'/.exec(bootJs);
  assert.ok(bootVersion);
  versions.add(bootVersion[1]);
  const appBoot = /const BOOT_VERSION = '([^']+)'/.exec(appJs);
  assert.ok(appBoot);
  versions.add(appBoot[1]);
  for (const m of appJs.matchAll(/\?v=([0-9a-z-]+)/g)) versions.add(m[1]);
  assert.equal(versions.size, 1,
    '版数は全ファイルで1つに揃う: ' + [...versions].join(','));
  const v = [...versions][0];
  assert.ok(v !== '20261224-stage2' && v !== '20261224-session1',
    '旧版数のままではない: ' + v);
  console.log('version alignment checks ok (' + v + ')');
}

// --- HTTP: 共通画像の配信とフォールバック ---
const PORT = 3226;
const BASE = 'http://127.0.0.1:' + PORT;
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), DATABASE_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
try {
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(BASE + '/api/state');
      if (res.ok) break;
    } catch { /* 起動待ち */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  // 共通画像: 実物バイトが返る。
  let res = await fetch(BASE + COMMON_PATH);
  assert.equal(res.status, 200);
  assert.ok((res.headers.get('content-type') || '').startsWith('image/jpeg'));
  assert.ok(Buffer.from(await res.arrayBuffer()).equals(commonBytes),
    '/api/ogp-image?common=1 が共通画像の実物を返す');
  // 個別画像の未登録 404 は従来どおり。
  res = await fetch(BASE + '/api/ogp-image?building=01');
  assert.equal(res.status, 404);
  // クローラー (パラメータなし) は共通OGP (画像つき)。
  res = await fetch(BASE + '/', { headers: { 'User-Agent': 'Twitterbot/1.0' } });
  let text = await res.text();
  assert.equal(res.status, 200);
  assert.ok(text.includes('<meta property="og:image" content="http'),
    'クローラー向けHTMLに og:image がある');
  assert.ok(text.includes(COMMON_PATH + '"'),
    'クローラー向けHTMLの og:image が共通画像を指す');
  assert.ok(text.includes('summary_large_image'));
  // クローラー (家が無い番号) も共通OGPへフォールバック。
  res = await fetch(BASE + '/?building=77',
    { headers: { 'User-Agent': 'Twitterbot/1.0' } });
  text = await res.text();
  assert.ok(text.includes(COMMON_PATH + '"'));
  assert.ok(!text.includes('ogp-image?building=77'));
  console.log('common ogp http checks ok');
  console.log('ALL OK');
} finally {
  server.kill('SIGTERM');
}
