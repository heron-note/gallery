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

// ロード表示は入力を塞ぐ覆いにしない。再読み込みだけ押せる。
{
  const overlay = segment(index, '#bootOverlay{', '.boot-card{');
  assert.ok(overlay.includes('background:transparent'));
  assert.ok(overlay.includes('pointer-events:none'));
  assert.ok(index.includes('#bootRetry{') &&
    index.includes('pointer-events:auto'));
}

// 本体が来る前の操作を boot.js で受け付ける。
{
  for (const id of [
    'btnCamera', 'btnAvatar', 'btnPlaceMenu', 'btnMove', 'btnMyHome',
  ]) {
    assert.ok(boot.includes("'" + id + "'"), id + ' を起動前に受け付ける');
  }
  assert.ok(boot.includes("bindEarlyJoystick('joystick', 'stick')"));
  assert.ok(boot.includes("bindEarlyJoystick('viewJoystick', 'viewStick')"));
  assert.ok(boot.includes("earlyInput.actions.push('btnCamera')"),
    'Vキーも起動前に受け付ける');
  assert.ok(boot.includes('early-pressed'), '押したことが見た目にも分かる');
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
  const init = segment(app, '(async function init() {', '\n})();');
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
  assert.ok(load.includes('bootPersonalDirty || avatarSettingsOpen'),
    '取得中に変えた設定を上書きしない');
  assert.ok(load.includes('bootEditedSpaces'),
    '取得中に編集した家・屋台を上書きしない');
}

// 裏側の読み込みは入力・カメラ・描画の後。起動直後と操作中は止める。
{
  const animate = segment(app, 'function animate() {',
    '/* ---------------- ログイン');
  const render = animate.indexOf('renderer.render(scene, camera)');
  const pump = animate.indexOf('assetQueue.pump(IS_MOBILE ? 1.2 : 2');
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
  assert.ok(app.includes('nowMs - lastShadowUpdateAt >= 150'));
  assert.ok(app.includes('function leafSprayGeometry(kind, simple = false)'));
  assert.ok(app.includes('plantAssetGeo(assetId, true)'),
    '簡略表示の木は遠景用の葉房を使う');
  assert.ok(app.includes('mesh.boundingSphere = new THREE.Sphere(center, radius)'),
    'インスタンス全体の境界で画面外を除外する');
  assert.ok(app.includes('{ castShadow: false }'),
    '簡略表示は影の描画対象にしない');
}

console.log('startup-input tests passed');
