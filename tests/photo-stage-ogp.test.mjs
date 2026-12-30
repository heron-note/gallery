// 撮影専用ステージ (?stage=photo) と家ごとの個別OGPの回帰テスト。
// 実アカウント・実DBは使わない (メモリストア + ローカルサーバー)。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createMemoryStore, sanitizeSpace, stripHeavyState,
} from '../api/_store.js';
import {
  buildOgpHtml, isCrawlerUa, validBuildingId, validOgpImage,
} from '../api/_ogp.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const segment = (start, end) => {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'segment missing: ' + start);
  return app.slice(a, b);
};

// --- ステージの入口と隔離 (ソース確認) ---
{
  // ?stage=photo だけがステージ。通常パラメータでは従来動作。
  assert.ok(app.includes("const PHOTO_STAGE = seasonalStageOverride === 'photo';"));
  // 季節ステージ判定は photo を上書き値として扱わない (従来どおり)。
  const seasonal = readFileSync(new URL('../public/seasonal-stage.js', import.meta.url), 'utf8');
  assert.ok(!seasonal.includes("'photo'"));

  // ステージ分岐: 状態取得完了を待ち、本体を取り切り、対象の家へ
  // 入って全枠を即時登録する。プレゼンス接続はしない。
  const stageInit = segment("document.body.classList.add('photo-stage');\n    await stateLoad;", 'const params = new URLSearchParams(location.search);');
  assert.ok(stageInit.includes('await stateLoad;'));
  assert.ok(stageInit.includes("ensureFullSpace('room', roomId, PRIORITY.operation)"));
  assert.ok(stageInit.includes('teleportToBuilding(roomId, true);'));
  assert.ok(stageInit.includes("refreshExhibitPreviewsForSpace('room', roomId);"));
  assert.ok(!stageInit.includes('startMulti();'));

  // 個別OGPは室内 (今見えている内観) が正。ボタン文言・登録後の
  // 案内・撮影処理とも内観で揃い、撮影はカメラを動かさず現在の
  // 画面をそのまま切り取る (外観を撮るための正面移動はしない)。
  assert.ok(app.includes('この内観をOGP画像に登録'));
  assert.ok(!app.includes('この外観をOGP画像に登録'));
  assert.ok(app.includes('共有するとこの内観がカード画像になります'));
  const capture = segment('async function captureAndRegisterOgp() {',
    '(async function init() {');
  assert.ok(capture.includes('renderer.render(scene, camera);'));
  assert.ok(capture.includes('renderer.domElement'));
  assert.ok(!capture.includes('houseShapeOf(roomData)'));
  assert.ok(!capture.includes('camera.lookAt'));
  assert.ok(!capture.includes('camera.position.copy(savedCamPos);'));
  // 階移動も室内へ入る形 (室内の展示撮影が主目的)。
  assert.ok(app.includes('teleportToBuilding(roomId, true, next);'));
  // 通常初期化側は従来どおり startMulti する (ステージだけ止める)。
  const normalInit = segment('renderRoomPanel();\n  setBootProgress(92', '})().catch((err) => {');
  assert.ok(normalInit.includes('startMulti();'));

  // 他家・公園・屋台・NPC・季節飾りを読み込まないガード。
  assert.ok(segment('function queueTownCell(cell, distance) {', 'function queueTownFurniture')
    .includes('if (PHOTO_STAGE) return;'));
  assert.ok(segment('function queueTownFurniture(cell, distance) {', 'function evictTownFurniture')
    .includes('if (PHOTO_STAGE) return;'));
  // 季節飾りの区画キューはステージごとのモジュールへ分離された。
  const christmasStageSrc = readFileSync(
    new URL('../public/stage-christmas.js', import.meta.url), 'utf8');
  const newyearStageSrc = readFileSync(
    new URL('../public/stage-newyear.js', import.meta.url), 'utf8');
  assert.ok(christmasStageSrc.includes('function queueChristmasCellDecor(cell, distance) {'));
  assert.ok(christmasStageSrc.includes('if (ctx.photoStage) return;'));
  assert.ok(newyearStageSrc.includes('function queueNewYearCellDecor(cell, distance) {'));
  assert.ok(newyearStageSrc.includes('if (ctx.photoStage) return;'));
  assert.ok(app.includes('if (!PHOTO_STAGE) buildTownStallMeshes(g, focusPos);'));
  assert.ok(app.includes('if (PHOTO_STAGE && plot.id !== stageRoomId()) continue;'));
  assert.ok(app.includes('for (const qx of PHOTO_STAGE ? [] : [-1, 1]) {'));
  assert.ok(segment('function placeNpcs() {', 'function updateNpcs')
    .includes('if (PHOTO_STAGE) return;'));

  // 展示はステージ対象の家だけ距離無関係で即時対象になり、
  // キュー順でも絶対優先になる。
  assert.ok(segment('function exhibitPreviewRelevant(frameState) {', 'function queueExhibitPreview')
    .includes('if (PHOTO_STAGE && ref.kind === \'room\''));
  const score = segment('function contextScoreFor(taskLike) {', 'function queueOrderSnapshot');
  const stageScore = score.slice(score.indexOf('if (PHOTO_STAGE) {'),
    score.indexOf('// キャラメイク中は'));
  assert.ok(stageScore.includes("if (kind === 'space-full') return -1000;"));
  assert.ok(stageScore.includes("if (kind === 'exhibit-image' && !meta.window) return -990;"));
  assert.ok(stageScore.includes('return 400 + near;'));

  // 保存はステージでは一切通らない (OGP登録の専用APIだけが例外)。
  assert.ok(segment('async function saveSharedSpace(kind, id, draft) {', 'let toastTimer')
    .includes('if (PHOTO_STAGE)'));
  assert.ok(segment('async function putDbProfile(profile, requestToken) {', 'async function savePersonalSettings')
    .includes('if (PHOTO_STAGE) return false;'));
  assert.ok(app.includes("fetch('/api/ogp', {"));

  // 街のUIにステージへの導線が無い (index.html に stage=photo を
  // 含むリンク・ボタンを置かない)。
  assert.ok(!indexHtml.includes('stage=photo'));
  assert.ok(!app.includes("'?stage=photo'") && !app.includes('"?stage=photo"'));
  console.log('stage source checks ok');
}

