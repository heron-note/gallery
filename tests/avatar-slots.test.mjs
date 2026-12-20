// 部位別装備の併用・旧accessory移行・未知ID、プレビュー固定、
// 元のまん丸モデル (丸い頭・小さな鼻・単純な髪) の確認。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  AVATAR_CATALOG, normalizeAvatarCatalog, ACCESSORY_SLOT_OF, emoteById,
} from '../public/avatar-catalog.js';

// 併用: 頭・眼鏡・耳・首・持ち物が同時に付く
const all = normalizeAvatarCatalog({
  headAccessory: 'cap', eyewear: 'sunglasses', earAccessory: 'earrings',
  neckAccessory: 'necklace', carryAccessory: 'bag',
});
assert.equal(all.headAccessory, 'cap');
assert.equal(all.eyewear, 'sunglasses');
assert.equal(all.earAccessory, 'earrings');
assert.equal(all.neckAccessory, 'necklace');
assert.equal(all.carryAccessory, 'bag');
// 旧1枠からの移行: 付けていたものが該当部位へ移り消えない
for (const [id, slot] of Object.entries(ACCESSORY_SLOT_OF)) {
  const migrated = normalizeAvatarCatalog({ accessory: id });
  assert.equal(migrated[slot], id, id + ' -> ' + slot);
}
// 部位枠が指定済みなら旧accessoryで上書きしない
assert.equal(normalizeAvatarCatalog(
  { accessory: 'glasses', eyewear: 'none' }).eyewear, 'none');
// 未知IDは なし へ
const unknown = normalizeAvatarCatalog({
  headAccessory: 'nope', eyewear: 42, earAccessory: null, accessory: '???',
});
assert.equal(unknown.headAccessory, 'none');
assert.equal(unknown.eyewear, 'none');
assert.equal(unknown.earAccessory, 'none');
assert.equal(unknown.accessory, 'none');

// 前髪各種が保存・マルチプレイの正規化を通る (既定はボブのまま)。
// パッツンでない形には、形に合う名前を付ける。
for (const id of ['pattsunStraight', 'pattsunRound', 'pattsunShort',
  'pattsunDiagonal', 'pattsunSplit', 'pattsunStraightShort',
  'pattsunDiagonalReverse']) {
  assert.equal(normalizeAvatarCatalog({ hairStyle: id }).hairStyle, id, id);
}
const hairLabels = Object.fromEntries(AVATAR_CATALOG.hairStyle);
assert.equal(hairLabels.pattsunStraight, 'パッツン・まっすぐ');
assert.equal(hairLabels.pattsunRound, 'パッツン・丸み');
assert.equal(hairLabels.pattsunShort, '中央短め・左右長め');
assert.equal(hairLabels.pattsunDiagonal, '短め直線前髪');
assert.equal(hairLabels.pattsunSplit, '分け目前髪');
assert.equal(hairLabels.pattsunStraightShort, 'パッツン・まっすぐ（短髪）');
assert.equal(hairLabels.pattsunDiagonalReverse, '短め直線前髪・反対斜め');
assert.equal(normalizeAvatarCatalog({}).hairStyle, 'bob');

