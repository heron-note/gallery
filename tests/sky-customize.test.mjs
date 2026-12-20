// アプリ内時間・天候と、家カスタマイズ (形・家具・部品) の検証。
// 実アカウント・実DBは使わない。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  APP_DAY_MS, appTimeAt, skyStateAt, weatherAt,
} from '../public/sky-time.js';
import {
  sanitizeExterior, sanitizeFurniture, sanitizeHouseShape,
  sanitizeSpace, mergePreservedSpace,
} from '../api/_store.js';

function skyChecks() {
  // 実時間1時間 = アプリ内1日。周期が正確で、全ユーザー同じ計算になる。
  const t0 = Date.UTC(2026, 11, 18, 0, 0, 0);
  assert.equal(APP_DAY_MS, 60 * 60 * 1000);
  assert.equal(appTimeAt(t0).label, appTimeAt(t0 + APP_DAY_MS).label);
  assert.equal(appTimeAt(t0 + APP_DAY_MS / 2).hour - appTimeAt(t0).hour, 12);
  assert.deepEqual(weatherAt(t0), weatherAt(t0));
  assert.deepEqual(skyStateAt(t0 + 123456), skyStateAt(t0 + 123456));

  // 朝・昼・夕・夜で明るさとガス灯が連続変化し、急に切り替わらない
  let prev = skyStateAt(t0);
  let maxDayDelta = 0;
  let maxLampDelta = 0;
  for (let ms = 10000; ms <= APP_DAY_MS; ms += 10000) {
    const sky = skyStateAt(t0 + ms);
    maxDayDelta = Math.max(maxDayDelta, Math.abs(sky.daylight - prev.daylight));
    maxLampDelta = Math.max(maxLampDelta, Math.abs(sky.lampLevel - prev.lampLevel));
    assert.ok(sky.daylight >= 0 && sky.daylight <= 1);
    assert.ok(sky.lampLevel >= 0 && sky.lampLevel <= 1);
    assert.ok(sky.starVisibility >= 0 && sky.starVisibility <= 1);
    prev = sky;
  }
  assert.ok(maxDayDelta < 0.08, 'daylight delta ' + maxDayDelta);
  assert.ok(maxLampDelta < 0.08, 'lamp delta ' + maxLampDelta);

  // 昼は明るく灯りは消え、夜は暗くガス灯と星が見える
  let noon = null;
  let midnight = null;
  for (let d = 0; d < 60 && (!noon || !midnight); d++) {
    const n = skyStateAt(t0 + d * APP_DAY_MS + APP_DAY_MS / 2);
    if (!noon && n.weather.dominant === 'clear') noon = n;
    const m = skyStateAt(t0 + d * APP_DAY_MS);
    if (!midnight && m.weather.dominant === 'clear') midnight = m;
  }
  assert.ok(noon && midnight);
  assert.ok(noon.daylight > 0.75);
  assert.ok(noon.lampLevel < 0.2);
  assert.ok(midnight.daylight < 0.05);
  assert.ok(midnight.lampLevel > 0.85);
  assert.ok(midnight.starVisibility > 0.6);

  // 天候: 重み合計1、移り変わりは徐々で、晴れ・曇り・雨・雪・霧が出る
  const seen = new Set();
  for (let i = 0; i < 24 * 60; i++) {
    const w = weatherAt(t0 + i * 60000);
    const wNext = weatherAt(t0 + i * 60000 + 5000);
    seen.add(w.dominant);
    const sum = Object.values(w.weights).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-9);
    for (const key of ['cloud', 'rain', 'snow', 'fog', 'wet']) {
      assert.ok(w[key] >= 0 && w[key] <= 1, key);
      // 描画の刻み (5秒) では急変しない
      assert.ok(Math.abs(wNext[key] - w[key]) < 0.12,
        key + ' jump ' + w[key] + ' -> ' + wNext[key]);
    }
  }
  for (const id of ['clear', 'cloudy', 'rain', 'snow', 'fog']) {
    assert.ok(seen.has(id), 'weather missing: ' + id);
  }
}

