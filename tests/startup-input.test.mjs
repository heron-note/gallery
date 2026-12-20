// 起動直後の操作: ロード画面・初期取得・裏側の順次ロードが
// 移動、視点、一人称切り替え、キャラメイク、メニューを塞がない。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8');
const index = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

function segment(source, start, end) {
  const from = source.indexOf(start);
  assert.ok(from >= 0, start + ' がある');
  const to = source.indexOf(end, from);
  assert.ok(to > from, end + ' がある');
  return source.slice(from, to);
}

// ロード中画面が出ている間、上部のボタンは操作できない。
// 終わった時点で外し、その直後から効く。再読み込みだけ押せる。
{
  const overlay = segment(index, '#bootOverlay{', '.boot-card{');
  assert.ok(overlay.includes('background:transparent'));
  assert.ok(overlay.includes('pointer-events:none'));
  assert.ok(index.includes('#bootRetry{') &&
    index.includes('pointer-events:auto'));
  assert.ok(index.includes('<body class="booting">'));
  assert.ok(index.includes('<header id="topbar" inert>'),
    'ロード中は上部ボタンを inert にする');
  assert.ok(index.includes('<div id="placeActions" inert>'));
  assert.ok(index.includes(
    'body.booting #topbar,body.booting #placeActions{pointer-events:none'),
    'ロード中は上部ボタンへポインタが届かない');
  const finish = segment(app, 'function finishBoot() {', 'let loadChipTimer');
  assert.ok(finish.includes("document.body.classList.remove('booting')"));
  assert.ok(finish.includes("el.removeAttribute('inert')"),
    'ロード終了時点で上部ボタンを有効に戻す');
  assert.ok(finish.indexOf("removeAttribute('inert')") <
    finish.indexOf('applyEarlyInput()'));
}

// 本体が来る前の移動・視点・キーは boot.js で受け付ける。
// 上部ボタンはロード中画面の間は受け付けない。
{
  assert.ok(!boot.includes('EARLY_ACTION_IDS'),
    '上部ボタンはロード中に受け付けない');
  assert.ok(boot.includes("bindEarlyJoystick('joystick', 'stick')"));
  assert.ok(boot.includes("bindEarlyJoystick('viewJoystick', 'viewStick')"));
  assert.ok(boot.includes("earlyInput.actions.push('btnCamera')"),
    'Vキーも起動前に受け付ける');
}

// 最初の画面が出たら覆いを即座に外し、起動前の操作を引き継ぐ。
{
  const finish = segment(app, 'function finishBoot() {', 'let loadChipTimer');
  assert.ok(finish.includes('overlay.remove()'));
  assert.ok(!finish.includes('setTimeout(() => overlay.remove()'));
  assert.ok(finish.includes('applyEarlyInput()'));

  const apply = segment(app, 'function applyEarlyInput() {',
    '/* ---------------- ミニマップ ---------------- */');
  for (const call of [
    'toggleCamera()', 'openAvatarSettings()', 'openPlaceMenu()',
    'openMoveMenu()', 'goMyHome()',
  ]) {
    assert.ok(apply.includes(call), call + ' へ引き継ぐ');
  }
  assert.ok(apply.includes("applyStick(early.joysticks && early.joysticks.joystick"));
  assert.ok(apply.includes("early.joysticks.viewJoystick"));
  assert.ok(apply.includes('keys[key] = !!down'));
}

// 初期取得が遅くても待たずに最初の画面を出し、描画フレーム待ちで
// ロード完了を遅らせない。
{
  const init = segment(app, '(async function init() {', '\n})().catch');
  assert.ok(init.includes('startBootStateLoad()'));
  assert.ok(init.includes('Promise.race(['));
  assert.ok(init.includes('setTimeout(resolve, 800)'));
  assert.ok(!init.includes('await loadState();'));
  assert.ok(!init.includes('await nextFrame();'));
  assert.ok(init.indexOf('animate();') < init.indexOf('finishBoot();'));
  assert.ok(init.includes('!modalIsOpen()'),
    '起動前に開いた画面を名前入力で上書きしない');

  const load = segment(app, 'async function loadState() {',
    'function reconcileBootStateLoad()');
  assert.ok(load.indexOf('applyLocalPersonalForBoot(local)') <
    load.indexOf("fetch('/api/state?view=bootstrap'"),
    '通信前に端末側の名前・姿を適用する');
  assert.ok(load.includes('const preservePersonal = () => bootPersonalDirty;'),
    '取得中に保存した設定だけを上書きしない');
  assert.ok(load.includes('avatarSettingsOpen && !bootPersonalDirty'),
    '未保存のキャラメイク下書きは保存済みの姿へ差し替える');
  assert.ok(load.includes('bootEditedSpaces'),
    '取得中に編集した家・屋台を上書きしない');
}

