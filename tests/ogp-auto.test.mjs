// 個別OGPの自動撮影・登録 (通常アプリ側) の回帰テスト。
// 実アカウント・実DBは使わない (メモリストア + ローカルサーバー)。
// ブラウザ実機での自動撮影そのものの確認は別途行う。ここでは
// クライアントの配線 (ソース確認) と、撮影時ハッシュの保存・
// 保持・受け渡し (ストア + HTTP) を固定する。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createMemoryStore, sanitizeSpace, stripHeavyState, isCurrentOgpHash,
} from '../api/_store.js';
import { validOgpHash } from '../api/_ogp.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const ogpApi = readFileSync(new URL('../api/_ogp.js', import.meta.url), 'utf8');
const ogpImageApi = readFileSync(
  new URL('../api/_ogp-image.js', import.meta.url), 'utf8');
const segment = (start, end) => {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'segment missing: ' + start);
  return app.slice(a, b);
};

// --- クライアント配線 (ソース確認) ---
{
  // 自動撮影の部品が揃っている。
  for (const needle of [
    'function ogpLayoutHash(room)',
    'function ogpExhibitsSettled(roomId)',
    'function renderOgpInteriorImage(roomId)',
    'async function ogpAutoRegister(roomId, hash, provisional)',
    'function ogpAutoTick()',
    'function ogpAutoNoteSaved(roomId)',
    'function startOgpAuto()',
    'ogpAuto: () => ogpAutoSnapshot(),',
  ]) {
    assert.ok(app.includes(needle), 'missing: ' + needle);
  }

  const tick = segment('function ogpAutoTick() {', 'function ogpAutoNoteSaved(roomId)');
  // 撮影ステージ・追従・ログイン切替中・モーダル・家具配置中は動かない。
  // 止まった条件は lastGate に残して追えるようにする。
  assert.ok(tick.includes('if (PHOTO_STAGE || ogpAuto.inFlight || !townGroup) {'));
  assert.ok(tick.includes("gate('not-ready')"));
  assert.ok(tick.includes('if (followMode.active || loginLoadPaused())'));
  assert.ok(tick.includes("gate('paused')"));
  assert.ok(tick.includes('if (modalIsOpen() || furniturePlacement)'));
  assert.ok(tick.includes("gate('modal')"));
  // 自分の家の中だけ。他人の家 (管理者でも) では自動登録しない。
  assert.ok(tick.includes("if (myHouseRoomId() !== roomId || !canEditSpace('room', roomId)) {"));
  assert.ok(tick.includes("gate('not-own-house')"));
  // 家に入り直したら再試行の上限を数え直す (セッション通算で諦めない)。
  assert.ok(tick.includes('ogpAuto.entries++;'));
  assert.ok(tick.includes('ogpAuto.attempts = 0;'));
  assert.ok(tick.includes("gate('attempts-exhausted')"));
  // 本体未取得の間はハッシュ判定をせず、取得を促して待つ。
  assert.ok(tick.includes('if (spaceHasHeavyClient(room)) {'));
  assert.ok(tick.includes("gate('heavy-loading')"));
  assert.ok(tick.includes("ensureFullSpace('room', roomId, PRIORITY.context)"));
  // 未登録・ハッシュ無し・ハッシュ不一致が撮り直し条件。
  // 仮撮影のままの配置は、落ち着いたら本撮影で差し替える。
  assert.ok(tick.includes('const stale = !registered || !room.ogpHash || room.ogpHash !== hash ||'));
  assert.ok(tick.includes('provisionalPending && settled'));
  assert.ok(tick.includes('ogpAuto.forceRoom !== roomId'));
  assert.ok(tick.includes("gate('up-to-date')"));
  // 展示の落ち着き待ちと上限・再試行間隔。
  assert.ok(tick.includes('ogpExhibitsSettled(roomId)'));
  assert.ok(tick.includes('OGP_AUTO_SETTLE_LIMIT_MS'));
  assert.ok(tick.includes('OGP_AUTO_MAX_ATTEMPTS'));
  // 未登録の家は仮撮影で先に登録する (短い入室でも届くように)。
  assert.ok(tick.includes('OGP_AUTO_PROVISIONAL_WAIT_MS'));
  assert.ok(tick.includes('interiorReady'));
  assert.ok(tick.includes("gate('waiting-settle')"));
  assert.ok(tick.includes('ogpAutoRegister(roomId, hash, provisional)'));
  // 同期読み出ししかできない環境では、操作中は撮影を始めない。
  assert.ok(tick.includes('if (!ogpAsyncReadbackAvailable() && ogpPlayerBusy()) {'));
  assert.ok(tick.includes("gate('waiting-idle')"));
  // バックグラウンドから戻った時点で1回すぐ確認する。
  const startAuto = segment('function startOgpAuto() {',
    '/* ---------------- 初期化 ---------------- */');
  assert.ok(startAuto.includes('visibilitychange'));
  assert.ok(startAuto.includes('ogpAutoTick();'));

  // 撮影はオフスクリーンの固定視点。本人のカメラには触らない。
  const render = segment('function ogpCaptureRender(roomId, samples) {',
    'async function ogpAutoRegister(roomId, hash, provisional)');
  assert.ok(render.includes('new THREE.WebGLRenderTarget(OGP_AUTO_W, OGP_AUTO_H)'));
  assert.ok(render.includes('new THREE.PerspectiveCamera('));
  assert.ok(render.includes('renderer.readRenderTargetPixels('));
  assert.ok(render.includes('HOUSE_FRONT_Z + 3.4'), '入口側の固定視点');
  assert.ok(!render.includes('renderer.domElement'),
    '表示中キャンバスからは撮らない');
  assert.ok(!render.includes('camera.position') &&
    !render.includes('camera.lookAt'),
    '本人のカメラ (camera) は動かさない');
  // 人物は撮影の間だけ隠す。
  assert.ok(render.includes('hideAvatar(player.avatar);'));
  assert.ok(render.includes('for (const user of remoteUsers.values()) hideAvatar(user.avatar);'));
  // 読み出しは WebGL2 の非同期方式 (PIXEL_PACK_BUFFER + fenceSync)
  // で、完了確認は毎フレームのポーリング。撮影中も操作を止めない。
  assert.ok(render.includes('function ogpAsyncReadbackAvailable()'));
  assert.ok(render.includes('gl.PIXEL_PACK_BUFFER'));
  assert.ok(render.includes('gl.fenceSync('));
  assert.ok(render.includes('gl.clientWaitSync('));
  assert.ok(render.includes('gl.getBufferSubData('));
  assert.ok(render.includes('function pollOgpCapture()'));
  assert.ok(app.includes('  pollOgpCapture();\n'),
    'animate から毎フレーム完了確認する');
  // JPEG化は toBlob の非同期経路を優先する。
  assert.ok(render.includes('canvas.toBlob('));
  // 配置ハッシュは現行パイプライン版 (v2-) で計算する。
  assert.ok(app.includes("return 'v2-' + ogpHash53("));
  // サーバー側: 旧版の登録は未登録扱い (配信・有無フラグ・og:image)。
  assert.ok(ogpApi.includes('isCurrentOgpHash(room.ogpHash)'));
  assert.ok(ogpImageApi.includes('isCurrentOgpHash(room.ogpHash)'));

  // 登録はハッシュ付きで専用APIへ。仮撮影かどうかを覚え、
  // 試行・成功の時刻をスナップショットで追えるようにする。
  const register = segment('async function ogpAutoRegister(roomId, hash, provisional) {',
    'function ogpAutoTick()');
  assert.ok(register.includes('const image = await renderOgpInteriorImage(roomId);'));
  assert.ok(register.includes("fetch('/api/ogp', {"));
  assert.ok(register.includes('body: JSON.stringify({ building: roomId, image, hash })'));
  assert.ok(register.includes('room.hasOgpImage = true;'));
  assert.ok(register.includes('room.ogpHash = hash;'));
  assert.ok(register.includes('ogpAuto.provisionalHash = provisional ? hash : \'\';'));
  assert.ok(register.includes('ogpAuto.lastAttemptAt = performance.now();'));
  assert.ok(register.includes('ogpAuto.lastSuccessAt = performance.now();'));

  // 保存フック: 自分の家の保存成功で撮り直しを予約する。
  assert.ok(app.includes("if (kind === 'room') ogpAutoNoteSaved(id);"));
  // 共有状態の更新 (MCP等の外部変更の反映) でも確認を回す。
  const refresh = segment('async function refreshSharedState(rev) {',
    'function pollMultiSoon()');
  assert.ok(refresh.includes('ogpAutoTick();'));
  // 初期化で定期確認を始める (通常経路のみ)。
  const normalInit = segment('renderRoomPanel();\n  setBootProgress(92', '})().catch((err) => {');
  assert.ok(normalInit.includes('startOgpAuto();'));
  // 手作業のステージ撮影も配置ハッシュを付けて登録する。
  const capture = segment('async function captureAndRegisterOgp() {',
    '(async function init() {');
  assert.ok(capture.includes('hash: ogpLayoutHash(state.rooms[roomId])'));
  console.log('auto ogp source checks ok');
}