// --- OGP ヘルパー ---
{
  assert.equal(isCrawlerUa('Twitterbot/1.0'), true);
  assert.equal(isCrawlerUa('facebookexternalhit/1.1'), true);
  assert.equal(isCrawlerUa('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'), false);
  assert.equal(isCrawlerUa('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'), false);
  assert.equal(isCrawlerUa(''), false);

  assert.equal(validBuildingId('01'), true);
  assert.equal(validBuildingId('1'), false);
  assert.equal(validBuildingId('ab'), false);
  const png = 'data:image/png;base64,' + Buffer.from('x').toString('base64');
  assert.equal(validOgpImage(png), true);
  assert.equal(validOgpImage('https://example.com/x.png'), false);
  assert.equal(validOgpImage('data:image/svg+xml;base64,AAAA'), false);
  assert.equal(validOgpImage(''), false);

  const withImg = buildOgpHtml({
    title: 'へろんの家 | 3D展示室', description: '説明',
    pageUrl: 'https://example.com/?building=01',
    imageUrl: 'https://example.com/api/ogp-image?building=01',
  });
  assert.ok(withImg.includes('<meta property="og:title" content="へろんの家 | 3D展示室">'));
  assert.ok(withImg.includes('<meta property="og:image" content="https://example.com/api/ogp-image?building=01">'));
  assert.ok(withImg.includes('summary_large_image'));
  const noImg = buildOgpHtml({
    title: '3D展示室', description: '説明',
    pageUrl: 'https://example.com/?building=02', imageUrl: '',
  });
  assert.ok(!noImg.includes('og:image'));
  assert.ok(noImg.includes('content="summary"'));
  // 特殊文字は属性として壊れない。
  const evil = buildOgpHtml({
    title: 'a"<b>', description: 'x', pageUrl: 'https://e.com/', imageUrl: '',
  });
  assert.ok(evil.includes('a&quot;&lt;b&gt;'));
  console.log('ogp helper checks ok');
}

// --- クローラー振り分けは Middleware が担う ---
// vercel.json の rewrites は静的ファイルが存在するパスでは
// Vercel 本番で発火しない (2026-12-24 本番検証)。振り分けは
// ルーティングより前に動く middleware.js が担い、vercel.json
// 側に UA 条件 rewrite を残さない (二重管理の防止)。
// ただし 2026-12-25 の関数数対策で、実ファイルの無い /api/* の
// 統合 rewrite (宛先は実在する関数) だけは vercel.json に置く。
// クローラー振り分け ("/" "/index.html") を rewrite に戻さない。
{
  const rewriteSources = (vercel.rewrites || []).map((r) => r.source);
  assert.ok(!rewriteSources.includes('/') &&
    !rewriteSources.includes('/index.html'),
    'クローラー振り分けを vercel.json の rewrites に戻さない');
  const mw = readFileSync(new URL('../middleware.js', import.meta.url), 'utf8');
  assert.ok(mw.includes("from './crawler-ua.js'"));
  assert.ok(mw.includes('x-middleware-rewrite'));
  assert.ok(mw.includes('/api/ogp'));
  assert.ok(mw.includes("'/'") && mw.includes("'/index.html'"),
    'matcher は / と /index.html を対象にする');
  console.log('middleware routing checks ok');
}