// 裏側の読み込みは入力・カメラ・描画の後。起動直後と操作中は止める。
{
  const animate = segment(app, 'function animate() {',
    '/* ---------------- ログイン');
  const render = animate.indexOf('renderer.render(scene, camera)');
  const pump = animate.indexOf('assetQueue.pump(IS_MOBILE ? (interacting ? 0.8 : 1.2) : 2');
  assert.ok(render >= 0 && pump > render,
    '順次ロードは描画の後に進める');
  assert.ok(animate.includes('nowMs - bootPlayableAt >= 700'));
  assert.ok(animate.includes('!interacting && !modalIsOpen()'));
  assert.ok(animate.includes('nowMs >= operationPriorityUntil'));
  assert.ok(animate.includes('avatarSettingsOpen && nowMs >= operationPriorityUntil'),
    'キャラメイクのサンプル生成も操作直後は止める');
}

// 初期表示の描画量: 簡略表示の植物、画面外の除外、影の間引き。
{
  assert.ok(app.includes("pixelRatioCap: 1.25"));
  assert.ok(app.includes('antialias: !IS_MOBILE'));
  assert.ok(app.includes('let adaptivePixelRatio = IS_MOBILE ? 1'));
  assert.ok(app.includes('healthyFrameCount >= 90'));
  assert.ok(app.includes('renderer.shadowMap.autoUpdate = false'));
  assert.ok(app.includes('nowMs - lastShadowUpdateAt >= (interacting ? 450 : 150)'),
    '歩行・視点操作中は影の再描画間隔を空ける');
  assert.ok(app.includes('function leafSprayGeometry(kind, simple = false)'));
  assert.ok(app.includes('plantAssetGeo(assetId, true)'),
    '簡略表示の木は遠景用の葉房を使う');
  assert.ok(app.includes('mesh.boundingSphere = new THREE.Sphere(center, radius)'),
    'インスタンス全体の境界で画面外を除外する');
  assert.ok(app.includes('{ castShadow: false }'),
    '簡略表示は影の描画対象にしない');
}

// 版数は index / boot / app / app が読む全モジュールで揃える。
// 揃っていないと端末に残った旧モジュールと新本体が組み合わさり、
// 新しい export が無いために起動そのものが失敗する (2026-12-20)。
{
  const bootVersion = boot.match(/const VERSION = '([^']+)'/)[1];
  assert.ok(index.includes('/style.css?v=' + bootVersion));
  assert.ok(index.includes('/boot.js?v=' + bootVersion));
  assert.ok(app.includes("const BOOT_VERSION = '" + bootVersion + "'"));
  const imports = [...app.matchAll(/from '\.\/([a-z-]+\.js)\?v=([^']+)'/g)];
  assert.ok(imports.length >= 7, 'app の依存モジュール import がある');
  for (const [, file, version] of imports) {
    assert.equal(version, bootVersion,
      file + ' の版数が boot と揃っている');
  }
  // 本体取得の一時失敗は自動再試行し、エラー画面で固定しない。
  assert.ok(boot.includes('loadAppWithRetry'));
  assert.ok(boot.includes('attempt <= 3'));
  assert.ok(boot.includes("url.searchParams.set('reload'"),
    '再読み込みは入口から取り直す');
}

// 状態取得が失敗しても代替状態で入り、後からサーバー状態へ差し替える。
{
  assert.ok(app.includes('bootStateServerLoaded = true'));
  assert.ok(app.includes('scheduleBootStateRetry()'));
  assert.ok(app.includes('if (!bootStateServerLoaded) refreshSharedState(data.stateRev)'),
    '初期取得が未成功なら版数が同じでも取り直す');
  assert.ok(app.includes('!data.database) return'),
    'DB未接続の代替応答を初期取得成功にしない');
  const initTail = app.slice(app.lastIndexOf('})().catch((err) => {'));
  assert.ok(initTail.includes('finishBoot()'),
    '初期化失敗でもロード画面に固定しない');
  assert.ok(initTail.includes('scheduleBootStateRetry()'));
}

// 家直リンク (?building=01 / 旧 ?room=01) からすぐ入室しても室内が出る。
// 直リンク起動は spawnTown を通らず teleportToBuilding へ来る。状態取得が
// 起動の800ms待ちより先に終わると reconcileBootStateLoad は
// bootPlayable 前で捨てられるため、移動の入口で街の存在を保証しないと
// townGroup が null のまま室内・展示が永久に積まれない (2026-12-20実測)。
{
  const init = segment(app, '(async function init() {', '\n})().catch');
  assert.ok(init.includes('teleportToBuilding(buildingPlot.buildingId);'),
    '家直リンクは対象の家へ移動する');
  assert.ok(init.includes('teleportToBuilding(num);'),
    '旧部屋直リンクも対象の家へ移動する');
  const teleport = segment(app,
    'function teleportToBuilding(idOrNum, inside, floor) {',
    '// 自分の家へはいつでも移動できる');
  assert.ok(teleport.includes('if (!townGroup) {'),
    '街がまだ無い移動では街を用意する');
  assert.ok(teleport.indexOf('showTown(player.pos);') >= 0 &&
    teleport.indexOf('showTown(player.pos);') <
      teleport.indexOf('updateTownInteriors(true);'),
    '室内を積む前に街を用意する');
  const reconcile = segment(app, 'function reconcileBootStateLoad() {',
    'function scheduleBootStateRetry()');
  assert.ok(reconcile.includes('if (!bootPlayable) return;'),
    '前提: 取得が早いと差し替えは捨てられる (だから移動側で保証する)');
}

console.log('startup-input tests passed');
