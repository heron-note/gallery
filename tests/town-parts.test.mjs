// 街モード試作の検証: 建物部品データ形式 (未知部品・旧形式・範囲外値)、
// 街 presence (floor=11) が展示室ビルと混ざらないこと。
// 実アカウント・実DBは使わない (メモリストア + ローカルサーバー)。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sanitizeExterior, sanitizeInterior, sanitizeSpace, mergePreservedSpace,
} from '../api/_store.js';

function unitChecks() {
  // 旧形式 (色と屋根形だけ) でも読める
  const old = sanitizeExterior({
    wallColor: '#AABBCC', roofColor: '#112233', roofStyle: 'hip',
  });
  assert.equal(old.v, 3);
  assert.equal(old.wallColor, '#aabbcc');
  assert.equal(old.roofStyle, 'hip');
  assert.equal(old.parts, null);

  // 部品列: 既知部品は保持、未知部品は捨てる、範囲外は丸める
  const ext = sanitizeExterior({
    v: 3, preset: 'cafe', wallColor: '#fff0d6', roofColor: '#e07856',
    roofStyle: 'gable',
    parts: [
      { part: 'wall', variant: '', color: '', at: [0, 1.7, 8], scale: [14, 3.4, 0.2], ry: 0 },
      { part: 'awning', variant: 'striped', color: '#ff0000', at: [0, 2.62, -8.55], scale: [1, 1, 1], ry: 0 },
      { part: 'seasonal-wreath-2099', variant: 'x', at: [0, 2, -8], scale: [1, 1, 1], ry: 0 },
      { part: 'fence', variant: 'bad variant!', color: 'red', at: [99, -5, 0], scale: [99, 0, 1], ry: 99 },
      'garbage',
      null,
    ],
  });
  assert.equal(ext.preset, 'cafe');
  assert.equal(ext.parts.length, 3);
  assert.equal(ext.parts[1].variant, 'striped');
  assert.equal(ext.parts[2].variant, '');
  assert.equal(ext.parts[2].color, '');
  assert.deepEqual(ext.parts[2].at, [11, -1, 0]);
  assert.deepEqual(ext.parts[2].scale, [16, 0.1, 1]);
  assert.ok(Math.abs(ext.parts[2].ry - Math.PI) < 1e-9);

  // 質感ID: 既知は保持、未知は '' (自動割り当て) になる
  const mat = sanitizeExterior({
    wallMaterial: 'brick', roofMaterial: 'metal',
  });
  assert.equal(mat.wallMaterial, 'brick');
  assert.equal(mat.roofMaterial, 'metal');
  const matUnknown = sanitizeExterior({
    wallMaterial: 'marble-2099', roofMaterial: 'glass',
  });
  assert.equal(matUnknown.wallMaterial, '');
  assert.equal(matUnknown.roofMaterial, '');
  assert.deepEqual(sanitizeInterior({
    floorMaterial: 'parquet', wallMaterial: 'brick',
  }), { floorMaterial: 'parquet', wallMaterial: 'brick', furniture: null });
  assert.deepEqual(sanitizeInterior({
    floorMaterial: 'tatami-2099', wallMaterial: 'wallpaper-x',
  }), { floorMaterial: '', wallMaterial: '', furniture: null });
  assert.deepEqual(sanitizeInterior(null),
    { floorMaterial: '', wallMaterial: '', furniture: null });

  // 旧保存 (質感なし) で既存の質感が消えない
  const withMat = sanitizeSpace({
    name: '家', occupied: true,
    exterior: {
      preset: 'house', wallColor: '#f2ddba', roofColor: '#e07856',
      roofStyle: 'gable', wallMaterial: 'wood', roofMaterial: 'shingle',
    },
    interior: { floorMaterial: 'walnut', wallMaterial: 'cloth' },
    building: {
      floors: 2,
      upper: { 2: { interior: { floorMaterial: 'stonefloor', wallMaterial: 'brick' } } },
    },
    exhibits: [{ title: '作品' }],
  });
  const oldSave = sanitizeSpace({
    name: '家', occupied: true,
    exterior: {
      preset: 'house', wallColor: '#f2ddba', roofColor: '#e07856',
      roofStyle: 'gable',
    },
    building: { floors: 2, upper: { 2: { exhibits: [{ title: '2F' }] } } },
    exhibits: [{ title: '作品' }],
  });
  const mergedMat = mergePreservedSpace(withMat, oldSave);
  assert.equal(mergedMat.exterior.wallMaterial, 'wood');
  assert.equal(mergedMat.exterior.roofMaterial, 'shingle');
  assert.equal(mergedMat.interior.floorMaterial, 'walnut');
  assert.equal(mergedMat.interior.wallMaterial, 'cloth');
  assert.equal(mergedMat.building.upper['2'].interior.floorMaterial, 'stonefloor');
  assert.equal(mergedMat.building.upper['2'].exhibits[0].title, '2F');

  // 未知プリセット・不正色は既定へ
  const fallback = sanitizeExterior({ preset: 'castle', wallColor: 'red' });
  assert.equal(fallback.preset, 'gallery');
  assert.equal(fallback.wallColor, '#f7e3c3');

  // 部品数が多すぎても上限で切る
  const many = sanitizeExterior({
    v: 3,
    parts: Array.from({ length: 300 }, () => ({ part: 'planter', at: [0, 0, 0] })),
  });
  assert.equal(many.parts.length, 96);

  // 部屋全体の検証でも exterior が保持され、展示が消えない
  const space = sanitizeSpace({
    name: 'テスト部屋', owner: '誰か', occupied: true, sign: '看板',
    wallColor: '#efe6d8',
    exterior: {
      v: 3, preset: 'shop', wallColor: '#ddeeff', roofColor: '#445566',
      roofStyle: 'flat',
      parts: [{ part: 'roof', variant: 'flat', at: [0, 0, 0], scale: [1, 1, 1], ry: 0 }],
    },
    bgm: { title: '', url: '', dataUrl: '' },
    exhibits: [{ title: '作品', url: '', imageUrl: '', dataUrl: '', color: '#7fb3d5' }],
  });
  assert.equal(space.exterior.preset, 'shop');
  assert.equal(space.exterior.parts[0].part, 'roof');
  assert.equal(space.exhibits[0].title, '作品');
  // 家表記: 保存データは変えず表示変換する
  const appJs = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(appJs.includes("if (n === 'へろんの部屋') return 'へろんの家';"));
  assert.ok(appJs.includes("openModal('家一覧'"));
  assert.ok(!appJs.includes("openModal('建物一覧'"));
  // 看板: 板 (3.84x1.19) は文字面 (3.7x1.05) より四辺 0.07 大きい額縁で、
  // 板前面は文字面 z=-8.18 より後ろ (重なって茶色が透けない)
  const board = appJs.match(
    /shape\('box', \[0, 0, ([\d.]+)\], \[([\d.]+), ([\d.]+), ([\d.]+)\], 'fixed', \{ color: '#a87f63' \}\)/);
  assert.ok(board, 'signboard shape found');
  // 質感: 生成テクスチャと素材選択UIが入っている
  assert.ok(appJs.includes("from './surface-textures.js"));
  assert.ok(appJs.includes("sel('extWallMaterial', '外壁材'"));
  assert.ok(appJs.includes("sel('extRoofMaterial', '屋根材'"));
  assert.ok(appJs.includes("'floorMaterial', '床材'"));
  const surfJs = readFileSync(
    new URL('../public/surface-textures.js', import.meta.url), 'utf8');
  for (const id of ['brick', 'wood', 'plaster', 'stone', 'tile', 'shingle',
    'metal', 'oak', 'walnut', 'parquet', 'stonefloor', 'cloth',
    'asphalt', 'sidewalk', 'plaza', 'gravel', 'grass', 'canvas']) {
    assert.ok(surfJs.includes(id + ': {'), 'surface def: ' + id);
  }
  const [, oz, bw, bh, bt] = board.map(Number);
  const signZ = -8.18, partZ = signZ - 0.02;
  const boardFrontZ = partZ + oz - bt / 2;
  assert.ok(boardFrontZ > signZ, 'board front behind text plane');
  assert.ok(Math.abs((bw - 3.7) / 2 - 0.07) < 1e-9, 'uniform side frame');
  assert.ok(Math.abs((bh - 1.05) / 2 - 0.07) < 1e-9, 'uniform top/bottom frame');
  console.log('town unit checks ok');
}

