// 文脈で変わるロード順、天候表示と見た目の一致、
// キャラメイク未保存下書き、展示プレビューの回帰テスト。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AssetQueue, PRIORITY } from '../public/asset-manifest.js';
import {
  WEATHER_SEGMENT_MS, WEATHER_TRANSITION_MS,
  weatherAt, weatherVisualState, skyStateAt,
} from '../public/sky-time.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const segment = (start, end) => {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'segment missing: ' + start);
  return app.slice(a, b);
};

// 家に入ると家の中のもの全部が背景より先になり、出ると後ろへ戻る。
{
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  const order = [];
  const gen = (id) => function* () {
    order.push(id + ':1');
    yield;
    order.push(id + ':2');
    return id;
  };
  q.register({ id: 'town-cell', priority: 10,
    meta: { kind: 'town-cell' }, load: gen('town-cell') });
  q.register({ id: 'interior-01', priority: 10,
    meta: { kind: 'interior', spaceKind: 'room', spaceId: '01' },
    load: gen('interior-01') });
  q.register({ id: 'exhibit-01', priority: 10,
    meta: { kind: 'exhibit-image', spaceKind: 'room', spaceId: '01', index: 0 },
    load: () => { order.push('exhibit-01'); return 'img'; } });
  q.register({ id: 'bgm-01', priority: 10,
    meta: { kind: 'bgm', spaceKind: 'room', spaceId: '01' },
    load: () => { order.push('bgm-01'); return 'bgm'; } });
  q.register({ id: 'full-01', priority: 10,
    meta: { kind: 'space-full', spaceKind: 'room', spaceId: '01' },
    load: () => { order.push('full-01'); return 'full'; } });

  // 背景生成を1単位だけ始めた状態から入室する。
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  assert.deepEqual(order, ['town-cell:1']);
  q.reorder((task) => {
    const meta = task.meta || {};
    if (meta.spaceId === '01' && meta.kind === 'interior') return -140;
    if (meta.spaceId === '01' && meta.kind === 'space-full') return -150;
    if (meta.spaceId === '01' && meta.kind === 'exhibit-image') return -145;
    if (meta.spaceId === '01' && meta.kind === 'bgm') return -125;
    return 45;
  }, 'entered-house');
  assert.deepEqual(q.sortedPending().map((t) => t.id),
    ['full-01', 'exhibit-01', 'interior-01', 'bgm-01']);
  assert.equal(q.hasContextWork(), true);
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  assert.deepEqual(order, ['town-cell:1', 'full-01'],
    '開始済み背景生成より入った家の本体・展示を割り込ませる');
  assert.ok(q.stats.preemptions >= 1);
  for (let i = 0; i < 10 && q.busy; i++) {
    q.pump(100, { maxSteps: 1, maxStarts: 1 });
  }
  assert.deepEqual(order, [
    'town-cell:1', 'full-01', 'exhibit-01',
    'interior-01:1', 'interior-01:2', 'bgm-01', 'town-cell:2',
  ]);

  // 家を出たら残りの家素材は後ろへ、キャラメイク中だけサンプルが先頭。
  const q2 = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  q2.register({ id: 'house', priority: -130,
    meta: { kind: 'exhibit-image', spaceKind: 'room', spaceId: '01' },
    load: () => 'house' });
  q2.register({ id: 'near', priority: 10,
    meta: { kind: 'town-cell' }, load: () => 'near' });
  q2.register({ id: 'thumb', priority: 90,
    meta: { kind: 'avatar-thumb' }, load: () => 'thumb' });
  q2.reorder((task) => task.meta.kind === 'avatar-thumb' ? -120 : 160,
    'avatar-settings-open');
  assert.equal(q2.sortedPending()[0].id, 'thumb');
  q2.reorder((task) => task.meta.kind === 'avatar-thumb' ? 130
    : task.meta.kind === 'town-cell' ? 10 : 90, 'left-house');
  assert.deepEqual(q2.sortedPending().map((t) => t.id),
    ['near', 'house', 'thumb']);
}

// 非同期の文脈素材は背景で同時実行枠が埋まっていても開始できる。
{
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  let release;
  const started = [];
  q.register({ id: 'background', priority: 50,
    load: () => new Promise((resolve) => { release = resolve; }) });
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  q.register({ id: 'house-full', priority: -135,
    meta: { kind: 'space-full', spaceKind: 'room', spaceId: '01' },
    load: async () => { started.push('house-full'); return 'full'; } });
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  assert.deepEqual(started, ['house-full']);
  release('background');
  await new Promise((resolve) => setTimeout(resolve, 0));
}

// 停止中に終わった非同期素材も、再開時は文脈順に反映される。
{
  const q = new AssetQueue({ concurrency: 2, budgetMs: 100 });
  const done = [];
  q.register({ id: 'background', priority: 50,
    load: async () => { done.push('background'); return 1; } });
  q.register({ id: 'house', priority: -130,
    load: async () => { done.push('house'); return 2; } });
  q.pause();
  q.pump(100);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(done, [], '停止中は開始しない');
  q.resume();
  q.pump(100);
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(done, ['house', 'background']);
}

