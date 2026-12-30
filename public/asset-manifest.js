// 素材マニフェストと優先順位付き順次ローダー。
//
// 目的: 素材・コンテンツを大量に追加しても、初期ロードが重くならないこと。
// - 追加は原則このマニフェスト (または各カタログ) への登録だけで済ませ、
//   中心の大きなコード (app.js) を毎回触らない。
// - 読み込み/生成は AssetQueue が優先順位順に少しずつ実行する。
//   近くのもの・空の状態・操作に必要なものを先にし、遠いもの・
//   設定画面用サンプルは後回しにする。
// - 同時実行数と1ターンあたりの処理時間に上限があり、操作や描画を止めない。
// - 不要になった読み込みは取り消せる。同じ素材は重複して読まない。
// - キャッシュには上限があり、古いもの・遠いものから捨てられる。
//   版 (version) が変わった素材だけ読み直す。
// - 読み込みに失敗しても全体は止まらず、代替表示 (placeholder) で続ける。
//
// このモジュールは THREE に依存しない純粋な仕組みで、テストからも読める。
// 実際の生成関数 (loader) は呼び出し側が登録時に渡す。

export const ASSET_MANIFEST_VERSION = 5;

// 優先順位の帯。数字が小さいほど先に読む。
export const PRIORITY = {
  context: -100,  // 今の文脈で必要なもの (入った家の中・開いた画面)
  bootstrap: 0,   // 骨組み・ロード表示・基本の空・プレイヤー
  near: 10,       // プレイヤーの近くにある素材 (家・街灯・木・看板)
  visible: 20,    // 画面に出るもの
  operation: 30,  // 操作に必要なもの (入室先の室内・開いた設定画面)
  background: 50, // 余裕があるときの先読み
  far: 80,        // 遠い地区・遠景
  sample: 90,     // アバター設定用サンプル等
};

// 素材の種類ごとの既定ポリシー。新しい種類を足すときはここへ1行足す。
// cacheLimit: その種類のキャッシュ上限 (件数)。byteLimit: 目安バイト上限。
// concurrency: 同時実行の上限。distance: 距離で優先順位を決める種類か。
export const ASSET_KINDS = {
  sky:        { cacheLimit: 8,    concurrency: 1, distance: false },
  district:   { cacheLimit: 24,   concurrency: 1, distance: true },
  house:      { cacheLimit: 96,   concurrency: 1, distance: true },
  interior:   { cacheLimit: 10,   concurrency: 1, distance: true },
  street:     { cacheLimit: 64,   concurrency: 1, distance: true },
  sign:       { cacheLimit: 48,   concurrency: 1, distance: true },
  surface:    { cacheLimit: 40,   concurrency: 1, distance: false },
  exhibit:    { cacheLimit: 32,   concurrency: 2, distance: true },
  bgm:        { cacheLimit: 4,    concurrency: 1, distance: false },
  avatar:     { cacheLimit: 24,   concurrency: 1, distance: false },
  thumbnail:  { cacheLimit: 140,  concurrency: 1, distance: false },
  furniture:  { cacheLimit: 64,   concurrency: 1, distance: true },
  catalog:    { cacheLimit: 32,   concurrency: 1, distance: false },
  seasonal:   { cacheLimit: 48,   concurrency: 1, distance: true },
  generic:    { cacheLimit: 128,  concurrency: 2, distance: false },
};

