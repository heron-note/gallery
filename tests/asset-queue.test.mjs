// 順次ロード仕組みの検証: 優先順位・予算・取り消し・キャッシュ上限・
// 版管理・失敗時の代替・大量登録でも初期量が増えないこと。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  AssetQueue, LruCache, PRIORITY, priorityForDistance,
  initialSelection, ASSET_MANIFEST,
} from '../public/asset-manifest.js';
import {
  stripHeavyState, spaceHasHeavy, mergePreservedSpace, sanitizeSpace,
} from '../api/_store.js';

// 距離で優先順位が決まる (近い・空が先、遠い・サンプルが後)
assert.ok(priorityForDistance(PRIORITY.near, 5) <= PRIORITY.near);
assert.ok(priorityForDistance(PRIORITY.near, 80) >= PRIORITY.far - 10);
assert.ok(PRIORITY.bootstrap < PRIORITY.near);
assert.ok(PRIORITY.near < PRIORITY.sample);
assert.ok(ASSET_MANIFEST.length >= 10);

// 優先順位順に実行される
{
  const order = [];
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  q.register({ id: 'far', priority: PRIORITY.far, load: () => { order.push('far'); return 1; } });
  q.register({ id: 'near', priority: PRIORITY.near, load: () => { order.push('near'); return 2; } });
  q.register({ id: 'sky', priority: PRIORITY.bootstrap, load: () => { order.push('sky'); return 3; } });
  q.pump(100);
  assert.deepEqual(order, ['sky', 'near', 'far']);
}

// 1ターンの処理量に上限がある (ジェネレータを少しずつ進める)
{
  let steps = 0;
  let clock = 0;
  const q = new AssetQueue({
    concurrency: 1, budgetMs: 10, now: () => clock,
  });
  const handle = q.register({
    id: 'heavy', priority: PRIORITY.near,
    load: function* () {
      for (let i = 0; i < 100; i++) { steps++; clock += 3; yield; }
      return 'done';
    },
  });
  q.pump(10);
  assert.ok(steps < 100, '1ターンで全部やらない: ' + steps);
  assert.ok(q.busy);
  for (let i = 0; i < 60 && q.busy; i++) q.pump(10);
  assert.equal(await handle.promise, 'done');
  assert.equal(steps, 100);
}

// 同時実行数の上限 (非同期)
{
  let running = 0, maxRunning = 0;
  const q = new AssetQueue({ concurrency: 2, budgetMs: 100 });
  const handles = [];
  for (let i = 0; i < 6; i++) {
    handles.push(q.register({
      id: 'async-' + i, priority: PRIORITY.background,
      load: async () => {
        running++; maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return i;
      },
    }));
  }
  q.pump(100);
  assert.ok(maxRunning <= 2, '同時実行 ' + maxRunning);
  // 残りは pump を繰り返して進める
  for (let i = 0; i < 20 && q.busy; i++) {
    await new Promise((r) => setTimeout(r, 6));
    q.pump(100);
  }
  assert.deepEqual(await Promise.all(handles.map((h) => h.promise)),
    [0, 1, 2, 3, 4, 5]);
}

// 取り消しと重複排除
{
  let loads = 0;
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  const a = q.register({ id: 'same', load: () => { loads++; return 'x'; } });
  const b = q.register({ id: 'same', load: () => { loads++; return 'y'; } });
  assert.equal(a.promise, b.promise, '同じ素材は重複して読まない');
  q.pump(100);
  assert.equal(loads, 1);
  assert.equal(await a.promise, 'x');

  const c = q.register({ id: 'cancel-me', priority: PRIORITY.far,
    placeholder: 'simple', load: () => 'never' });
  assert.equal(q.cancel('cancel-me'), true);
  assert.equal(await c.promise, 'simple', '取り消し時は簡略表示のまま');
}

// 失敗しても全体が止まらず代替表示で続く
{
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  const bad = q.register({ id: 'bad', placeholder: 'color-panel',
    load: () => { throw new Error('broken'); } });
  const good = q.register({ id: 'good', load: () => 'ok' });
  q.pump(100);
  assert.equal(await bad.promise, 'color-panel');
  assert.equal(await good.promise, 'ok');
  assert.equal(q.stats.failed, 1);
}