// --- ハッシュ形式 ---
{
  assert.equal(validOgpHash('v1-0123456789abcdef'), true);
  assert.equal(validOgpHash('abc'), true);
  assert.equal(validOgpHash(''), false);
  assert.equal(validOgpHash('bad hash!'), false);
  assert.equal(validOgpHash('a'.repeat(65)), false);
  assert.equal(validOgpHash(null), false);
  // 現行パイプライン版は v2- のみ。旧版 (v1-) は形式としては
  // 通っても「現行の登録」とはみなさない。
  assert.equal(isCurrentOgpHash('v2-0123456789abcdef'), true);
  assert.equal(isCurrentOgpHash('v1-0123456789abcdef'), false);
  assert.equal(isCurrentOgpHash(''), false);
  assert.equal(isCurrentOgpHash(null), false);
  console.log('ogp hash checks ok');
}

// --- ストア: ハッシュの保存・保持 ---
{
  const store = createMemoryStore();
  const img = 'data:image/jpeg;base64,' + Buffer.from('fake-jpeg').toString('base64');
  const hash = 'v2-0123456789abcdef';
  // ハッシュ付き登録: 画像とハッシュが対で残る。
  let updated = await store.setRoomOgpImage('01', img, hash);
  assert.equal(updated.rooms['01'].ogpImage, img);
  assert.equal(updated.rooms['01'].ogpHash, hash);
  // ハッシュ無し登録: 不明として空になる (自動撮影が撮り直す)。
  updated = await store.setRoomOgpImage('01', img);
  assert.equal(updated.rooms['01'].ogpHash, '');
  // sanitize: 正しい形式だけ残る。
  assert.equal(sanitizeSpace({ ogpHash: hash }).ogpHash, hash);
  assert.equal(sanitizeSpace({ ogpHash: 'bad hash!' }).ogpHash, '');
  assert.equal(sanitizeSpace({}).ogpHash, '');
  // 配置の保存 (ogpImage / ogpHash 未送信) で対のまま保持される。
  await store.setRoomOgpImage('01', img, hash);
  const { state } = await store.getState();
  const saved = await store.putSpace('room', '01',
    sanitizeSpace({ ...state.rooms['01'], ogpImage: undefined, ogpHash: undefined, name: '名前変更' }));
  assert.equal(saved.rooms['01'].ogpImage, img, '配置保存で画像が消えない');
  assert.equal(saved.rooms['01'].ogpHash, hash, '配置保存でハッシュが消えない');
  // ブートストラップ: 本体は外れ、ハッシュは残る。
  const boot = stripHeavyState((await store.getState()).state);
  assert.equal(boot.rooms['01'].ogpImage, '');
  assert.equal(boot.rooms['01'].hasOgpImage, true);
  assert.equal(boot.rooms['01'].ogpHash, hash);
  // 旧パイプライン版 (v1-) の登録は未登録として扱う: 本体は
  // 残っていても有無フラグは立たない (自動撮影が撮り直す)。
  await store.setRoomOgpImage('01', img, 'v1-0123456789abcdef');
  const bootOld = stripHeavyState((await store.getState()).state);
  assert.equal(bootOld.rooms['01'].hasOgpImage, false);
  assert.equal(bootOld.rooms['01'].ogpHash, 'v1-0123456789abcdef');
  console.log('store ogp hash checks ok');
}