// マニフェスト本体。素材を増やすときは、ここへ登録するか、
// 各カタログ (town-layout / avatar-catalog / surface-textures / town-life)
// へ定義を足す。登録だけでは初期ロードに入らない。実際に必要になった
// とき (近づいた・開いた・使った) に AssetQueue へ積まれて初めて読まれる。
// module を持つエントリは将来の動的 import 用で、初期 JS には含めない。
export const ASSET_MANIFEST = [
  { id: 'sky:basic', kind: 'sky', version: 1, priority: PRIORITY.bootstrap,
    label: '空の状態', placeholder: 'color' },
  { id: 'sky:detail', kind: 'sky', version: 1, priority: PRIORITY.background,
    label: '星空', placeholder: 'none' },
  { id: 'town:core', kind: 'district', version: 1, priority: PRIORITY.bootstrap,
    label: '広場と地面', placeholder: 'color' },
  { id: 'town:cell', kind: 'house', version: 1, priority: PRIORITY.near,
    label: '近くの家', placeholder: 'simple-house', distance: true, loadRadius: 30 },
  { id: 'town:street-furniture', kind: 'street', version: 1,
    priority: PRIORITY.near, label: '街灯と木', placeholder: 'simple-tree',
    distance: true, loadRadius: 26 },
  { id: 'town:sign', kind: 'sign', version: 1, priority: PRIORITY.near,
    label: '看板', placeholder: 'blank-board', distance: true, loadRadius: 32 },
  { id: 'town:interior', kind: 'interior', version: 1,
    priority: PRIORITY.operation, label: '室内', placeholder: 'closed-door',
    distance: true, loadRadius: 12 },
  { id: 'surface:procedural', kind: 'surface', version: 2,
    priority: PRIORITY.near, label: '質感', placeholder: 'flat-color' },
  { id: 'exhibit:image', kind: 'exhibit', version: 1,
    priority: PRIORITY.visible, label: '展示画像', placeholder: 'color-panel',
    distance: true, loadRadius: 32 },
  { id: 'bgm:track', kind: 'bgm', version: 1, priority: PRIORITY.background,
    label: 'BGM', placeholder: 'silent' },
  { id: 'avatar:body', kind: 'avatar', version: 1, priority: PRIORITY.near,
    label: 'アバター', placeholder: 'capsule' },
  { id: 'avatar:thumbnail', kind: 'thumbnail', version: 1,
    priority: PRIORITY.sample, label: 'アバターのサンプル',
    placeholder: 'label-button' },
  { id: 'seasonal:christmas', kind: 'seasonal', version: 1,
    priority: PRIORITY.visible, label: 'クリスマス飾り',
    placeholder: 'normal-stage', distance: true, loadRadius: 34 },
  { id: 'seasonal:newyear', kind: 'seasonal', version: 1,
    priority: PRIORITY.visible, label: 'お正月飾り',
    placeholder: 'normal-stage', distance: true, loadRadius: 34 },
  { id: 'catalog:avatar', kind: 'catalog', version: 1,
    priority: PRIORITY.background, label: '衣服・アクセサリー一覧',
    module: './avatar-catalog.js' },
  { id: 'catalog:town', kind: 'catalog', version: 1,
    priority: PRIORITY.bootstrap, label: '街の区画一覧',
    module: './town-layout.js' },
  { id: 'catalog:surface', kind: 'catalog', version: 2,
    priority: PRIORITY.near, label: '質感一覧',
    module: './surface-textures.js' },
  { id: 'catalog:town-life', kind: 'catalog', version: 1,
    priority: PRIORITY.near, label: '家具・樹木一覧',
    module: './town-life.js' },
];

const manifestById = new Map(ASSET_MANIFEST.map((e) => [e.id, e]));
export function manifestEntry(id) {
  return manifestById.get(id) || null;
}

// 距離から優先順位を決める。近いほど小さい (先に読む)。
// base は種類の帯。距離が遠いものは background/far へ落ちる。
export function priorityForDistance(base, distance) {
  if (!Number.isFinite(distance)) return base;
  if (distance <= 18) return Math.min(base, PRIORITY.near);
  if (distance <= 34) return Math.min(base + 6, PRIORITY.visible);
  if (distance <= 55) return Math.max(base, PRIORITY.background);
  if (distance <= 90) return Math.max(base, PRIORITY.far - 10);
  return Math.max(base, PRIORITY.far);
}