// キャッシュ上限と LRU、版が変わったものだけ読み直す
{
  const evicted = [];
  const cache = new LruCache({ limit: 3, onEvict: (k) => evicted.push(k) });
  cache.set('a', 1); cache.set('b', 2); cache.set('c', 3);
  assert.equal(cache.get('a'), 1);
  cache.set('d', 4);
  assert.equal(cache.size, 3);
  assert.ok(evicted.includes('b'), '古いものから捨てる');
  assert.equal(cache.get('a'), 1, '最近使ったものは残る');

  let loads = 0;
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  const load = () => { loads++; return 'v' + loads; };
  q.register({ id: 'versioned', kind: 'surface', version: 1, load });
  q.pump(100);
  const again = q.register({ id: 'versioned', kind: 'surface', version: 1, load });
  assert.equal(again.cached, true, '同じ版はキャッシュ再利用');
  assert.equal(loads, 1);
  q.register({ id: 'versioned', kind: 'surface', version: 2, load });
  q.pump(100);
  assert.equal(loads, 2, '版が変わったら読み直す');
}

// 移動で優先順位が付け替わる
{
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  q.register({ id: 'cell-a', priority: PRIORITY.near, distance: 80,
    load: () => 'a' });
  q.register({ id: 'cell-b', priority: PRIORITY.near, distance: 10,
    load: () => 'b' });
  assert.equal(q.sortedPending()[0].id, 'cell-b', '近いものが先');
  q.reprioritize((task) => task.id === 'cell-a' ? 5 : 90);
  assert.equal(q.sortedPending()[0].id, 'cell-a', '移動後は新しく近いものが先');
}

// 大量登録しても初期表示までに読む量が増えない
{
  const focus = { x: 0, z: 0 };
  const makeCatalog = (n) => {
    const entries = [
      { id: 'sky:basic', priority: PRIORITY.bootstrap },
      { id: 'town:core', priority: PRIORITY.bootstrap },
    ];
    for (let i = 0; i < n; i++) {
      // 街の外側へ粗雑に大量追加された想定 (遠い地区・家具・衣服等)
      entries.push({
        id: 'bulk-' + i, priority: PRIORITY.near,
        x: 120 + (i % 200), z: 120 + Math.floor(i / 200) * 12,
      });
    }
    // 近くの家は数棟だけ
    for (let i = 0; i < 6; i++) {
      entries.push({ id: 'near-' + i, priority: PRIORITY.near,
        x: i * 4 - 10, z: 12 });
    }
    return entries;
  };
  const small = initialSelection(makeCatalog(50), focus);
  const huge = initialSelection(makeCatalog(20000), focus);
  assert.equal(huge.length, small.length,
    '素材を大量登録しても初期量は増えない');
  assert.ok(huge.length <= 10);

  // キューへ大量登録しても、1ターンの処理は予算内に収まる
  let clock = 0;
  const q = new AssetQueue({ concurrency: 2, budgetMs: 6, now: () => clock });
  for (let i = 0; i < 5000; i++) {
    q.register({
      id: 'bulk-q-' + i, priority: PRIORITY.background + (i % 30),
      load: function* () { clock += 2; yield; clock += 2; return i; },
    });
  }
  const turn = q.pump(6);
  assert.ok(turn.turnMs <= 12, '1ターンが予算近辺で止まる: ' + turn.turnMs);
  assert.ok(q.pendingCount > 4000, '残りは後回しのまま');
}

// ブートストラップ取得: アップロード本体を外し、有無だけ残す
{
  const heavy = 'data:image/png;base64,' + 'A'.repeat(5000);
  const state = {
    rooms: {
      '01': {
        name: '家', bgm: { title: '曲', url: '', dataUrl: heavy },
        exhibits: [{ title: '展示', url: '', imageUrl: '', dataUrl: heavy, color: '#fff' }],
        building: { floors: 2, upper: { '2': {
          bgm: { title: '', url: '', dataUrl: heavy },
          exhibits: [{ title: '上', dataUrl: heavy }],
        } } },
      },
    },
    booths: {},
  };
  const stripped = stripHeavyState(state);
  const json = JSON.stringify(stripped);
  assert.ok(!json.includes('AAAA'), '本体が初期取得に入らない');
  assert.equal(stripped.rooms['01'].bgm.hasDataUrl, true);
  assert.equal(stripped.rooms['01'].exhibits[0].hasDataUrl, true);
  assert.equal(spaceHasHeavy(stripped.rooms['01']), true);
  assert.ok(state.rooms['01'].bgm.dataUrl.length > 1000, '元データは壊さない');

  // 本体なしのまま保存されても素材が消えない (hasDataUrl で復元)
  const existing = sanitizeSpace({
    name: '家',
    bgm: { title: '曲', url: '', dataUrl: 'data:audio/mpeg;base64,QUJD' },
    exhibits: [{ title: '展示', dataUrl: 'data:image/png;base64,QUJD' }],
  });
  const incoming = sanitizeSpace({
    name: '家',
    bgm: { title: '曲', url: '', dataUrl: '', hasDataUrl: true },
    exhibits: [{ title: '展示', dataUrl: '', hasDataUrl: true }],
  });
  const merged = mergePreservedSpace(existing, incoming);
  assert.ok(merged.bgm.dataUrl.includes('QUJD'), 'BGM本体が消えない');
  assert.ok(merged.exhibits[0].dataUrl.includes('QUJD'), '画像本体が消えない');
  // 本体を読み込んで削除した場合は消える
  const deleted = sanitizeSpace({
    name: '家', bgm: { title: '曲', url: '', dataUrl: '' }, exhibits: [],
  });
  const mergedDeleted = mergePreservedSpace(existing, deleted);
  assert.equal(mergedDeleted.bgm.dataUrl, '', '意図した削除は通る');
}


