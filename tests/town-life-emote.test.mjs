// 街灯・木の間隔、家具配置、ドア、エモーション、アバターカタログ移行の検証。
import assert from 'node:assert/strict';
import {
  PLACEMENT_CLEARANCE, planStreetFurniture, treeVariant, seasonalLeafColor,
  furniturePlacementOk, furniturePlacementReason, findFurnitureSpot,
  doorTargetOpenness,
  doorStepOpenness, doorAngleOf, buildTownStallSpots,
} from '../public/town-life.js';
import { buildTownPlots, TOWN_DISTRICTS } from '../public/town-layout.js';
import {
  AVATAR_CATALOG, normalizeAvatarCatalog, normalizeEmoteOrder,
  sanitizeEmote, EMOTE_IDS,
} from '../public/avatar-catalog.js';
import {
  sanitizeFurniture, mergePreservedSpace, sanitizeSpace,
  createMemoryStore,
} from '../api/_store.js';
import { sanitizeProfile } from '../api/_auth.js';

const plots = buildTownPlots();
const streets = TOWN_DISTRICTS[0].streets;
const stalls = buildTownStallSpots();
assert.equal(stalls.length, 44);
const plan = planStreetFurniture(streets, plots, stalls,
  Object.assign({ benchRadius: 13 }, TOWN_DISTRICTS[0].plaza));
assert.ok(plan.benches.every((b) => Math.hypot(b.x, b.z) > 12.9));
assert.equal(plan.trees.filter((t) => Math.abs(t.x) <= 26 && Math.abs(t.z) <= 18.1).length, 16);
assert.equal(plan.lamps.filter((t) => Math.abs(t.x) <= 26 && Math.abs(t.z) <= 18.1).length, 10);
assert.ok(plan.trees.length > 40, 'trees ' + plan.trees.length);
assert.ok(plan.lamps.length > 20, 'lamps ' + plan.lamps.length);
assert.ok(plan.benches.length >= 6, 'benches ' + plan.benches.length);
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
for (const lamp of plan.lamps) {
  for (const tree of plan.trees) {
    assert.ok(d(lamp, tree) >= PLACEMENT_CLEARANCE.lampTree - 1e-9,
      `lamp-tree ${d(lamp, tree)}`);
  }
  for (const stall of stalls) {
    assert.ok(d(lamp, stall) >= PLACEMENT_CLEARANCE.lampStall - 1e-9, 'lamp-stall');
  }
}
for (const tree of plan.trees) {
  for (const stall of stalls) {
    assert.ok(d(tree, stall) >= PLACEMENT_CLEARANCE.treeStall - 1e-9, 'tree-stall');
  }
}
// 門・玄関動線から離れている
for (const plot of plots) {
  const gateX = plot.x;
  for (const item of [...plan.trees, ...plan.lamps]) {
    const street = streets.find((st) => st.id === plot.streetId);
    const walkCenter = street.roadWidth / 2 + street.sidewalkWidth / 2;
    const sideSign = plot.side === 'north' ? -1 : 1;
    if (Math.abs(item.z - (street.z + sideSign * walkCenter)) > 0.01) continue;
    const min = plan.trees.includes(item)
      ? PLACEMENT_CLEARANCE.treeGate : PLACEMENT_CLEARANCE.lampGate;
    assert.ok(Math.abs(item.x - gateX) >= min - 1e-9,
      `gate clearance ${plot.address}`);
  }
}
for (const bench of plan.benches) {
  for (const lamp of plan.lamps) assert.ok(d(bench, lamp) >= PLACEMENT_CLEARANCE.lampBench - 1e-9);
  for (const tree of plan.trees) assert.ok(d(bench, tree) >= PLACEMENT_CLEARANCE.treeBench - 1e-9);
}
// 樹種と季節
assert.equal(treeVariant(0, 0, 'sakura').speciesId, 'sakura');
assert.equal(treeVariant(0, 0, 'momiji').speciesId, 'maple');
assert.equal(seasonalLeafColor('sakura', '#f2c4d4', 4), '#f2c4d4');
assert.notEqual(seasonalLeafColor('sakura', '#f2c4d4', 7), '#f2c4d4');
assert.equal(seasonalLeafColor('ginkgo', '#8ab85e', 11), '#e3c84e');