// 上限付き LRU キャッシュ。件数と目安バイトの両方で上限を持ち、
// 古いもの (最後に使われてから時間が経ったもの) から捨てる。
// dispose は捨てるときに呼ばれる (GPU テクスチャ解放など)。
export class LruCache {
  constructor({ limit = 128, byteLimit = 0, onEvict = null } = {}) {
    this.limit = Math.max(1, limit);
    this.byteLimit = byteLimit || 0;
    this.onEvict = onEvict;
    this.map = new Map(); // key -> { value, bytes, version, lastUsed }
    this.bytes = 0;
    this.clock = 0;
    this.stats = { hits: 0, misses: 0, evictions: 0, sets: 0 };
  }
  get size() { return this.map.size; }
  has(key, version) {
    const e = this.map.get(key);
    if (!e) return false;
    if (version !== undefined && e.version !== version) return false;
    return true;
  }
  get(key, version) {
    const e = this.map.get(key);
    if (!e || (version !== undefined && e.version !== version)) {
      this.stats.misses++;
      return undefined;
    }
    e.lastUsed = ++this.clock;
    this.map.delete(key);
    this.map.set(key, e);
    this.stats.hits++;
    return e.value;
  }
  set(key, value, { bytes = 0, version = 1 } = {}) {
    const old = this.map.get(key);
    if (old) {
      this.bytes -= old.bytes;
      this.map.delete(key);
      if (old.value !== value && this.onEvict) {
        try { this.onEvict(key, old.value, 'replaced'); } catch { /* ignore */ }
      }
    }
    this.map.set(key, { value, bytes, version, lastUsed: ++this.clock });
    this.bytes += bytes;
    this.stats.sets++;
    this.trim();
    return value;
  }
  delete(key, reason = 'deleted') {
    const e = this.map.get(key);
    if (!e) return false;
    this.map.delete(key);
    this.bytes -= e.bytes;
    if (this.onEvict) {
      try { this.onEvict(key, e.value, reason); } catch { /* ignore */ }
    }
    return true;
  }
  // 距離が遠いものから捨てるための補助。distanceOf(key) が大きい順に捨てる。
  evictFar(distanceOf, keepWithin) {
    let removed = 0;
    for (const key of [...this.map.keys()]) {
      const d = distanceOf(key);
      if (Number.isFinite(d) && d > keepWithin) {
        if (this.delete(key, 'far')) removed++;
      }
    }
    return removed;
  }
  trim() {
    while (this.map.size > this.limit ||
           (this.byteLimit && this.bytes > this.byteLimit && this.map.size > 1)) {
      const oldestKey = this.map.keys().next().value;
      if (oldestKey === undefined) break;
      if (!this.delete(oldestKey, 'lru')) break;
      this.stats.evictions++;
    }
  }
  clear() {
    for (const key of [...this.map.keys()]) this.delete(key, 'clear');
  }
  keys() { return [...this.map.keys()]; }
}