// 近いものだけ読み込む: 遠いものは開始せず、近づくと再開する
{
  const loaded = [];
  const q = new AssetQueue({ concurrency: 2, budgetMs: 100 });
  const far = q.register({
    id: 'far-house', priority: PRIORITY.near, distance: 90, loadRadius: 44,
    position: { x: 90, z: 0 },
    load: () => { loaded.push('far'); return 'far'; },
  });
  q.register({
    id: 'near-house', priority: PRIORITY.near, distance: 10, loadRadius: 44,
    load: () => { loaded.push('near'); return 'near'; },
  });
  q.pump(100);
  assert.deepEqual(loaded, ['near'], '遠い家は近づく前に読まない');
  assert.equal(q.busy, false, '遠方だけ残っても操作待ちにしない');
  assert.equal(q.deferredCount, 1);
  q.reprioritize((task) => task.id === 'far-house' ? 20 : Infinity);
  assert.equal(q.busy, true, '近づいたら読み込み対象に戻る');
  q.pump(100);
  assert.equal(await far.promise, 'far');
  assert.deepEqual(loaded, ['near', 'far']);
  assert.equal(q.deferredCount, 0);
}

// 無応答の非同期素材が同時実行枠を塞がず、後続が進む
{
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  const stuck = q.register({
    id: 'stuck', priority: PRIORITY.near, timeoutMs: 5,
    placeholder: 'color-panel', load: () => new Promise(() => {}),
  });
  const next = q.register({
    id: 'after-stuck', priority: PRIORITY.visible,
    load: () => 'ok',
  });
  q.pump(100);
  assert.equal(await stuck.promise, 'color-panel');
  q.pump(100);
  assert.equal(await next.promise, 'ok');
  assert.equal(q.stats.timedOut, 1);
  assert.equal(q.busy, false);
}

// アプリ側も近いものだけを対象にしている
{
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /detailRadius: 24, furnitureRadius: 20/);
  assert.match(app, /detailRadius: 30, furnitureRadius: 26/);
  assert.match(app, /start \+= 3, chunk\+\+/);
  assert.doesNotMatch(app, /dist <= 95/);
  assert.doesNotMatch(app, /queueSkyDetail\(PRIORITY\.background\);\s+queueNpcs\(\);\s+queueWalkers\(\);/);
  assert.match(app, /pendingTownDetails\.push/);
  assert.match(app, /loadRadius: QUALITY\.detailRadius/);
}

// 移動中は生成単位と開始を1フレームに1つだけにする
{
  let clock = 0;
  const q = new AssetQueue({ concurrency: 2, budgetMs: 2, now: () => clock });
  for (let i = 0; i < 4; i++) {
    q.register({
      id: 'chunk-' + i, priority: PRIORITY.near + i,
      load: function* () {
        for (let j = 0; j < 10; j++) { clock += 8; yield; }
        return i;
      },
    });
  }
  const turn = q.pump(2, { maxSteps: 1, maxStarts: 1 });
  assert.equal(turn.steps, 1);
  assert.equal(turn.starts, 1);
  assert.equal(turn.turnMs, 8, '大きな生成単位は1つだけ');
  assert.equal(q.activeCount, 1);
  for (let i = 0; i < 100 && q.busy; i++) {
    q.pump(2, { maxSteps: 1, maxStarts: 1 });
  }
  assert.equal(q.busy, false, '全部ロードは途切れず終わる');
}

// 大量登録でも進捗通知と並べ替えを登録ごとに繰り返さない
{
  let progress = 0;
  const q = new AssetQueue({
    concurrency: 1, budgetMs: 2, onProgress: () => progress++,
  });
  for (let i = 0; i < 5000; i++) {
    q.register({
      id: 'bulk-progress-' + i, priority: PRIORITY.background + (i % 30),
      load: function* () { yield; return i; },
    });
  }
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(progress <= 2, '進捗通知をまとめる: ' + progress);
  const turn = q.pump(2, { maxSteps: 1, maxStarts: 1 });
  assert.equal(turn.steps, 1);
  assert.ok(q.pendingCount > 4000, '遠い・後回しは待機のまま');
}