// --- ストア: OGP画像の保持と差し替え ---
{
  const store = createMemoryStore();
  const img = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg').toString('base64');
  // 登録は現行パイプライン版のハッシュ付き (撮影ステージ・自動
  // 撮影とも ogpLayoutHash を一緒に送る)。ハッシュ無し・旧版の
  // 登録は未登録扱いになる (ogp-auto.test.mjs で固定)。
  const updated = await store.setRoomOgpImage('01', img, 'v2-0123456789abcdef');
  assert.equal(updated.rooms['01'].ogpImage, img);
  // 家が無い場合は null (作らない)。
  assert.equal(await store.setRoomOgpImage('99', img), null);
  // 通常の家編集 (sanitize + putSpace) で OGP画像が消えない。
  const { state } = await store.getState();
  const edited = sanitizeSpace({ ...state.rooms['01'] });
  assert.equal(edited.ogpImage, img, 'sanitizeSpace は登録済み画像を引き継ぐ');
  const noField = sanitizeSpace({ name: 'x' });
  assert.equal(noField.ogpImage, '');
  const saved = await store.putSpace('room', '01',
    sanitizeSpace({ ...state.rooms['01'], ogpImage: undefined, name: 'へろんの家' }));
  assert.equal(saved.rooms['01'].ogpImage, img,
    'ogpImage 未送信の保存でも登録済み画像を保持する');
  // ブートストラップでは本体を外し、有無だけ残す。
  const boot = stripHeavyState((await store.getState()).state);
  assert.equal(boot.rooms['01'].ogpImage, '');
  assert.equal(boot.rooms['01'].hasOgpImage, true);
  console.log('store ogp checks ok');
}

// --- HTTP: クローラー振り分け・登録・画像配信 ---
const PORT = 3224;
const BASE = 'http://127.0.0.1:' + PORT;
const SUPER = 'local-super-token-for-test';
const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: {
    ...process.env, PORT: String(PORT), DATABASE_URL: '',
    GALLERY_LOCAL_SUPERUSER_TOKEN: SUPER,
  },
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
  const get = async (path, ua) => {
    const res = await fetch(BASE + path, { headers: ua ? { 'User-Agent': ua } : {} });
    return { status: res.status, type: res.headers.get('content-type') || '', text: await res.text() };
  };
  // 通常ブラウザ: 従来どおりアプリが開く。
  let r = await get('/?building=01',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('id="scene"'), '通常ブラウザにはアプリを返す');
  assert.ok(r.text.includes('/api/ogp-image?common=1'),
    '通常ブラウザにも共通OGPの静的メタが入る');
  // クローラー: 家名の og:title、画像は共通OGPへフォールバック。
  r = await get('/?building=01', 'Twitterbot/1.0');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('og:title'));
  assert.ok(r.text.includes('へろんの部屋'), '家名が og:title に入る');
  assert.ok(r.text.includes('/api/ogp-image?common=1'),
    '未登録の家は共通OGP画像へフォールバック');
  // 未登録の間は画像配信も 404。
  r = await get('/api/ogp-image?building=01');
  assert.equal(r.status, 404);

  // 登録: 未ログインは 401、形式不正は 400。
  const img = 'data:image/jpeg;base64,' +
    Buffer.from('fake-jpeg-bytes').toString('base64');
  let res = await fetch(BASE + '/api/ogp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ building: '01', image: img }),
  });
  assert.equal(res.status, 401);
  res = await fetch(BASE + '/api/ogp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SUPER },
    body: JSON.stringify({ building: '01', image: 'https://example.com/x.png' }),
  });
  assert.equal(res.status, 400);
  res = await fetch(BASE + '/api/ogp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SUPER },
    body: JSON.stringify({ building: '01', image: img, hash: 'v2-0123456789abcdef' }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);

  // 登録後: クローラーには og:image が付き、画像実物が返る。
  r = await get('/?building=01', 'Twitterbot/1.0');
  assert.ok(r.text.includes('/api/ogp-image?building=01'));
  assert.ok(r.text.includes('summary_large_image'));
  res = await fetch(BASE + '/api/ogp-image?building=01');
  assert.equal(res.status, 200);
  assert.ok((res.headers.get('content-type') || '').startsWith('image/'));
  assert.equal(Buffer.from(await res.arrayBuffer()).toString(), 'fake-jpeg-bytes');
  // 家が無い番号は共通OGPへフォールバック。
  r = await get('/?building=77', 'Twitterbot/1.0');
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('/api/ogp-image?common=1'));
  console.log('ogp http checks ok');
  console.log('ALL OK');
} finally {
  server.kill('SIGTERM');
}
