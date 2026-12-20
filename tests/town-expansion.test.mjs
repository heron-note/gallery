// 街の拡張設計と家の増築の検証:
// - 地区を1つ追加した仮データでも既存75棟の住所・座標・部屋対応が不変
// - 増築データ (階数上限・減築時の upper 保持・旧保存での保持)
// - 建物・階が違う相手とは在室・チャットが混ざらない
// 実アカウント・実DBは使わない (メモリストア + ローカルサーバー)。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import {
  TOWN_DISTRICTS, buildTownPlots, townBounds,
} from '../public/town-layout.js';
import {
  sanitizeBuilding, sanitizeSpace, mergePreservedSpace,
} from '../api/_store.js';

function layoutChecks() {
  const before = buildTownPlots();
  assert.equal(before.length, 75);
  const room01 = before.find((p) => p.roomId === '01');
  assert.equal(room01.address, '中央通り8番地'); // 既存住所を変えない
  assert.equal(room01.buildingId, 'bld-central-chuo-8');

  // 北地区を仮追加: 新しい通り・区画、部屋76以降
  const extended = [
    ...TOWN_DISTRICTS,
    {
      id: 'north', name: '北地区', origin: { x: 0, z: -190 },
      streets: [
        { id: 'kita', name: 'きた通り', z: 0, roomStart: 76, rowOffset: 14 },
        {
          id: 'mori', name: 'もり通り', z: -52, rowOffset: 14,
          lots: [
            { side: 'north', x: -20, addressNum: 1, roomId: '91' },
            { side: 'south', x: 0, addressNum: 2, roomId: '92', buildingId: 'bld-custom-1' },
          ],
        },
      ],
    },
  ];
  const after = buildTownPlots(extended);
  assert.equal(after.length, 75 + 15 + 2);
  // 既存75棟は住所・座標・部屋対応・建物IDがすべて不変
  for (const p of before) {
    const q = after.find((x) => x.buildingId === p.buildingId);
    assert.ok(q, 'existing building kept: ' + p.buildingId);
    assert.equal(q.address, p.address);
    assert.equal(q.fullAddress, p.fullAddress);
    assert.equal(q.x, p.x);
    assert.equal(q.z, p.z);
    assert.equal(q.roomId, p.roomId);
    assert.equal(q.rotY, p.rotY);
  }
  const newRoom = after.find((p) => p.roomId === '76');
  assert.equal(newRoom.districtName, '北地区');
  assert.equal(newRoom.fullAddress, '北地区 きた通り1番地');
  assert.ok(after.find((p) => p.buildingId === 'bld-custom-1'));
  // 範囲は新区画に追随して広がる
  assert.ok(townBounds(extended).minZ < townBounds().minZ);
  console.log('town layout checks ok');
}

function buildingChecks() {
  // 階数は1-3に丸める。減築 (floors=1) でも upper は保持される
  const b = sanitizeBuilding({
    floors: 9,
    upper: {
      2: { wallColor: '#AABBCC', exhibits: [{ title: '2F作品' }] },
      3: { exhibits: [{ title: '3F作品' }] },
      4: { exhibits: [{ title: '4Fは無い' }] },
    },
  });
  assert.equal(b.floors, 1); // 範囲外は1へ
  assert.equal(b.upper['2'].exhibits[0].title, '2F作品');
  assert.equal(b.upper['2'].wallColor, '#aabbcc');
  assert.equal(b.upper['3'].exhibits[0].title, '3F作品');
  assert.equal(b.upper['4'], undefined);
  assert.equal(sanitizeBuilding({ floors: 3 }).floors, 3);
  assert.equal(sanitizeBuilding(null).floors, 1);

  // 旧クライアント保存 (building/exterior 無し) で既存値が消えない
  const existing = sanitizeSpace({
    name: '家', occupied: true,
    exterior: {
      v: 3, preset: 'cafe', wallColor: '#fff0d6', roofColor: '#e07856',
      roofStyle: 'gable',
      parts: [{ part: 'wall', at: [0, 5.1, 8], scale: [14, 3.4, 0.2] }],
    },
    building: { floors: 1, upper: { 2: { exhibits: [{ title: '保持される' }] } } },
    exhibits: [{ title: '1F作品' }],
  });
  const oldClientSave = sanitizeSpace({
    name: '家（改名）', occupied: true, exhibits: [{ title: '1F作品' }],
  });
  assert.equal(oldClientSave.building, undefined);
  assert.equal(oldClientSave.exterior, undefined);
  const merged = mergePreservedSpace(existing, oldClientSave);
  assert.equal(merged.name, '家（改名）');
  assert.equal(merged.building.upper['2'].exhibits[0].title, '保持される');
  assert.equal(merged.exterior.preset, 'cafe');
  assert.equal(merged.exterior.parts[0].at[1], 5.1); // 2階の壁の高さが通る
  assert.deepEqual(merged.exterior.parts[0].scale, [14, 3.4, 0.2]);

  // upper の一部だけ送っても、省略した階は消えない
  const partial = mergePreservedSpace(
    sanitizeSpace({
      name: '家',
      building: {
        floors: 3,
        upper: { 2: { exhibits: [{ title: '旧2F' }] }, 3: { exhibits: [{ title: '旧3F' }] } },
      },
    }),
    sanitizeSpace({
      name: '家',
      building: { floors: 2, upper: { 2: { exhibits: [{ title: '新2F' }] } } },
    }));
  assert.equal(partial.building.floors, 2);
  assert.equal(partial.building.upper['2'].exhibits[0].title, '新2F');
  assert.equal(partial.building.upper['3'].exhibits[0].title, '旧3F');
  console.log('building checks ok');
}

