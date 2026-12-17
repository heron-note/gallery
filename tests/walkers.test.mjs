// 街を歩くキャラクター: 決定論的巡回 (全員同じ位置)、経路が
// 家・屋台・噴水にめり込まない、モデル造形の静的確認。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WALKER_ROUTES, walkerPositionAt } from '../public/town-life.js';
import { buildTownPlots } from '../public/town-layout.js';

const plots = buildTownPlots();
// 屋台位置 (app.js buildTownStalls と同じ配置)
const stalls = [];
for (let i = 0; i < 9; i++) stalls.push({ x: -40.8 + i * 10.2, z: -4.8 });
for (let i = 0; i < 8; i++) stalls.push({ x: -35.7 + i * 10.2, z: 4.8 });
for (let i = 0; i < 13; i++) stalls.push({ x: 43.5, z: -26 + i * 4.35 });
for (let i = 0; i < 13; i++) stalls.push({ x: -43.5, z: -26 + i * 4.35 });

for (const [id, route] of Object.entries(WALKER_ROUTES)) {
  // 同じ時刻なら同じ位置 (決定論的)
  for (const t of [0, 100, 1234567.8, 1797529423.964]) {
    assert.deepEqual(walkerPositionAt(route, t), walkerPositionAt(route, t));
  }
  // 1周期分を細かく見て、めり込みが無いこと
  for (let t = 0; t < 400; t += 0.7) {
    const at = walkerPositionAt(route, t);
    assert.ok(Math.hypot(at.x, at.z) > 3.4, id + ' 噴水に入らない');
    for (const stall of stalls) {
      assert.ok(Math.hypot(at.x - stall.x, at.z - stall.z) > 1.1,
        id + ' 屋台にめり込まない ' + JSON.stringify(at));
    }
    for (const plot of plots) {
      // 家の敷地 (中心から前後左右) に入らない
      const dx = Math.abs(at.x - plot.x);
      const dz = Math.abs(at.z - plot.z);
      assert.ok(!(dx < 4.6 && dz < 5.2),
        id + ' 家' + plot.id + 'の敷地に入らない ' + JSON.stringify(at));
    }
    assert.ok(Math.abs(at.x) < 46 && Math.abs(at.z) < 72, id + ' 街の範囲内');
  }
  // 歩く区間と止まる区間の両方がある
  let moving = 0, dwell = 0;
  for (let t = 0; t < 300; t += 1) {
    if (walkerPositionAt(route, t).moving) moving++; else dwell++;
  }
  assert.ok(moving > 50 && dwell > 0, id + ' 歩行と休止がある');
}

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
// 正本造形: 点目・ほっぺ・口・手・足・底の陰・輪郭
for (const marker of ['点目', 'ピンクほっぺ', '小さな口', '両脇の小さな手',
    '底の小さな足', '水色グレーの陰', '輪郭']) {
  assert.ok(app.includes(marker), marker);
}
// マシュマロ3色
for (const color of ['#cfe8c9', '#f6cdd2', '#f7e3ae']) {
  assert.ok(app.includes(color), 'マシュマロ色 ' + color);
}
// 順次ロードに乗り、遠いキャラは非表示
assert.ok(app.includes('queueWalkers'));
assert.ok(app.includes("manifestId: 'avatar:body'"));
assert.ok(app.includes('dist < 70'));
// ブランド表記を出さない
assert.ok(!app.includes('YuruWorks@Tokyo'));
console.log('walkers tests passed');
