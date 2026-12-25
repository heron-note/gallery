// 重さ対策 第2弾 (20261225-deployfix1) の回帰テスト。
// - 読み込みキューの非同期レーン分離 (生成に取得が塞がれない)
// - 実時間ドライバ (フレームレートに連動しない pump)
// - 展示テクスチャの2段構え (遠景・窓越しは縮小版、近距離・入室は原寸)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AssetQueue, PRIORITY } from '../public/asset-manifest.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const boot = readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8');
const indexHtml = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

// ---- AssetQueue: 非同期レーンは同期生成に塞がれない ----
{
  let clock = 0;
  const q = new AssetQueue({
    concurrency: 1, asyncConcurrency: 3, budgetMs: 1000,
    now: () => clock,
  });
  let genSteps = 0;
  const gen = q.register({
    id: 'gen', priority: PRIORITY.near,
    load: function* () {
      for (let i = 0; i < 50; i++) { genSteps++; clock += 30; yield; }
      return 'gen-done';
    },
  });
  const started = [];
  const fetches = [];
  for (let i = 0; i < 3; i++) {
    fetches.push(q.register({
      id: 'fetch-' + i, priority: PRIORITY.visible, async: true,
      load: () => { started.push(i); return new Promise(() => {}); },
    }));
  }
  q.pump(1000);
  // 同時実行1の同期枠は生成が占有しているが、取得は3件とも始まる
  assert.deepEqual(started, [0, 1, 2],
    '非同期レーンは生成中でも並列に始まる');
  assert.ok(genSteps < 50, '生成は予算内で少しずつ進む');
  void gen; void fetches;
}

// ---- AssetQueue: 非同期レーンにも上限がある ----
{
  const q = new AssetQueue({ concurrency: 1, asyncConcurrency: 2, budgetMs: 1000 });
  let running = 0, maxRunning = 0;
  const handles = [];
  for (let i = 0; i < 5; i++) {
    handles.push(q.register({
      id: 'a' + i, priority: PRIORITY.visible, async: true,
      load: async () => {
        running++; maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return i;
      },
    }));
  }
  q.pump(1000);
  for (let i = 0; i < 30 && q.busy; i++) {
    await new Promise((r) => setTimeout(r, 6));
    q.pump(1000);
  }
  assert.ok(maxRunning <= 2, '非同期レーンの同時実行は上限以内: ' + maxRunning);
  assert.deepEqual(await Promise.all(handles.map((h) => h.promise)),
    [0, 1, 2, 3, 4]);
}

// ---- AssetQueue: asyncConcurrency 未指定なら従来挙動 (同期枠と合算) ----
{
  const q = new AssetQueue({ concurrency: 1, budgetMs: 1000 });
  assert.equal(q.asyncConcurrency, 1, '未指定時は concurrency と同じ');
  let running = 0, maxRunning = 0;
  const handles = [];
  for (let i = 0; i < 3; i++) {
    handles.push(q.register({
      id: 'd' + i, priority: PRIORITY.visible, async: true,
      load: async () => {
        running++; maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return i;
      },
    }));
  }
  q.pump(1000);
  for (let i = 0; i < 30 && q.busy; i++) {
    await new Promise((r) => setTimeout(r, 6));
    q.pump(1000);
  }
  assert.equal(maxRunning, 1, '未指定時は取得も同期枠で直列になる');
  assert.deepEqual(await Promise.all(handles.map((h) => h.promise)), [0, 1, 2]);
}

// ---- app.js: 実時間ドライバと非同期レーンの配線 ----
assert.match(app, /asyncConcurrency: QUALITY\.queueAsyncConcurrency,/,
  'AssetQueue へ非同期レーン数を渡す');
assert.match(app, /queueAsyncConcurrency: 4,/, 'モバイルの非同期レーンは4');
assert.match(app, /queueAsyncConcurrency: 6,/, 'PCの非同期レーンは6');
assert.match(app, /function pumpQueueRealtime\(\)/, '実時間ドライバがある');
assert.match(app, /setInterval\(pumpQueueRealtime, 120\);/,
  '実時間ドライバは120ms周期');
assert.match(app, /const budget = Math\.min\(10, Math\.max\(2, elapsed \/ 12\)\);/,
  '実時間ドライバの予算は経過時間比例で上限あり');
assert.match(app, /async: true,\n    distance: dist,/,
  '展示プレビューは非同期レーンで登録される');

// ---- app.js: 展示テクスチャの2段構え ----
assert.match(app, /const EXHIBIT_SMALL_MAX = 480;/, '縮小版は長辺480px');
assert.match(app, /function makeExhibitTexRecord\(fullTex\)/,
  '原寸と縮小版の記録を作る');
assert.match(app, /function exhibitTierFor\(frameState, currentTier\)/,
  '枠ごとの版判定がある');
assert.match(app, /if \(ref\.window\) return 'small';/,
  '窓越しは常に縮小版');
assert.match(app, /return d > EXHIBIT_FULL_FAR_M \? 'small' : 'full';/,
  '原寸から縮小版へ戻す距離 (ヒステリシス)');
assert.match(app, /return d <= EXHIBIT_FULL_NEAR_M \? 'full' : 'small';/,
  '縮小版から原寸へ上げる距離 (ヒステリシス)');
assert.match(app, /function refreshExhibitTextureTiers\(now\)/,
  '距離変化で版を差し替える確認がある');
assert.match(app, /refreshExhibitTextureTiers\(performance\.now\(\)\);/,
  '差し替え確認は animate から呼ばれる');
assert.match(app, /assetQueue\.cacheFor\('exhibit'\)\.set\(taskId, record,/,
  'キャッシュには記録 (原寸+縮小版) を入れる');

// ---- 版数の統一 ----
{
  const versions = new Set();
  for (const m of indexHtml.matchAll(/\?v=([0-9a-z-]+)/g)) versions.add(m[1]);
  const bootVersion = /const VERSION = '([^']+)'/.exec(boot);
  assert.ok(bootVersion, 'boot.js の VERSION がある');
  versions.add(bootVersion[1]);
  const appBoot = /const BOOT_VERSION = '([^']+)'/.exec(app);
  assert.ok(appBoot, 'app.js の BOOT_VERSION がある');
  versions.add(appBoot[1]);
  for (const m of app.matchAll(/\?v=([0-9a-z-]+)/g)) versions.add(m[1]);
  assert.deepEqual([...versions], ['20261225-deployfix1'],
    '版数は 20261225-deployfix1 に統一: ' + [...versions].join(','));
}

console.log('perf-round2.test.mjs OK');