// 優先順位付き順次ローダー。
//
// register({ id, kind, version, priority, distance, label, load, placeholder,
//            bytes, cache }) で素材を登録する。load は
//   - 通常の関数: 戻り値 (または Promise) が素材
//   - ジェネレータ関数: yield ごとに区切って少しずつ進める (重い生成用)
// のどちらでもよい。ジェネレータは1ターンあたりの時間予算内で進み、
// 予算を超えたら次のターンへ回るので描画や操作を止めない。
//
// pump(budgetMs) を毎フレーム呼ぶ。優先順位の小さいものから、
// 同時実行数の上限まで進める。非同期 load は完了を待たずに次へ進むが、
// 同時実行数には数える。
export class AssetQueue {
  constructor({
    concurrency = 2,
    asyncConcurrency = null,
    budgetMs = 6,
    now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
    onProgress = null,
    cacheLimits = null,
  } = {}) {
    this.concurrency = Math.max(1, concurrency);
    // 非同期レーン (Promise で終わる軽い取得専用) の同時実行数。
    // 同期生成 (ジェネレータ) の枠とは別に数える。生成が長時間
    // 占有しても取得は進み、取得待ちで生成が塞がれることもない。
    // 未指定なら従来どおり同期枠と同じ数 (挙動不変)。
    this.asyncConcurrency = Math.max(1,
      asyncConcurrency === null || asyncConcurrency === undefined
        ? concurrency : asyncConcurrency);
    this.budgetMs = Math.max(1, budgetMs);
    this.now = now;
    this.onProgress = onProgress;
    this.pending = new Map();  // id -> task (未開始)
    this.active = new Map();   // id -> task (実行中)
    this.caches = new Map();   // kind -> LruCache
    this.cacheLimits = cacheLimits || {};
    this.seq = 0;
    this.stats = {
      registered: 0, completed: 0, failed: 0, cancelled: 0, timedOut: 0,
      deduped: 0, cacheHits: 0, turns: 0, maxTurnMs: 0,
      lastTurnMs: 0, maxChunkMs: 0, progressEmits: 0,
      pauses: 0, resumes: 0, pausedTurns: 0, deferredFinishes: 0,
      reorders: 0, preemptions: 0,
    };
    this.lastContext = '';
    this.currentLabel = '';
    this.focusPredicate = null; // 設定画面表示中は対象以外を進めない
    this.pauseDepth = 0; // ログイン切り替え等、最優先処理の間だけ全体を止める
    this._deferredFinishes = [];
    this.invalidatePendingCache();
    this._progressQueued = false;
  }
  invalidatePendingCache() {
    this._sortedCache = null;
    this._eligibleCache = null;
    this._eligibleIndex = 0;
    this._deferredCache = null;
  }
  // 集中モード: predicate に合う素材だけを進め、それ以外 (街・家など
  // 裏側の読み込み) は開始も継続もしない。null で通常へ戻る。
  // 既に始まっている非同期素材は止められないが、新規開始はしない。
  setFocus(predicate) {
    this.focusPredicate = typeof predicate === 'function' ? predicate : null;
    this.invalidatePendingCache();
    this.emitProgress();
  }
  isFocused(task) {
    return !this.focusPredicate || this.focusPredicate(task);
  }
  get paused() { return this.pauseDepth > 0; }
  // 全体の一時停止。重なって止めても、止めた数だけ再開するまで
  // 新規開始・ジェネレータ継続・非同期完了の反映を行わない。
  // 通信そのものは止められないため、完了結果は再開まで保持する。
  pause() {
    this.pauseDepth++;
    this.stats.pauses++;
    this.currentLabel = '';
    this.emitProgress();
    return this.pauseDepth;
  }
  resume() {
    if (this.pauseDepth <= 0) return 0;
    this.pauseDepth--;
    this.stats.resumes++;
    if (!this.paused) {
      const deferred = this._deferredFinishes.splice(0)
        .sort((a, b) => (a.task.priority - b.task.priority) ||
          (a.task.seq - b.task.seq));
      for (const item of deferred) {
        item.task.deferredFinish = false;
        this.finishNow(item.task, item.value, item.failed, item.timedOut);
      }
      this.invalidatePendingCache();
    }
    this.emitProgress();
    return this.pauseDepth;
  }
  cacheFor(kind) {
    if (!this.caches.has(kind)) {
      const policy = ASSET_KINDS[kind] || ASSET_KINDS.generic;
      const limit = this.cacheLimits[kind] || policy.cacheLimit;
      this.caches.set(kind, new LruCache({
        limit,
        byteLimit: policy.byteLimit || 0,
        onEvict: (key, value) => {
          if (value && typeof value.dispose === 'function') value.dispose();
          else if (value && value.texture &&
                   typeof value.texture.dispose === 'function') {
            value.texture.dispose();
          }
        },
      }));
    }
    return this.caches.get(kind);
  }
  // 登録。同じ id・同じ版が既にあれば重複させず、優先順位だけ上げる。
  // 戻り値は { id, promise, cancel } 。promise は素材 (失敗時は placeholder)。
  register(entry) {
    const manifest = manifestEntry(entry.manifestId || entry.id);
    const kind = entry.kind || (manifest && manifest.kind) || 'generic';
    const version = entry.version !== undefined
      ? entry.version : (manifest ? manifest.version : 1);
    const id = entry.id;
    const cache = entry.cache === false ? null : this.cacheFor(kind);
    if (cache && cache.has(id, version)) {
      this.stats.cacheHits++;
      return { id, cached: true, promise: Promise.resolve(cache.get(id, version)),
               cancel: () => false };
    }
    const existing = this.pending.get(id) || this.active.get(id);
    if (existing && existing.version === version && !existing.cancelled) {
      this.stats.deduped++;
      if (entry.meta) existing.meta = { ...existing.meta, ...entry.meta };
      if (entry.basePriority !== undefined) {
        existing.basePriority = Math.min(
          existing.basePriority, entry.basePriority);
      }
      if (entry.distance !== undefined) existing.distance = entry.distance;
      if (entry.loadRadius !== undefined) existing.loadRadius = entry.loadRadius;
      if (entry.position !== undefined) existing.position = entry.position;
      if (entry.timeoutMs !== undefined) existing.timeoutMs = entry.timeoutMs;
      // 同じ素材が今の文脈で必要になったら、登録し直しで先頭へ
      // 繰り上げる。距離換算でその繰り上げを消さない。
      if (entry.priority !== undefined) {
        existing.priority = Math.min(existing.priority, entry.priority);
      } else if (existing.priority >= 0) {
        existing.priority = existing.distance !== undefined
          ? priorityForDistance(existing.basePriority, existing.distance)
          : existing.basePriority;
      }
      this.invalidatePendingCache();
      return existing.handle;
    }
    const basePriority = entry.basePriority !== undefined
      ? entry.basePriority
      : (manifest ? manifest.priority
        : (entry.priority !== undefined && entry.priority >= 0
          ? entry.priority : PRIORITY.background));
    const task = {
      id, kind, version,
      // entry.priority は登録時点の文脈順。負の値は「今必要」として
      // 距離換算より先に置く。文脈が変われば reorder で付け替える。
      priority: entry.priority !== undefined && entry.priority < 0
        ? entry.priority
        : (entry.distance !== undefined
          ? priorityForDistance(basePriority, entry.distance)
          : (entry.priority !== undefined ? entry.priority : basePriority)),
      basePriority,
      meta: entry.meta || {},
      distance: entry.distance,
      position: entry.position || null,
      loadRadius: entry.loadRadius !== undefined
        ? entry.loadRadius : (manifest ? manifest.loadRadius : undefined),
      timeoutMs: entry.timeoutMs !== undefined ? entry.timeoutMs : 20000,
      label: entry.label || (manifest && manifest.label) || id,
      // 非同期レーン対象か (entry.async === true で宣言した取得系のみ)。
      async: entry.async === true,
      load: entry.load,
      placeholder: entry.placeholder !== undefined
        ? entry.placeholder : (manifest ? manifest.placeholder : null),
      bytes: entry.bytes || 0,
      onCancel: entry.onCancel || null,
      cache,
      seq: this.seq++,
      cancelled: false,
      generator: null,
      started: false,
      finished: false,
      deferredFinish: false,
      timer: null,
      resolve: null,
      handle: null,
    };
    task.handle = {
      id,
      cached: false,
      promise: new Promise((resolve) => { task.resolve = resolve; }),
      cancel: () => this.cancel(id),
    };
    this.pending.set(id, task);
    this.invalidatePendingCache();
    this.stats.registered++;
    this.emitProgress();
    return task.handle;
  }
  // 移動に合わせて優先順位を付け直す。distanceOf(task) が距離を返す。
  // 遠くなった未開始タスクは cancelBeyond より遠ければ取り消す。
  reprioritize(distanceOf, { cancelBeyond = Infinity } = {}) {
    let cancelled = 0;
    this.invalidatePendingCache();
    for (const task of [...this.pending.values()]) {
      const d = distanceOf(task);
      if (!Number.isFinite(d)) continue;
      task.distance = d;
      task.priority = priorityForDistance(task.basePriority, d);
      if (d > cancelBeyond && task.basePriority >= PRIORITY.background) {
        if (this.cancel(task.id)) cancelled++;
      }
    }
    return cancelled;
  }
  // 文脈が変わるたびに全体を並べ替える。scoreOf(task) が小さいほど
  // 先。有限でない値は元の優先順位と距離へ戻す。開始済みの生成も
  // 対象にし、不要になった生成は後ろへ回して今必要なものを割り込ませる。
  reorder(scoreOf, context = '') {
    this.lastContext = context || this.lastContext;
    this.stats.reorders++;
    for (const task of [...this.pending.values(), ...this.active.values()]) {
      const score = scoreOf(task);
      task.priority = Number.isFinite(score) ? score
        : (task.distance !== undefined
          ? priorityForDistance(task.basePriority, task.distance)
          : task.basePriority);
    }
    this.invalidatePendingCache();
    this.emitProgress();
    return this.sortedPending();
  }
  // 今の文脈で先頭に置かれた未開始素材があるか。移動中・モーダル中
  // でも、これだけは進めてよいかの判定に使う。
  hasContextPending() {
    return !!this.nextEligible() && this.nextEligible().priority < 0;
  }
  hasContextWork() {
    if (this.hasContextPending()) return true;
    return [...this.active.values()].some((task) =>
      this.isFocused(task) && task.priority < 0 && task.generator);
  }
  isDeferred(task) {
    // 今の文脈で必要なものは、距離上限で待機させない。
    if (task.priority < 0) return false;
    return Number.isFinite(task.loadRadius) &&
      Number.isFinite(task.distance) && task.distance > task.loadRadius;
  }
  eligiblePending() {
    if (!this._eligibleCache) {
      const sorted = this.sortedPending();
      this._eligibleCache = sorted.filter((task) =>
        !this.isDeferred(task) && this.isFocused(task));
      this._eligibleIndex = 0;
      this._deferredCache = sorted.length - this._eligibleCache.length;
    }
    return this._eligibleCache.slice(this._eligibleIndex)
      .filter((task) => this.pending.get(task.id) === task);
  }
  nextEligible() {
    if (!this._eligibleCache) this.eligiblePending();
    while (this._eligibleIndex < this._eligibleCache.length) {
      const task = this._eligibleCache[this._eligibleIndex];
      if (this.pending.get(task.id) === task) return task;
      this._eligibleIndex++;
    }
    return null;
  }
  get deferredCount() {
    if (this._deferredCache === null) this.eligiblePending();
    return this._deferredCache;
  }
  cancel(id) {
    const task = this.pending.get(id) || this.active.get(id);
    if (!task || task.cancelled) return false;
    task.cancelled = true;
    task.finished = true;
    if (task.timer) clearTimeout(task.timer);
    const wasDeferred = this.pending.has(id) && this.isDeferred(task);
    this._deferredFinishes = this._deferredFinishes
      .filter((item) => item.task !== task);
    task.deferredFinish = false;
    this.pending.delete(id);
    this.active.delete(id);
    if (wasDeferred && this._deferredCache !== null) this._deferredCache--;
    this.stats.cancelled++;
    if (task.generator && typeof task.generator.return === 'function') {
      try { task.generator.return(); } catch { /* ignore */ }
    }
    if (typeof task.onCancel === 'function') {
      try { task.onCancel(); } catch { /* ignore */ }
    }
    task.resolve(task.placeholder);
    this.emitProgress();
    return true;
  }
  cancelWhere(predicate) {
    let n = 0;
    for (const task of [...this.pending.values(), ...this.active.values()]) {
      if (predicate(task) && this.cancel(task.id)) n++;
    }
    return n;
  }
  get pendingCount() { return this.pending.size; }
  get activeCount() { return this.active.size; }
  get busy() {
    if (this.paused) return false;
    return [...this.active.values()].some((task) => this.isFocused(task)) ||
      !!this.nextEligible();
  }
  sortedPending() {
    if (!this._sortedCache) {
      this._sortedCache = [...this.pending.values()].sort((a, b) =>
        (a.priority - b.priority) || (a.seq - b.seq));
    }
    // 開始・取り消し済みは除く (並べ替えは変更時だけ)
    return this._sortedCache.filter((task) => this.pending.get(task.id) === task);
  }
  emitProgress() {
    if (!this.onProgress || this._progressQueued) return;
    this._progressQueued = true;
    const run = () => {
      this._progressQueued = false;
      const active = this.paused ? null : [...this.active.values()]
        .filter((task) => this.isFocused(task))
        .sort((a, b) => (a.priority - b.priority) || (a.seq - b.seq))[0] || null;
      const next = active || this.paused ? null : this.nextEligible();
      this.currentLabel = (active && active.label) ||
        (next && next.label) || '';
      this.stats.progressEmits++;
      try {
        this.onProgress({
          pending: this.pending.size,
          deferred: this.deferredCount,
          active: this.active.size,
          completed: this.stats.completed,
          failed: this.stats.failed,
          paused: this.paused,
          deferredFinishes: this._deferredFinishes.length,
          currentLabel: this.currentLabel,
        });
      } catch { /* 表示側の失敗で読み込みを止めない */ }
    };
    // 登録が大量に続いても通知は1回にまとめる。登録のたびに
    // 並べ替えとDOM更新をすると、それ自体がロードの重さになる。
    if (typeof queueMicrotask === 'function') queueMicrotask(run);
    else run();
  }
  finish(task, value, failed, timedOut = false) {
    if (task.finished || task.deferredFinish) return;
    if (this.paused && !task.cancelled) {
      // 非同期素材の通信が終わっても、画面への反映や後続処理は
      // 最優先処理が終わって再開するまで行わない。
      task.deferredFinish = true;
      if (task.timer) clearTimeout(task.timer);
      this._deferredFinishes.push({ task, value, failed, timedOut });
      this.stats.deferredFinishes++;
      this.emitProgress();
      return;
    }
    this.finishNow(task, value, failed, timedOut);
  }
  finishNow(task, value, failed, timedOut = false) {
    if (task.finished) return;
    task.finished = true;
    task.deferredFinish = false;
    if (task.timer) clearTimeout(task.timer);
    this.active.delete(task.id);
    this.pending.delete(task.id);
    if (task.cancelled) return;
    if (failed) {
      this.stats.failed++;
      if (timedOut) this.stats.timedOut++;
      task.resolve(task.placeholder);
    } else {
      this.stats.completed++;
      if (task.cache && value !== undefined && value !== null) {
        task.cache.set(task.id, value,
          { bytes: task.bytes, version: task.version });
      }
      task.resolve(value);
    }
    this.emitProgress();
  }
  // 1ターン分だけ進める。budgetMs を超えたら残りは次のターンへ。
  // 同期タスクとジェネレータはこの中で進み、非同期タスクは開始だけする。
  pump(budgetMs, { maxSteps = Infinity, maxStarts = Infinity } = {}) {
    const budget = budgetMs !== undefined ? budgetMs : this.budgetMs;
    const start = this.now();
    if (this.paused) {
      this.stats.pausedTurns++;
      this.stats.lastTurnMs = 0;
      return { progressed: false, paused: true, turnMs: 0, steps: 0,
               starts: 0, pending: this.pending.size,
               deferred: this.deferredCount, active: this.active.size };
    }
    this.stats.turns++;
    let progressed = false;
    let steps = 0;
    let starts = 0;
    // レーンごとの空き判定。非同期レーン (展示画像などの取得系) と
    // 同期レーン (街・室内などの生成系) は別々に数える。生成が
    // 占有していても取得は始められ、取得待ちが生成を塞がない。
    const laneHasRoom = (cand) => {
      let syncActive = 0;
      let asyncActive = 0;
      for (const task of this.active.values()) {
        if (!this.isFocused(task)) continue;
        if (task.async) asyncActive++; else syncActive++;
      }
      return cand.async
        ? asyncActive < this.asyncConcurrency
        : syncActive < this.concurrency;
    };
    // 固定順にしない。開始済み生成と未開始素材を同じ物差しで比べ、
    // 今の文脈で必要なものが後ろにあれば、背景生成を一旦置いて
    // 割り込ませる。移動中は maxSteps=1 で、大きな生成単位を
    // 1フレームに1つだけにする点は変えない。
    while (steps < maxSteps) {
      if (progressed && this.now() - start >= budget) break;
      const contextWork = [...this.pending.values(), ...this.active.values()]
        .some((task) => this.isFocused(task) && task.priority < 0);
      const activeGenerators = [...this.active.values()]
        .filter((task) => this.isFocused(task) && task.generator &&
          (!contextWork || task.priority < 0))
        .sort((a, b) => (a.priority - b.priority) || (a.seq - b.seq));
      const candidate = this.nextEligible();
      const startCandidate = (cand = candidate) => {
        // 先頭以外 (非同期レーンの先行開始) を始めても、並びの
        // インデックスはその素材が先頭のときだけ進める。
        if (this._eligibleCache &&
            this._eligibleCache[this._eligibleIndex] === cand) {
          this._eligibleIndex++;
        }
        this.pending.delete(cand.id);
        this.active.set(cand.id, cand);
        progressed = true;
        starts++;
        const anyActiveGenerator = [...this.active.values()]
          .some((task) => task !== cand && task.generator &&
            cand.priority < task.priority);
        if (anyActiveGenerator) {
          this.stats.preemptions++;
        }
        steps += this.startTask(cand, start + budget, maxSteps - steps);
      };
      // 非同期レーンの先行開始。取得系は開始コストがほぼ無く、
      // 生成の優先順位や予算消化に引きずられると展示表示が
      // 階段状に遅れる。空きがある限り、生成を進める前に
      // 開始だけ済ませる (完了は非同期に返ってくる)。
      if (starts < maxStarts) {
        const asyncCand = this.eligiblePending()
          .find((task) => task.async);
        if (asyncCand && laneHasRoom(asyncCand)) {
          startCandidate(asyncCand);
          continue;
        }
      }
      if (candidate && starts < maxStarts &&
          (!activeGenerators.length ||
           candidate.priority < activeGenerators[0].priority)) {
        const focusedActive = [...this.active.values()]
          .filter((task) => this.isFocused(task));
        const canPreemptSlot = candidate.priority < 0 ||
          (focusedActive.length &&
           candidate.priority < Math.min(
             ...focusedActive.map((task) => task.priority)));
        if (laneHasRoom(candidate) || canPreemptSlot) {
          startCandidate();
          continue;
        }
      }
      if (activeGenerators.length) {
        progressed = true;
        steps += this.stepGenerator(
          activeGenerators[0], start + budget, maxSteps - steps);
        continue;
      }
      if (!candidate || starts >= maxStarts) break;
      if (!laneHasRoom(candidate) && candidate.priority >= 0) break;
      startCandidate();
    }
    const turnMs = this.now() - start;
    this.stats.lastTurnMs = turnMs;
    if (turnMs > this.stats.maxTurnMs) this.stats.maxTurnMs = turnMs;
    return { progressed, paused: false, turnMs, steps, starts,
             pending: this.pending.size,
             deferred: this.deferredCount, active: this.active.size };
  }
  startTask(task, deadline, maxSteps = Infinity) {
    task.started = true;
    this.emitProgress();
    let result;
    const loadStart = this.now();
    try {
      result = typeof task.load === 'function' ? task.load(task) : task.load;
    } catch (err) {
      this.finish(task, null, true);
      return 1;
    }
    const loadMs = this.now() - loadStart;
    if (loadMs > this.stats.maxChunkMs) this.stats.maxChunkMs = loadMs;
    if (result && typeof result.next === 'function') {
      task.generator = result;
      return this.stepGenerator(task, deadline, maxSteps);
    }
    if (result && typeof result.then === 'function') {
      if (Number.isFinite(task.timeoutMs) && task.timeoutMs > 0) {
        task.timer = setTimeout(() => {
          // 応答のない非同期素材で同時実行枠を塞がない。遅れて来た結果は捨てる。
          this.finish(task, null, true, true);
        }, task.timeoutMs);
      }
      result.then(
        (value) => this.finish(task, value, false),
        () => this.finish(task, null, true));
      return 1;
    }
    this.finish(task, result, false);
    return 1;
  }
  stepGenerator(task, deadline, maxSteps = Infinity) {
    let steps = 0;
    try {
      while (steps < maxSteps) {
        const chunkStart = this.now();
        const step = task.generator.next();
        steps++;
        const chunkMs = this.now() - chunkStart;
        if (chunkMs > this.stats.maxChunkMs) {
          this.stats.maxChunkMs = chunkMs;
        }
        if (step.done) {
          this.finish(task, step.value, false);
          break;
        }
        if (task.cancelled || this.now() >= deadline) break;
      }
    } catch (err) {
      this.finish(task, null, true);
    }
    return steps;
  }
  // キャッシュ整理: 種類ごとに上限へ収め、遠いものを捨てる。
  trimCaches(distanceOf, keepWithin) {
    let removed = 0;
    for (const cache of this.caches.values()) {
      cache.trim();
      if (distanceOf && keepWithin !== undefined) {
        removed += cache.evictFar(distanceOf, keepWithin);
      }
    }
    return removed;
  }
  summary() {
    const caches = {};
    for (const [kind, cache] of this.caches) {
      caches[kind] = { size: cache.size, limit: cache.limit,
                       bytes: cache.bytes, evictions: cache.stats.evictions };
    }
    return {
      pending: this.pending.size,
      deferred: this.deferredCount,
      active: this.active.size,
      paused: this.paused,
      pauseDepth: this.pauseDepth,
      deferredFinishes: this._deferredFinishes.length,
      currentLabel: this.currentLabel,
      lastContext: this.lastContext,
      stats: { ...this.stats },
      caches,
      manifestVersion: ASSET_MANIFEST_VERSION,
      manifestEntries: ASSET_MANIFEST.length,
    };
  }
}

// 大量登録しても初期表示までに読む量が増えないことを示すための補助。
// 登録済みエントリのうち、初期表示 (bootstrap+near) に入るものだけを返す。
export function initialSelection(entries, focus, radius = 34) {
  return entries.filter((e) => {
    const base = e.priority !== undefined ? e.priority : PRIORITY.background;
    if (base <= PRIORITY.bootstrap) return true;
    if (focus && Number.isFinite(e.x) && Number.isFinite(e.z)) {
      const d = Math.hypot(e.x - focus.x, e.z - focus.z);
      return priorityForDistance(base, d) <= PRIORITY.visible && d <= radius;
    }
    return false;
  });
}