// 家具配置
const shape = { width: 14, depth: 16 };
const chair = { uid: 'a', id: 'chair', x: -4, z: 0.5, ry: 0 };
assert.equal(furniturePlacementOk(chair, [], shape, 1), true);
assert.equal(furniturePlacementOk({ ...chair, x: 0, z: -6 }, [], shape, 1), false, '入口動線');
assert.equal(furniturePlacementOk({ ...chair, x: 6.4, z: 5 }, [], shape, 1), false, '階段/壁');
assert.equal(furniturePlacementOk(chair, [{ ...chair, uid: 'b' }], shape, 1), false, '重なり');
// 置けない理由が分かる (配置モードでそのまま出す)
assert.equal(furniturePlacementReason(chair, [], shape, 1), '');
assert.match(furniturePlacementReason({ ...chair, x: 0, z: -6 }, [], shape, 1), /入口/);
assert.match(furniturePlacementReason({ ...chair, x: 5.6, z: 4.5 }, [], shape, 1), /階段/);
assert.match(furniturePlacementReason({ ...chair, x: -6.9 }, [], shape, 1), /壁/);
assert.match(furniturePlacementReason(chair, [{ ...chair, uid: 'b' }], shape, 1), /他の家具/);
assert.match(furniturePlacementReason(
  { uid: 's', id: 'sofa', x: -3, z: 7.2, ry: 0 }, [], shape, 1), /展示/);
const spot = findFurnitureSpot('bookshelf', [chair], shape, 1);
assert.ok(spot && furniturePlacementOk(spot, [chair], shape, 1));
// 複数配置と旧形式移行、旧クライアント保存で配置が消えない
const placed = sanitizeFurniture([
  // 旧座標は家が縦横2倍になった分だけ相対位置を保って移行する
  { uid: 'c1', id: 'chair', x: -2, z: 0.5, ry: 0 },
  { v: 2, uid: 'c2', id: 'chair', x: -2.4, z: 1, ry: 1.57 },
  { id: 'table', slot: 'center' },
  { id: 'unknown-thing', x: 0, z: 0 },
]);
assert.equal(placed.length, 3);
assert.equal(placed[0].x, -4);
assert.equal(placed[1].x, -2.4);
assert.equal(placed[2].slot, 'center');
const existing = sanitizeSpace({
  name: '家', interior: { furniture: placed },
});
const oldClient = sanitizeSpace({
  name: '家', interior: { furniture: [{ id: 'chair', slot: 'left' }] },
});
const merged = mergePreservedSpace(existing, oldClient);
assert.equal(merged.interior.furniture.length, 3, '旧保存で配置が消えない');
const cleared = mergePreservedSpace(existing,
  sanitizeSpace({ name: '家', interior: { furniture: [] } }));
assert.equal(cleared.interior.furniture.length, 0, '明示的な空は消せる');

// ドア
assert.equal(doorTargetOpenness(1), 1);
assert.equal(doorTargetOpenness(5), 0);
assert.ok(doorTargetOpenness(3.15) > 0.4 && doorTargetOpenness(3.15) < 0.6);
let openness = 0;
for (let i = 0; i < 10; i++) openness = doorStepOpenness(openness, 1, 0.016);
assert.ok(openness > 0.1 && openness < 0.6, '急に開かない');
for (let i = 0; i < 200; i++) openness = doorStepOpenness(openness, 1, 0.016);
assert.ok(openness > 0.99);
assert.ok(doorAngleOf(1) > 1.7 && doorAngleOf(1) < 1.95);