const PORT = 3218;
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
  floor: 11, x: 0, z: 4.4, yaw: Math.PI, moving: false,
  pitch: 0.3, camYaw: Math.PI, camDist: 6.2, firstPerson: false,
  touring: false, lastChatId: -1,
}, extra);

async function httpChecks() {
  // 街 (floor=11) の在室者同士は見える。座標は街の範囲 (±80) まで通る
  await multi(presence('town-session-a', { x: 41, z: -50 }));
  let m = await multi(presence('town-session-b', { x: 40, z: -49 }));
  const peerA = (m.data.peers || []).find((p) => p.sessionId === 'town-session-a');
  assert.ok(peerA, 'town peer visible');
  assert.equal(peerA.floor, 11);
  assert.equal(peerA.x, 41);
  assert.equal(peerA.z, -50);

  // 展示室ビル (floor=1) からは街の在室者が見えない
  m = await multi(presence('building-session-a', { floor: 1, x: 0, z: 12 }));
  assert.ok(!(m.data.peers || []).some((p) => p.sessionId === 'town-session-a'));

  // 街の近距離チャットは街の相手へ届き、ビル側へは届かない
  m = await multi(presence('town-session-a', {
    x: 41, z: -50, chatText: '街からこんにちは', lastChatId: 0,
  }));
  const chatId = Math.max(0, ...((m.data.chats || []).map((c) => c.id || 0)));
  m = await multi(presence('town-session-b', { x: 40, z: -49, lastChatId: 0 }));
  assert.ok((m.data.chats || []).some((c) => c.text === '街からこんにちは'),
    'town chat delivered in town');
  m = await multi(presence('building-session-a', { floor: 1, x: 0, z: 12, lastChatId: 0 }));
  assert.ok(!(m.data.chats || []).some((c) => c.text === '街からこんにちは'),
    'town chat not delivered in building');
  assert.ok(chatId >= 0);
  console.log('town http checks ok');
}

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: { ...process.env, PORT: String(PORT), DATABASE_URL: '' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
try {
  unitChecks();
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