const PORT = 3219;
const BASE = 'http://127.0.0.1:' + PORT;
async function multi(body) {
  const res = await fetch(BASE + '/api/multi', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const presence = (sessionId, extra = {}) => Object.assign({
  sessionId, name: 'テスト', avatar: { name: 'テスト' },
  floor: 11, zone: 'town', x: 0, y: 0, z: 10, yaw: Math.PI, moving: false,
  pitch: 0.3, camYaw: Math.PI, camDist: 6.2, firstPerson: false,
  touring: false, lastChatId: -1,
}, extra);

async function httpChecks() {
  // 同じ座標でも、街の屋外と建物2Fでは在室が見えない
  await multi(presence('zone-street-a'));
  let m = await multi(presence('zone-floor2-a',
    { zone: 'bld-central-chuo-8:2', y: 3.4 }));
  assert.ok(!(m.data.peers || []).some((p) => p.sessionId === 'zone-street-a'),
    'street peer not visible from building 2F');
  // 同じ建物・同じ階同士は見え、高さも伝わる
  m = await multi(presence('zone-floor2-b',
    { zone: 'bld-central-chuo-8:2', y: 3.4, x: 1 }));
  const peer = (m.data.peers || []).find((p) => p.sessionId === 'zone-floor2-a');
  assert.ok(peer, 'same building/floor peer visible');
  assert.equal(peer.y, 3.4);
  assert.equal(peer.zone, 'bld-central-chuo-8:2');
  // 1Fとは混ざらない
  m = await multi(presence('zone-floor1-a',
    { zone: 'bld-central-chuo-8:1', y: 0 }));
  assert.ok(!(m.data.peers || []).some((p) => p.sessionId === 'zone-floor2-a'));

  // チャットも建物・階で分かれる
  await multi(presence('zone-floor2-a',
    { zone: 'bld-central-chuo-8:2', y: 3.4, chatText: '2Fから', lastChatId: 0 }));
  m = await multi(presence('zone-floor2-b',
    { zone: 'bld-central-chuo-8:2', y: 3.4, x: 1, lastChatId: 0 }));
  assert.ok((m.data.chats || []).some((c) => c.text === '2Fから'),
    'chat delivered on same floor');
  m = await multi(presence('zone-street-a', { lastChatId: 0 }));
  assert.ok(!(m.data.chats || []).some((c) => c.text === '2Fから'),
    'chat not delivered to street');
  console.log('zone http checks ok');
}

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), DATABASE_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
try {
  layoutChecks();
  buildingChecks();
  for (let i = 0; i < 50; i++) {
    try {
      const res = await fetch(BASE + '/api/state');
      if (res.ok) break;
    } catch { /* 起動待ち */ }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  await httpChecks();
  console.log('ALL OK');
} finally {
  server.kill();
}