// アバターカタログ移行: 既存値は保持、未知IDは既定
const migrated = normalizeAvatarCatalog({
  gender: 'male', hairStyle: 'twin', topStyle: 'kimono',
  bottomType: 'miniSkirt', accessory: 'catEars',
});
assert.equal(migrated.hairStyle, 'twin');
assert.equal(migrated.topStyle, 'kimono');
assert.equal(migrated.shoeType, 'sneaker');
const unknown = normalizeAvatarCatalog({ topStyle: 'spacesuit', accessory: 'jetpack' });
assert.equal(unknown.topStyle, 'hoodie');
assert.equal(unknown.accessory, 'none');
for (const [field, options] of Object.entries(AVATAR_CATALOG)) {
  assert.ok(options.length >= 2, field);
}
const profile = sanitizeProfile({
  avatar: {
    name: 'テスト', gender: 'female', hairStyle: 'bun', topStyle: 'gown',
    bottomType: 'pleatedSkirt', accessory: 'glasses', shoeType: 'heels',
    shoeColor: '#112233', eyeColor: '#445566', heightScale: 1.2,
    skin: '#ffe0bd', hairColor: '#6b4226', topColor: '#7fb3d5', bottomColor: '#4a5a7a',
  },
  volume: 0.5, muted: false, emoteOrder: ['heart', 'bogus', 'wave', 'heart'],
});
assert.equal(profile.avatar.topStyle, 'gown');
assert.equal(profile.avatar.shoeType, 'heels');
assert.equal(profile.avatar.heightScale, 1.08);
assert.deepEqual(profile.emoteOrder.slice(0, 2), ['heart', 'wave']);
assert.equal(profile.emoteOrder.length, EMOTE_IDS.length);

// エモーション並び順・未知ID
assert.deepEqual(normalizeEmoteOrder(['dance', 'nope', 'dance']).slice(0, 1), ['dance']);
assert.equal(normalizeEmoteOrder(null).length, EMOTE_IDS.length);
const now = Date.now();
assert.equal(sanitizeEmote({ id: 'wave', startedAt: now }, now).id, 'wave');
assert.equal(sanitizeEmote({ id: 'explode', startedAt: now }, now), null);
assert.equal(sanitizeEmote({ id: 'wave', startedAt: now - 60000 }, now), null, '期限切れ');
assert.equal(sanitizeEmote({ id: 'sit', startedAt: now, seatId: 'bench:1,2:0.5' }, now).seatId,
  'bench:1,2:0.5');
assert.ok(!EMOTE_IDS.includes('stand'), '立つ遷移は選べるエモに出さない');
assert.equal(sanitizeEmote({ id: 'stand', startedAt: now, seatId: 'sofa:1' }, now).seatId,
  'sofa:1', '立つ途中も座席を保持して他者へ見せる');

// presence 同期: 同じ区画だけ見え、座席は重ならない
const store = createMemoryStore();
const base = {
  name: 'A', avatar: {}, floor: 11, zone: 'town', x: 0, y: 0, z: 6,
  yaw: 0, moving: false, pitch: 0.3, camYaw: 0, camDist: 6,
  firstPerson: false, touring: false, chatText: '', lastChatId: -1, leave: false,
};
await store.pollPresence({ ...base, sessionId: 'session-a1',
  emote: { id: 'sit', startedAt: now, seatId: 'bench:1' } }, null);
const seenByB = await store.pollPresence({ ...base, sessionId: 'session-b1',
  emote: { id: 'sit', startedAt: now, seatId: 'bench:1' } }, null);
assert.equal(seenByB.peers.length, 1);
assert.equal(seenByB.peers[0].emote.id, 'sit');
const seenByA = await store.pollPresence({ ...base, sessionId: 'session-a1',
  emote: { id: 'sit', startedAt: now, seatId: 'bench:1' } }, null);
assert.equal(seenByA.peers[0].emote.seatId, null, '同じ椅子に重ならない');
await store.pollPresence({ ...base, sessionId: 'session-a1',
  emote: { id: 'sit', startedAt: now, seatId: 'sofa:01:left' } }, null);
const sofaPair = await store.pollPresence({ ...base, sessionId: 'session-b1',
  emote: { id: 'sit', startedAt: now, seatId: 'sofa:01:right' } }, null);
assert.equal(sofaPair.peers[0].emote.seatId, 'sofa:01:left',
  'ソファ左右に2人座れる');
const otherZone = await store.pollPresence({ ...base, sessionId: 'session-c1',
  zone: 'bld-x:1', emote: null }, null);
assert.equal(otherZone.peers.length, 0, '建物・階が違う相手に混ざらない');

console.log('town-life-emote tests passed');