// 天候: 純粋な雪・雨・霧・曇り・晴れで表示と見た目の要否が一致する。
{
  const t0 = Date.UTC(2026, 11, 20, 0, 0, 0);
  const pure = {};
  for (let i = 0; i < 5000 && Object.keys(pure).length < 5; i++) {
    const at = t0 + i * WEATHER_SEGMENT_MS;
    const w = weatherAt(at);
    if (!w.transitioning && !pure[w.dominant]) pure[w.dominant] = w;
  }
  assert.deepEqual(Object.keys(pure).sort(),
    ['clear', 'cloudy', 'fog', 'rain', 'snow']);
  const snow = weatherVisualState(pure.snow);
  assert.equal(pure.snow.label, '雪');
  assert.equal(snow.snow, 1);
  assert.equal(snow.needsSnow, true);
  assert.equal(snow.needsRain, false);
  assert.equal(snow.needsClouds, true);
  const rain = weatherVisualState(pure.rain);
  assert.equal(pure.rain.label, '雨');
  assert.equal(rain.rain, 1);
  assert.equal(rain.needsRain, true);
  assert.equal(rain.needsSnow, false);
  const fog = weatherVisualState(pure.fog);
  assert.equal(pure.fog.label, '霧');
  assert.equal(fog.fog, 1);
  assert.equal(fog.needsClouds, true);
  const cloudy = weatherVisualState(pure.cloudy);
  assert.equal(pure.cloudy.label, '曇り');
  assert.ok(cloudy.cloud > 0.8 && cloudy.needsClouds);
  assert.equal(cloudy.rain, 0);
  assert.equal(cloudy.snow, 0);
  const clear = weatherVisualState(pure.clear);
  assert.equal(pure.clear.label, '晴れ');
  assert.equal(clear.rain, 0);
  assert.equal(clear.snow, 0);
  assert.equal(clear.fog, 0);
  assert.equal(clear.needsRain, false);
  assert.equal(clear.needsSnow, false);

  // 移り変わりの途中は表示にも両方を出し、降っているものと食い違わせない。
  let transition = null;
  for (let i = 0; i < 20000 && !transition; i++) {
    const at = t0 + i * 10000;
    const w = weatherAt(at);
    if (w.transitioning && (w.from === 'snow' || w.to === 'snow')) {
      transition = w;
    }
  }
  assert.ok(transition, '雪への移り変わりが見つかる');
  assert.ok(transition.label.includes('雪'));
  assert.ok(transition.label.includes('→'));
  assert.ok(transition.snow > 0.02 && transition.snow < 0.98);
  assert.equal(weatherVisualState(transition).needsSnow, true);
  assert.ok(WEATHER_TRANSITION_MS > 0);
}

// 天候表現は星空詳細の後回し生成に含めず、そのフレームで用意する。
{
  const skyDetail = segment('function* buildSkyDetail() {', 'const sunDisc =');
  assert.ok(!skyDetail.includes('buildClouds()'));
  assert.ok(!skyDetail.includes('buildPrecipitation'));
  assert.ok(app.includes('function ensureWeatherVisuals(weather)'));
  assert.ok(app.includes('ensureWeatherVisuals(w);'));
  assert.ok(app.includes('weatherVisualStats'));
  assert.ok(app.includes("kind === 'weather-visual'"));
}

// キャラメイク下書きはプレビューだけ。保存時だけ自キャラへ適用する。
{
  const settings = segment('function openAvatarSettings() {',
    "$('btnAvatar').addEventListener('click', openAvatarSettings);");
  const apply = segment('  const applyCfg = () => {', '  const renderPickers = () => {');
  assert.ok(apply.includes('setPreviewAvatar(cfg);'));
  assert.ok(!apply.includes('state.avatar ='));
  assert.ok(!apply.includes('refreshPlayerAvatar();'));
  assert.ok(!apply.includes('bootPersonalDirty'));
  const submit = settings.slice(settings.indexOf("form.addEventListener('submit'"));
  assert.ok(submit.includes('state.avatar = Object.assign({}, cfg);'));
  assert.ok(submit.includes('refreshPlayerAvatar();'));
  assert.ok(submit.includes('saveState(true);'));
}