function customizeChecks() {
  // 家の形: 範囲外・未知パラメータは安全な範囲に丸める
  const shape = sanitizeHouseShape({
    width: 99, depth: 1, floorHeights: [9, 1, 'x'], roofHeight: 99,
    porch: 'castle', bayWindow: 'round', tower: 'left',
    unknownThing: { evil: true }, tier: 'paid',
  });
  assert.deepEqual(shape, {
    v: 2, width: 18, depth: 12.8, floorHeights: [4.2, 2.8, 3.4],
    roofHeight: 3.4, porch: 'none', bayWindow: 'round', tower: 'left',
    tier: 'free',
  });
  assert.equal(sanitizeHouseShape(null).width, 14);
  assert.equal(sanitizeHouseShape('garbage').depth, 16);
  // 旧寸法は縦横2倍へ移行する
  assert.equal(sanitizeHouseShape({ v: 1, width: 7, depth: 8 }).width, 14);
  assert.equal(sanitizeHouseShape({ v: 1, width: 7, depth: 8 }).depth, 16);

  // 家具: 未知を捨て、同じ家具の複数配置を許し、未設定 null と
  // 「家具なし」空配列を区別する (配置対応で複数置けるようになった)
  assert.equal(sanitizeFurniture(null), null);
  assert.deepEqual(sanitizeFurniture([]), []);
  assert.deepEqual(sanitizeFurniture([
    { id: 'sofa', slot: 'back-left', tier: 'paid' },
    { id: 'sofa' }, { id: 'jacuzzi-2099' }, 'rug', null,
  ]), [
    { v: 2, uid: 'f1-sofa', id: 'sofa', slot: 'back-left', tier: 'free', variant: 'green' },
    { v: 2, uid: 'f2-sofa', id: 'sofa', slot: 'back-left', tier: 'free', variant: 'green' },
    { v: 2, uid: 'f3-rug', id: 'rug', slot: 'center', tier: 'free', variant: 'round-red' },
  ]);

  // 外観: 形・新しい部品選択・ポーチ/出窓/塔の部品列を保持する
  const ext = sanitizeExterior({
    v: 3, preset: 'house', roofStyle: 'hip',
    shape: { v: 2, width: 16, depth: 14, floorHeights: [3, 3.2, 3.4],
      roofHeight: 2, porch: 'wide', bayWindow: 'square', tower: 'right' },
    options: { door: 'single', balcony: 'iron', chimney: 'standard',
      lamp: 'gas', planter: 'none', awning: 'none' },
    parts: [
      { part: 'porch', variant: 'wide', at: [0, 0, -8], scale: [1, 1, 1], ry: 0 },
      { part: 'baywindow', variant: 'square', at: [4, 0, -8], scale: [1, 1, 1], ry: 0 },
      { part: 'tower', variant: 'segment', at: [6, 0, -7.7], scale: [1, 1, 1], ry: 0 },
    ],
  });
  assert.equal(ext.shape.width, 16);
  assert.equal(ext.shape.porch, 'wide');
  assert.equal(ext.options.door, 'single');
  assert.equal(ext.options.lamp, 'gas');
  assert.deepEqual(ext.parts.map((p) => p.part), ['porch', 'baywindow', 'tower']);
  // 形を知らない旧保存では shape は null (マージで既存を保持する)
  assert.equal(sanitizeExterior({ preset: 'house' }).shape, null);

  // 旧保存で新しいカスタムデータ (形・家具・部品選択) が消えない
  const current = sanitizeSpace({
    name: '家', occupied: true,
    exterior: {
      preset: 'house', roofStyle: 'gable',
      shape: { width: 8.2, depth: 7.2, porch: 'standard', tower: 'left' },
      options: { door: 'single', lamp: 'gas', awning: 'striped' },
    },
    interior: { floorMaterial: 'walnut', wallMaterial: 'cloth',
      furniture: [{ id: 'bed' }, { id: 'lamp' }] },
    building: { floors: 2, upper: { 2: {
      interior: { floorMaterial: 'parquet', wallMaterial: 'plaster',
        furniture: [{ id: 'bookshelf' }] },
      exhibits: [{ title: '2F作品' }],
    } } },
    exhibits: [{ title: '作品' }],
  });
  const oldSave = sanitizeSpace({
    name: '家', occupied: true,
    exterior: { preset: 'house', roofStyle: 'gable',
      options: { awning: 'standard', window: 'standard', fence: 'wood' } },
    interior: { floorMaterial: 'walnut', wallMaterial: 'cloth' },
    building: { floors: 2, upper: { 2: {
      interior: { floorMaterial: 'parquet', wallMaterial: 'plaster' },
      exhibits: [{ title: '2F作品' }],
    } } },
    exhibits: [{ title: '作品' }],
  });
  const merged = mergePreservedSpace(current, oldSave);
  assert.equal(merged.exterior.shape.width, 16.4); // 旧8.2mが2倍へ移行
  assert.equal(merged.exterior.shape.tower, 'left');
  assert.equal(merged.exterior.options.door, 'single');
  assert.equal(merged.exterior.options.lamp, 'gas');
  assert.equal(merged.exterior.options.awning, 'standard');
  assert.deepEqual(merged.interior.furniture.map((f) => f.id), ['bed', 'lamp']);
  assert.deepEqual(
    merged.building.upper['2'].interior.furniture.map((f) => f.id),
    ['bookshelf']);
  assert.equal(merged.exhibits[0].title, '作品');

  // 「家具なし」を明示した保存では既存家具が復活しない
  const cleared = sanitizeSpace({
    name: '家', occupied: true,
    interior: { floorMaterial: 'walnut', wallMaterial: 'cloth', furniture: [] },
    exhibits: [{ title: '作品' }],
  });
  assert.deepEqual(mergePreservedSpace(current, cleared).interior.furniture, []);

  // クライアント側の入口: 無料表示・家具・形・時刻表示があり、
  // ロックや価格の表示はない
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  for (const needle of ['選んで使えます', 'FURNITURE_CATALOG',
    'shapeWidth', 'shapePorch', 'shapeBayWindow', 'shapeTower',
    'skyStateAt', 'updateServerClock', '玄関ガス灯']) {
    assert.ok(app.includes(needle), 'app.js missing: ' + needle);
  }
  assert.ok(!/(?<!ブ)ロック|有料素材を購入|購入する/.test(app));
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('skyBadge'));
}

skyChecks();
customizeChecks();
console.log('sky/customize checks ok');
console.log('ALL OK');