// 集中モード: アバター設定中は裏側を止め、サンプルだけ進める
{
  const loaded = [];
  const q = new AssetQueue({ concurrency: 1, budgetMs: 100 });
  q.register({ id: 'town:cell:1', priority: PRIORITY.near,
    load: function* () { loaded.push('town-1'); yield; loaded.push('town-2'); return 1; } });
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  assert.deepEqual(loaded, ['town-1'], '裏側の生成が始まっている');
  q.setFocus((task) => task.id.startsWith('avatar-thumb:'));
  const thumb = q.register({ id: 'avatar-thumb:a', priority: PRIORITY.bootstrap,
    load: () => { loaded.push('thumb'); return 'img'; } });
  q.register({ id: 'town:cell:2', priority: PRIORITY.near,
    load: () => { loaded.push('town-new'); return 2; } });
  q.pump(100);
  assert.equal(await thumb.promise, 'img');
  assert.deepEqual(loaded, ['town-1', 'thumb'],
    '集中中は裏側を開始も継続もしない');
  assert.equal(q.busy, false, 'サンプルが済めば待ち表示にしない');
  q.setFocus(null);
  q.pump(100);
  assert.ok(loaded.includes('town-2') && loaded.includes('town-new'),
    '閉じたら裏側の読み込みが再開する');
}

// 全体の一時停止: ログイン切り替え中は開始・継続・非同期完了の
// 反映を止め、再開後は近いものから進める。重なった停止は数だけ再開する。
{
  const loaded = [];
  const q = new AssetQueue({ concurrency: 2, budgetMs: 100 });
  let resolveAsync;
  const asyncHandle = q.register({
    id: 'login-pause-async', priority: PRIORITY.near,
    load: () => new Promise((resolve) => { resolveAsync = resolve; }),
  });
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  const generator = q.register({
    id: 'login-pause-generator', priority: PRIORITY.near,
    load: function* () {
      loaded.push('generator-1'); yield;
      loaded.push('generator-2'); yield;
      loaded.push('generator-3'); return 'generator';
    },
  });
  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  assert.deepEqual(loaded, ['generator-1']);
  assert.equal(q.activeCount, 2, '生成と非同期が実行中');

  q.pause();
  q.pause();
  const far = q.register({
    id: 'login-pause-far', priority: PRIORITY.near, distance: 30,
    loadRadius: 44, position: { x: 30, z: 0 },
    load: () => { loaded.push('far'); return 'far'; },
  });
  const near = q.register({
    id: 'login-pause-near', priority: PRIORITY.near, distance: 30,
    loadRadius: 44, position: { x: 3, z: 0 },
    load: () => { loaded.push('near'); return 'near'; },
  });
  let asyncApplied = false;
  asyncHandle.promise.then(() => { asyncApplied = true; });
  resolveAsync('async');
  await new Promise((r) => setTimeout(r, 0));
  const pausedTurn = q.pump(100);
  assert.equal(pausedTurn.paused, true);
  assert.equal(pausedTurn.steps, 0, '停止中は生成を継続しない');
  assert.equal(pausedTurn.starts, 0, '停止中は新規開始しない');
  assert.deepEqual(loaded, ['generator-1']);
  assert.equal(asyncApplied, false, '非同期完了の反映も再開まで止める');
  assert.equal(q.busy, false, '停止中は読み込み中表示にしない');
  assert.equal(q.summary().deferredFinishes, 1);

  q.resume();
  assert.equal(q.paused, true, '重なった停止は1回の再開では解けない');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asyncApplied, false);
  q.reprioritize((task) => task.position
    ? Math.hypot(task.position.x, task.position.z) : Infinity);
  q.resume();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(asyncApplied, true, '再開後に非同期完了を反映する');
  assert.equal(await asyncHandle.promise, 'async');

  q.pump(100, { maxSteps: 1, maxStarts: 1 });
  assert.deepEqual(loaded, ['generator-1', 'generator-2'],
    '再開後は開始済み生成から進める');
  for (let i = 0; i < 10 && q.busy; i++) {
    q.pump(100, { maxSteps: 1, maxStarts: 1 });
  }
  assert.equal(await generator.promise, 'generator');
  assert.equal(await near.promise, 'near');
  assert.equal(await far.promise, 'far');
  assert.ok(loaded.indexOf('near') < loaded.indexOf('far'),
    '再開後は近いものを先に読む');
  assert.ok(q.stats.pausedTurns >= 1);
  assert.equal(q.stats.deferredFinishes, 1);
}

console.log('asset-queue tests passed');
