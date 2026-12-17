// 部位別装備の併用・旧accessory移行・未知ID、プレビュー固定、
// 自然な頭造形 (顎・鼻筋) の確認。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import {
  normalizeAvatarCatalog, ACCESSORY_SLOT_OF,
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
// 頭造形: 顎ライン・鼻筋・首へのつながりがコードにある
assert.match(app, /naturalHeadGeometry/);
assert.match(app, /顎ライン/);
assert.match(app, /鼻筋/);
assert.match(app, /taperedTubeGeo/);
assert.match(app, /TORSO_PROFILE/);
// 旧の球頭・円柱胴に戻っていない
assert.ok(!app.includes('SphereGeometry(0.42, 24, 20)'));
console.log('avatar-slots tests passed');
