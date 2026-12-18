// 部位別装備の併用・旧accessory移行・未知ID、プレビュー固定、
// 元のまん丸モデル (丸い頭・小さな鼻・単純な髪) の確認。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  AVATAR_CATALOG, normalizeAvatarCatalog, ACCESSORY_SLOT_OF,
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
// 座位: 太ももは座面に沿い、膝で曲がり、座位だけすねを伸ばして
// 靴底を床へ付ける。スカートは大きく傾けず太ももへかぶせる。
assert.match(app, /const hip = -1\.32, knee = 1\.26;/);
assert.match(app, /shin\.userData\.mesh\.scale\.y = 1 \+ sitAmt \* 0\.48;/);
assert.match(app, /shin\.userData\.shoe\.position\.y = -0\.215 - sitAmt \* 0\.205;/);
assert.match(app, /p\.skirt\.rotation\.x = -sitAmt \* \(longSkirt \? 0\.22 : 0\.27\);/);
assert.match(app, /y: 0\.02, ry: bench\.ry \+ Math\.PI,/);
console.log('avatar-slots tests passed');