// --- HTTP: 登録・保持・ブートストラップ ---
const PORT = 3225;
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
  const img = 'data:image/jpeg;base64,' +
    Buffer.from('auto-jpeg-bytes').toString('base64');
  const hash = 'v2-0123456789abcdef';
  // 未ログインは 401。
  let res = await fetch(BASE + '/api/ogp', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ building: '01', image: img, hash }),
  });
  assert.equal(res.status, 401);
  // 旧パイプライン版 (v1-) のハッシュで登録しても、現行の登録
  // としては扱わない: 応答ハッシュは空になり、画像は配信され
  // ず、og:image は共通OGPのままになる (タイトルは家別)。
  // = デプロイ直後に旧画像が出なくなることの担保。
  res = await fetch(BASE + '/api/ogp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SUPER },
    body: JSON.stringify({ building: '01', image: img, hash: 'v1-0123456789abcdef' }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).hash, '');
  res = await fetch(BASE + '/api/ogp-image?building=01');
  assert.equal(res.status, 404, '旧版の登録は配信しない');
  res = await fetch(BASE + '/api/ogp?building=01');
  const legacyHtml = await res.text();
  assert.ok(legacyHtml.includes('/api/ogp-image?common=1'),
    '旧版の登録では og:image は共通OGP');
  assert.ok(!legacyHtml.includes('/api/ogp-image?building=01'),
    '旧版の登録では家別画像を指さない');
  // ハッシュ付き登録: 応答にも保存したハッシュが返る。
  res = await fetch(BASE + '/api/ogp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SUPER },
    body: JSON.stringify({ building: '01', image: img, hash }),
  });
  assert.equal(res.status, 200);
  const posted = await res.json();
  assert.equal(posted.ok, true);
  assert.equal(posted.hash, hash);
  // 画像が配信される。
  res = await fetch(BASE + '/api/ogp-image?building=01');
  assert.equal(res.status, 200);
  assert.equal(Buffer.from(await res.arrayBuffer()).toString(), 'auto-jpeg-bytes');
  // 現行版の登録では og:image が家別画像を指す。
  res = await fetch(BASE + '/api/ogp?building=01');
  const currentHtml = await res.text();
  assert.ok(currentHtml.includes('/api/ogp-image?building=01'),
    '現行版の登録では og:image は家別画像');
  // ブートストラップ: ハッシュと有無が見える (本体は無い)。
  const bootRes = await fetch(BASE + '/api/state?view=bootstrap');
  const bootData = await bootRes.json();
  assert.equal(bootData.state.rooms['01'].ogpImage, '');
  assert.equal(bootData.state.rooms['01'].hasOgpImage, true);
  assert.equal(bootData.state.rooms['01'].ogpHash, hash);
  // 配置の保存 (クライアント同様 ogp 系を送らない) をしても
  // 画像とハッシュは保持される = 外部変更の検知材料が消えない。
  const fullRes = await fetch(BASE + '/api/state');
  const full = (await fullRes.json()).state.rooms['01'];
  const space = { ...full, name: '自動テストの家' };
  delete space.ogpImage; delete space.ogpHash; delete space.hasOgpImage;
  space.exhibits = space.exhibits.map((ex, i) =>
    i === 0 ? { ...ex, title: '差し替えた展示' } : ex);
  res = await fetch(BASE + '/api/state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SUPER },
    body: JSON.stringify({ edit: { kind: 'room', id: '01', space } }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).ok, true);
  res = await fetch(BASE + '/api/ogp-image?building=01');
  assert.equal(res.status, 200, '配置保存後も画像は残る');
  const boot2 = await (await fetch(BASE + '/api/state?view=bootstrap')).json();
  assert.equal(boot2.state.rooms['01'].ogpHash, hash,
    '配置保存後も撮影時ハッシュは撮影時点のまま');
  assert.equal(boot2.state.rooms['01'].exhibits[0].title, '差し替えた展示');
  // ハッシュ無しの登録は「不明」になり、自動撮影の撮り直し対象になる。
  res = await fetch(BASE + '/api/ogp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + SUPER },
    body: JSON.stringify({ building: '01', image: img }),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).hash, '');
  const boot3 = await (await fetch(BASE + '/api/state?view=bootstrap')).json();
  assert.equal(boot3.state.rooms['01'].ogpHash, '');
  console.log('auto ogp http checks ok');
  console.log('ALL OK');
} finally {
  server.kill('SIGTERM');
}