// 展示プレビュー: hasDataUrl・リンクだけでも枠を作り、空枠は作らない。
// 入った階の額縁は床・壁・家具より先に作る。
{
  assert.ok(app.includes('ex.hasDataUrl'));
  assert.ok(app.includes('function refreshExhibitPreviewsForSpace(kind, id)'));
  assert.ok(app.includes('function queueLoadContextTargetAssets()'));
  assert.ok(app.includes("setModalLoadContext('exhibit', ref.kind, ref.id"));
  assert.ok(app.includes("setModalLoadContext('edit', kind, id, floor);"));
  const interior = segment('function* buildTownInterior(plot, onGroup) {',
    'const townInteriorQueued = new Set();');
  const frames = interior.indexOf('makeExhibitFrame(ex, 1.7, 1.28');
  const room = interior.indexOf('yield* addInteriorRoom');
  const furniture = interior.indexOf('yield* addFurniture');
  assert.ok(frames >= 0 && frames < room && room < furniture,
    '展示額縁→室内→家具の順');
  assert.ok(interior.includes('if (!exhibitHasContent(ex)) return;'));
  assert.ok(interior.includes('preferredFloor'));
  assert.ok(app.includes('assetQueue.hasContextWork()'));
  assert.ok(PRIORITY.context < 0);
}


// 仮画像で止まらない: 失敗・タイムアウト後の遅着・再入室/繰り上げ・
// 本体取得失敗・展示差し替えの全てで実物へ差し替わる経路を持つ。
for (const needle of [
  'scheduleExhibitPreviewRetry(frameState',
  'applyExhibitTexture(frameState, tex, src)',
  'for (const other of [...exhibitPreviewFrames])',
  'assetQueue.pending.get(taskId)',
  'frameState.loadingSrc = \'\';',
  'frameState.watchdogTimer = setTimeout',
  'fullSpaceLoaded.delete(key)',
  'frameState.loadedSrc !== src',
  'exhibitFrameInScene(frameState)',
]) assert.ok(app.includes(needle), needle);
const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
assert.match(css, /#loadChip\{[^}]*top:calc\(220px/);
assert.doesNotMatch(css, /#loadChip\{[^}]*bottom:/);
assert.match(css, /@media \(max-width:640px\)\{\n  #loadChip\{top:calc\(208px/);

// クリスマスステージの常時雪: どの時刻でも表示・量・見た目が雪で一致し、
// 通常ステージでは通常天候へ戻る。
for (let i = 0; i < 40; i++) {
  const t = i * WEATHER_SEGMENT_MS + 12345;
  const w = weatherAt(t, 'snow');
  assert.equal(w.label, '雪'); assert.equal(w.snow, 1);
  assert.equal(w.rain, 0); assert.equal(w.transitioning, false);
  const v = weatherVisualState(w);
  assert.equal(v.needsSnow, true); assert.equal(v.needsRain, false);
  assert.equal(v.forced, true);
  assert.equal(skyStateAt(t, 'snow').weather.label, '雪');
}
assert.ok(app.includes("seasonalStage === 'christmas' ? 'snow' : ''"));
// 室内では屋外の雨・雪・霧を持ち込まない。ベランダ／屋上は屋外扱い。
for (const needle of [
  'const indoorWeatherSuppressed = !!(weatherInside && !weatherInside.area);',
  'scene.fog.near = 1000;',
  'scene.fog.far = 2000;',
  'updatePrecip(rainPoints, indoorWeatherSuppressed ? 0 : w.rain, 17, 0);',
  'updatePrecip(snowPoints, indoorWeatherSuppressed ? 0 : w.snow, 2.6, 0.55);',
  'weatherVisualStats.indoorWeatherSuppressed = indoorWeatherSuppressed;',
]) assert.ok(app.includes(needle), needle);
// すぐに到達できない位置・入っていない室内は読み込まない。
for (const needle of [
  '入っていない室内は、近くを通るだけでは読み込まない',
  '遠くの展示・入っていない室内の展示は読み込まない',
  'dist <= QUALITY.detailRadius) {',
  'assetQueue.cancelWhere((task) => {',
  'loadScope: () => {',
]) assert.ok(app.includes(needle), needle);
assert.ok(!app.includes('dist <= 54'));
for (const needle of [
  'arm.rotation.x = swing * 0.58 * sign',
  'base.z + swing * 0.052 * sign',
  'base.z + swing * 0.058 * sign',
  'Math.max(0, Math.sin(at.phase * sign)) * 0.038',
]) assert.ok(app.includes(needle), needle); // omochi limbs
for (const needle of [
  "extPreset.addEventListener('change'",
  '展示・BGM・家具はそのまま残ります',
  'furnitureMenuVariant',
  'data-palette-existing-variant',
  'furnitureVariantOf(item)',
  'function outdoorAreasOf(data, plot, resolvedParts)',
  "label: 'ベランダ'",
  "label: '屋上テラス'",
  '手すりの外へは出られない',
  'ceilingOpening: f < floors ||',
]) assert.ok(app.includes(needle), needle); // cafe furniture variants terrace
assert.ok(css.includes('#toast{position:fixed;left:50%;top:calc(256px + env(safe-area-inset-top));transform:translateX(-50%);z-index:60;'),
  'toast above modal');
console.log('load-context/weather checks ok'); // forced snow / load scope