// UI: プレビュー固定と部位ボタン
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
assert.match(css, /\.avatar-preview-wrap\{[^}]*position:sticky/);
assert.match(css, /\.part-grid\{/);
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.match(app, /part-btn/);
assert.match(app, /部位一覧/);
for (const slot of ['headAccessory', 'eyewear', 'earAccessory',
  'neckAccessory', 'carryAccessory']) {
  assert.ok(app.includes("'" + slot + "'"), slot + ' in picker');
}
// 通常表示は悪化前のまん丸モデル: 丸い頭、顔中心の小さな鼻、
// 前髪から横・後ろへ一続きの単純な髪。悪化後の自然造形層は残さない。
assert.match(app, /SphereGeometry\(0\.42, 24, 20\)/);
assert.match(app, /onFace\(nose, 0, -0\.045, -0\.006\)/);
assert.match(app, /hairShell\(\);/);
assert.ok(!app.includes('naturalHeadGeometry'));
assert.ok(!app.includes('taperedTubeGeo'));
assert.ok(!app.includes('TORSO_PROFILE'));
// 座位: 椅子座りは太ももが座面に沿い膝で曲がり、すねを伸ばして
// 靴底を床へ付ける。床座りは足を前に伸ばしておしりが床に付く。
// スカートは大きく傾けず太ももへかぶせる。
assert.match(app, /const hip = -1\.32 \* chairAmt \+ -1\.5 \* floorAmt;/);
assert.match(app, /const knee = 1\.26 \* chairAmt \+ 0\.06 \* floorAmt;/);
assert.match(app, /bodyY = bodyY \* \(1 - amt\) - floorAmt \* 0\.44;/);
assert.match(app, /shin\.userData\.mesh\.scale\.y = 1 \+ chairSitAmt \* 0\.48;/);
assert.match(app, /shin\.userData\.shoe\.position\.y = -0\.18 - chairSitAmt \* 0\.23;/);
// 立位の靴底とすね下端は原点より下へ出さず、室内床面へめり込ませない。
assert.match(app, /shoeMesh\.position\.set\(0, -0\.18, 0\.045\)/);
assert.match(app, /shinMesh\.position\.y = -0\.045;/);
assert.match(app, /floor: f === 1, floorY: 0\.01,/);
// エモーション: 押した直後にポップアップを閉じ、姿が隠れない。
assert.match(app, /bar\.classList\.add\('hidden'\);/);
// ハートは単純な平面形を頭上から10個、ひとつずつ登場させて
// 上へ上げながら消す。
assert.match(app, /function updateHearts\(avatar, active, e, opts\)/);
assert.match(app, /new THREE\.ShapeGeometry\(sh, 12\)/);
assert.match(app, /for \(let i = 0; i < 10; i\+\+\)/);
assert.match(app, /m\.userData\.delay = i \* 0\.16;/);
assert.match(app, /const life = \(e - m\.userData\.delay\) \/ 1\.0;/);
assert.match(app, /if \(life <= 0 \|\| life >= 1\)/);
assert.match(app, /heartBaseY \+ life \* 0\.95/);
assert.match(app, /id !== 'heart'/);
// おじぎは腰支点の上半身を折る。
assert.match(app, /p\.upper\.rotation\.x/);
assert.match(app, /p\.skirt\.rotation\.x = -sitAmt \* \(longSkirt \? 0\.22 : 0\.27\);/);
assert.match(app, /y: 0\.02, ry: bench\.ry \+ Math\.PI,/);

// 拍手: 1.0秒で5回、両手が体の前で実際に合う。
// 肩 x=±0.27、手は肩から0.40先・半径0.075。合う位置の腕z回転0.524で
// 手の中心は x=±0.07、中心間隔0.14で手の直径0.15とほぼ一致する。
assert.equal(emoteById('clap').duration, 1.0, '拍手は1秒で5回');
assert.match(app, /const closeRaw = \(1 - Math\.cos\(prog \* Math\.PI \* 2 \* 5\)\) \/ 2;/);
assert.match(app, /const armZ = 0\.075 \+ hit \* 0\.449;/);
assert.match(app, /armDirect = true;/);
{
  const handX = (armZ) => 0.27 - 0.40 * Math.sin(armZ);
  const closedGap = handX(0.075 + 0.449) * 2;
  const openGap = handX(0.075) * 2;
  assert.ok(Math.abs(closedGap - 0.14) < 0.01, '合う瞬間の手の間隔 ' + closedGap);
  assert.ok(closedGap <= 0.15, '手が離れたままにならない');
  assert.ok(openGap > 0.4, '開いた位置では十分離れる ' + openGap);
  // 合う瞬間は5回 (prog=0.1,0.3,0.5,0.7,0.9)
  let hits = 0;
  for (let i = 1; i < 1000; i++) {
    const f = (prog) => (1 - Math.cos(prog * Math.PI * 2 * 5)) / 2;
    if (f(i / 1000) > f((i - 1) / 1000) && f(i / 1000) >= f((i + 1) / 1000)) hits++;
  }
  assert.equal(hits, 5, '拍手は5回');
}
console.log('avatar-slots tests passed');
