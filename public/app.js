import * as THREE from 'three';
import {
  TOWN_DISTRICTS, TOWN_EXPANSION_AREAS, TOWN_MARKET_LANE_X,
  buildTownPlots, townBounds,
} from './town-layout.js?v=20261230-newyear2';
import { SURFACE_DEFS, surfaceMaterial, setSurfaceQuality, surfaceCacheStats } from './surface-textures.js?v=20261230-newyear2';
import { skyStateAt, weatherVisualState } from './sky-time.js?v=20261230-newyear2';
import {
  planStreetFurniture, treeVariant, treeArchitecture, hedgeSprayLayout,
  PLANT_ASSET_CATALOG, furnitureFootprint,
  furniturePlacementOk, furniturePlacementReason, findFurnitureSpot,
  doorTargetOpenness,
  doorStepOpenness, doorAngleOf, FURNITURE_MAX, seasonalLeafColor,
  WALKER_ROUTES, walkerPositionAt, buildTownStallSpots, HOUSE_FRONT_Z,
} from './town-life.js?v=20261230-newyear2';
import {
  AVATAR_CATALOG, normalizeAvatarCatalog, EMOTES, emoteById,
  normalizeEmoteOrder,
} from './avatar-catalog.js?v=20261230-newyear2';
import {
  AssetQueue, PRIORITY, priorityForDistance, ASSET_MANIFEST, manifestEntry,
} from './asset-manifest.js?v=20261230-newyear2';
import {
  seasonalStageAt, seasonalStageInfo,
} from './seasonal-stage.js?v=20261230-newyear2';
import {
  CHARA_PRESETS, normalizeCharaParams, charaPresetParams,
} from './chara-params.js?v=20261230-newyear2';
import { buildCharaAvatar } from './chara-avatar.js?v=20261230-newyear2';

/* ============================================================
   ブートストラップと順次ロード
   初期表示は骨組み・ロード表示・基本の空・プレイヤー周辺だけ。
   近くの素材と空の状態を先にし、遠い地区・室内の詳細・
   アバター設定用サンプルは後回しにする。素材は
   asset-manifest.js の一覧に登録し、AssetQueue が優先順位順に
   少しずつ読み込む。追加手順は README の「素材の追加と順次ロード」。
   ============================================================ */
const BOOT_VERSION = '20261230-newyear2';
const isCoarsePointer = typeof matchMedia !== 'undefined' &&
  matchMedia('(pointer: coarse)').matches;
const IS_MOBILE = isCoarsePointer || Math.min(innerWidth, innerHeight) < 640 ||
  (navigator.hardwareConcurrency || 8) <= 4;
const QUALITY = IS_MOBILE ? {
  name: 'mobile', pixelRatioCap: 1.25, shadowSize: 640, shadowRange: 30,
  starCount: 520, milkyCount: 560, nebulaCount: 5, cloudCount: 16,
  rainCount: 520, snowCount: 380, nearDetailRadius: 22,
  interiorRadius: 19, detailRadius: 24, furnitureRadius: 20,
  signRadius: 24, walkerRadius: 32, queueBudgetMs: 2.5, queueConcurrency: 1,
  queueAsyncConcurrency: 4,
  signTextureScale: 0.75,
} : {
  name: 'pc', pixelRatioCap: 2, shadowSize: 1024, shadowRange: 42,
  starCount: 950, milkyCount: 1100, nebulaCount: 9, cloudCount: 30,
  rainCount: 1100, snowCount: 800, nearDetailRadius: 30,
  interiorRadius: 26, detailRadius: 30, furnitureRadius: 26,
  signRadius: 32, walkerRadius: 42, queueBudgetMs: 4, queueConcurrency: 2,
  queueAsyncConcurrency: 6,
  signTextureScale: 1,
};
setSurfaceQuality(IS_MOBILE
  ? { sizeScale: 0.75, density: 0.55, anisotropy: 2, sharedBump: true,
      cacheLimit: 26, materialLimit: 150 }
  : { sizeScale: 1, density: 1, anisotropy: 4, sharedBump: false,
      cacheLimit: 40, materialLimit: 220 });

let bootPlayable = false;
let bootPlayableAt = 0;
function setBootProgress(value, text) {
  if (typeof window !== 'undefined' && window.__setBootProgress) {
    window.__setBootProgress(value, text);
  }
}
function finishBoot() {
  if (bootPlayable) return;
  bootPlayable = true;
  bootPlayableAt = performance.now();
  setBootProgress(100, '街に入りました');
  const overlay = document.getElementById('bootOverlay');
  // 透明な覆いを残さない。タイマー待ちの間に重いフレームが入ると
  // 入力を塞ぐため、最初の画面が出た時点で即座に取り除く。
  if (overlay) overlay.remove();
  // ロード中画面が出ている間は上部のボタンを操作できなくしてある。
  // 終わったこの時点で外し、その直後から効くようにする。
  document.body.classList.remove('booting');
  for (const id of ['topbar', 'placeActions']) {
    const el = document.getElementById(id);
    if (el) el.removeAttribute('inert');
  }
  // 本体が来る前に押された一人称切り替え・キャラメイク・メニューや、
  // 倒したままのスティック・キーをここで引き継ぐ。
  if (typeof applyEarlyInput === 'function') applyEarlyInput();
  syncLoadContextFromLocation('boot-playable');
  try { updateBgmForLocation(); } catch (e) { /* BGM開始失敗で起動を止めない */ }
  maybeRefreshSeasonalStage('boot');
  updateLoadChip();
}
let loadChipTimer = 0;
let loadChipAt = 0;
let loadChipText = '';
function updateLoadChip(force) {
  const chip = document.getElementById('loadChip');
  if (!chip) return;
  const now = performance.now();
  // 登録・完了のたびにDOMを触らない。表示は最大でも4回/秒。
  // ログイン切り替えの停止・再開だけは即座に表示へ反映する。
  if (!force && now - loadChipAt < 250) {
    clearTimeout(loadChipTimer);
    loadChipTimer = setTimeout(updateLoadChip, 260);
    return;
  }
  loadChipAt = now;
  if (!bootPlayable || !assetQueue.busy) {
    chip.classList.add('hidden');
    loadChipText = '';
    return;
  }
  const label = assetQueue.currentLabel || '近くの素材';
  const text = label + 'を読み込み中…';
  if (text !== loadChipText) {
    chip.textContent = text;
    loadChipText = text;
  }
  chip.classList.remove('hidden');
  clearTimeout(loadChipTimer);
  loadChipTimer = setTimeout(updateLoadChip, 900);
}
const assetQueue = new AssetQueue({
  concurrency: QUALITY.queueConcurrency,
  asyncConcurrency: QUALITY.queueAsyncConcurrency,
  budgetMs: QUALITY.queueBudgetMs,
  onProgress: () => updateLoadChip(),
});
// ロード順は固定しない。起動・ログイン・自キャラ切り替え・入室・
// キャラメイク・メニュー／ダイアログ・移動先の変化に合わせて、
// 今必要なものをキューの先頭へ繰り上げ、不要になったものは後ろへ
// 回す。家に入ったら、その家の中のもの全部（室内・展示プレビュー・
// 家具を含む室内生成・BGM・本体取得）を他の素材より先にする。
// 季節ステージ: 通常ステージを残し、クリスマスは別レイヤーで重ねる。
// 日本時間12月1日〜25日いっぱいまでクリスマス、26日から通常へ戻る。
// ?stage=christmas / ?stage=normal は実画面確認用。
const seasonalStageOverride = new URLSearchParams(location.search).get('stage') || '';
// 撮影専用ステージ (?stage=photo&building=01):
// 街からの導線は無く、URLを知っている人だけが入る隔離表示。
// 対象の家1軒だけを読み、その家の中の展示を最優先で実物まで
// 読み込む。編集・保存・プレゼンス接続は一切しない (OGP画像の
// 登録だけが唯一の書き込み)。パラメータが無い通常表示は不変。
const PHOTO_STAGE = seasonalStageOverride === 'photo';
const STAGE_BUILDING_PARAM = new URLSearchParams(location.search)
  .get('building') || '';
let stageRoomIdCache = '';
function stageRoomId() {
  if (stageRoomIdCache) return stageRoomIdCache;
  let id = '01';
  if (/^\d{1,3}$/.test(STAGE_BUILDING_PARAM)) {
    const plot = TOWN_PLOTS.find((p) => p.num === Number(STAGE_BUILDING_PARAM));
    if (plot) id = plot.id;
  } else if (STAGE_BUILDING_PARAM) {
    const plot = townPlotByBuildingId(STAGE_BUILDING_PARAM);
    if (plot) id = plot.id;
  }
  stageRoomIdCache = id;
  return id;
}
let seasonalStage = seasonalStageAt(Date.now(), seasonalStageOverride);
let seasonalStageCheckedAt = 0;
let seasonalStats = null;
let seasonalGroup = null;
let seasonalLightMat = null;
let seasonalCollisionCircles = [];
let loadContext = {
  reason: 'boot', insideKind: '', insideId: '', floor: 1,
  destinationKind: '', destinationId: '', destinationFloor: 1,
  modalKind: '', modalSpaceKind: '', modalSpaceId: '',
  focusX: 0, focusZ: 12,
};
let lastLoadContextStats = null;
let tourLoadDestination = null;
function loadContextTarget() {
  if (loadContext.modalSpaceKind && loadContext.modalSpaceId) {
    return { kind: loadContext.modalSpaceKind, id: loadContext.modalSpaceId,
      floor: loadContext.floor || 1, modal: true };
  }
  if (loadContext.destinationKind && loadContext.destinationId) {
    return { kind: loadContext.destinationKind,
      id: loadContext.destinationId,
      floor: loadContext.destinationFloor || 1, destination: true };
  }
  if (loadContext.insideKind && loadContext.insideId) {
    return { kind: loadContext.insideKind, id: loadContext.insideId,
      floor: loadContext.floor || 1, inside: true };
  }
  return null;
}
function contextScoreFor(taskLike) {
  const meta = taskLike.meta || {};
  const kind = meta.kind || '';
  const pos = taskLike.position || null;
  const dist = pos
    ? Math.hypot(loadContext.focusX - pos.x, loadContext.focusZ - pos.z)
    : (Number.isFinite(taskLike.distance) ? taskLike.distance : 40);
  const near = Math.min(dist, 120) * 0.1;
  // 撮影ステージでは対象の家の中身 (本体・展示・室内・BGM) だけを
  // 絶対優先にし、それ以外は最後尾へ回す。他家や公園の詳細は
  // そもそもキューへ積まないので、ここに来るのは空・質感などの
  // 共通素材だけになる。
  if (PHOTO_STAGE) {
    const isStageSpace = meta.spaceKind === 'room' &&
      String(meta.spaceId || '') === stageRoomId();
    if (isStageSpace) {
      if (kind === 'space-full') return -1000;
      if (kind === 'exhibit-image' && !meta.window) return -990;
      if (kind === 'interior') return -980;
      if (kind === 'bgm') return -970;
      if (kind === 'exhibit-image') return -960;
      return -900 + near;
    }
    return 400 + near;
  }
  // キャラメイク中はプレビュー用サンプルだけが今必要。閉じたら
  // refreshLoadContext で通常順へ戻し、残ったサンプルは後ろへ回す。
  if (kind === 'weather-visual') return -160;
  if (avatarSettingsOpen) {
    return kind === 'avatar-thumb' ? -120 : 160 + near;
  }
  if (kind === 'avatar-thumb') return 130 + near;
  const target = loadContextTarget();
  const sameSpace = target && meta.spaceKind === target.kind &&
    String(meta.spaceId || '') === String(target.id || '');
  if (target && (target.inside || target.destination || target.modal)) {
    if (sameSpace) {
      const floorDiff = Math.abs((meta.floor || target.floor || 1) -
        (target.floor || 1));
      if (kind === 'space-full') return -150;
      if (kind === 'exhibit-image' && !meta.window) {
        return -145 + floorDiff * 2 + (meta.index || 0) * 0.01;
      }
      if (kind === 'interior') return -140 + floorDiff;
      if (kind === 'bgm') return -125;
      if (kind === 'exhibit-image' && meta.window) return -120;
      if (kind === 'stall-detail') return -118;
      return -110 + near;
    }
    // 入った家・開いた画面と関係ない室内・展示・BGM・本体は後ろへ。
    if (['interior', 'space-full', 'exhibit-image', 'bgm'].includes(kind)) {
      return 90 + near;
    }
    if (kind === 'sky-detail') {
      return currentSky && currentSky.starVisibility > 0.5 ? 60 : 100;
    }
    // 季節飾りは家の中のもの全部より後。入室直後に割り込ませない。
    if (kind === 'seasonal') return 70 + near;
    // 窓の外に見える近くの街は、家の中の後で近い順に。
    return 45 + near;
  }
  // 屋外・起動直後・移動先が変わった直後は、距離だけでなく種類でも
  // 差を付ける。同順位の登録順で室内や展示が埋もれないようにする。
  if (kind === 'interior') return 4 + near;
  if (kind === 'exhibit-image') return 6 + near;
  if (kind === 'space-full') return 8 + near;
  if (kind === 'town-cell') return 10 + near;
  // 屋外では近くの家の次に街の基本 (木・街灯・ベンチ)。季節飾りは
  // その後。中央ツリーと路面の雪は土台として先に出す。飾りが先に
  // 来てベンチ等の詳細化が遅れる状態にしない。
  if (kind === 'street-furniture') return 8.5 + near;
  if (kind === 'seasonal') return 13 + near;
  if (kind === 'stall-detail' || kind === 'town-detail') return 15 + near;
  if (kind === 'avatar-npc' || kind === 'avatar-walker') return 9 + near;
  if (kind === 'bgm') return 30 + near;
  if (kind === 'sky-detail') {
    return currentSky && currentSky.starVisibility > 0.5 ? 2 : 55;
  }
  return 25 + near;
}
function queueOrderSnapshot(limit = 10) {
  const brief = (task) => ({
    id: task.id, label: task.label, priority: Math.round(task.priority * 100) / 100,
    kind: (task.meta && task.meta.kind) || '',
    space: task.meta && task.meta.spaceKind
      ? task.meta.spaceKind + ':' + task.meta.spaceId : '',
  });
  return {
    active: [...assetQueue.active.values()]
      .sort((a, b) => (a.priority - b.priority) || (a.seq - b.seq))
      .slice(0, limit).map(brief),
    pending: assetQueue.sortedPending().slice(0, limit).map(brief),
  };
}
function refreshLoadContext(reason, patch = {}) {
  const before = queueOrderSnapshot(8);
  loadContext = { ...loadContext, ...patch, reason: reason || loadContext.reason };
  assetQueue.reorder((task) => contextScoreFor(task), loadContext.reason);
  const after = queueOrderSnapshot(8);
  lastLoadContextStats = {
    reason: loadContext.reason,
    inside: loadContext.insideKind
      ? loadContext.insideKind + ':' + loadContext.insideId : '',
    destination: loadContext.destinationKind
      ? loadContext.destinationKind + ':' + loadContext.destinationId : '',
    modal: loadContext.modalKind || '',
    modalSpace: loadContext.modalSpaceKind
      ? loadContext.modalSpaceKind + ':' + loadContext.modalSpaceId : '',
    avatarSettingsOpen: !!avatarSettingsOpen,
    before, after,
    reorders: assetQueue.stats.reorders,
    preemptions: assetQueue.stats.preemptions,
  };
  return lastLoadContextStats;
}
// 素材登録の入口。登録時点の文脈でも先頭へ置き、文脈が変わったら
// refreshLoadContext で全体を並べ替える。
function queueAsset(entry) {
  const manifest = manifestEntry(entry.manifestId || entry.id);
  const basePriority = entry.basePriority !== undefined
    ? entry.basePriority
    : (manifest ? manifest.priority
      : (entry.priority !== undefined && entry.priority >= 0
        ? entry.priority : PRIORITY.background));
  const score = contextScoreFor(entry);
  return assetQueue.register({
    ...entry,
    basePriority,
    priority: Number.isFinite(score) ? score : entry.priority,
  });
}
// アバター設定を開いている間は、街・家など裏側の読み込みを止めて
// プレビューとサンプル画像を先に出す。閉じたら通常の順次ロードへ戻る。
let avatarSettingsOpen = false;
function setAvatarSettingsFocus(open) {
  avatarSettingsOpen = open;
  assetQueue.setFocus(open
    ? (task) => task.id.startsWith('avatar-thumb:') : null);
  refreshLoadContext(open ? 'avatar-settings-open' : 'avatar-settings-close', {
    modalKind: open ? 'avatar-settings' : '',
    modalSpaceKind: '', modalSpaceId: '',
  });
}
// 原則: ロードのために動かない機能があっては本末転倒。
// 操作が来たら裏側の読み込みを止め、画面表示と入力を優先する。
let operationPriorityUntil = 0;
function noteOperation() {
  operationPriorityUntil = performance.now() + 350;
}
for (const type of ['pointerdown', 'touchstart', 'keydown', 'wheel']) {
  addEventListener(type, noteOperation, { capture: true, passive: true });
}
function modalIsOpen() {
  const overlay = document.getElementById('modalOverlay');
  return !!overlay && !overlay.classList.contains('hidden');
}
const nextFrame = () => new Promise((resolve) =>
  requestAnimationFrame(() => resolve()));

// 自キャラの名前・姿や操作可否が切り替わる場面では、背景の順次
// ロードを一旦止め、切り替えを最優先する。切り替えが画面へ出る
// まで再開しない。ログイン用に作ったゲートを、ログアウト・
// 追従の突入／終了・キャラメイクを閉じる時などにも共用する。
// 入力そのものは止めないため、移動・視点・メニュー操作は効く。
let loginSwitchGate = null;
let loginSwitchSeq = 0;
let lastLoginSwitchStats = null;
function loginLoadPaused() {
  return !!(loginSwitchGate && loginSwitchGate.pauseHeld);
}
function loginQueueSnapshot() {
  return {
    pending: assetQueue.pending.size,
    active: assetQueue.active.size,
    completed: assetQueue.stats.completed,
    failed: assetQueue.stats.failed,
    turns: assetQueue.stats.turns,
    pausedTurns: assetQueue.stats.pausedTurns,
    deferredFinishes: assetQueue.summary().deferredFinishes,
    paused: assetQueue.paused,
  };
}
function loginSwitchStatsOf(gate) {
  if (!gate) return null;
  const duration = (from, to) => from && to
    ? Math.round((to - from) * 10) / 10 : null;
  return {
    id: gate.id,
    reason: gate.reason,
    outcome: gate.outcome || null,
    pauseTimedOut: !!gate.pauseTimedOut,
    presentedBy: gate.presentedBy || null,
    startedToResponseMs: duration(gate.startedAt, gate.responseAt),
    responseToAppliedMs: duration(gate.responseAt, gate.appliedAt),
    responseToAvatarBuiltMs: duration(gate.responseAt, gate.avatarBuiltAt),
    responseToDialogClosedMs: duration(gate.responseAt, gate.dialogClosedAt),
    responseToPresentedMs: duration(gate.responseAt, gate.presentedAt),
    startedToPresentedMs: duration(gate.startedAt, gate.presentedAt),
    pausedMs: Math.round(gate.totalPausedMs * 10) / 10,
    queueAtPause: gate.queueAtPause,
    queueAtResume: gate.queueAtResume,
  };
}
function holdLoginSwitchPause(gate) {
  if (gate.pauseHeld) return;
  assetQueue.pause();
  gate.pauseHeld = true;
  gate.pauseStartedAt = performance.now();
  if (!gate.pausedAt) gate.pausedAt = gate.pauseStartedAt;
  if (!gate.queueAtPause) gate.queueAtPause = loginQueueSnapshot();
  updateLoadChip(true);
}
function releaseLoginSwitchPause(gate) {
  if (!gate.pauseHeld) return;
  const now = performance.now();
  gate.totalPausedMs += now - gate.pauseStartedAt;
  gate.pauseHeld = false;
  assetQueue.resume();
  gate.resumedAt = now;
  gate.queueAtResume = loginQueueSnapshot();
  updateLoadChip(true);
}
function beginLoginSwitch(reason) {
  if (loginSwitchGate && !loginSwitchGate.finishedAt) {
    return loginSwitchGate;
  }
  const gate = {
    id: ++loginSwitchSeq,
    reason,
    startedAt: performance.now(),
    pausedAt: 0,
    pauseStartedAt: 0,
    pauseHeld: false,
    pauseTimedOut: false,
    totalPausedMs: 0,
    responseAt: 0,
    appliedAt: 0,
    avatarBuiltAt: 0,
    dialogClosedAt: 0,
    presentedAt: 0,
    presentedBy: '',
    resumedAt: 0,
    finishedAt: 0,
    outcome: '',
    queueAtPause: null,
    queueAtResume: null,
    watchdog: 0,
  };
  loginSwitchGate = gate;
  holdLoginSwitchPause(gate);
  // 応答待ちを挟む切り替え (ログイン・ログアウト) で応答自体が
  // 長く返らない間は、街の読み込みを無期限に止めない。応答が
  // 来たら切り替え前に改めて止める。即時切り替えは提示時に
  // ensureLoginSwitchPaused でこの見張りを解除する。
  gate.watchdog = setTimeout(() => {
    if (loginSwitchGate !== gate || gate.responseAt || gate.finishedAt) return;
    gate.pauseTimedOut = true;
    releaseLoginSwitchPause(gate);
  }, 6000);
  return gate;
}
function ensureLoginSwitchPaused(gate) {
  clearTimeout(gate.watchdog);
  if (!gate.responseAt) gate.responseAt = performance.now();
  holdLoginSwitchPause(gate);
}
function cancelLoginSwitch(gate, outcome) {
  if (!gate || gate.finishedAt) return;
  clearTimeout(gate.watchdog);
  gate.outcome = outcome || 'cancelled';
  gate.finishedAt = performance.now();
  releaseLoginSwitchPause(gate);
  lastLoginSwitchStats = loginSwitchStatsOf(gate);
  if (loginSwitchGate === gate) loginSwitchGate = null;
  syncLoadContextFromLocation('switch-cancelled:' + gate.reason);
}
async function presentLoginSwitch(gate) {
  ensureLoginSwitchPaused(gate);
  // 自キャラを作り直しただけでは画面へ出ていない。2フレーム待って
  // 描画が提示される順序を確保してから背景ロードを再開する。
  // 非表示タブ等でフレームが来ない場合も操作を塞がないよう上限を持つ。
  gate.presentedBy = await Promise.race([
    nextFrame().then(nextFrame).then(() => 'frames'),
    new Promise((resolve) => setTimeout(() => resolve('timeout'), 750)),
  ]);
  gate.presentedAt = performance.now();
  gate.outcome = 'presented';
  gate.finishedAt = gate.presentedAt;
  // 再開時は今の文脈で必要なものを先頭へ戻す。家の中なら家の中の
  // もの全部、キャラメイク中ならサンプル、屋外なら近いものから。
  syncLoadContextFromLocation('switch-presented:' + gate.reason);
  operationPriorityUntil = Math.max(
    operationPriorityUntil, performance.now() + 180);
  releaseLoginSwitchPause(gate);
  lastLoginSwitchStats = loginSwitchStatsOf(gate);
  if (loginSwitchGate === gate) loginSwitchGate = null;
  if (bootTownRefreshPending && bootStateLoadDone && !avatarSettingsOpen) {
    setTimeout(() => {
      if (!loginLoadPaused() && bootTownRefreshPending && bootStateLoadDone &&
          !avatarSettingsOpen) {
        bootTownRefreshPending = false;
        reconcileBootStateLoad();
      }
    }, 220);
  }
}
// ログイン以外の切り替えから使う汎用名。実体は同じゲートで、
// 重なった切り替えは最新の姿・操作可否が提示されるまで停止を保つ。
const beginSwitchGate = beginLoginSwitch;
const presentSwitchGate = presentLoginSwitch;
function snapshotPlayerView() {
  return {
    pos: player.pos.clone(),
    yaw: player.yaw,
    buildingFloor: player.buildingFloor,
    firstPerson: player.firstPerson,
    camYaw,
    camYawView,
    camPitch,
    camPitchView,
    camDist,
  };
}
function restorePlayerView(snapshot) {
  if (!snapshot) return;
  player.pos.copy(snapshot.pos);
  player.yaw = snapshot.yaw;
  player.buildingFloor = snapshot.buildingFloor;
  player.firstPerson = snapshot.firstPerson;
  camYaw = snapshot.camYaw;
  camPitch = snapshot.camPitch;
  camDist = snapshot.camDist;
  if (player.avatar) {
    player.avatar.position.copy(player.pos);
    player.avatar.rotation.y = player.yaw;
    syncPlayerAvatarVisibility();
  }
}
setBootProgress(18, '空と街の骨組みを用意しています…');

/* ============================================================
   展示室 公開版: 街・家・屋台・中央公園だけ。
   状態は /api/state (Neon) へ保存。DBが無ければ localStorage。
   ============================================================ */

// presence の区画番号。旧版の在室者と混ざらないよう 11 のまま使う。
const TOWN_FLOOR = 11;
const CHAT_RADIUS = 8;
const IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const BGM_MAX_BYTES = 6 * 1024 * 1024;
const LS_KEY = 'gallery-state-v1';
const GUEST_NAME_KEY = 'gallery-guest-name-v1';
// 個人設定 (名前・髪/服の色・表示情報・音量) の保存先:
// - 未ログイン: この端末の localStorage (PERSONAL_KEY)
// - ログイン中: DB (/api/profile) が優先。端末にはアカウント用キャッシュだけ置く
const PERSONAL_KEY = 'gallery-personal-v1';
const ACCOUNT_CACHE_KEY = 'gallery-account-profile-v1';
const AUTH_KEY = 'gallery-user';
// 追従・録画モード (後勝ちで置き換えられた旧端末が操作側を追う)
const followMode = {
  active: false, token: '', hideUi: false,
  target: null, targetPos: null, targetYaw: 0, targetCamYaw: 0, targetPitch: 0.32,
  targetCamDist: 6.2, touring: false, waiting: false,
};
// 追従側のローカルキャラは出さない。追従中は操作側のキャラだけを
// 1体表示し、同じ人が操作側と追従側で2体に見えないようにする。
function playerAvatarShouldShow() {
  return !followMode.active && !player.firstPerson;
}
function syncPlayerAvatarVisibility() {
  if (player.avatar) player.avatar.visible = playerAvatarShouldShow();
}
let pendingFollowToken = '';
let pendingFollowAuthToken = '';
// ログインが切り替わったら世代を進める。旧セッションで始めた取得の
// 応答が後から届いても、新しいログインの姿・操作を上書きしない。
let authGeneration = 0;
function currentAuthToken() {
  return authUser && authUser.sessionToken ? authUser.sessionToken : '';
}
function isCurrentAuthToken(token) {
  return (token || '') === currentAuthToken();
}
// 未ログイン・名前未設定の訪問者は全員同じ名前にせず、端末ごとに
// 固有のゲスト名 (ゲスト1234) を割り当てる。名前はアバター設定で
// 各自が変更でき、変更した名前は nameCustom=true として区別する。
let cachedGuestName = '';
function rememberGuestName(name) {
  cachedGuestName = name;
  try { localStorage.setItem(GUEST_NAME_KEY, name); } catch (e) { /* 保存不可でも表示は続ける */ }
  return name;
}
function guestName() {
  if (cachedGuestName) return cachedGuestName;
  try {
    const saved = localStorage.getItem(GUEST_NAME_KEY) || '';
    if (/^ゲスト\d{4}$/.test(saved)) { cachedGuestName = saved; return saved; }
  } catch (e) { /* localStorage 不可時はこのページ内だけ保持する */ }
  return rememberGuestName('ゲスト' + String(1000 + Math.floor(Math.random() * 9000)));
}

/* ---------------- 個人設定 (名前・色・表示情報・音量) ----------------
   保存されていなければ髪・服の色はランダムに決める。
   未ログインはローカル保存、ログイン中は DB 優先。 */
const HAIR_COLORS = ['#6b4226', '#3a2a1e', '#1e1e24', '#8a5a33', '#c98a4b', '#d9c27a',
  '#b8b8c4', '#c94f6d', '#e88bb0', '#7a4a9e', '#4a6ac9', '#3a9e8a', '#5a9e4a', '#d96a3a'];
const CLOTH_COLORS = ['#7fb3d5', '#e07856', '#5a9e6a', '#e8b84b', '#c94f6d', '#7a6ac9',
  '#4a9eb8', '#e88bb0', '#8a9e5a', '#d97a3a', '#5a6a8a', '#b85a7a', '#3a8a7a', '#e8dcc8'];
const pickRandom = (list, avoid) => {
  let c = list[Math.floor(Math.random() * list.length)];
  while (avoid && c === avoid) c = list[Math.floor(Math.random() * list.length)];
  return c;
};
const isColor = (v) => /^#[0-9a-fA-F]{6}$/.test(v || '');
const PERSONAL_ENUMS = Object.fromEntries(
  Object.entries(AVATAR_CATALOG).map(([k, opts]) => [k, opts.map(([id]) => id)]));
// 保存済み個人設定を正規化する。色が保存されていなければランダムに補う
// (補った場合は filled=true を返し、呼び出し側で保存し直す)。
function normalizePersonal(raw) {
  const seed = seedState();
  const a = (raw && raw.avatar && typeof raw.avatar === 'object') ? raw.avatar : {};
  const avatar = Object.assign({}, seed.avatar);
  let filled = false;
  avatar.name = String(a.name == null ? '' : a.name).trim().slice(0, 16);
  avatar.nameCustom = a.nameCustom === true;
  for (const [field, allowed] of Object.entries(PERSONAL_ENUMS)) {
    avatar[field] = allowed.includes(a[field]) ? a[field] : seed.avatar[field];
  }
  avatar.skin = isColor(a.skin) ? a.skin.toLowerCase() : seed.avatar.skin;
  avatar.shoeColor = isColor(a.shoeColor) ? a.shoeColor.toLowerCase() : '#5a4a6a';
  avatar.eyeColor = isColor(a.eyeColor) ? a.eyeColor.toLowerCase() : null;
  avatar.heightScale = clamp(Number(a.heightScale) || 1, 0.92, 1.08);
  const fp = Math.trunc(Number(a.facePattern));
  avatar.facePattern = fp >= 1 && fp <= 10 ? fp : 1;
  // モデル種別と CharaCraft パラメータ (Phase 1: 自キャラ表示だけに使う)
  avatar.model = a.model === 'chara' ? 'chara' : 'round';
  avatar.charaPreset = CHARA_PRESETS.some((p) => p.id === a.charaPreset)
    ? a.charaPreset : '';
  avatar.chara = (a.chara && typeof a.chara === 'object' && !Array.isArray(a.chara))
    ? normalizeCharaParams(a.chara) : null;
  // 髪・服の色: 保存が無ければランダム (全員同じ初期色にしない)
  if (isColor(a.hairColor)) avatar.hairColor = a.hairColor.toLowerCase();
  else { avatar.hairColor = pickRandom(HAIR_COLORS); filled = true; }
  if (isColor(a.topColor)) avatar.topColor = a.topColor.toLowerCase();
  else { avatar.topColor = pickRandom(CLOTH_COLORS); filled = true; }
  if (isColor(a.bottomColor)) avatar.bottomColor = a.bottomColor.toLowerCase();
  else { avatar.bottomColor = pickRandom(CLOTH_COLORS, avatar.topColor); filled = true; }
  // 旧版の初期値「へろん」が残っているだけなら未設定としてゲスト名へ移行
  if (!avatar.nameCustom && avatar.name === 'へろん') avatar.name = '';
  if (avatar.name && !avatar.nameCustom && !/^ゲスト\d{4}$/.test(avatar.name)) {
    avatar.nameCustom = true; // 旧版で各自が設定した名前は保持する
  }
  if (!avatar.name) { avatar.name = guestName(); avatar.nameCustom = false; }
  else if (!avatar.nameCustom && /^ゲスト\d{4}$/.test(avatar.name)) rememberGuestName(avatar.name);
  return {
    profile: {
      avatar,
      volume: clamp(typeof (raw && raw.volume) === 'number' ? raw.volume : 0.6, 0, 1),
      muted: !!(raw && raw.muted),
      emoteOrder: normalizeEmoteOrder(raw && raw.emoteOrder),
    },
    filled,
  };
}
function personalFromState() {
  return {
    avatar: Object.assign({}, state.avatar), volume: state.volume,
    muted: state.muted, emoteOrder: normalizeEmoteOrder(state.emoteOrder),
  };
}
function applyPersonal(profile) {
  state.avatar = Object.assign({}, profile.avatar);
  state.volume = profile.volume;
  state.muted = profile.muted;
  state.emoteOrder = normalizeEmoteOrder(profile.emoteOrder);
  if (typeof renderEmoteBar === 'function') renderEmoteBar();
  try { updateLoginButtonTitle(); } catch (e) { /* 初期化前は次回表示で合わせる */ }
}
function readJsonKey(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; }
}
function writeJsonKey(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* 保存不可でも表示は続ける */ }
}
// 未ログイン用のローカル個人設定。旧版は状態JSON (LS_KEY) の中に
// アバター・音量が入っていたので、それも保存済みとして引き継ぐ。
function readLocalPersonal(legacyState) {
  const saved = readJsonKey(PERSONAL_KEY);
  if (saved && saved.avatar) return { raw: saved, exists: true };
  if (legacyState && legacyState.avatar) {
    return {
      raw: { avatar: legacyState.avatar, volume: legacyState.volume, muted: legacyState.muted },
      exists: true,
    };
  }
  return { raw: null, exists: false };
}
function saveLocalPersonal(profile) { writeJsonKey(PERSONAL_KEY, profile); }
function accountCacheKeysOf(user) {
  const keys = [];
  if (user && user.accountId) keys.push('account:' + user.accountId);
  if (user && user.provider && user.sub) {
    const key = user.provider + ':' + user.sub;
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}
function accountCacheKeyOf(user) {
  return accountCacheKeysOf(user)[0] || '';
}
function readAccountCacheByKey(key) {
  if (!key) return null;
  const cache = readJsonKey(ACCOUNT_CACHE_KEY);
  if (!cache || !cache.profile) return null;
  const keys = Array.isArray(cache.userKeys) && cache.userKeys.length
    ? cache.userKeys : [cache.userKey];
  return keys.includes(key) ? cache.profile : null;
}
function readAccountCache(user) {
  for (const key of accountCacheKeysOf(user)) {
    const profile = readAccountCacheByKey(key);
    if (profile) return profile;
  }
  return null;
}
function saveAccountCache(user, profile) {
  const userKeys = accountCacheKeysOf(user);
  if (userKeys.length) {
    writeJsonKey(ACCOUNT_CACHE_KEY, { userKey: userKeys[0], userKeys, profile });
  }
}

const $ = (id) => document.getElementById(id);
// ボタンアイコンは文字ではなくSVGの形で出す
const svgIcon = (paths) => '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
const ICONS = {
  person: svgIcon('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>'),
  personCheck: svgIcon('<circle cx="10" cy="8" r="4"/><path d="M2.5 21c0-4 3.4-6.5 7.5-6.5 1.6 0 3 .4 4.2 1.1"/><path d="m15.5 18.5 2 2 4-4.5"/>'),
  music: svgIcon('<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>'),
  musicOff: svgIcon('<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/><path d="M3 3l18 18"/>'),
  play: svgIcon('<path d="M7 4.5v15l13-7.5Z" fill="currentColor" stroke="none"/>'),
  pause: svgIcon('<path d="M7 5h3.5v14H7Z" fill="currentColor" stroke="none"/><path d="M13.5 5H17v14h-3.5Z" fill="currentColor" stroke="none"/>'),
  stop: svgIcon('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>'),
};
const pad2 = (n) => String(n).padStart(2, '0');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function emptyExhibit(color) {
  return { title: '', url: '', imageUrl: '', dataUrl: '', color: color || '#c9d6e8' };
}
function emptyExhibits() {
  const colors = ['#7fb3d5', '#f2b880', '#a3b8e8', '#b8e0c8', '#e8b8d0', '#f7dc6f', '#f5b7b1', '#aed6f1'];
  return colors.map((c) => emptyExhibit(c));
}
// アップロード本体が初期取得から外れている間も、hasDataUrl があれば
// 設定済み展示として額縁とプレビュー取得を出す。未設定枠には出さない。
const exhibitHasContent = (ex) => !!ex &&
  !!(ex.title || ex.url || ex.imageUrl || ex.dataUrl || ex.hasDataUrl);
const EXTERIOR_WALLS = ['#f7e3c3', '#f9d5c3', '#d9e8c9', '#c9e2f2',
  '#f2d1e0', '#fff1b8', '#e3d7f2', '#cde7dd'];
const EXTERIOR_ROOFS = ['#e07856', '#c94f6d', '#5a9e7a', '#4a7a9e',
  '#e8a13a', '#7a6ac9', '#b85a4a', '#3a8a7a'];
// 建物外観データ形式 v2:
// { v:2, preset, wallColor, roofColor, roofStyle, parts:[...] }
// parts は部品カタログ (街モード側の PART_CATALOG) の組み合わせで、
// 各要素は { part, variant, color, at:[x,y,z], scale:[x,y,z], ry }。
// wallColor/roofColor/roofStyle は旧形式互換のため常に併記する
// (本番の旧コードが読んでも展示・外観色が消えない)。
// parts が無い/未知部品だけの場合は preset から部品を生成して表示する。
const BUILDING_PRESETS = ['gallery', 'cafe', 'house', 'shop'];
// 質感 (素材) の選択肢。実体は surface-textures.js の生成テクスチャ。
// 色 (壁色・屋根色・壁紙色) は質感の上にかかる。
const WALL_MATERIALS = ['brick', 'wood', 'plaster', 'stone'];
const ROOF_MATERIALS = ['tile', 'shingle', 'metal'];
const FLOOR_MATERIALS = ['oak', 'walnut', 'parquet', 'stonefloor'];
const INTERIOR_WALL_MATERIALS = ['plaster', 'cloth', 'brick', 'wood'];
const MATERIAL_LABELS = {
  brick: 'レンガ', wood: '木造（板張り）', plaster: '漆喰', stone: '石積み',
  tile: '瓦', shingle: '板葺き', metal: '金属屋根',
  oak: 'フローリング（明るい木）', walnut: 'フローリング（濃い木）',
  parquet: '寄木張り', stonefloor: '石タイル', cloth: 'クロス',
};
// 家具カタログ (共通部品)。tier は将来の有料素材用で、今は全て無料。
const FURNITURE_CATALOG = {
  rug: { label: 'ラグ', slot: 'center', variants: {
    'round-red': { label: '丸・赤', color: '#c97b63', accent: '#e8c9a0' },
    'square-blue': { label: '四角・青', color: '#5a7a9e', accent: '#cfe0ee' },
    'oval-green': { label: '楕円・緑', color: '#6a9a72', accent: '#e2efdc' },
  } },
  table: { label: 'テーブル', slot: 'left', variants: {
    'wood': { label: '木の四角', color: '#c9a06a', accent: '#a87f5c' },
    'round-white': { label: '丸・白', color: '#f2ead8', accent: '#b8a888' },
    'glass': { label: 'ガラス', color: '#bfe3ee', accent: '#6a7885' },
  } },
  chair: { label: '椅子', slot: 'left', variants: {
    'wood': { label: '木', color: '#b87a4e', accent: '#8a6544' },
    'cushion-red': { label: '赤クッション', color: '#c94f6d', accent: '#8a6544' },
    'white': { label: '白', color: '#f5f0e6', accent: '#b8a888' },
  } },
  sofa: { label: 'ソファ', slot: 'back-left', variants: {
    'green': { label: '緑布', color: '#5a9e8a', accent: '#4a8a76' },
    'leather': { label: '茶革', color: '#9a6a4a', accent: '#7a5238' },
    'blue': { label: '青布', color: '#5a7a9e', accent: '#46627e' },
  } },
  plant: { label: '観葉植物', slot: 'front-left', variants: {
    'green': { label: '緑', color: '#6a9a62', accent: '#b87a4e' },
    'flower': { label: '花つき', color: '#f28bb4', accent: '#c97b63' },
    'tall': { label: '背が高い', color: '#4a7a52', accent: '#6a5138' },
  } },
  lamp: { label: 'ランプ', slot: 'front-right', variants: {
    'warm': { label: '暖色', color: '#ffd9a0', accent: '#46525f' },
    'white': { label: '白', color: '#ffffff', accent: '#8a949e' },
    'paper': { label: '和紙', color: '#fff3df', accent: '#8a6544' },
  } },
  bookshelf: { label: '本棚', slot: 'back-center', variants: {
    'wood': { label: '木', color: '#8a6544', accent: '#a87f5c' },
    'white': { label: '白', color: '#f5f0e6', accent: '#d8cbb2' },
    'dark': { label: '濃い木', color: '#5a4232', accent: '#7a5c44' },
  } },
  bed: { label: 'ベッド', slot: 'left-wall', variants: {
    'blue': { label: '青', color: '#7fb3d5', accent: '#a87f5c' },
    'pink': { label: 'ピンク', color: '#f2b8c6', accent: '#b87a4e' },
    'check': { label: 'チェック緑', color: '#8ab88a', accent: '#8a6544' },
  } },
};
const furnitureVariantOf = (item) => {
  const variants = FURNITURE_CATALOG[item.id].variants;
  return variants[item.variant] ? item.variant : Object.keys(variants)[0];
};
const FURNITURE_IDS = Object.keys(FURNITURE_CATALOG);
const FURNITURE_SLOTS = ['center', 'left', 'back-left', 'front-left',
  'front-right', 'back-center', 'left-wall', 'right-wall'];
function normalizeFurniture(raw) {
  if (!Array.isArray(raw)) return null; // 未設定 (既定配置を使う)
  const seenUid = new Set();
  const out = [];
  for (const item of raw.slice(0, FURNITURE_MAX)) {
    const id = typeof item === 'string' ? item : item && item.id;
    if (!FURNITURE_IDS.includes(id)) continue;
    let uid = item && /^[a-zA-Z0-9_-]{1,40}$/.test(item.uid || '')
      ? item.uid : '';
    if (!uid || seenUid.has(uid)) uid = 'f' + (out.length + 1) + '-' + id;
    while (seenUid.has(uid)) uid += 'x';
    seenUid.add(uid);
    const slot = item && FURNITURE_SLOTS.includes(item.slot)
      ? item.slot : FURNITURE_CATALOG[id].slot;
    const entry = { v: 2, uid, id, slot, tier: 'free',
      variant: furnitureVariantOf({ id, variant: item && item.variant }) };
    // 家が縦横2倍になったため、旧座標は相対位置を保って2倍へ移行する。
    // 家具自体の大きさは人間らしい寸法のまま変えない。
    const scale = item && Number(item.v) >= 2 ? 1 : 2;
    const x = item ? Number(item.x) * scale : NaN;
    const z = item ? Number(item.z) * scale : NaN;
    if (Number.isFinite(x) && Number.isFinite(z)) {
      entry.x = clamp(x, -8.8, 8.8);
      entry.z = clamp(z, -7.9, 8.8);
      entry.ry = clamp(Number(item.ry) || 0, -Math.PI, Math.PI);
    }
    out.push(entry);
  }
  return out;
}
function defaultFurniture(preset, occupied) {
  if (!occupied) return [];
  const sets = {
    gallery: ['rug', 'plant', 'lamp'],
    cafe: ['rug', 'table', 'chair', 'plant', 'lamp'],
    house: ['rug', 'table', 'chair', 'sofa', 'plant', 'lamp', 'bookshelf'],
    shop: ['rug', 'plant', 'lamp', 'bookshelf'],
  };
  return normalizeFurniture(sets[preset] || sets.house);
}
// 家の形パラメータ。旧寸法 (7m×8m) から縦横2倍・床面積約4倍
// (14m×16m) へ移行する。正面 (入口・看板・ウィンドウ展示) は
// z=-8 に固定し、奥行きは後ろへ伸ばす。区画幅20.4m・背面境界
// (最小8.9m) の内側に丸める。階高と家具・キャラは人間らしい寸法のまま。
const HOUSE_SHAPE_DEFAULT = {
  v: 2, width: 14, depth: 16, floorHeights: [3.4, 3.4, 3.4],
  roofHeight: 2.6, porch: 'none', bayWindow: 'none', tower: 'none',
  tier: 'free',
};
function normalizeHouseShape(raw) {
  const e = (raw && typeof raw === 'object') ? raw : {};
  const num = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, lo, hi) : dflt;
  };
  const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
  const heights = Array.isArray(e.floorHeights) ? e.floorHeights : [];
  const legacy = !(Number(e.v) >= 2);
  const scale = legacy ? 2 : 1;
  return {
    v: 2,
    width: num(Number(e.width) * scale, 12.8, 18.0, HOUSE_SHAPE_DEFAULT.width),
    depth: num(Number(e.depth) * scale, 12.8, 16.8, HOUSE_SHAPE_DEFAULT.depth),
    floorHeights: [0, 1, 2].map((i) =>
      num(heights[i], 2.8, 4.2, HOUSE_SHAPE_DEFAULT.floorHeights[i])),
    roofHeight: num(Number(e.roofHeight) * (legacy ? 1.5 : 1),
      0.7, 3.4, HOUSE_SHAPE_DEFAULT.roofHeight),
    porch: pick(e.porch, ['none', 'standard', 'wide'], 'none'),
    bayWindow: pick(e.bayWindow, ['none', 'square', 'round'], 'none'),
    tower: pick(e.tower, ['none', 'left', 'right'], 'none'),
    tier: 'free',
  };
}
const houseShapeOf = (data) =>
  normalizeHouseShape(data && data.exterior && data.exterior.shape);
function floorBaseY(shape, floor) {
  let y = 0;
  for (let f = 1; f < floor; f++) y += shape.floorHeights[f - 1];
  return y;
}
const floorHeightOf = (shape, floor) => shape.floorHeights[floor - 1] || 3.4;
const WALL_TINTS = {
  brick: ['#f0d2bd', '#e9c4ae', '#f3ddc9', '#e5bda6'],
  wood: ['#f2ddba', '#e8d3ae', '#f7e8c8', '#dfc9a3'],
  plaster: EXTERIOR_WALLS,
  stone: ['#e8e2d4', '#dfe3da', '#eee6d8', '#e2ddd2'],
};
const ROOF_TINTS = {
  tile: ['#e07856', '#c95f43', '#d98a5a', '#b85a4a'],
  shingle: ['#c49a72', '#a87f58', '#d0aa7e', '#96714e'],
  metal: EXTERIOR_ROOFS,
};
// プリセットと家番号で質感を割り当て、75棟に自然なばらつきを持たせる
function defaultMaterials(num, preset) {
  const n = Math.max(1, Math.trunc(Number(num)) || 1);
  const byPreset = {
    gallery: ['plaster', 'brick', 'stone', 'plaster'],
    cafe: ['brick', 'wood', 'plaster', 'brick'],
    house: ['wood', 'plaster', 'wood', 'brick'],
    shop: ['brick', 'stone', 'plaster', 'wood'],
  };
  const roofByPreset = {
    gallery: ['tile', 'metal', 'tile', 'shingle'],
    cafe: ['tile', 'shingle', 'tile', 'metal'],
    house: ['tile', 'shingle', 'metal', 'tile'],
    shop: ['metal', 'tile', 'metal', 'shingle'],
  };
  const hash = (salt) => {
    let x = (n * 1103515245 + salt * 12345 + 67890) >>> 0;
    x ^= x >> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >> 16;
    return x % 4;
  };
  return {
    wallMaterial: (byPreset[preset] || byPreset.house)[hash(3)],
    roofMaterial: (roofByPreset[preset] || roofByPreset.house)[hash(9)],
  };
}
function defaultInterior(num) {
  const n = Math.max(1, Math.trunc(Number(num)) || 1);
  const hash = (salt) => {
    let x = (n * 1103515245 + salt * 54321 + 24680) >>> 0;
    x ^= x >> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >> 16;
    return x % 6;
  };
  return {
    floorMaterial: ['oak', 'oak', 'walnut', 'parquet', 'oak', 'stonefloor'][hash(5)],
    wallMaterial: ['plaster', 'cloth', 'plaster', 'cloth', 'brick', 'wood'][hash(11)],
    furniture: null,
  };
}
// partial=true のときは未知・欠落を '' のままにして階ごとの継承に使う
function normalizeInterior(raw, num, partial) {
  const d = defaultInterior(num);
  const e = (raw && typeof raw === 'object') ? raw : {};
  return {
    floorMaterial: FLOOR_MATERIALS.includes(e.floorMaterial)
      ? e.floorMaterial : (partial ? '' : d.floorMaterial),
    wallMaterial: INTERIOR_WALL_MATERIALS.includes(e.wallMaterial)
      ? e.wallMaterial : (partial ? '' : d.wallMaterial),
    furniture: normalizeFurniture(e.furniture),
  };
}
const BUILDING_PART_IDS = ['foundation', 'step', 'wall', 'roof', 'door',
  'window', 'awning', 'signboard', 'chimney', 'balcony', 'fence',
  'planter', 'lamp', 'porch', 'baywindow', 'tower', 'roofterrace'];
function sanitizeBuildingParts(raw) {
  if (!Array.isArray(raw)) return null;
  const num = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const vec = (v, lo, hi, dflt) => [0, 1, 2].map((i) =>
    num(Array.isArray(v) ? v[i] : undefined, lo, hi, dflt[i]));
  const parts = [];
  for (const item of raw.slice(0, 96)) {
    if (!item || typeof item !== 'object') continue;
    if (!BUILDING_PART_IDS.includes(item.part)) continue; // 未知部品は捨てる
    parts.push({
      part: item.part,
      variant: /^[a-z0-9-]{1,24}$/.test(item.variant || '') ? item.variant : '',
      color: isColor(item.color) ? item.color.toLowerCase() : '',
      at: [num(Array.isArray(item.at) ? item.at[0] : undefined, -11, 11, 0),
        num(Array.isArray(item.at) ? item.at[1] : undefined, -1, 16, 0),
        num(Array.isArray(item.at) ? item.at[2] : undefined, -11, 11, 0)],
      scale: [num(Array.isArray(item.scale) ? item.scale[0] : undefined, 0.1, 16, 1),
        num(Array.isArray(item.scale) ? item.scale[1] : undefined, 0.1, 4, 1),
        num(Array.isArray(item.scale) ? item.scale[2] : undefined, 0.1, 18, 1)],
      ry: num(item.ry, -Math.PI, Math.PI, 0),
    });
  }
  return parts.length ? parts : null;
}
function defaultExterior(num) {
  const n = Math.max(1, Math.trunc(Number(num)) || 1);
  const preset = n === 1 ? 'gallery'
    : BUILDING_PRESETS[(n - 1) % BUILDING_PRESETS.length];
  const mats = n === 1
    ? { wallMaterial: 'plaster', roofMaterial: 'tile' }
    : defaultMaterials(n, preset);
  return {
    v: 3,
    preset,
    options: normalizeExteriorOptions(null),
    wallMaterial: mats.wallMaterial,
    roofMaterial: mats.roofMaterial,
    wallColor: WALL_TINTS[mats.wallMaterial][(n - 1) % 4],
    roofColor: ROOF_TINTS[mats.roofMaterial][(n * 3 - 1) % 4],
    roofStyle: ['gable', 'hip', 'gable', 'flat'][(n - 1) % 4],
    shape: normalizeHouseShape(null),
    shapeSet: false,
    parts: null,
  };
}
function normalizeExterior(raw, num) {
  const d = defaultExterior(num);
  const e = (raw && typeof raw === 'object') ? raw : {};
  return {
    v: 3,
    // 旧寸法 (v<3) の部品列は位置が合わない。選択の読み取りだけに使い、
    // 躯体・装飾は preset と options から新寸法で生成し直す。
    legacyParts: !(Number(e.v) >= 3) && Array.isArray(e.parts) && e.parts.length > 0,
    preset: BUILDING_PRESETS.includes(e.preset) ? e.preset : d.preset,
    // 未知の質感ID・旧形式 (質感なし) は家番号の既定質感で表示する
    wallMaterial: WALL_MATERIALS.includes(e.wallMaterial) ? e.wallMaterial : d.wallMaterial,
    roofMaterial: ROOF_MATERIALS.includes(e.roofMaterial) ? e.roofMaterial : d.roofMaterial,
    wallColor: isColor(e.wallColor) ? e.wallColor.toLowerCase() : d.wallColor,
    roofColor: isColor(e.roofColor) ? e.roofColor.toLowerCase() : d.roofColor,
    roofStyle: ['gable', 'hip', 'flat'].includes(e.roofStyle) ? e.roofStyle : d.roofStyle,
    options: normalizeExteriorOptions(e.options),
    shape: normalizeHouseShape(e.shape),
    shapeSet: !!(e.shape && typeof e.shape === 'object'),
    parts: sanitizeBuildingParts(e.parts),
  };
}
const MAX_BUILDING_FLOORS = 3;
const BUILDING_FLOOR_H = 3.4; // 1階分の高さ (外観・内装・階段で共通)
function normalizeExteriorOptions(raw) {
  const o = (raw && typeof raw === 'object') ? raw : {};
  const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
  return {
    awning: pick(o.awning, ['standard', 'wide', 'striped', 'none'], 'standard'),
    window: pick(o.window, ['standard', 'large', 'round', 'small'], 'standard'),
    fence: pick(o.fence, ['none', 'wood', 'hedge'], 'none'),
    door: pick(o.door, ['double', 'single'], ''),
    balcony: pick(o.balcony, ['none', 'wood', 'iron', 'glass'], ''),
    balconyPosition: pick(o.balconyPosition, ['front', 'side', 'back'], ''),
    balconySize: pick(o.balconySize, ['small', 'standard', 'wide'], ''),
    balconyPlanter: pick(o.balconyPlanter, ['none', 'standard'], ''),
    roofTerrace: pick(o.roofTerrace, ['none', 'standard'], ''),
    chimney: pick(o.chimney, ['none', 'standard'], ''),
    lamp: pick(o.lamp, ['none', 'gas'], ''),
    planter: pick(o.planter, ['none', 'standard'], ''),
  };
}
function emptyFloorData() {
  return { wallColor: '', interior: null,
    bgm: { title: '', url: '', dataUrl: '' }, exhibits: emptyExhibits() };
}
function normalizeFloorData(raw) {
  const f = (raw && typeof raw === 'object') ? raw : {};
  const ex = Array.isArray(f.exhibits) ? f.exhibits : [];
  return {
    wallColor: isColor(f.wallColor) ? f.wallColor.toLowerCase() : '',
    // 階ごとの床材・壁材。未設定 (null) は1階の内装を継承する
    interior: f.interior ? normalizeInterior(f.interior, 1, true) : null,
    bgm: Object.assign({ title: '', url: '', dataUrl: '' }, f.bgm || {}),
    exhibits: emptyExhibits().map((d, i) => Object.assign({}, d, ex[i] || {})),
  };
}
// 増築データ: { v:1, floors:1-3, upper:{'2':階データ,'3':階データ} }
// 減築しても upper は保持され、再増築で展示が戻る。
function normalizeBuilding(raw) {
  const b = (raw && typeof raw === 'object') ? raw : {};
  const upperRaw = (b.upper && typeof b.upper === 'object') ? b.upper : {};
  const upper = {};
  for (let f = 2; f <= MAX_BUILDING_FLOORS; f++) {
    if (upperRaw[String(f)]) upper[String(f)] = normalizeFloorData(upperRaw[String(f)]);
  }
  const floors = Math.trunc(Number(b.floors));
  return {
    v: 1,
    floors: floors >= 1 && floors <= MAX_BUILDING_FLOORS ? floors : 1,
    upper,
  };
}
const buildingFloors = (data) => normalizeBuilding(data && data.building).floors;
// 指定階の表示データ。1階は部屋本体、2階以上は upper。
// 壁紙は階ごと (未設定は1階を継承)、BGMは階ごと (未設定は1階BGM)。
function floorDataOf(data, floor) {
  if (!data || floor <= 1) return data;
  const upper = normalizeBuilding(data.building).upper[String(floor)] || emptyFloorData();
  const hasBgm = !!(upper.bgm.dataUrl || upper.bgm.url);
  return Object.assign({}, data, {
    wallColor: upper.wallColor || data.wallColor,
    interior: Object.assign({}, normalizeInterior(data.interior, 1),
      Object.fromEntries(Object.entries(upper.interior || {})
        .filter(([, v]) => v))),
    bgm: hasBgm ? upper.bgm : data.bgm,
    exhibits: upper.exhibits,
  });
}
const floorHasExhibits = (data, floor) => {
  const fd = floorDataOf(data, floor);
  return !!fd && fd.exhibits.some(exhibitHasContent);
};
const buildingHasExhibits = (data) => {
  if (!data) return false;
  for (let f = 1; f <= buildingFloors(data); f++) {
    if (floorHasExhibits(data, f)) return true;
  }
  return false;
};
// 街では建物は「家」。保存データ (name/sign/部屋ID) は変えず、表示だけ
// 変換する (既存の「へろんの部屋」や初期名「部屋NN」を家表記で見せる)。
function houseDisplayName(name, id) {
  const n = String(name || '').trim();
  if (n === 'へろんの部屋') return 'へろんの家';
  const m = n.match(/^部屋(\d+)$/);
  if (m) return '家' + m[1];
  return n || ('家' + (id || ''));
}
const houseNameOf = (data, id) => houseDisplayName(data && data.name, id);
const houseSignOf = (data, id) =>
  houseDisplayName(data && (data.sign || data.name), id);
function defaultRoom(num) {
  return {
    name: '部屋' + pad2(num), owner: '', occupied: false, sign: '',
    wallColor: '#efe6d8', exterior: defaultExterior(num),
    interior: defaultInterior(num),
    building: { v: 1, floors: 1, upper: {} },
    bgm: { title: '', url: '', dataUrl: '' }, exhibits: emptyExhibits()
  };
}
function defaultStall(label) {
  return {
    name: label, owner: '', occupied: false, sign: '',
    wallColor: '#e8eef5', interior: { floorMaterial: 'oak', wallMaterial: 'cloth' },
    bgm: { title: '', url: '', dataUrl: '' }, exhibits: emptyExhibits()
  };
}

// 屋台44基の定義。IDは保存済みの展示・看板を壊さないよう旧IDのまま使う。
const STALL_DEFS = [];
for (let i = 0; i < 4; i++) {
  STALL_DEFS.push({ id: 'hall-' + (i + 1), label: '屋台' + (i + 1) });
}
for (let f = 6; f <= 10; f++) {
  for (let i = 0; i < 8; i++) {
    STALL_DEFS.push({ id: 'event' + f + '-' + (i + 1),
      label: '屋台' + (5 + (f - 6) * 8 + i) });
  }
}

function seedState() {
  const s = { version: 1, rooms: {}, booths: {}, volume: 0.6, muted: false,
    avatar: { name: '', nameCustom: false, gender: 'female', facePattern: 1, skin: '#ffe0bd', hairStyle: 'bob', hairColor: '#6b4226',
      topStyle: 'hoodie', topColor: '#7fb3d5', bottomType: 'longPants',
      bottomColor: '#4a5a7a', accessory: 'none', shoeType: 'sneaker',
      shoeColor: '#5a4a6a', model: 'round', charaPreset: '', chara: null },
    emoteOrder: null };
  const r1 = defaultRoom(1);
  r1.name = 'へろんの家'; r1.owner = 'へろん'; r1.occupied = true;
  r1.sign = 'へろんの家'; r1.wallColor = '#f3e2c7';
  r1.exterior = { wallColor: '#fff0d6', roofColor: '#e07856', roofStyle: 'gable',
    wallMaterial: 'plaster', roofMaterial: 'tile' };
  r1.interior = { floorMaterial: 'oak', wallMaterial: 'plaster' };
  r1.bgm = { title: 'うきうきクリスマス', url: '/api/asset?name=ukiuki_christmas.mp3', dataUrl: '' };
  r1.exhibits = [
    { title: '3方式で喋らせた！', url: 'https://note.com/nifty_sheep7386/n/n00b95bd62d5f', imageUrl: '/api/asset?name=note-tts3way.jpg', dataUrl: '', color: '#7fb3d5' },
    { title: '工場ロア第1回', url: 'https://youtu.be/NhcLqmhzIHQ', imageUrl: '/api/asset?name=lore-ep01.jpg', dataUrl: '', color: '#f2b880' },
    { title: '工場ロア第2回「月の満ち欠け」', url: 'https://youtu.be/SC9zBSadCF0', imageUrl: '/api/asset?name=lore-ep02.jpg', dataUrl: '', color: '#a3b8e8' },
    { title: 'ブラウザだけでボイスチェンジャー！', url: 'https://note.com/nifty_sheep7386/n/na5c4727898d1', imageUrl: '/api/asset?name=note-voicechanger.jpg', dataUrl: '', color: '#b8e0c8' },
    { title: '既に半分、足をつっこんでいます。Muse Voiceと、声でやっていないだけ', url: 'https://note.com/heron_sub/n/naf3ec4c67c03', imageUrl: '/api/asset?name=note-voice.jpg', dataUrl: '', color: '#e8b8d0' },
    { title: '工場画像 2026-12-15 (1)', url: '', imageUrl: '/api/asset?name=factory-20261215-1.jpg', dataUrl: '', color: '#f7dc6f' },
    { title: '工場画像 2026-12-15 (2)', url: '', imageUrl: '/api/asset?name=factory-20261215-2.jpg', dataUrl: '', color: '#f5b7b1' },
    { title: '工場画像 2026-12-16', url: '', imageUrl: '/api/asset?name=factory-20261216.jpg', dataUrl: '', color: '#aed6f1' }
  ];
  s.rooms['01'] = r1;
  return s;
}

function normalizeSpace(raw, fallback, roomNum) {
  const out = Object.assign({}, fallback, raw || {});
  out.exterior = normalizeExterior(raw && raw.exterior, roomNum || 1);
  out.interior = normalizeInterior(raw && raw.interior, roomNum || 1);
  out.building = normalizeBuilding(raw && raw.building);
  out.bgm = Object.assign({ title: '', url: '', dataUrl: '' }, (raw && raw.bgm) || {});
  const ex = Array.isArray(out.exhibits) ? out.exhibits : [];
  out.exhibits = emptyExhibits().map((d, i) => Object.assign({}, d, ex[i] || {}));
  return out;
}
function normalizeState(raw) {
  const seed = seedState();
  const s = Object.assign({}, seed, raw || {});
  s.rooms = {}; s.booths = {};
  // 部屋は75固定ではなく、街レイアウトの区画と保存済みキーから集める
  // (地区追加で76以降の部屋が増えても読める)。
  const roomIds = new Set();
  for (let n = 1; n <= 75; n++) roomIds.add(pad2(n));
  for (const plot of buildTownPlots()) roomIds.add(plot.roomId);
  if (raw && raw.rooms) {
    for (const id of Object.keys(raw.rooms)) {
      if (/^\d{2,3}$/.test(id)) roomIds.add(id);
    }
  }
  for (const id of roomIds) {
    const n = Math.trunc(Number(id)) || 1;
    const fromRaw = raw && raw.rooms ? raw.rooms[id] : null;
    s.rooms[id] = normalizeSpace(fromRaw || (id === '01' && !raw ? seed.rooms['01'] : null), defaultRoom(n), n);
    if (id === '01' && raw && !fromRaw) s.rooms[id] = normalizeSpace(seed.rooms['01'], defaultRoom(1), 1);
  }
  STALL_DEFS.forEach((def, i) => {
    s.booths[def.id] = normalizeSpace(
      raw && raw.booths ? raw.booths[def.id] : null, defaultStall(def.label), i + 2);
  });
  // 旧状態 (画像URL空・BGMパス参照のみ) でも部屋01の展示とBGMが表示・再生できるよう補完する
  const r1 = s.rooms['01'];
  seed.rooms['01'].exhibits.forEach((seedEx, i) => {
    const ex = r1.exhibits[i];
    if (ex && ex.title === seedEx.title && !ex.imageUrl && !ex.dataUrl) ex.imageUrl = seedEx.imageUrl;
  });
  if (!r1.bgm.dataUrl && (!r1.bgm.url || r1.bgm.url === '/bgm/ukiuki_christmas.mp3')) {
    r1.bgm = Object.assign({}, seed.rooms['01'].bgm);
  }
  s.avatar = Object.assign({}, seed.avatar, (raw && raw.avatar) || {});
  s.avatar.name = String(s.avatar.name == null ? '' : s.avatar.name).slice(0, 16);
  s.avatar.nameCustom = s.avatar.nameCustom === true;
  s.volume = clamp(typeof s.volume === 'number' ? s.volume : 0.6, 0, 1);
  s.muted = !!s.muted;
  return s;
}

let state = normalizeState(null);
let storageMode = 'seed'; // 'neon' | 'local' | 'seed'
let bootStateLoadPromise = null;
let bootStateLoadDone = false;
let bootStateServerLoaded = false;
let bootStateRetryTimer = 0;
let bootPersonalDirty = false;
let bootGuestProfile = null;
const bootEditedSpaces = new Set();
let bootTownRefreshPending = false;
function applyLocalPersonalForBoot(local) {
  if (bootGuestProfile) return bootGuestProfile;
  if (authUser && authUser.sessionToken) {
    const cache = readAccountCache(authUser);
    if (cache) {
      bootGuestProfile = normalizePersonal(cache).profile;
      applyPersonal(bootGuestProfile);
      return bootGuestProfile;
    }
  }
  const localPersonal = readLocalPersonal(local);
  const guest = normalizePersonal(localPersonal.raw);
  if (!localPersonal.exists || guest.filled) saveLocalPersonal(guest.profile);
  bootGuestProfile = guest.profile;
  applyPersonal(guest.profile);
  return bootGuestProfile;
}

// ログイン中の個人設定を DB から読む。戻り値:
// {status:'ok', profile|null} / {status:'unauthorized'} / {status:'unavailable'}
async function fetchDbProfile() {
  const requestToken = currentAuthToken();
  if (!requestToken) return { status: 'unavailable', profile: null };
  try {
    const res = await fetch('/api/profile', {
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + requestToken,
        'x-gallery-presence-session': multiSessionId,
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!isCurrentAuthToken(requestToken)) {
      return { status: 'stale', profile: null, requestToken };
    }
    if (res.status === 401) {
      return { status: 'unauthorized', reason: data.reason || '', followToken: data.followToken || null, profile: null, requestToken };
    }
    if (!data.ok) return { status: 'unavailable', profile: null, requestToken };
    return { status: 'ok', profile: data.profile || null, user: data.user || null, requestToken };
  } catch (e) {
    return { status: isCurrentAuthToken(requestToken) ? 'unavailable' : 'stale', profile: null, requestToken };
  }
}
async function putDbProfile(profile, requestToken) {
  // 撮影ステージではプロフィールも含め保存しない (読み取り専用)。
  if (PHOTO_STAGE) return false;
  const token = requestToken === undefined ? currentAuthToken() : requestToken;
  if (!token) return false;
  try {
    const res = await fetch('/api/profile', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
        'x-gallery-presence-session': multiSessionId,
      },
      body: JSON.stringify({ profile }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      handleAuthInvalid(data.reason || 'login-required', data.followToken || null, token);
      return false;
    }
    return !!data.ok;
  } catch (e) {
    return false;
  }
}
// 個人設定の保存: ログイン中は DB 優先 (端末はアカウント用キャッシュのみ。
// 未ログイン用のローカル設定は上書きしない)。未ログインはローカル保存。
async function savePersonalSettings() {
  if (!bootStateLoadDone) bootPersonalDirty = true;
  const profile = personalFromState();
  const user = authUser;
  const requestToken = currentAuthToken();
  if (user) {
    saveAccountCache(user, profile);
    if (requestToken) await putDbProfile(profile, requestToken);
    return;
  }
  saveLocalPersonal(profile);
}

async function loadState() {
  const bootAuthGeneration = authGeneration;
  const local = readJsonKey(LS_KEY);
  // 通信を待つ前に端末側の名前・姿・音量を適用する。初期取得が
  // 遅れても、キャラと街を先に出して操作できるようにするため。
  const guestProfile = applyLocalPersonalForBoot(local);
  try {
    const reqStart = Date.now();
    const res = await fetch('/api/state?view=bootstrap', { cache: 'no-store' });
    if (!res.ok) throw new Error('api ' + res.status);
    const data = await res.json();
    updateServerClock(data.serverNow, reqStart);
    // 取得中にユーザーが変えた名前・姿・音量を、共有状態の
    // 差し替えで消さない。
    const personalNow = personalFromState();
    const editedSpaces = [...bootEditedSpaces].map((key) => {
      const [kind, id] = key.split(':');
      return [kind, id, kind === 'room' ? state.rooms[id] : state.booths[id]];
    });
    if (data.database) {
      state = normalizeState(data.state);
      storageMode = 'neon';
      bootStateServerLoaded = true;
    } else if (local) {
      state = normalizeState(local);
      storageMode = 'local';
    } else {
      state = normalizeState(data.state);
      storageMode = 'seed';
    }
    for (const [kind, id, space] of editedSpaces) {
      if (space) {
        if (kind === 'room') state.rooms[id] = space;
        else state.booths[id] = space;
      }
    }
    applyPersonal(personalNow);
  } catch (e) {
    const personalNow = personalFromState();
    const editedSpaces = [...bootEditedSpaces].map((key) => {
      const [kind, id] = key.split(':');
      return [kind, id, kind === 'room' ? state.rooms[id] : state.booths[id]];
    });
    state = normalizeState(local);
    storageMode = local ? 'local' : 'seed';
    for (const [kind, id, space] of editedSpaces) {
      if (space) {
        if (kind === 'room') state.rooms[id] = space;
        else state.booths[id] = space;
      }
    }
    applyPersonal(personalNow);
  }

  // キャラメイクを開いているだけでは未保存の下書きを正本にしない。
  // 実際に保存した時だけ bootPersonalDirty が立ち、その保存を優先する。
  const preservePersonal = () => bootPersonalDirty;
  // 起動取得の間にログイン／ログアウトが起きたら、その完了処理が
  // 名前・姿の正本。古い取得で上書きしたり追従へ落としたりしない。
  if (bootAuthGeneration !== authGeneration) return;
  if (authUser && authUser.sessionToken) {
    // ログイン中は DB 優先。DB に無ければ今の姿を初回として DB へ移す。
    const db = await fetchDbProfile();
    if (db.status === 'stale' || bootAuthGeneration !== authGeneration) return;
    if (db.status === 'ok' && db.profile) {
      if (!preservePersonal()) {
        const fromDb = normalizePersonal(db.profile);
        applyPersonal(fromDb.profile);
        saveAccountCache(authUser, fromDb.profile);
        if (fromDb.filled) putDbProfile(fromDb.profile, db.requestToken);
      } else {
        // 読み込み中にキャラメイク等で変えた設定を優先し、DBへ保存する。
        saveAccountCache(authUser, personalFromState());
        putDbProfile(personalFromState(), db.requestToken);
      }
    } else if (db.status === 'ok') {
      const profile = preservePersonal() ? personalFromState() : guestProfile;
      saveAccountCache(authUser, profile);
      putDbProfile(profile, db.requestToken);
    } else if (db.status === 'unauthorized') {
      if (db.reason === 'session-replaced' && db.followToken) {
        // 後勝ちで置き換えられた: 初期化後に追従・録画モードへ入る。
        // setAuthUser(null) は古い追従予約を消すため、予約はその後に置く。
        // ここで消えるとゲスト在室になり、同じ人が2体表示されてしまう。
        const cache = readAccountCache(authUser);
        if (cache && !preservePersonal()) {
          applyPersonal(normalizePersonal(cache).profile);
        }
        setAuthUser(null);
        pendingFollowToken = db.followToken;
        pendingFollowAuthToken = '';
      } else {
        authSessionExpired = true;
        const cache = readAccountCache(authUser);
        if (cache && !preservePersonal()) {
          applyPersonal(normalizePersonal(cache).profile);
        }
      }
    } else {
      // DB に届かない間はアカウント用キャッシュ、それも無ければローカル
      const cache = readAccountCache(authUser);
      if (cache && !preservePersonal()) {
        applyPersonal(normalizePersonal(cache).profile);
      }
    }
  } else if (authUser) {
    // 旧版ログイン (セッション無し) は DB 保存できない。再ログインを促す。
    authSessionExpired = true;
    const cache = readAccountCache(authUser);
    if (cache && !preservePersonal()) {
      applyPersonal(normalizePersonal(cache).profile);
    }
  }
  if (avatarSettingsOpen && !bootPersonalDirty) {
    // 起動取得で保存済みの姿が届いたら、開いている下書きも
    // 保存済みの名前・姿へ差し替える。未保存の下書きは適用しない。
    try { openAvatarSettings(); } catch (e) {
      console.error('avatar settings refresh after boot failed', e);
    }
  }
}

function reconcileBootStateLoad() {
  // 撮影ステージでは通常の差し替え (街の再表示) をしない。
  // 配置は init のステージ分岐が状態取得の完了後に行う。
  if (PHOTO_STAGE) {
    bootTownRefreshPending = true;
    return;
  }
  if (loginLoadPaused()) {
    bootTownRefreshPending = true;
    return;
  }
  if (!bootPlayable) return;
  if (pendingFollowToken && !followMode.active) {
    const token = pendingFollowToken;
    const requestToken = pendingFollowAuthToken;
    pendingFollowToken = '';
    pendingFollowAuthToken = '';
    if (isCurrentAuthToken(requestToken)) {
      enterFollowMode(token, requestToken);
      return;
    }
  }
  if (avatarSettingsOpen) {
    bootTownRefreshPending = true;
    return;
  }
  bootTownRefreshPending = false;
  // 取得できた自分の姿への差し替えも切り替えとして扱い、背景の
  // 順次ロードを止めてから出す。提示が終わるまで再開しない。
  const gate = beginSwitchGate('boot-state-present');
  // 先に操作を始めていても、位置・向き・視点は保ったまま
  // 取得できた街・家・自分の姿へ差し替える。
  const pos = player.pos.clone();
  const yaw = player.yaw;
  const floor = player.buildingFloor;
  refreshPlayerAvatar();
  applyVolume();
  showTown(pos);
  player.pos.copy(pos);
  player.yaw = yaw;
  player.buildingFloor = floor;
  if (player.avatar) {
    player.avatar.position.copy(player.pos);
    player.avatar.rotation.y = player.yaw;
    syncPlayerAvatarVisibility();
  }
  locationInfo = detectLocation();
  renderRoomPanel();
  updateBgmForLocation();
  presentSwitchGate(gate);
  if (!state.avatar.nameCustom && !modalIsOpen() && !followMode.active) {
    openNamePrompt();
  } else if (authSessionExpired && !modalIsOpen()) {
    toast('名前やアバターを保存するため、もう一度ログインしてください', 4600);
  }
}

function scheduleBootStateRetry() {
  if (bootStateServerLoaded || bootStateRetryTimer) return;
  bootStateRetryTimer = setTimeout(() => {
    bootStateRetryTimer = 0;
    if (!bootStateServerLoaded) refreshSharedState(sharedStateRev);
  }, 3000);
}

function startBootStateLoad() {
  if (!bootStateLoadPromise) {
    bootStateLoadPromise = loadState()
      .catch(() => { /* loadState 内で代替状態へ落とす */ })
      .then(() => {
        bootStateLoadDone = true;
        reconcileBootStateLoad();
        // 初期取得に失敗しても代替状態で街へ入って操作できる。
        // サーバー状態は後から取り直して差し替える。
        scheduleBootStateRetry();
      });
  }
  return bootStateLoadPromise;
}

// アップロード素材の本体は初期取得に入っていない。必要になった1件だけ取る。
const fullSpaceLoaded = new Set();
const fullSpaceRetryAt = new Map();
function spaceHasHeavyClient(data) {
  if (!data) return false;
  const floorHas = (fd) => !!fd && (
    !!(fd.bgm && fd.bgm.hasDataUrl && !fd.bgm.dataUrl) ||
    (Array.isArray(fd.exhibits) &&
     fd.exhibits.some((ex) => ex && ex.hasDataUrl && !ex.dataUrl)));
  if (floorHas(data)) return true;
  const upper = data.building && data.building.upper;
  return !!upper && Object.values(upper).some(floorHas);
}
async function ensureFullSpace(kind, id, priority) {
  const key = kind + ':' + id;
  const data = kind === 'room' ? state.rooms[id] : state.booths[id];
  if (!data || !spaceHasHeavyClient(data)) return data;
  // 保存応答などで本体なしに戻った場合は、取得済み扱いを外して取り直す。
  if (fullSpaceLoaded.has(key)) fullSpaceLoaded.delete(key);
  if (priority !== PRIORITY.operation &&
      performance.now() < (fullSpaceRetryAt.get(key) || 0)) {
    return data;
  }
  const handle = queueAsset({
    id: 'space-full:' + key, manifestId: 'exhibit:image',
    priority: priority !== undefined ? priority : PRIORITY.operation,
    label: '展示とBGM', cache: false,
    meta: { kind: 'space-full', spaceKind: kind, spaceId: id },
    load: async () => {
      const res = await fetch('/api/state?space=' +
        encodeURIComponent(key), { cache: 'no-store' });
      if (!res.ok) throw new Error('api ' + res.status);
      const payload = await res.json();
      if (!payload.ok || !payload.space) throw new Error('no space');
      const section = kind === 'room' ? 'rooms' : 'booths';
      const num = kind === 'room' ? Number(id) || 1 : 2;
      const fallback = kind === 'room' ? defaultRoom(num) : defaultStall(id);
      state[section][id] = normalizeSpace(payload.space, fallback, num);
      // 本体が返っていないのに取得済みにすると、仮画像のまま止まる。
      if (!spaceHasHeavyClient(state[section][id])) {
        fullSpaceLoaded.add(key);
      } else {
        fullSpaceLoaded.delete(key);
      }
      if (typeof refreshExhibitPreviewsForSpace === 'function') {
        try { refreshExhibitPreviewsForSpace(kind, id); } catch (e) { /* 表示側で再試行する */ }
      }
      return state[section][id];
    },
  });
  const result = await handle.promise;
  if (!fullSpaceLoaded.has(key)) {
    fullSpaceRetryAt.set(key, performance.now() + 2500);
  } else {
    fullSpaceRetryAt.delete(key);
  }
  return result && result !== 'color-panel' ? result
    : (kind === 'room' ? state.rooms[id] : state.booths[id]);
}

let saveTimer = null;
// 個人設定の保存と、家/屋台のローカル退避 (個人設定は含めない)。
// 共有状態の編集は saveSharedSpace で1件ずつサーバーへ送る。
function saveState(immediate) {
  if (!bootStateLoadDone) bootPersonalDirty = true;
  const run = async () => {
    // 撮影ステージでは端末キャッシュへも状態を書き戻さない。
    if (PHOTO_STAGE) return;
    if (!followMode.active) await savePersonalSettings();
    try {
      const cache = Object.assign({}, state);
      delete cache.avatar; delete cache.volume; delete cache.muted; delete cache.emoteOrder;
      localStorage.setItem(LS_KEY, JSON.stringify(cache));
    } catch (e) { /* 容量超過時は無視 */ }
  };
  if (immediate) { clearTimeout(saveTimer); run(); return; }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(run, 600);
}
function canEditSpace(kind, id) {
  if (followMode.active || !authUser || !authUser.sessionToken) return false;
  if (authUser.superuser) return true;
  return kind === 'room' && !!authUser.accountId && authUser.roomId === id;
}
async function saveSharedSpace(kind, id, draft) {
  // 撮影ステージは表示・撮影専用。共有状態への保存は一切しない
  // (唯一の例外は OGP 画像の登録で、専用APIだけを使う)。
  if (PHOTO_STAGE) { toast('撮影ステージでは保存できません'); return false; }
  if (!canEditSpace(kind, id)) { toast(kind === 'room' ? 'この家を編集する権限がありません' : 'この屋台を編集する権限がありません'); return false; }
  if (kind === 'room' && !draft.exterior) {
    draft = Object.assign({}, draft, {
      exterior: normalizeExterior(state.rooms[id] && state.rooms[id].exterior, Number(id)),
    });
  }
  if (kind === 'room' && !draft.building) {
    draft = Object.assign({}, draft, {
      building: normalizeBuilding(state.rooms[id] && state.rooms[id].building),
    });
  }
  const requestToken = currentAuthToken();
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + requestToken,
        'x-gallery-presence-session': multiSessionId,
      },
      body: JSON.stringify({ edit: { kind, id, space: draft } }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      handleAuthInvalid(data.reason || 'login-required', data.followToken || null, requestToken);
      return false;
    }
    if (!data.ok) {
      toast(data.reason === 'forbidden' ? (kind === 'room' ? 'この家を編集する権限がありません' : 'この屋台を編集する権限がありません') : '保存に失敗しました');
      return false;
    }
    if (data.state) {
      const normalized = normalizeState(data.state);
      state.rooms = normalized.rooms;
      state.booths = normalized.booths;
      storageMode = 'neon';
      // 保存応答はアップロード本体を含まない。編集中に持っていた本体を
      // 戻し、展示が仮画像へ戻らないようにする。
      const section = kind === 'room' ? 'rooms' : 'booths';
      const savedSpace = state[section][id];
      if (savedSpace && draft) {
        const restore = (nextFd, draftFd) => {
          if (!nextFd || !draftFd) return;
          if (draftFd.bgm && draftFd.bgm.dataUrl && nextFd.bgm) {
            nextFd.bgm.dataUrl = draftFd.bgm.dataUrl;
            nextFd.bgm.hasDataUrl = false;
          }
          (nextFd.exhibits || []).forEach((ex, i) => {
            const d = (draftFd.exhibits || [])[i];
            if (d && d.dataUrl) { ex.dataUrl = d.dataUrl; ex.hasDataUrl = false; }
          });
        };
        restore(savedSpace, draft);
        const upper = savedSpace.building && savedSpace.building.upper;
        const draftUpper = draft.building && draft.building.upper;
        if (upper && draftUpper) {
          for (const f of Object.keys(upper)) restore(upper[f], draftUpper[f]);
        }
      }
      sharedStateRev = Number(normalized.rev) || sharedStateRev;
      fullSpaceLoaded.delete(kind + ':' + id);
      fullSpaceRetryAt.delete(kind + ':' + id);
    }
    // 自分の家の配置を保存したら、個別OGPの撮り直しを予約する。
    if (kind === 'room') ogpAutoNoteSaved(id);
    if (!bootStateLoadDone) bootEditedSpaces.add(kind + ':' + id);
    return true;
  } catch (e) {
    toast('保存に失敗しました');
    return false;
  }
}

let toastTimer = null;
function toast(msg, ms) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms || 3200);
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------- three.js 基盤 ---------------- */
const scene = new THREE.Scene();
scene.background = new THREE.Color('#dfe7e4');
scene.fog = new THREE.Fog('#dfe7e4', 90, 230);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 420);
// スマホでは起動直後の操作を優先し、まず低解像度・AAなしで出す。
// フレームが安定したら animate 側で解像度だけ段階的に上げる。
const renderer = new THREE.WebGLRenderer({
  antialias: !IS_MOBILE, alpha: false, stencil: false,
  powerPreference: 'high-performance',
});
let adaptivePixelRatio = IS_MOBILE ? 1 : QUALITY.pixelRatioCap;
renderer.setPixelRatio(Math.min(devicePixelRatio, adaptivePixelRatio));
renderer.setSize(innerWidth, innerHeight);
$('scene').appendChild(renderer.domElement);
const hemiLight = new THREE.HemisphereLight(0xfff6e8, 0xb8c8d8, 1.75);
scene.add(hemiLight);
const ambientLight = new THREE.AmbientLight(0xffffff, 0.55);
scene.add(ambientLight);
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(18, 30, 12);
// 質感が光と影で読めるよう、プレイヤー周辺だけ影を落とす (1024px)
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// 街の大半は静止物。影を毎フレーム描き直すと起動直後と移動中の
// 入力処理まで遅れるため、影の更新は間引く (animate 側)。
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
sun.castShadow = true;
sun.shadow.mapSize.set(QUALITY.shadowSize, QUALITY.shadowSize);
sun.shadow.camera.left = -QUALITY.shadowRange;
sun.shadow.camera.right = QUALITY.shadowRange;
sun.shadow.camera.top = QUALITY.shadowRange;
sun.shadow.camera.bottom = -QUALITY.shadowRange;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 90;
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);
/* ---------------- アプリ内時間・空・天候 ----------------
   実時間1時間 = アプリ内1日。全ユーザー同じ時刻・天候になるよう、
   サーバー時刻を基準に決定的に計算する (DB書き込みなし)。
   空・光・ガス灯・窓明かり・雨雪霧は徐々に移り変わる。 */
let serverClockOffsetMs = 0;
let serverClockSynced = false;
function updateServerClock(serverNow, requestStartMs) {
  if (!Number.isFinite(serverNow)) return;
  const now = Date.now();
  const rtt = Math.max(0, now - (requestStartMs || now));
  const offset = serverNow + rtt / 2 - now;
  if (!serverClockSynced || Math.abs(offset - serverClockOffsetMs) > 2000) {
    serverClockOffsetMs = offset;
  } else {
    serverClockOffsetMs += (offset - serverClockOffsetMs) * 0.25;
  }
  serverClockSynced = true;
}
const nowServerMs = () => Date.now() + serverClockOffsetMs;

// 夜に灯る窓・ガス灯の炎など、時刻で変わる共有マテリアル。
// 実ライトは増やさず発光と光の輪で表現する (スマホ性能のため)。
const dynamicMats = {};
function dynamicMat(key, make) {
  if (!dynamicMats[key]) {
    const m = make();
    m.userData.shared = true;
    dynamicMats[key] = m;
  }
  return dynamicMats[key];
}
const sharedWindowGlassMat = (occupied) => dynamicMat(
  occupied ? 'windowglass-occupied' : 'windowglass-vacant',
  () => new THREE.MeshStandardMaterial({
    color: '#cfeaf5', roughness: 0.18, metalness: 0.05,
    emissive: '#ffb84d', emissiveIntensity: 0,
  }));
const sharedLampGlassMat = () => dynamicMat('lampglass',
  () => new THREE.MeshStandardMaterial({
    color: '#ffe9b8', roughness: 0.3,
    emissive: '#ffb84d', emissiveIntensity: 0,
  }));
const sharedFlameMat = () => dynamicMat('flame',
  () => new THREE.MeshStandardMaterial({
    color: '#ffb84d', roughness: 0.4,
    emissive: '#ff9a2e', emissiveIntensity: 0,
  }));
const sharedLampShadeMat = () => dynamicMat('lampshade',
  () => new THREE.MeshStandardMaterial({
    color: '#f7e3bc', roughness: 0.9, side: THREE.DoubleSide,
    emissive: '#ffb84d', emissiveIntensity: 0,
  }));
const sharedPuddleMat = () => dynamicMat('puddle',
  () => new THREE.MeshStandardMaterial({
    color: '#a8c8e8', roughness: 0.05, metalness: 0.1,
    transparent: true, opacity: 0, depthWrite: false,
  }));
const DYNAMIC_SURFACES = {
  'windowglass-occupied': () => sharedWindowGlassMat(true),
  'windowglass-vacant': () => sharedWindowGlassMat(false),
  lampglass: sharedLampGlassMat,
  flame: sharedFlameMat,
};
// 濡れた道: 雨・雪のあと路面が暗く光る
const wetMaterials = new Map();
function registerWetMaterial(material) {
  if (!material || wetMaterials.has(material)) return material;
  wetMaterials.set(material, {
    roughness: material.roughness == null ? 0.9 : material.roughness,
    color: material.color ? material.color.clone() : null,
  });
  return material;
}
let streetLampPositions = [];
let townLampGlowMat = null;

function radialGlowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, outer);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.userData = { shared: true };
  return tex;
}
function cloudTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  let seed = 1234567;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 16; i++) {
    const x = 44 + rnd() * 168, y = 50 + rnd() * 30, r = 34 + rnd() * 42;
    const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
    grad.addColorStop(0, 'rgba(255,255,255,.30)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  }
  return new THREE.CanvasTexture(c);
}
// 決定的な乱数 (全ユーザーで同じ星・雲の並び)
function seededRandom(seedStart) {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const skyGroup = new THREE.Group();
scene.add(skyGroup);
const skyUniforms = {
  topColor: { value: new THREE.Color('#7ec8e8') },
  horizonColor: { value: new THREE.Color('#e8f4f8') },
  bottomColor: { value: new THREE.Color('#cfe0d8') },
  sunDirection: { value: new THREE.Vector3(0, 1, 0) },
  sunColor: { value: new THREE.Color('#fff2cf') },
  sunGlow: { value: 0 },
  moonDirection: { value: new THREE.Vector3(0, -1, 0) },
  nightAmount: { value: 0 },
  cloudAmount: { value: 0 },
};
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(185, 32, 18),
  new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: [
      'varying vec3 vDir;',
      'void main() {',
      '  vDir = normalize(position);',
      '  vec4 mv = modelViewMatrix * vec4(position, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor;',
      'uniform vec3 sunDirection; uniform vec3 sunColor; uniform float sunGlow;',
      'uniform vec3 moonDirection; uniform float nightAmount; uniform float cloudAmount;',
      'varying vec3 vDir;',
      'void main() {',
      '  float h = clamp(vDir.y, -1.0, 1.0);',
      '  vec3 col = h >= 0.0',
      '    ? mix(horizonColor, topColor, pow(h, 0.55))',
      '    : mix(horizonColor, bottomColor, pow(-h, 0.6));',
      '  float sunDot = max(dot(vDir, sunDirection), 0.0);',
      '  col += sunColor * (pow(sunDot, 18.0) * 0.55 + pow(sunDot, 180.0) * 1.1) * sunGlow;',
      '  float moonDot = max(dot(vDir, moonDirection), 0.0);',
      '  col += vec3(0.75, 0.82, 1.0) * pow(moonDot, 40.0) * 0.28 * nightAmount;',
      // 星雲のような色の広がり (夜だけ、ゆっくり流れる)
      '  float neb = sin(vDir.x * 3.1 + vDir.y * 5.0) * sin(vDir.z * 2.7 - vDir.y * 3.4);',
      '  float neb2 = sin(vDir.x * -4.3 + vDir.z * 3.9 + 1.7);',
      '  vec3 nebCol = mix(vec3(0.32, 0.18, 0.55), vec3(0.08, 0.42, 0.48),',
      '    clamp(neb2 * 0.5 + 0.5, 0.0, 1.0));',
      '  col += nebCol * max(neb, 0.0) * 0.16 * nightAmount * smoothstep(0.02, 0.45, h);',
      '  col = mix(col, horizonColor, cloudAmount * 0.35 * smoothstep(0.55, 0.05, h));',
      '  gl_FragColor = vec4(col, 1.0);',
      '}',
    ].join('\n'),
  }));
skyDome.renderOrder = -10;
skyDome.frustumCulled = false;
skyGroup.add(skyDome);

// 星空: 星 + 天の川の帯 + 星雲スプライト + 流れ星
function makeStarPoints(count, seedStart, band) {
  const rnd = seededRandom(seedStart);
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = ['#ffffff', '#cfe0ff', '#ffe9c8', '#ffc8e0', '#b8f0e8']
    .map((c) => new THREE.Color(c));
  for (let i = 0; i < count; i++) {
    let dir;
    if (band) {
      // 天の川: 傾いた帯のまわりに集める
      const t = rnd() * Math.PI * 2;
      const spread = (rnd() + rnd() + rnd() - 1.5) * 0.16;
      dir = new THREE.Vector3(
        Math.cos(t) * 0.86, Math.sin(t) * 0.72 + 0.28 + spread,
        Math.sin(t) * 0.5 + spread * 0.6).normalize();
      if (dir.y < 0.04) dir.y = 0.04 + rnd() * 0.2;
      dir.normalize();
    } else {
      const az = rnd() * Math.PI * 2;
      const y = 0.05 + Math.pow(rnd(), 0.7) * 0.95;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      dir = new THREE.Vector3(Math.cos(az) * r, y, Math.sin(az) * r);
    }
    positions.set([dir.x * 172, dir.y * 172, dir.z * 172], i * 3);
    const col = palette[Math.floor(rnd() * palette.length)];
    const bright = band ? 0.35 + rnd() * 0.5 : 0.55 + rnd() * 0.45;
    colors.set([col.r * bright, col.g * bright, col.b * bright], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const material = new THREE.PointsMaterial({
    size: band ? 1.5 : 2.1, sizeAttenuation: false, vertexColors: true,
    transparent: true, opacity: 0, depthWrite: false, fog: false,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = -9;
  skyGroup.add(points);
  return points;
}
// 星空・星雲は初期表示には不要なので後回しにする。ただし雲・雨・雪は
// 天候表示そのものなので、星空詳細の最後に置かず、天候が出た
// フレームで ensureWeatherVisuals が用意する。
// 基本の空 (色・太陽・月・明るさ・天候の状態) は skyDome と光だけで先に出る。
let starPoints = null;
let milkyWayPoints = null;
const nebulaSprites = [];
let skyDetailQueued = false;
function* buildSkyDetail() {
  if (starPoints) return;
  starPoints = makeStarPoints(QUALITY.starCount, 20261218, false);
  yield;
  milkyWayPoints = makeStarPoints(QUALITY.milkyCount, 777001, true);
  yield;
  const rnd = seededRandom(424242);
  const tints = ['rgba(150,110,255,.55)', 'rgba(70,200,210,.5)',
    'rgba(255,140,200,.45)', 'rgba(110,140,255,.5)'];
  for (let i = 0; i < QUALITY.nebulaCount; i++) {
    const tex = radialGlowTexture(tints[i % tints.length], 'rgba(0,0,0,0)');
    const material = new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(material);
    const az = rnd() * Math.PI * 2;
    const y = 0.3 + rnd() * 0.6;
    const r = Math.sqrt(1 - y * y);
    sprite.position.set(Math.cos(az) * r * 168, y * 168, Math.sin(az) * r * 168);
    const scale = 70 + rnd() * 80;
    sprite.scale.set(scale, scale * 0.62, 1);
    sprite.renderOrder = -9;
    skyGroup.add(sprite);
    nebulaSprites.push(sprite);
    yield;
  }
}
const sunDisc = new THREE.Mesh(new THREE.CircleGeometry(6.5, 32),
  new THREE.MeshBasicMaterial({ color: '#fff6d8', fog: false, transparent: true }));
sunDisc.renderOrder = -8;
skyGroup.add(sunDisc);
const sunGlowSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: radialGlowTexture('rgba(255,240,200,.95)', 'rgba(255,180,90,.35)'),
  transparent: true, opacity: 0, depthWrite: false, fog: false,
  blending: THREE.AdditiveBlending,
}));
sunGlowSprite.scale.set(64, 64, 1);
sunGlowSprite.renderOrder = -8;
skyGroup.add(sunGlowSprite);
const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(5.2, 32),
  new THREE.MeshBasicMaterial({ color: '#f4f7ff', fog: false, transparent: true }));
moonDisc.renderOrder = -8;
skyGroup.add(moonDisc);
const moonGlowSprite = new THREE.Sprite(new THREE.SpriteMaterial({
  map: radialGlowTexture('rgba(220,232,255,.9)', 'rgba(150,175,255,.3)'),
  transparent: true, opacity: 0, depthWrite: false, fog: false,
  blending: THREE.AdditiveBlending,
}));
moonGlowSprite.scale.set(42, 42, 1);
moonGlowSprite.renderOrder = -8;
skyGroup.add(moonGlowSprite);
// 流れ星 (夜だけ、決定的な周期で時々流れる)
const shootingStar = new THREE.Mesh(
  new THREE.PlaneGeometry(16, 0.55),
  new THREE.MeshBasicMaterial({
    map: radialGlowTexture('rgba(255,255,255,.95)', 'rgba(170,200,255,.25)'),
    transparent: true, opacity: 0, depthWrite: false, fog: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
shootingStar.renderOrder = -8;
shootingStar.frustumCulled = false;
skyGroup.add(shootingStar);

// 雲 (スプライト。曇り・雨・雪で濃くなる)
const cloudSprites = [];
function buildClouds() {
  if (cloudSprites.length) return;
  const tex = cloudTexture();
  const rnd = seededRandom(1357911);
  for (let i = 0; i < QUALITY.cloudCount; i++) {
    const material = new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false,
    });
    const sprite = new THREE.Sprite(material);
    const az = rnd() * Math.PI * 2;
    const radius = 95 + rnd() * 55;
    sprite.position.set(Math.cos(az) * radius, 38 + rnd() * 34,
      Math.sin(az) * radius);
    const scale = 42 + rnd() * 46;
    sprite.scale.set(scale, scale * 0.42, 1);
    sprite.renderOrder = -7;
    sprite.userData.drift = 0.35 + rnd() * 0.7;
    skyGroup.add(sprite);
    cloudSprites.push(sprite);
  }
}

// 雨・雪の粒子。プレイヤーの周りの輪の範囲に降らせる。
// 室内では updateSky が粒子自体を止めるため、部屋の中には降らない。
function makePrecipitation(count, seedStart, size, color, opacity) {
  const rnd = seededRandom(seedStart);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const az = rnd() * Math.PI * 2;
    const radius = 6 + rnd() * 20;
    positions.set([Math.cos(az) * radius, rnd() * 26, Math.sin(az) * radius],
      i * 3);
    seeds[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    size, color, transparent: true, opacity: 0, depthWrite: false,
  });
  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  points.userData = { seeds, baseOpacity: opacity };
  scene.add(points);
  return points;
}
let rainPoints = null;
let snowPoints = null;
let weatherVisualStats = null;
// 天候表示と見た目を一致させる。雨・雪・雲はロードキューの
// 後ろで待たせず、必要になったフレームでその場で用意する。
// 粒子数はスマホでも数百点で、生成は1回だけ。ログイン切り替え・
// キャラメイク・モーダル・移動中でも天候だけは遅らせない。
function ensureWeatherVisuals(weather) {
  const visual = weatherVisualState(weather);
  if (visual.needsRain && !rainPoints) {
    rainPoints = makePrecipitation(
      QUALITY.rainCount, 998877, 0.18, '#bcd8f2', 0.8);
  }
  if (visual.needsSnow && !snowPoints) {
    snowPoints = makePrecipitation(
      QUALITY.snowCount, 665544, 0.3, '#ffffff', 0.98);
  }
  if (visual.needsClouds && !cloudSprites.length) buildClouds();
  weatherVisualStats = {
    ...visual,
    rainBuilt: !!rainPoints,
    snowBuilt: !!snowPoints,
    cloudsBuilt: cloudSprites.length > 0,
    rainCount: rainPoints ? rainPoints.geometry.getAttribute('position').count : 0,
    snowCount: snowPoints ? snowPoints.geometry.getAttribute('position').count : 0,
    cloudCount: cloudSprites.length,
    rainVisible: !!(rainPoints && rainPoints.visible),
    snowVisible: !!(snowPoints && snowPoints.visible),
    rainOpacity: rainPoints ? rainPoints.material.opacity : 0,
    snowOpacity: snowPoints ? snowPoints.material.opacity : 0,
    cloudOpacity: cloudSprites.length ? cloudSprites[0].material.opacity : 0,
    fogNear: scene.fog ? scene.fog.near : null,
    fogFar: scene.fog ? scene.fog.far : null,
  };
  return visual;
}
function queueSkyDetail(priority) {
  if (loginLoadPaused() || starPoints || skyDetailQueued) return;
  skyDetailQueued = true;
  queueAsset({
    id: 'sky:detail:build', manifestId: 'sky:detail',
    priority: priority !== undefined ? priority : PRIORITY.background,
    label: '星空', cache: false, meta: { kind: 'sky-detail' },
    onCancel: () => { skyDetailQueued = false; },
    // 生成が失敗しても「登録済み」のまま固定しない。次のフレームの
    // queueSkyDetail で取り直せるよう、成否にかかわらず必ず外す。
    load: function* () {
      try { yield* buildSkyDetail(); return true; }
      finally { skyDetailQueued = false; }
    },
  });
}
// ガス灯・室内あかり用の実ライトは1つだけ (一番近い灯り)
const lampLight = new THREE.PointLight(0xffb84d, 0, 22, 1.8);
scene.add(lampLight);

const SKY_PALETTES = {
  nightTop: new THREE.Color('#101a3d'), nightHorizon: new THREE.Color('#2a3560'),
  dawnTop: new THREE.Color('#7a8fd0'), dawnHorizon: new THREE.Color('#ffb88a'),
  dayTop: new THREE.Color('#5db9ec'), dayHorizon: new THREE.Color('#dff3f8'),
  duskTop: new THREE.Color('#5a6ab8'), duskHorizon: new THREE.Color('#ff9a6a'),
  cloudTop: new THREE.Color('#8a97a8'), cloudHorizon: new THREE.Color('#c8d2da'),
  fogColor: new THREE.Color('#d8e2e6'),
  sunWarm: new THREE.Color('#ff9a4d'), sunWhite: new THREE.Color('#fff4e0'),
  moonLight: new THREE.Color('#a8c0f0'),
};
const _skyTop = new THREE.Color();
const _skyHorizon = new THREE.Color();
const _tmpColor = new THREE.Color();
const _sunDir = new THREE.Vector3();
const _moonDir = new THREE.Vector3();
let skyHudAt = 0;
let currentSky = null;

function updateSky(dt, elapsed) {
  // クリスマスステージ中は天候を常に雪に固定する。通常ステージへ
  // 戻った次のフレームから、通常の決定的天候へ戻る。
  const sky = skyStateAt(nowServerMs(),
    seasonalStage === 'christmas' ? 'snow' : '');
  currentSky = sky;
  const w = sky.weather;
  // 屋外の天候を室内へ持ち込まない。ベランダ・屋上テラスは屋外として
  // そのまま降らせ、屋根のある室内では雨・雪の粒子を止め、霧も効かせない。
  // 外へ出た次のフレームで通常の天候表示へ戻る。
  const weatherInside = townPlotInside(player.pos);
  const indoorWeatherSuppressed = !!(weatherInside && !weatherInside.area);
  // 表示する天候の見た目を、このフレームの描画前に用意する。
  ensureWeatherVisuals(w);
  const day = sky.daylight;
  const dusk = sky.dusk;
  const night = sky.night;
  const isMorning = sky.time.hour < 12;
  // 空の色: 夜 -> 朝焼け/夕焼け -> 昼 を連続補間し、天候で曇らせる
  _skyTop.copy(SKY_PALETTES.nightTop)
    .lerp(isMorning ? SKY_PALETTES.dawnTop : SKY_PALETTES.duskTop, dusk)
    .lerp(SKY_PALETTES.dayTop, day);
  _skyHorizon.copy(SKY_PALETTES.nightHorizon)
    .lerp(isMorning ? SKY_PALETTES.dawnHorizon : SKY_PALETTES.duskHorizon, dusk)
    .lerp(SKY_PALETTES.dayHorizon, day);
  const cloudDim = w.cloud * (0.25 + day * 0.55);
  _skyTop.lerp(SKY_PALETTES.cloudTop, cloudDim * 0.75);
  _skyHorizon.lerp(SKY_PALETTES.cloudHorizon, cloudDim * 0.7);
  _skyHorizon.lerp(SKY_PALETTES.fogColor, w.fog * 0.85);
  _skyTop.lerp(SKY_PALETTES.fogColor, w.fog * 0.7);
  skyUniforms.topColor.value.copy(_skyTop);
  skyUniforms.horizonColor.value.copy(_skyHorizon);
  skyUniforms.bottomColor.value.copy(_skyHorizon).multiplyScalar(0.82);
  skyUniforms.nightAmount.value = sky.starVisibility;
  skyUniforms.cloudAmount.value = w.cloud;
  scene.background.copy(_skyHorizon);
  // 霧と視界
  const baseNear = 90;
  const baseFar = 220;
  scene.fog.color.copy(_skyHorizon);
  if (indoorWeatherSuppressed) {
    // 室内の壁・展示・家具へ霧を掛けない。scene.fog自体を外すと
    // マテリアルの再生成が起きるため、十分遠くへ逃がす。
    scene.fog.near = 1000;
    scene.fog.far = 2000;
  } else {
    scene.fog.near = baseNear * (1 - w.fog * 0.82) * (1 - w.rain * 0.35);
    scene.fog.far = baseFar * (1 - w.fog * 0.62) * (1 - w.rain * 0.3) *
      (1 - night * 0.12);
  }
  // 太陽と月の位置
  _sunDir.set(
    Math.cos(sky.sunAltitude) * Math.sin(sky.sunAzimuth),
    Math.sin(sky.sunAltitude),
    Math.cos(sky.sunAltitude) * Math.cos(sky.sunAzimuth)).normalize();
  _moonDir.set(
    Math.cos(sky.moonAltitude) * Math.sin(sky.moonAzimuth),
    Math.sin(sky.moonAltitude),
    Math.cos(sky.moonAltitude) * Math.cos(sky.moonAzimuth)).normalize();
  skyUniforms.sunDirection.value.copy(_sunDir);
  skyUniforms.moonDirection.value.copy(_moonDir);
  skyUniforms.sunColor.value.copy(SKY_PALETTES.sunWarm)
    .lerp(SKY_PALETTES.sunWhite, clamp(sky.sunAltitude * 2.2, 0, 1));
  skyUniforms.sunGlow.value = clamp(sky.rawDaylight + dusk, 0, 1) *
    (1 - w.cloud * 0.75) * (1 - w.fog * 0.8);
  skyGroup.position.set(player.pos.x, 0, player.pos.z);
  const placeDisc = (disc, glow, dir, opacity) => {
    disc.position.copy(dir).multiplyScalar(168);
    disc.lookAt(skyGroup.position.x, 0, skyGroup.position.z);
    disc.material.opacity = opacity;
    disc.visible = opacity > 0.01;
    glow.position.copy(dir).multiplyScalar(166);
    glow.material.opacity = opacity * 0.8;
    glow.visible = opacity > 0.01;
  };
  placeDisc(sunDisc, sunGlowSprite, _sunDir,
    clamp(sky.sunAltitude * 6 + 0.35, 0, 1) * (1 - w.cloud * 0.85) *
    (1 - w.fog * 0.9));
  placeDisc(moonDisc, moonGlowSprite, _moonDir,
    clamp(sky.moonAltitude * 6 + 0.3, 0, 1) * (0.35 + night * 0.65) *
    (1 - w.cloud * 0.8) * (1 - w.fog * 0.9));
  // 星・天の川・星雲だけは詳細として後回し生成する。雲・雨・雪は
  // ensureWeatherVisuals で既に用意済みで、ここへは含めない。
  if (!starPoints && sky.starVisibility > 0.02) {
    queueSkyDetail(PRIORITY.visible);
  }
  if (starPoints && milkyWayPoints) {
    starPoints.material.opacity = sky.starVisibility * 0.95;
    milkyWayPoints.material.opacity = sky.starVisibility * 0.8;
    starPoints.visible = milkyWayPoints.visible = sky.starVisibility > 0.02;
  }
  for (const sprite of nebulaSprites) {
    sprite.material.opacity = sky.starVisibility * 0.34;
    sprite.visible = sky.starVisibility > 0.02;
  }
  // 流れ星: 約23秒周期の決定的なタイミングで1.1秒だけ流れる
  {
    const cycle = (nowServerMs() / 1000) % 23;
    const active = cycle < 1.1 && sky.starVisibility > 0.25;
    shootingStar.material.opacity = active
      ? Math.sin((cycle / 1.1) * Math.PI) * sky.starVisibility : 0;
    shootingStar.visible = active;
    if (active) {
      const t = cycle / 1.1;
      const seed = Math.floor(nowServerMs() / 23000);
      const rnd = seededRandom(seed * 7919 + 13);
      const az = rnd() * Math.PI * 2;
      const startY = 62 + rnd() * 55;
      shootingStar.position.set(
        Math.cos(az) * 150 - t * 55, startY - t * 26,
        Math.sin(az) * 150 + t * 30);
      shootingStar.rotation.z = -0.42;
      shootingStar.lookAt(skyGroup.position.x, shootingStar.position.y,
        skyGroup.position.z);
      shootingStar.rotateZ(-0.42);
    }
  }
  // 雲
  const cloudOpacity = clamp(0.08 + w.cloud * 0.5, 0, 0.6) *
    (0.35 + day * 0.65 + dusk * 0.3);
  _tmpColor.set('#ffffff')
    .lerp(new THREE.Color('#5a6478'), night * 0.75 + w.rain * 0.35)
    .lerp(new THREE.Color('#ffb88a'), dusk * 0.45);
  for (const sprite of cloudSprites) {
    sprite.material.opacity = cloudOpacity;
    sprite.material.color.copy(_tmpColor);
    sprite.visible = cloudOpacity > 0.02;
    sprite.position.x += dt * sprite.userData.drift * (0.6 + w.wind);
    if (sprite.position.x > 165) sprite.position.x = -165;
  }
  // 光: 半球光・環境光・太陽/月光 (影の向きも追随)
  hemiLight.intensity = (0.32 + day * 1.45 + dusk * 0.35) *
    (1 - w.cloud * 0.28);
  hemiLight.color.copy(_skyTop).lerp(new THREE.Color('#fff6e8'), day * 0.55);
  hemiLight.groundColor.set('#8a7a68').lerp(new THREE.Color('#3a4058'), night);
  ambientLight.intensity = 0.16 + day * 0.42 + sky.lampLevel * 0.1;
  const shadowCx = Math.round(player.pos.x / 4) * 4;
  const shadowCz = Math.round(player.pos.z / 4) * 4;
  if (sky.sunAltitude > -0.06) {
    sun.position.set(shadowCx + _sunDir.x * 46,
      Math.max(6, _sunDir.y * 46), shadowCz + _sunDir.z * 46);
    sun.intensity = 2.3 * clamp(sky.rawDaylight + dusk * 0.55, 0, 1) *
      (1 - w.cloud * 0.55) * (1 - w.fog * 0.5);
    sun.color.copy(SKY_PALETTES.sunWarm)
      .lerp(SKY_PALETTES.sunWhite, clamp(sky.sunAltitude * 2.4, 0, 1));
  } else {
    sun.position.set(shadowCx + _moonDir.x * 46,
      Math.max(10, _moonDir.y * 46), shadowCz + _moonDir.z * 46);
    sun.intensity = 0.55 * night * (1 - w.cloud * 0.7);
    sun.color.copy(SKY_PALETTES.moonLight);
  }
  sun.target.position.set(shadowCx, 0, shadowCz);
  // ガス灯・窓明かり (炎の揺らぎ付き)
  const flicker = 0.9 + Math.sin(elapsed * 11.3) * 0.05 +
    Math.sin(elapsed * 23.7 + 1.3) * 0.05;
  const lamp = sky.lampLevel;
  sharedFlameMat().emissiveIntensity = lamp * 2.6 * flicker;
  sharedLampGlassMat().emissiveIntensity = lamp * 1.5 * flicker;
  sharedLampShadeMat().emissiveIntensity = lamp * 0.85;
  sharedWindowGlassMat(true).emissiveIntensity = lamp * 1.15;
  sharedWindowGlassMat(false).emissiveIntensity = lamp * 0.32;
  sharedWindowGlassMat(true).color.set('#cfeaf5')
    .lerp(new THREE.Color('#ffd9a0'), lamp * 0.75);
  if (townLampGlowMat) townLampGlowMat.opacity = lamp * 0.62 * flicker;
  // 一番近い街灯 (または室内) にだけ実ライトを置く
  const inside = townPlotInside(player.pos);
  if (lamp > 0.03 && inside) {
    lampLight.position.set(player.pos.x, player.pos.y + 2.5, player.pos.z);
    lampLight.intensity = lamp * 7;
  } else if (lamp > 0.03 && streetLampPositions.length) {
    let best = null, bestDist = 1e9;
    for (const pos of streetLampPositions) {
      const d = (pos.x - player.pos.x) ** 2 + (pos.z - player.pos.z) ** 2;
      if (d < bestDist) { bestDist = d; best = pos; }
    }
    if (best && bestDist < 24 * 24) {
      lampLight.position.copy(best);
      lampLight.intensity = lamp * 16 * flicker;
    } else {
      lampLight.intensity = 0;
    }
  } else {
    lampLight.intensity = 0;
  }
  // 雨・雪
  const updatePrecip = (points, amount, fallSpeed, sway) => {
    if (!points) return;
    points.material.opacity = amount * points.userData.baseOpacity;
    points.visible = amount > 0.015;
    if (!points.visible) return;
    points.position.set(player.pos.x, 0, player.pos.z);
    const attr = points.geometry.getAttribute('position');
    const seeds = points.userData.seeds;
    for (let i = 0; i < attr.count; i++) {
      let y = attr.getY(i) - dt * fallSpeed * (0.75 + seeds[i] * 0.5);
      if (y < 0) y += 26;
      attr.setY(i, y);
      if (sway) {
        attr.setX(i, attr.getX(i) +
          Math.sin(elapsed * 1.7 + seeds[i] * 20) * dt * sway);
      }
    }
    attr.needsUpdate = true;
  };
  updatePrecip(rainPoints, indoorWeatherSuppressed ? 0 : w.rain, 17, 0);
  updatePrecip(snowPoints, indoorWeatherSuppressed ? 0 : w.snow, 2.6, 0.55);
  if (weatherVisualStats) {
    weatherVisualStats.rainVisible = !!(rainPoints && rainPoints.visible);
    weatherVisualStats.snowVisible = !!(snowPoints && snowPoints.visible);
    weatherVisualStats.rainOpacity = rainPoints ? rainPoints.material.opacity : 0;
    weatherVisualStats.snowOpacity = snowPoints ? snowPoints.material.opacity : 0;
    weatherVisualStats.cloudOpacity = cloudSprites.length
      ? cloudSprites[0].material.opacity : 0;
    weatherVisualStats.fogNear = scene.fog.near;
    weatherVisualStats.fogFar = scene.fog.far;
    weatherVisualStats.indoorWeatherSuppressed = indoorWeatherSuppressed;
    weatherVisualStats.outdoorRainAmount = w.rain;
    weatherVisualStats.outdoorSnowAmount = w.snow;
    weatherVisualStats.outdoorFogAmount = w.fog;
  }
  // 濡れた道と水たまり
  for (const [material, base] of wetMaterials) {
    material.roughness = base.roughness * (1 - w.wet * 0.62);
    if (base.color && material.color) {
      material.color.copy(base.color).multiplyScalar(1 - w.wet * 0.28);
    }
  }
  sharedPuddleMat().opacity = w.wet * 0.5;
  // 小さな時刻・天候表示 (スマホを塞がない)
  const nowMs = performance.now();
  if (nowMs - skyHudAt > 900) {
    skyHudAt = nowMs;
    const el = document.getElementById('skyBadge');
    if (el) {
      const icons = { clear: '☀', cloudy: '☁', rain: '☂', snow: '❄', fog: '霧' };
      const phase = night > 0.65 ? '夜' : dusk > 0.4
        ? (isMorning ? '朝' : '夕') : '昼';
      const icon = w.transitioning
        ? (icons[w.from] || '') + '→' + (icons[w.to] || '')
        : (icons[w.dominant] || '');
      el.textContent = sky.time.label + ' ' + phase + '・' + icon + w.label;
      el.title = 'アプリ内時刻（実時間1時間で1日）と天候';
    }
  }
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

const mat = (color, opts) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.9 }, opts || {}));
// 街の繰り返し部品用: ジオメトリ/マテリアルを共有してスマホでも軽くする。
// 共有物は disposeGroup で破棄しない (userData.shared)。
const sharedGeoCache = new Map();
const sharedMatCache = new Map();
function sharedGeo(key, make) {
  if (!sharedGeoCache.has(key)) {
    const g = make(); g.userData.shared = true; sharedGeoCache.set(key, g);
  }
  return sharedGeoCache.get(key);
}
function sharedMat(color, opts) {
  const key = color + '|' + JSON.stringify(opts || {});
  if (!sharedMatCache.has(key)) {
    const m = mat(color, opts); m.userData.shared = true; sharedMatCache.set(key, m);
  }
  return sharedMatCache.get(key);
}
const unitBoxGeo = () => sharedGeo('unit-box', () => new THREE.BoxGeometry(1, 1, 1));

/* ---- 植物の共有素材 ----
   木・生垣・植え込み・鉢植え・花壇は PLANT_ASSET_CATALOG の同じ
   ジオメトリと質感を使い回す。配置側は位置・大きさ・向き・色だけを持ち、
   植物ごとに同じ形を複製して作らない。葉は球や塊ではなく、小さな葉が
   枝先に集まった房として作り、重なりと隙間が見える形にする。 */
function plantLeafGeometry(length, width, curl, rows = 4, cols = 3) {
  return petalGeometry(length, width, curl, 0.018, rows, cols);
}
function leafSprayGeometry(kind, simple = false) {
  const defs = {
    broad: { count: 32, length: 0.52, width: 0.085, curl: -0.05, lift: 0.36 },
    blossom: { count: 34, length: 0.4, width: 0.072, curl: 0.035, lift: 0.27 },
    maple: { count: 30, length: 0.5, width: 0.11, curl: -0.035, lift: 0.33 },
    fan: { count: 30, length: 0.44, width: 0.12, curl: 0.02, lift: 0.44 },
    needle: { count: 42, length: 0.64, width: 0.02, curl: -0.08, lift: 0.18 },
    hedge: { count: 34, length: 0.4, width: 0.07, curl: -0.03, lift: 0.3 },
  };
  const baseDef = defs[kind] || defs.broad;
  // 簡略表示でも球や塊には戻さない。ただし詳細用と同じ葉数を
  // 全ての遠い木へ使うと、初期表示だけで数十万三角形になるため、
  // 遠景用は葉を大きく少なくした同じ葉房の形を使う。
  const def = simple ? Object.assign({}, baseDef, {
    count: Math.max(9, Math.round(baseDef.count / 3)),
    length: baseDef.length * 1.35,
    width: baseDef.width * 1.55,
  }) : baseDef;
  const parts = [];
  const twig = new THREE.CylinderGeometry(0.012, 0.026, 0.42, simple ? 4 : 6);
  twig.translate(0, 0.16, 0);
  parts.push(twig);
  let seed = kind.length * 977 + def.count * 131;
  const rnd = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed % 10000) / 10000;
  };
  for (let i = 0; i < def.count; i++) {
    const leaf = plantLeafGeometry(
      def.length * (0.72 + rnd() * 0.55),
      def.width * (0.78 + rnd() * 0.5),
      def.curl * (0.6 + rnd() * 0.9),
      simple ? 3 : 4, simple ? 2 : 3);
    const a = (i / def.count) * Math.PI * 2 + rnd() * 0.85;
    const tilt = -0.08 - rnd() * 1.05;
    leaf.rotateZ(tilt);
    leaf.translate(0.02 + rnd() * 0.1,
      def.lift * (0.18 + rnd() * 0.95), (rnd() - 0.5) * 0.12);
    leaf.rotateY(a);
    leaf.rotateX((rnd() - 0.5) * 0.55);
    parts.push(leaf);
  }
  return mergeGeometries(parts);
}
function plantAssetGeo(assetId, simple = false) {
  const cacheKey = simple ? assetId + ':simple' : assetId;
  return sharedGeo(cacheKey, () => {
    if (assetId === 'plant:trunk-segment' ||
        assetId === 'plant:shrub-stem') {
      // 根元側が太く、先へ細くなる節。幹・枝・低木の茎で共有する。
      return new THREE.CylinderGeometry(0.34, 0.5, 1, 9);
    }
    if (assetId === 'plant:root-flare') {
      const geo = new THREE.CylinderGeometry(0.1, 0.34, 1, 7);
      geo.rotateX(Math.PI / 2);
      geo.scale(1, 0.42, 1);
      geo.translate(0, 0, 0.28);
      return geo;
    }
    if (assetId === 'plant:leaf-spray-broad') return leafSprayGeometry('broad', simple);
    if (assetId === 'plant:leaf-spray-blossom') return leafSprayGeometry('blossom', simple);
    if (assetId === 'plant:leaf-spray-maple') return leafSprayGeometry('maple', simple);
    if (assetId === 'plant:leaf-spray-fan') return leafSprayGeometry('fan', simple);
    if (assetId === 'plant:leaf-spray-needle') return leafSprayGeometry('needle', simple);
    if (assetId === 'plant:hedge-spray') return leafSprayGeometry('hedge', simple);
    if (assetId === 'plant:flower-stem') return flowerStemGeometry(0.13);
    if (assetId === 'plant:flower-leaf') return flowerLeafGeometry();
    if (assetId === 'plant:flower-head') return flowerHeadGeometry(0);
    return leafSprayGeometry('broad', simple);
  });
}
const plantAssetMaterialCache = new Map();
function plantAssetMaterial(assetId, instanced = true) {
  const key = assetId + '|' + (instanced ? 'instanced' : 'plain');
  if (!plantAssetMaterialCache.has(key)) {
    const def = PLANT_ASSET_CATALOG[assetId] || {};
    // 10個あっても質感データは1つ。区画を離れて戻っても
    // 再生成・再ロードしないよう、共有素材として固定する。
    plantAssetMaterialCache.set(key, surfaceMaterial(
      THREE, def.material || 'leaf', {
        instanced,
        side: THREE.DoubleSide,
        pinned: true,
      }));
  }
  return plantAssetMaterialCache.get(key);
}
function segmentInstance(from, to, radius, color) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  const length = Math.max(0.01, Math.hypot(dx, dy, dz));
  return {
    pos: new THREE.Vector3(
      (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2),
    ry: Math.atan2(dx, dz),
    rx: Math.acos(Math.max(-1, Math.min(1, dy / length))),
    order: 'YXZ',
    sx: radius * 2, sy: length, sz: radius * 2,
    color,
  };
}
function box(w, h, d, color, x, y, z, opts) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
  m.position.set(x || 0, y || 0, z || 0);
  return m;
}
// 質感マテリアル: 実寸 w x h (m) からテクスチャ繰り返しを決める。
// 色は質感の上にかかる (壁色・屋根色・壁紙色)。
function surfMat(id, color, w, h, opts) {
  const def = SURFACE_DEFS[id] || SURFACE_DEFS.plaster;
  return surfaceMaterial(THREE, id, Object.assign({
    color: color || '#ffffff',
    repeat: [Math.max(0.05, (w || 1) / def.world[0]),
      Math.max(0.05, (h || 1) / def.world[1])],
  }, opts || {}));
}
function boxSurf(w, h, d, id, color, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    surfMat(id, color, Math.max(w, d), h));
  m.position.set(x || 0, y || 0, z || 0);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function planeSurf(w, h, id, color) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
    surfMat(id, color, w, h));
  m.receiveShadow = true;
  return m;
}
function wrapText(ctx, text, maxWidth, maxLines) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let line = '';
  for (const ch of chars) {
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      lines.push(line); line = ch;
      if (lines.length >= maxLines) break;
    } else line += ch;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && chars.join('').length > lines.join('').length) {
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…';
  }
  return lines;
}
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = IS_MOBILE ? 2 : 4;
  return t;
}
// 文字テクスチャは同じ内容を再生成しない。上限付きで古いものから捨てる。
const textTextureCache = new Map();
function cachedTextTexture(key, make) {
  const existing = textTextureCache.get(key);
  if (existing) {
    textTextureCache.delete(key);
    textTextureCache.set(key, existing);
    return existing;
  }
  const tex = make();
  tex.userData.shared = true;
  textTextureCache.set(key, tex);
  const limit = IS_MOBILE ? 56 : 96;
  while (textTextureCache.size > limit) {
    const oldest = textTextureCache.keys().next().value;
    const old = textTextureCache.get(oldest);
    textTextureCache.delete(oldest);
    if (old && old.dispose) old.dispose();
  }
  return tex;
}
function panelTexture(ex, sub) {
  const key = 'panel|' + (ex.title || '') + '|' + (ex.color || '') + '|' + (sub || '');
  return cachedTextTexture(key, () => canvasTexture(
    Math.round(512 * QUALITY.signTextureScale),
    Math.round(384 * QUALITY.signTextureScale), (ctx, w, h) => {
    ctx.fillStyle = ex.color || '#c9d6e8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.beginPath(); ctx.arc(w * 0.82, h * 0.2, 90, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(w * 0.12, h * 0.88, 70, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(43,36,56,.92)';
    ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lines = wrapText(ctx, ex.title || '(無題)', w - 56, 4);
    lines.forEach((ln, i) => ctx.fillText(ln, w / 2, h / 2 + (i - (lines.length - 1) / 2) * 50));
    if (sub) { ctx.font = '24px sans-serif'; ctx.fillStyle = 'rgba(43,36,56,.65)'; ctx.fillText(sub, w / 2, h - 34); }
  }));
}
function signTexture(main, sub, bg) {
  const key = 'sign|' + main + '|' + (sub || '') + '|' + (bg || '');
  return cachedTextTexture(key, () => canvasTexture(
    Math.round(512 * QUALITY.signTextureScale),
    Math.round(192 * QUALITY.signTextureScale), (ctx, w, h) => {
    ctx.fillStyle = bg || '#fff8ec'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e07856'; ctx.lineWidth = 10; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#2b2438'; ctx.textAlign = 'center';
    ctx.font = 'bold 46px sans-serif';
    wrapText(ctx, main, w - 48, 2).forEach((ln, i, a) =>
      ctx.fillText(ln, w / 2, h / 2 - 6 + (i - (a.length - 1) / 2) * 52));
    if (sub) { ctx.font = '26px sans-serif'; ctx.fillStyle = 'rgba(43,36,56,.65)'; ctx.fillText(sub, w / 2, h - 30); }
  }));
}

const texLoader = new THREE.TextureLoader();
texLoader.setCrossOrigin('anonymous');
let clickables = [];

function youtubeId(url) {
  const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|shorts\/|embed\/))([\w-]{6,})/);
  return m ? m[1] : '';
}
// 展示プレビュー画像: アップロード/画像URL > YouTubeサムネイル > リンク先og:image(サーバー経由)
function exhibitPreviewUrl(ex) {
  if (ex.dataUrl || ex.imageUrl) return ex.dataUrl || ex.imageUrl;
  const yt = youtubeId(ex.url);
  if (yt) return 'https://i.ytimg.com/vi/' + yt + '/hqdefault.jpg';
  if (ex.url && /^https:\/\//.test(ex.url)) return '/api/preview?url=' + encodeURIComponent(ex.url);
  return '';
}

// data: URL は先頭が形式ヘッダで同じになりやすい。先頭だけを
// キーにすると、別の画像・曲が同じ素材として扱われてしまう。
// 長さと先頭・中間・末尾で指紋を作る (全体走査はしない)。
function srcFingerprint(src) {
  const s = String(src || '');
  if (s.length <= 240) return s;
  const mid = Math.floor(s.length / 2);
  return s.length + ':' + s.slice(0, 80) + ':' +
    s.slice(mid - 40, mid + 40) + ':' + s.slice(-80);
}

const exhibitPreviewFrames = new Set();
const EXHIBIT_PREVIEW_RETRY_MS = 2500;
function currentExhibitForRef(ref) {
  if (!ref || !ref.kind || !ref.id) return null;
  const base = ref.kind === 'room' ? state.rooms[ref.id] : state.booths[ref.id];
  if (!base) return null;
  const fd = ref.kind === 'room' ? floorDataOf(base, ref.floor || 1) : base;
  return fd && fd.exhibits ? fd.exhibits[ref.index || 0] : null;
}
function exhibitFrameInScene(frameState) {
  let node = frameState && frameState.plane;
  while (node) {
    if (node === scene) {
      frameState.wasInScene = true;
      return true;
    }
    node = node.parent;
  }
  return false;
}
function scheduleExhibitPreviewRetry(frameState, delayMs) {
  if (!frameState || frameState.loaded) return;
  clearTimeout(frameState.retryTimer);
  frameState.retryTimer = setTimeout(() => {
    frameState.retryTimer = 0;
    if (frameState.wasInScene && !exhibitFrameInScene(frameState)) {
      exhibitPreviewFrames.delete(frameState);
      return;
    }
    queueExhibitPreview(frameState);
  }, Math.max(50, delayMs || EXHIBIT_PREVIEW_RETRY_MS));
}
// 展示テクスチャの2段構え。遠景・窓越しの枠は縮小版 (長辺480px) を
// 使い、近付いた枠と入室中の家の枠だけ原寸を使う。原寸は表示に
// 切り替わるまで GPU へ転送されない (Texture を作るだけでは転送
// されない)。切り替えにはヒステリシスを持たせ、境界でちらつかせない。
const EXHIBIT_SMALL_MAX = 480;
const EXHIBIT_FULL_NEAR_M = 9;
const EXHIBIT_FULL_FAR_M = 15;
function makeExhibitSmallTexture(fullTex) {
  const img = fullTex && fullTex.image;
  if (!img || !img.width || !img.height) return fullTex;
  const scale = Math.min(1,
    EXHIBIT_SMALL_MAX / Math.max(img.width, img.height));
  if (scale >= 1) return fullTex;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return fullTex;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const small = new THREE.CanvasTexture(canvas);
    small.colorSpace = THREE.SRGBColorSpace;
    small.anisotropy = IS_MOBILE ? 2 : 4;
    small.userData.shared = true;
    small.userData.exhibitSmall = true;
    return small;
  } catch (e) {
    return fullTex;
  }
}
function makeExhibitTexRecord(fullTex) {
  const small = makeExhibitSmallTexture(fullTex);
  return {
    full: fullTex,
    small,
    isExhibitTexRecord: true,
    dispose() {
      try { fullTex.dispose(); } catch (e) { /* ignore */ }
      if (small !== fullTex) {
        try { small.dispose(); } catch (e) { /* ignore */ }
      }
    },
  };
}
// その枠に今どちらの版を出すべきか。窓越しは常に縮小版 (街路から
// 見る大きさでは原寸と見分けがつかない)。撮影ステージの対象家は
// 撮影用に常時原寸。
function exhibitTierFor(frameState, currentTier) {
  const ref = (frameState && frameState.ref) || {};
  if (ref.window) return 'small';
  if (PHOTO_STAGE && ref.kind === 'room' &&
      String(ref.id || '') === stageRoomId()) return 'full';
  const target = loadContextTarget();
  if (target && target.kind === ref.kind &&
      String(target.id || '') === String(ref.id || '')) return 'full';
  if (!Number.isFinite(ref.x) || !Number.isFinite(ref.z)) return 'full';
  const d = Math.hypot(player.pos.x - ref.x, player.pos.z - ref.z);
  if (currentTier === 'full') {
    return d > EXHIBIT_FULL_FAR_M ? 'small' : 'full';
  }
  return d <= EXHIBIT_FULL_NEAR_M ? 'full' : 'small';
}
// 距離・文脈の変化に合わせて、表示中の展示テクスチャを縮小版と
// 原寸の間で差し替える。約1秒間隔の確認で十分 (境界では
// ヒステリシスが効く)。シーンから外れた枠は対象外。
let exhibitTierCheckedAt = 0;
function refreshExhibitTextureTiers(now) {
  if (now - exhibitTierCheckedAt < 900) return;
  exhibitTierCheckedAt = now;
  for (const frameState of [...exhibitPreviewFrames]) {
    if (!frameState.loaded || !frameState.texRecord) continue;
    if (frameState.wasInScene && !exhibitFrameInScene(frameState)) continue;
    const want = exhibitTierFor(frameState, frameState.texTier);
    if (want === frameState.texTier) continue;
    frameState.texTier = want;
    frameState.planeMat.map = want === 'full'
      ? frameState.texRecord.full : frameState.texRecord.small;
    frameState.planeMat.needsUpdate = true;
  }
}
function applyExhibitTexture(frameState, record, src) {
  const ex = currentExhibitForRef(frameState.ref) || frameState.exhibit;
  if (!record || !record.full || !record.full.isTexture ||
      exhibitPreviewUrl(ex) !== src) return false;
  frameState.exhibit = ex;
  frameState.texRecord = record;
  frameState.texTier = exhibitTierFor(frameState, '');
  frameState.planeMat.map = frameState.texTier === 'full'
    ? record.full : record.small;
  frameState.planeMat.needsUpdate = true;
  frameState.loaded = true;
  frameState.loadedSrc = src;
  frameState.failed = false;
  frameState.loadingSrc = '';
  frameState.retryAt = 0;
  clearTimeout(frameState.retryTimer);
  frameState.retryTimer = 0;
  return true;
}
function failExhibitPreview(frameState, src, reason) {
  const ex = currentExhibitForRef(frameState.ref) || frameState.exhibit;
  if (exhibitPreviewUrl(ex) !== src || frameState.loaded) return;
  frameState.loadingSrc = '';
  frameState.failed = true;
  frameState.failReason = reason || 'load-failed';
  frameState.attempts = (frameState.attempts || 0) + 1;
  frameState.retryAt = performance.now() + EXHIBIT_PREVIEW_RETRY_MS;
  // 再入室や文脈変化を待たず、その場にいても仮画像から差し替える。
  scheduleExhibitPreviewRetry(frameState, EXHIBIT_PREVIEW_RETRY_MS);
}
function exhibitPreviewRelevant(frameState) {
  const ref = frameState && frameState.ref;
  if (!ref) return false;
  // 撮影ステージでは対象の家の展示は距離に関係なく常に対象。
  // 全枠を即時に実物まで読み込むための指定。
  if (PHOTO_STAGE && ref.kind === 'room' &&
      String(ref.id || '') === stageRoomId()) return true;
  const target = loadContextTarget();
  if (target && target.kind === ref.kind &&
      String(target.id || '') === String(ref.id || '')) return true;
  if (!Number.isFinite(ref.x) || !Number.isFinite(ref.z)) return true;
  return Math.hypot(player.pos.x - ref.x, player.pos.z - ref.z) <=
    QUALITY.detailRadius + 8;
}
function queueExhibitPreview(frameState) {
  if (!frameState) return;
  if (!exhibitPreviewRelevant(frameState)) {
    // 遠くの展示・入っていない室内の展示は読み込まない。近づく／
    // 入る／対象画面を開いたときに改めて登録する。
    frameState.loadingSrc = '';
    scheduleExhibitPreviewRetry(frameState, 5000);
    return;
  }
  if (frameState.wasInScene && !exhibitFrameInScene(frameState)) {
    exhibitPreviewFrames.delete(frameState);
    return;
  }
  const ref = frameState.ref;
  const ex = currentExhibitForRef(ref) || frameState.exhibit;
  if (!ex || !exhibitHasContent(ex)) return;
  frameState.exhibit = ex;
  const src = exhibitPreviewUrl(ex);
  if (frameState.loaded && frameState.loadedSrc === src) return;
  if (frameState.loaded && frameState.loadedSrc !== src) {
    // 編集や本体取得で展示が変わったら、古い実物・仮画像のままにしない。
    frameState.loaded = false;
    frameState.loadedSrc = '';
    frameState.texRecord = null;
    frameState.texTier = '';
    frameState.planeMat.map = panelTexture(ex, ex.url ? 'クリックで開く' : '');
    frameState.planeMat.needsUpdate = true;
  }
  if (!src) {
    if (ex.hasDataUrl && ref && ref.kind && ref.id) {
      if (frameState.fullRequested) return;
      const waitMs = (frameState.fullRetryAt || 0) - performance.now();
      if (waitMs > 0) {
        frameState.failed = true;
        frameState.failReason = 'full-space-retry-wait';
        scheduleExhibitPreviewRetry(frameState, waitMs);
        return;
      }
      frameState.fullRequested = true;
      frameState.failed = false;
      ensureFullSpace(ref.kind, ref.id, PRIORITY.context)
        .then(() => {
          frameState.fullRequested = false;
          const nextEx = currentExhibitForRef(ref) || ex;
          if (exhibitPreviewUrl(nextEx)) {
            queueExhibitPreview(frameState);
          } else {
            // 本体取得が失敗した／本体が返らなかった場合に即時再帰せず、
            // 間隔を置いて再試行する。仮画像で永久に止めない。
            frameState.failed = true;
            frameState.failReason = 'full-space-not-loaded';
            frameState.attempts = (frameState.attempts || 0) + 1;
            frameState.fullRetryAt =
              performance.now() + EXHIBIT_PREVIEW_RETRY_MS;
            frameState.retryAt = frameState.fullRetryAt;
            scheduleExhibitPreviewRetry(
              frameState, EXHIBIT_PREVIEW_RETRY_MS);
          }
        })
        .catch(() => {
          frameState.fullRequested = false;
          frameState.failed = true;
          frameState.failReason = 'full-space-error';
          frameState.fullRetryAt =
            performance.now() + EXHIBIT_PREVIEW_RETRY_MS;
          frameState.retryAt = frameState.fullRetryAt;
          scheduleExhibitPreviewRetry(frameState, EXHIBIT_PREVIEW_RETRY_MS);
        });
      return;
    }
    // タイトルだけの展示は、タイトル面そのものがプレビュー。
    frameState.loaded = true;
    frameState.loadedSrc = '';
    frameState.failed = false;
    return;
  }
  const now = performance.now();
  if (frameState.failed && now < (frameState.retryAt || 0)) {
    scheduleExhibitPreviewRetry(frameState, frameState.retryAt - now);
    return;
  }
  const taskId = 'exhibit-img:' + srcFingerprint(src);
  const meta = { kind: 'exhibit-image', spaceKind: ref && ref.kind,
    spaceId: ref && ref.id, floor: ref && ref.floor,
    index: ref && ref.index, window: !!(ref && ref.window) };
  const dist = ref && Number.isFinite(ref.x) && Number.isFinite(ref.z)
    ? Math.hypot(player.pos.x - ref.x, player.pos.z - ref.z)
    : (ref && Number.isFinite(ref.distance) ? ref.distance : undefined);
  const entry = {
    id: taskId, manifestId: 'exhibit:image',
    // 画像取得は Promise で終わる軽い処理。生成系の枠とは別の
    // 非同期レーンで並列に進める (室内生成に塞がれない)。
    async: true,
    distance: dist,
    loadRadius: QUALITY.detailRadius + 8,
    position: ref && Number.isFinite(ref.x) ? { x: ref.x, z: ref.z } : null,
    timeoutMs: 12000,
    priority: ref && ref.priority !== undefined
      ? ref.priority : PRIORITY.visible,
    label: '展示画像',
    meta,
  };
  if (frameState.loadingSrc === src) {
    const existing = assetQueue.pending.get(taskId) ||
      assetQueue.active.get(taskId);
    if (existing) {
      // 読み込み中のまま再入室・ログイン・繰り上げが起きたら、
      // 同じ素材を再登録して文脈メタデータと優先順位を付け替える。
      // loadingSrc だけを見て何もしない形にしない。
      queueAsset({ ...entry, load: () => null });
      assetQueue.reorder((task) => contextScoreFor(task), loadContext.reason);
      return;
    }
    // キューから消えているのに読み込み中表示だけ残っていたら、
    // 古い状態を捨てて登録し直す。
    frameState.loadingSrc = '';
  }
  frameState.loadingSrc = src;
  frameState.src = src;
  frameState.failed = false;
  frameState.failReason = '';
  const attempt = (frameState.attemptSeq || 0) + 1;
  frameState.attemptSeq = attempt;
  const handle = queueAsset({
    ...entry,
    load: () => new Promise((resolve, reject) => {
      texLoader.load(src, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = IS_MOBILE ? 2 : 4;
        tex.userData.shared = true;
        const record = makeExhibitTexRecord(tex);
        // キューの時間切れ・取り消しの後に画像が届いても捨てない。
        // 同じ画像を使う仮画像すべてへ実物を差し替え、次回用に残す。
        try {
          assetQueue.cacheFor('exhibit').set(taskId, record, { version: 1 });
        } catch (e) { /* 表示への差し替えを優先する */ }
        for (const other of [...exhibitPreviewFrames]) {
          const otherEx = currentExhibitForRef(other.ref) || other.exhibit;
          if (exhibitPreviewUrl(otherEx) === src && !other.loaded) {
            applyExhibitTexture(other, record, src);
          }
        }
        resolve(record);
      }, undefined, reject);
    }),
  });
  // 読み込み中状態の見張り。キューから消えた、距離・集中モードで
  // 待機した、停止が長引いた場合でも、再確認して差し替えへ進める。
  clearTimeout(frameState.watchdogTimer);
  frameState.watchdogTimer = setTimeout(() => {
    if (frameState.loaded || frameState.loadingSrc !== src) return;
    const existing = assetQueue.pending.get(taskId) ||
      assetQueue.active.get(taskId);
    if (!existing) {
      frameState.loadingSrc = '';
      queueExhibitPreview(frameState);
    } else {
      queueExhibitPreview(frameState);
    }
  }, 15000);
  handle.promise.then((tex) => {
    if (frameState.attemptSeq !== attempt) return;
    clearTimeout(frameState.watchdogTimer);
    if (tex && tex.isExhibitTexRecord) {
      if (!applyExhibitTexture(frameState, tex, src)) {
        // 展示内容が変わっていたら、新しい内容で読み直す。
        frameState.loadingSrc = '';
        queueExhibitPreview(frameState);
      }
    } else {
      failExhibitPreview(frameState, src, 'placeholder-or-timeout');
    }
  });
}
function refreshExhibitPreviewsForSpace(kind, id) {
  let queued = 0;
  for (const frameState of [...exhibitPreviewFrames]) {
    if (frameState.wasInScene && !exhibitFrameInScene(frameState)) {
      exhibitPreviewFrames.delete(frameState);
      continue;
    }
    const ref = frameState.ref || {};
    if (ref.kind !== kind || String(ref.id || '') !== String(id || '')) continue;
    const ex = currentExhibitForRef(ref) || frameState.exhibit;
    const src = exhibitPreviewUrl(ex);
    if (!frameState.loaded || frameState.loadedSrc !== src) {
      queueExhibitPreview(frameState);
      queued++;
    }
  }
  return queued;
}
function exhibitPreviewStats(kind, id) {
  const rows = [...exhibitPreviewFrames]
    .filter((f) => exhibitFrameInScene(f))
    .filter((f) => !kind || (f.ref && f.ref.kind === kind &&
      String(f.ref.id || '') === String(id || '')))
    .map((f) => {
      const ex = currentExhibitForRef(f.ref) || f.exhibit || {};
      const src = exhibitPreviewUrl(ex);
      return {
        kind: f.ref && f.ref.kind, id: f.ref && f.ref.id,
        floor: f.ref && f.ref.floor, index: f.ref && f.ref.index,
        window: !!(f.ref && f.ref.window),
        texTier: f.texTier || '',
        loaded: !!f.loaded, failed: !!f.failed,
        loading: !!f.loadingSrc, hasSrc: !!src,
        srcKind: src.startsWith('data:') ? 'data'
          : src.includes('i.ytimg.com') ? 'youtube'
          : src.startsWith('/api/preview') ? 'link-preview'
          : src ? 'image' : ex.hasDataUrl ? 'uploaded-waiting' : 'title',
        attempts: f.attempts || 0,
        failReason: f.failReason || '',
        retryInMs: Math.max(0, Math.round((f.retryAt || 0) -
          performance.now())),
        title: ex.title || '',
      };
    });
  return {
    total: rows.length,
    loaded: rows.filter((r) => r.loaded).length,
    failed: rows.filter((r) => r.failed).length,
    loading: rows.filter((r) => r.loading).length,
    rows,
  };
}

// 展示1枠分の額縁。プレビュー画像があれば画像、無ければ色面+タイトル。
function makeExhibitFrame(ex, w, h, ref) {
  const g = new THREE.Group();
  // 展示額は木枠 (木目入り) + 内側の細い金縁
  const frame = boxSurf(w + 0.14, h + 0.14, 0.07, 'wood', '#8a6544', 0, 0, -0.02);
  g.add(frame);
  const trimMat = mat('#c9a86a', { roughness: 0.35, metalness: 0.6 });
  // 金縁4本は見た目を変えずに1つのインスタンス描画へまとめる
  // (額1つあたり描画コール 4→1)。
  addInstanced(g, unitBoxGeo(), trimMat, [
    { pos: new THREE.Vector3(0, h / 2 + 0.025, -0.015),
      sx: w + 0.05, sy: 0.035, sz: 0.075 },
    { pos: new THREE.Vector3(0, -h / 2 - 0.025, -0.015),
      sx: w + 0.05, sy: 0.035, sz: 0.075 },
    { pos: new THREE.Vector3(-w / 2 - 0.025, 0, -0.015),
      sx: 0.035, sy: h + 0.05, sz: 0.075 },
    { pos: new THREE.Vector3(w / 2 + 0.025, 0, -0.015),
      sx: 0.035, sy: h + 0.05, sz: 0.075 },
  ]);
  const planeMat = new THREE.MeshBasicMaterial({ map: panelTexture(ex, ex.url ? 'クリックで開く' : '') });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), planeMat);
  plane.position.z = 0.02;
  plane.userData.exhibitRef = ref;
  g.add(plane);
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.22),
    new THREE.MeshBasicMaterial({ map: signTexture(ex.title || '(無題)', '', '#fffdf6') }));
  cap.position.set(0, -h / 2 - 0.16, 0.02);
  g.add(cap);
  clickables.push(plane);
  // 画像は色面の簡略表示を先に出し、今の文脈で必要な家・屋台の
  // 展示から順次読み込む。同じ画像は重複して読まず、上限付き
  // キャッシュで使い回す。アップロード本体が未取得なら、その
  // 家・屋台の本体を取得してから読む。
  const frameState = {
    plane, planeMat, ref, exhibit: ex,
    loaded: false, loadedSrc: '', failed: false, failReason: '',
    loadingSrc: '', src: '', fullRequested: false, fullRetryAt: 0,
    retryAt: 0, retryTimer: 0, watchdogTimer: 0,
    attempts: 0, attemptSeq: 0, wasInScene: false,
    texRecord: null, texTier: '',
  };
  exhibitPreviewFrames.add(frameState);
  queueExhibitPreview(frameState);
  return g;
}

/* ---------------- アバター (ちびキャラ) ---------------- */
// 頭上の名前プレート。常にカメラを向くスプライトで、空欄なら出さない。
function makeNameplate(cfg) {
  const text = String((cfg && cfg.name) || '').trim().slice(0, 16);
  if (!text) return null;
  const font = 'bold 44px sans-serif';
  const meas = document.createElement('canvas').getContext('2d');
  meas.font = font;
  const w = Math.ceil(meas.measureText(text).width) + 48, h = 74;
  const tex = canvasTexture(w, h, (ctx) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(3, 3, w - 6, h - 6, (h - 6) / 2);
    else ctx.rect(3, 3, w - 6, h - 6);
    ctx.fillStyle = 'rgba(255,253,246,.9)'; ctx.fill();
    ctx.strokeStyle = 'rgba(43,36,56,.28)'; ctx.lineWidth = 3; ctx.stroke();
    ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#2b2438';
    ctx.fillText(text, w / 2, h / 2 + 2);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: tex, transparent: true, depthWrite: false
  }));
  const plateH = 0.30;
  sp.scale.set(plateH * w / h, plateH, 1);
  // 頭頂 (約1.84) の少し上。耳・王冠があるときはその上に逃がす。
  const acc = cfg.headAccessory || cfg.accessory || 'none';
  sp.position.y = acc === 'bunnyWhite' || acc === 'bunnyPink' ? 2.52
    : acc === 'catEars' || acc === 'crown' ? 2.34 : 2.16;
  sp.renderOrder = 5;
  return sp;
}
/* 顔バリエーション: 男女10パターンずつ。
   目 (大きさ/縦長/位置/色/たれ・つり)・眉・まつ毛・ほっぺ・口・鼻の組み合わせ。 */
const FACE_PATTERNS = {
  female: [
    { label: '標準', eye: 0.055, tall: 1.5, eyeX: 0.15, eyeY: 0.02, eyeColor: '#2b2438', tilt: 0,
      brow: 0, lash: 0.11, lashAngle: -0.25, cheek: 0.065, cheekColor: '#f7a8b8', mouth: 'smile', mouthSize: 0.05, nose: 0.028 },
    { label: 'たれ目', eye: 0.052, tall: 1.35, eyeX: 0.15, eyeY: 0.01, eyeColor: '#4a3226', tilt: 0.28,
      brow: 0.09, browY: 0.15, lash: 0.10, lashAngle: 0.15, cheek: 0.07, cheekColor: '#f7a8b8', mouth: 'small', mouthSize: 0.038, nose: 0.025 },
    { label: 'つり目', eye: 0.052, tall: 1.45, eyeX: 0.155, eyeY: 0.03, eyeColor: '#2b2438', tilt: -0.3,
      brow: 0.11, browY: 0.145, browAngle: -0.3, lash: 0.13, lashAngle: -0.45, cheek: 0.05, cheekColor: '#f2a0a8', mouth: 'cat', mouthSize: 0.04, nose: 0.026 },
    { label: 'まる目', eye: 0.06, tall: 1.25, eyeX: 0.145, eyeY: 0.02, eyeColor: '#3a2a3a', tilt: 0,
      brow: 0, lash: 0.09, lashAngle: -0.1, cheek: 0.08, cheekColor: '#f78fa8', mouth: 'open', mouthSize: 0.045, nose: 0.03 },
    { label: '眠そう', eye: 0.05, tall: 0.75, eyeX: 0.15, eyeY: 0.0, eyeColor: '#2b2438', tilt: 0.12,
      brow: 0.09, browY: 0.13, lash: 0.12, lashAngle: 0.05, cheek: 0.055, cheekColor: '#f7b8c4', mouth: 'small', mouthSize: 0.034, nose: 0.025 },
    { label: 'きらきら', eye: 0.062, tall: 1.65, eyeX: 0.15, eyeY: 0.025, eyeColor: '#8a3a6a', tilt: -0.08,
      brow: 0, lash: 0.12, lashAngle: -0.3, cheek: 0.07, cheekColor: '#f78fb8', mouth: 'smile', mouthSize: 0.055, nose: 0.026, sparkle: true },
    { label: 'お姉さん', eye: 0.048, tall: 1.15, eyeX: 0.155, eyeY: 0.035, eyeColor: '#3a2a4a', tilt: -0.15,
      brow: 0.12, browY: 0.16, browAngle: -0.12, lash: 0.11, lashAngle: -0.35, cheek: 0.045, cheekColor: '#e8a0a8', mouth: 'small', mouthSize: 0.042, nose: 0.028 },
    { label: '元気', eye: 0.056, tall: 1.4, eyeX: 0.15, eyeY: 0.03, eyeColor: '#5a3a1e', tilt: -0.1,
      brow: 0.1, browY: 0.16, lash: 0.1, lashAngle: -0.2, cheek: 0.075, cheekColor: '#f7a878', mouth: 'grin', mouthSize: 0.065, nose: 0.03 },
    { label: 'クール', eye: 0.05, tall: 1.2, eyeX: 0.155, eyeY: 0.03, eyeColor: '#2a4a7a', tilt: -0.2,
      brow: 0.12, browY: 0.145, browAngle: -0.05, lash: 0.1, lashAngle: -0.3, cheek: 0, mouth: 'flat', mouthSize: 0.04, nose: 0.027 },
    { label: '幼い', eye: 0.05, tall: 1.3, eyeX: 0.14, eyeY: -0.01, eyeColor: '#4a3226', tilt: 0.1,
      brow: 0, lash: 0.08, lashAngle: -0.05, cheek: 0.085, cheekColor: '#f78fa8', mouth: 'small', mouthSize: 0.032, nose: 0.024 },
  ],
  male: [
    { label: '標準', eye: 0.042, tall: 1.15, eyeX: 0.15, eyeY: 0.02, eyeColor: '#2b2438', tilt: 0,
      brow: 0.13, browY: 0.14, browAngle: 0.12, cheek: 0, mouth: 'smile', mouthSize: 0.04, nose: 0.028 },
    { label: 'やさしい', eye: 0.042, tall: 1.05, eyeX: 0.15, eyeY: 0.01, eyeColor: '#4a3226', tilt: 0.25,
      brow: 0.12, browY: 0.15, browAngle: 0.3, cheek: 0.045, cheekColor: '#f2b8a0', mouth: 'smile', mouthSize: 0.045, nose: 0.027 },
    { label: 'きりっと', eye: 0.042, tall: 1.1, eyeX: 0.155, eyeY: 0.03, eyeColor: '#1e2430', tilt: -0.28,
      brow: 0.14, browY: 0.135, browAngle: -0.32, browThick: 0.036, cheek: 0, mouth: 'flat', mouthSize: 0.042, nose: 0.03 },
    { label: 'まる目', eye: 0.05, tall: 1.2, eyeX: 0.145, eyeY: 0.02, eyeColor: '#3a2a1e', tilt: 0,
      brow: 0.11, browY: 0.15, browAngle: 0.1, cheek: 0.05, cheekColor: '#f2b8a0', mouth: 'open', mouthSize: 0.042, nose: 0.03 },
    { label: '眠そう', eye: 0.042, tall: 0.65, eyeX: 0.15, eyeY: 0.0, eyeColor: '#2b2438', tilt: 0.1,
      brow: 0.12, browY: 0.13, browAngle: 0.05, cheek: 0, mouth: 'small', mouthSize: 0.034, nose: 0.027 },
    { label: 'クール', eye: 0.04, tall: 1.0, eyeX: 0.155, eyeY: 0.03, eyeColor: '#2a4a6a', tilt: -0.15,
      brow: 0.13, browY: 0.14, browAngle: -0.05, cheek: 0, mouth: 'flat', mouthSize: 0.04, nose: 0.028 },
    { label: '元気', eye: 0.046, tall: 1.2, eyeX: 0.15, eyeY: 0.03, eyeColor: '#5a3a1e', tilt: -0.08,
      brow: 0.12, browY: 0.16, browAngle: 0.15, cheek: 0.055, cheekColor: '#f2a878', mouth: 'grin', mouthSize: 0.06, nose: 0.03 },
    { label: '大人', eye: 0.04, tall: 0.95, eyeX: 0.155, eyeY: 0.035, eyeColor: '#2b2438', tilt: -0.1,
      brow: 0.14, browY: 0.14, browAngle: -0.08, browThick: 0.034, cheek: 0, mouth: 'small', mouthSize: 0.04, nose: 0.032 },
    { label: 'ほんわか', eye: 0.04, tall: 1.05, eyeX: 0.145, eyeY: 0.01, eyeColor: '#4a3a2a', tilt: 0.15,
      brow: 0.11, browY: 0.15, browAngle: 0.25, cheek: 0.06, cheekColor: '#f7b8a0', mouth: 'smile', mouthSize: 0.042, nose: 0.026 },
    { label: '強面', eye: 0.04, tall: 0.9, eyeX: 0.15, eyeY: 0.025, eyeColor: '#1a1a22', tilt: -0.2,
      brow: 0.15, browY: 0.125, browAngle: -0.4, browThick: 0.042, cheek: 0, mouth: 'flat', mouthSize: 0.045, nose: 0.033 },
  ],
};
function facePatternOf(cfg) {
  const list = FACE_PATTERNS[cfg.gender === 'male' ? 'male' : 'female'];
  const n = Math.trunc(Number(cfg.facePattern));
  return list[n >= 1 && n <= 10 ? n - 1 : 0];
}

const fabricMatCache = new Map();
function fabricMat(color, opts) {
  const key = color + '|' + JSON.stringify(opts || {});
  if (!fabricMatCache.has(key)) {
    const m = surfaceMaterial(THREE, 'cloth', Object.assign({ color }, opts || {}));
    m.userData.shared = true;
    fabricMatCache.set(key, m);
  }
  return fabricMatCache.get(key);
}
function buildAvatar(cfg) {
  cfg = Object.assign({}, cfg, normalizeAvatarCatalog(cfg));
  // 人物モデルは悪化前のまん丸モデルへ戻す。新しい衣装IDは
  // 元モデルの近い形へ寄せ、比率・髪・顔・体は旧形を維持する。
  cfg.hairStyle = { bun: 'bob', sidetail: 'ponytail' }[cfg.hairStyle] || cfg.hairStyle;
  cfg.topStyle = { gown: 'dress', cardigan: 'hoodie', denim: 'hoodie',
    sweater: 'hoodie', blouse: 'tshirt', overalls: 'tshirt' }[cfg.topStyle] || cfg.topStyle;
  cfg.bottomType = { widePants: 'longPants', leggings: 'longPants',
    pleatedSkirt: 'miniSkirt' }[cfg.bottomType] || cfg.bottomType;
  cfg.accessory = ['bunnyWhite', 'bunnyPink', 'catEars', 'crown'].includes(cfg.headAccessory)
    ? cfg.headAccessory : 'none';
  const g = new THREE.Group();
  const skin = cfg.skin || '#ffe0bd';
  const hair = cfg.hairColor || '#6b4226';
  const female = cfg.gender === 'female';

  // 脚・下半身
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.13, 0.52, 0); legR.position.set(0.13, 0.52, 0);
  const shoe = cfg.shoeColor || '#5a4a6a';
  let skirtMesh = null;
  function leg(group, covered, coverColor) {
    const radius = covered ? 0.095 : 0.082;
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, 0.18, 8, 16),
      mat(covered ? coverColor : skin));
    thigh.position.y = -0.16; thigh.scale.z = 1.08; group.add(thigh);
    const shin = new THREE.Group();
    shin.position.y = -0.26;
    const shinMesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, 0.18, 8, 16),
      mat(covered ? coverColor : skin));
    shinMesh.position.y = -0.045; shinMesh.scale.z = 1.08; shin.add(shinMesh);
    const shoeMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 14), mat(shoe));
    // 靴底はアバター原点より下へ出さない。室内床面へめり込ませない。
    shoeMesh.scale.set(0.095, 0.055, 0.15); shoeMesh.position.set(0, -0.18, 0.045);
    shin.add(shoeMesh);
    shin.userData.mesh = shinMesh;
    shin.userData.shoe = shoeMesh;
    group.add(shin);
    return shin;
  }
  const bt = cfg.bottomType || 'longPants';
  let shinL, shinR;
  if (bt === 'longPants') { shinL = leg(legL, true, cfg.bottomColor); shinR = leg(legR, true, cfg.bottomColor); }
  else if (bt === 'shorts') {
    shinL = leg(legL, false); shinR = leg(legR, false);
    const shortsMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), mat(cfg.bottomColor));
    shortsMesh.scale.set(0.29, 0.19, 0.24); shortsMesh.position.y = 0.56;
    shortsMesh.name = 'lowerBody'; g.add(shortsMesh);
  } else if (bt === 'miniSkirt' || bt === 'longSkirt') {
    shinL = leg(legL, false); shinR = leg(legR, false);
    const hgt = bt === 'miniSkirt' ? 0.34 : 0.62;
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, bt === 'miniSkirt' ? 0.46 : 0.52, hgt, 20, 1, true),
      mat(cfg.bottomColor, { side: THREE.DoubleSide }));
    skirt.position.y = 0.72 - hgt / 2;
    skirt.userData.base = { y: skirt.position.y, hgt };
    skirtMesh = skirt;
    g.add(skirt);
  }
  g.add(legL, legR);

  // 上半身: 肩のライン (y=1.02) から腰 (y=0.58) まで。胴を腰より下へ伸ばすと腰が上半身の色になる
  const torsoBottom = cfg.topStyle === 'dress' ? 0.44 : cfg.topStyle === 'kimono' ? 0.50 : 0.58;
  const torsoH = 1.02 - torsoBottom;
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.315, torsoH, 22), mat(cfg.topColor));
  torso.position.y = torsoBottom + torsoH / 2;
  g.add(torso);
  // 腰: ブロックを変えるだけなので、上半身との接合面は胴の下端と
  // 同じサイズ (半径0.315の円) にする。はみ出させも、引っ込ませもしない。
  // ズボンのときは腰もズボンの色 (下半身の色) になる。
  // 腰は脚の付け根が自然につく程度の大きさにする。
  // 上下に大きいと脚をまるっと覆い、小さすぎると脚が離れて見える。
  // 接合面 (半径0.315) から脚の付け根へ向けて細く丸める。
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.26, 0.05, 22),
    mat(cfg.bottomColor));
  waist.position.y = torsoBottom - 0.025; waist.name = 'lowerBody';
  g.add(waist);
  const waistBottom = new THREE.Mesh(new THREE.SphereGeometry(0.26, 22, 16),
    mat(cfg.bottomColor));
  waistBottom.scale.set(1, 0.22, 1); waistBottom.position.y = torsoBottom - 0.05;
  waistBottom.name = 'lowerBody'; g.add(waistBottom);
  // 首と襟: 頭が浮かないよう全スタイルで付ける
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.26, 16), mat(skin));
  neck.position.y = 1.06; g.add(neck);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.045, 10, 22), mat(cfg.topColor));
  collar.rotation.x = Math.PI / 2; collar.position.y = 1.00; g.add(collar);
  // 肩のラインは胴の上端になじませる。大きな球を載せると付け根がぼこっと膨らみ体格が良く見える
  const shoulders = new THREE.Mesh(new THREE.SphereGeometry(1, 22, 16), mat(cfg.topColor));
  shoulders.scale.set(0.275, 0.115, 0.235); shoulders.position.y = 0.97; g.add(shoulders);
  if (cfg.topStyle === 'hoodie') {
    // カンガルーポケット: 四角い箱を貼らず、胴の円筒プロファイルに
    // 沿う一続きの面で作る。下は裾近くで縫い付け、上へ向けて
    // 少し膨らみ、両脇は斜めの差し込み口になる台形。
    const pocketProfileR = (y) => 0.315
      - Math.max(0, Math.min(0.44, y - 0.58)) * (0.08 / 0.44);
    const pocketPoint = (u, v) => {
      // u: -1..1 (左右), v: 0..1 (下..上)
      const y = 0.60 + v * 0.19;
      const halfAngle = 0.74 + (0.50 - 0.74) * v; // 下が広く上が狭い
      const th = u * halfAngle;
      // 縫い付け部 (下・両脇) は胴へ寄せ、中央だけ少し膨らむ
      const edge = Math.pow(Math.abs(u), 3);
      const lift = (0.010 + 0.038 * Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.62))
        * (1 - 0.55 * edge);
      const r = pocketProfileR(y) + lift;
      return new THREE.Vector3(Math.sin(th) * r, y, Math.cos(th) * r);
    };
    const pocketShade = new THREE.Color(cfg.topColor).multiplyScalar(0.86);
    {
      const NU = 28, NV = 14, pos = [], idx = [];
      for (let i = 0; i <= NU; i++) {
        const u = -1 + (i / NU) * 2;
        for (let j = 0; j <= NV; j++) {
          const p = pocketPoint(u, j / NV);
          pos.push(p.x, p.y, p.z);
        }
      }
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
        const p = i * (NV + 1) + j, q = p + NV + 1;
        idx.push(p, q, p + 1, q, q + 1, p + 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, mat(cfg.topColor, { side: THREE.DoubleSide })));
      // 上端の折り返し: 開口部の内側へ少し戻し、板に見せない
      const lipPos = [], lipIdx = [];
      for (let i = 0; i <= NU; i++) {
        const u = -1 + (i / NU) * 2;
        const top = pocketPoint(u, 1);
        const th = u * 0.50;
        const rIn = pocketProfileR(0.755) + 0.012;
        lipPos.push(top.x, top.y, top.z,
          Math.sin(th) * rIn, 0.755, Math.cos(th) * rIn);
      }
      for (let i = 0; i < NU; i++) {
        const p = i * 2;
        lipIdx.push(p, p + 2, p + 1, p + 2, p + 3, p + 1);
      }
      const lipGeo = new THREE.BufferGeometry();
      lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(lipPos, 3));
      lipGeo.setIndex(lipIdx); lipGeo.computeVertexNormals();
      g.add(new THREE.Mesh(lipGeo, mat(pocketShade, { side: THREE.DoubleSide })));
    }
    // 差し込み口 (上端と両脇の斜め) の縁取り。開口部の輪郭を出す。
    const pocketRim = (points, radius) => {
      const curve = new THREE.CatmullRomCurve3(points);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, radius, 10),
        mat(pocketShade)));
    };
    const topRim = [];
    for (let i = 0; i <= 16; i++) topRim.push(pocketPoint(-1 + (i / 16) * 2, 1));
    pocketRim(topRim, 0.013);
    for (const sx of [-1, 1]) {
      const sideRim = [];
      for (let j = 0; j <= 12; j++) sideRim.push(pocketPoint(sx, 0.18 + (j / 12) * 0.82));
      pocketRim(sideRim, 0.013);
    }
    // 下端の縫い目
    const bottomSeam = [];
    for (let i = 0; i <= 16; i++) bottomSeam.push(pocketPoint(-1 + (i / 16) * 2, 0.02));
    pocketRim(bottomSeam, 0.008);
    // フードは首の後ろに寝かせる。輪を顔の周りに回すと顔にめり込む。
    // 首の横から背中へ回る管 + 背中に垂れる袋で作り、頭には触れさせない。
    const hoodCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.25, 1.00, -0.02),
      new THREE.Vector3(-0.27, 0.97, -0.18),
      new THREE.Vector3(0, 0.93, -0.29),
      new THREE.Vector3(0.27, 0.97, -0.18),
      new THREE.Vector3(0.25, 1.00, -0.02),
    ]);
    const hood = new THREE.Mesh(new THREE.TubeGeometry(hoodCurve, 24, 0.082, 12),
      mat(cfg.topColor));
    g.add(hood);
    const hoodPouch = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), mat(cfg.topColor));
    hoodPouch.scale.set(0.23, 0.17, 0.10);
    hoodPouch.position.set(0, 0.86, -0.27);
    g.add(hoodPouch);
  }
  if (['suit', 'leather', 'kimono'].includes(cfg.topStyle)) {
    const profileR = (y) => 0.315 - Math.max(0, Math.min(0.44, y - 0.58)) * (0.08 / 0.44);
    const frontZ = (x, y, lift) => Math.sqrt(Math.max(0.001, profileR(y) ** 2 - x * x)) + (lift || 0.012);
    const shade = (f) => '#' + new THREE.Color(cfg.topColor).multiplyScalar(f).getHexString();
    // 前身頃の曲面に沿う帯 (襟・ラペル・打ち合わせ)。板を貼らない。
    const frontRibbon = (pts, width, color, lift) => {
      const pos = [], idx = [];
      pts.forEach(([x, y], i) => {
        const [px, py] = pts[Math.max(0, i - 1)], [nx, ny] = pts[Math.min(pts.length - 1, i + 1)];
        let dx = nx - px, dy = ny - py;
        const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
        for (const sgn of [-1, 1]) {
          const ex = x - dy * width / 2 * sgn, ey = y + dx * width / 2 * sgn;
          pos.push(ex, ey, frontZ(ex, ey, lift));
        }
      });
      for (let i = 0; i < pts.length - 1; i++) {
        const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide })));
    };
    const frontTube = (pts, radius, color, lift) => {
      const curve = new THREE.CatmullRomCurve3(
        pts.map(([x, y]) => new THREE.Vector3(x, y, frontZ(x, y, lift))));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, radius, 8), mat(color)));
    };
    if (cfg.topStyle === 'suit') {
      // 白シャツのV字 + ネクタイ + ラペル + ボタン + ポケットチーフ
      const pos = [], idx = [], NV = 12;
      for (let j = 0; j <= NV; j++) {
        const v = j / NV, y = 0.66 + v * 0.36, half = 0.015 + v * 0.085;
        for (const sx of [-1, 1]) pos.push(sx * half, y, frontZ(sx * half, y, 0.010));
      }
      for (let j = 0; j < NV; j++) { const a = j * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, mat('#ffffff', { side: THREE.DoubleSide })));
      frontRibbon([[0, 1.01], [0, 0.92], [0, 0.80], [0, 0.70]], 0.045, '#7a2a3a', 0.02);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), mat('#7a2a3a'));
      knot.scale.set(1, 1.25, 0.6); knot.position.set(0, 1.0, frontZ(0, 1.0, 0.02)); g.add(knot);
      for (const sx of [-1, 1]) {
        frontRibbon([[sx * 0.06, 1.03], [sx * 0.15, 0.94], [sx * 0.13, 0.82], [sx * 0.03, 0.68]],
          0.07, shade(0.78), 0.014);
      }
      for (const y of [0.64, 0.585]) {
        const btn = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), mat('#2a2a33'));
        btn.scale.z = 0.5; btn.position.set(0, y, frontZ(0, y, 0.012)); g.add(btn);
      }
      const chief = box(0.07, 0.035, 0.012, '#ffffff', -0.16, 0.88, frontZ(-0.16, 0.88, 0.012));
      chief.rotation.z = 0.15; g.add(chief);
    } else if (cfg.topStyle === 'leather') {
      // 非対称ジッパー + 立ち襟 + ジッパーポケット + ベルト + 肩章
      frontTube([[-0.10, 1.02], [-0.04, 0.88], [0.03, 0.74], [0.08, 0.60]], 0.014, '#c8ccd4', 0.016);
      frontRibbon([[-0.16, 1.03], [-0.10, 0.92], [-0.05, 0.82]], 0.09, shade(0.8), 0.012);
      const collarCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.17, 1.02, 0.13), new THREE.Vector3(-0.24, 1.06, -0.05),
        new THREE.Vector3(0, 1.08, -0.20), new THREE.Vector3(0.24, 1.06, -0.05),
        new THREE.Vector3(0.17, 1.02, 0.13)]);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(collarCurve, 24, 0.05, 10), mat(shade(0.85))));
      for (const sx of [-1, 1]) {
        frontTube([[sx * 0.10, 0.70], [sx * 0.19, 0.76]], 0.011, '#c8ccd4', 0.016);
        const epaulette = box(0.13, 0.025, 0.09, shade(0.8), sx * 0.22, 1.045, 0);
        epaulette.rotation.z = sx * -0.18; g.add(epaulette);
      }
      const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.322, 0.328, 0.07, 22, 1, true),
        mat(shade(0.72), { side: THREE.DoubleSide }));
      belt.position.y = 0.615; g.add(belt);
      const buckle = box(0.09, 0.055, 0.02, '#c8ccd4', 0.08, 0.615, frontZ(0.08, 0.615, 0.02));
      g.add(buckle);
    } else { // kimono
      // 白の半襟 + 打ち合わせ (右前) + 帯 (下半身の色) + 帯締め
      frontRibbon([[-0.10, 1.03], [-0.02, 0.93], [0.10, 0.82], [0.20, 0.72]], 0.075, '#ffffff', 0.012);
      frontRibbon([[0.10, 1.03], [0.03, 0.94], [-0.08, 0.84], [-0.19, 0.74]], 0.085, shade(0.82), 0.018);
      frontRibbon([[-0.10, 1.03], [-0.02, 0.93], [0.10, 0.82], [0.20, 0.72]], 0.045, shade(0.9), 0.022);
      const obi = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.33, 0.17, 22, 1, true),
        mat(cfg.bottomColor, { side: THREE.DoubleSide }));
      obi.position.y = 0.63; g.add(obi);
      const obijime = new THREE.Mesh(new THREE.TorusGeometry(0.325, 0.014, 8, 28),
        mat('#c94f6d'));
      obijime.rotation.x = Math.PI / 2; obijime.position.y = 0.65; g.add(obijime);
      const otaiko = box(0.24, 0.2, 0.07, cfg.bottomColor, 0, 0.68, -0.32);
      g.add(otaiko);
    }
  }
  if (cfg.topStyle === 'sailor') {
    // セーラー襟: 板を貼らず、首まわりから肩・背中へ、体のラインに
    // 沿う一続きの面で作る。角度ごとに上端・下端の高さを変え、
    // 半径は胴のプロファイルに少しだけ足した値にする。
    const smooth01s = (x) => { x = Math.min(1, Math.max(0, x));
      return x * x * x * (x * (x * 6 - 15) + 10); };
    const profileR = (y) => 0.315 - Math.max(0, Math.min(0.44, y - 0.58)) * (0.08 / 0.44);
    // 角度 a (0=正面, π=後ろ) に対する高さ。点の間はなめらかにつなぐ。
    const byAngle = (pts, a) => {
      for (let i = 1; i < pts.length; i++) {
        if (a <= pts[i][0]) {
          const t = smooth01s((a - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]));
          return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
        }
      }
      return pts[pts.length - 1][1];
    };
    // 上端: 正面中央はV字に下がり、肩で一番高く、後ろは首の付け根。
    const topPts = [[0, 0.92], [0.55, 1.02], [1.57, 1.06], [3.15, 1.03]];
    // 下端: 正面中央は結び目の位置、肩の下を通り、背中へ大きく垂れる。
    const botPts = [[0, 0.88], [0.55, 0.94], [1.2, 0.84], [1.57, 0.80], [2.2, 0.70], [3.15, 0.66]];
    const collarShell = (yLo, yHi, lift, color) => {
      const NA = 96, NV = 12, pos = [], idx = [];
      for (let i = 0; i <= NA; i++) {
        const th = (i / NA) * Math.PI * 2;
        const a = Math.abs(Math.atan2(Math.sin(th), Math.cos(th)));
        const y0 = yLo(a), y1 = yHi(a);
        for (let j = 0; j <= NV; j++) {
          const y = y0 + (y1 - y0) * (j / NV);
          const r = profileR(y) + lift;
          pos.push(Math.sin(th) * r, y, Math.cos(th) * r * 0.92);
        }
      }
      for (let i = 0; i < NA; i++) for (let j = 0; j < NV; j++) {
        const p = i * (NV + 1) + j, q = p + NV + 1;
        idx.push(p, q, p + 1, q, q + 1, p + 1);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx); geo.computeVertexNormals();
      g.add(new THREE.Mesh(geo, mat(color, { side: THREE.DoubleSide })));
    };
    collarShell((a) => byAngle(botPts, a), (a) => byAngle(topPts, a), 0.028, '#2e4a7a');
    // 白ライン: 下端に沿って、体のラインのまま回す
    collarShell((a) => byAngle(botPts, a) + 0.035,
      (a) => byAngle(botPts, a) + 0.085, 0.034, '#ffffff');
    // スカーフ: 結び目と垂れ2本 (板ではなく潰したカプセル)
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.065, 14, 12), mat('#c94f6d'));
    knot.position.set(0, 0.90, 0.30); g.add(knot);
    for (const sx of [-1, 1]) {
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.17, 8, 14),
        mat('#c94f6d'));
      tail.scale.set(1, 1, 0.45);
      tail.position.set(sx * 0.055, 0.75, 0.30);
      tail.rotation.z = sx * 0.18; g.add(tail);
    }
  }
  // 腕
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.27, 0.99, 0); armR.position.set(0.27, 0.99, 0);
  // 手の標準位置は少し外側に広げる。まっすぐ下ろすとスカートの中に入る。
  armL.rotation.z = -0.32; armR.rotation.z = 0.32;
  for (const arm of [armL, armR]) {
    // 肩の球は小さく潰して胴へ半分埋める。付け根の段差なく、膨らみも出さない
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.082, 16, 14), mat(cfg.topColor));
    shoulder.scale.set(1, 0.92, 0.95);
    shoulder.position.y = -0.03; arm.add(shoulder);
    if (cfg.topStyle === 'tshirt') {
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.09, 8, 16), mat(cfg.topColor));
      sleeve.position.y = -0.10; arm.add(sleeve);
      const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.18, 8, 14), mat(skin));
      forearm.position.y = -0.28; arm.add(forearm);
    } else if (cfg.topStyle === 'kimono') {
      // 着物の袖: 袖口が広く垂れる形
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.17, 0.42, 16, 1, true),
        mat(cfg.topColor, { side: THREE.DoubleSide }));
      sleeve.position.y = -0.24; arm.add(sleeve);
      const sleeveInner = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.2, 8, 12), mat(skin));
      sleeveInner.position.y = -0.3; arm.add(sleeveInner);
    } else {
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.24, 8, 16), mat(cfg.topColor));
      sleeve.position.y = -0.17; arm.add(sleeve);
      if (cfg.topStyle === 'suit') { // 白シャツのカフス
        const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.066, 0.05, 14), mat('#ffffff'));
        cuff.position.y = -0.345; arm.add(cuff);
      } else if (cfg.topStyle === 'leather') { // 袖口バンド
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.045, 14),
          mat('#' + new THREE.Color(cfg.topColor).multiplyScalar(0.72).getHexString()));
        band.position.y = -0.34; arm.add(band);
      }
    }
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 12), mat(skin));
    hand.position.y = -0.40; arm.add(hand);
  }
  g.add(armL, armR);

  // 頭
  const head = new THREE.Group();
  head.position.y = 1.42;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 20), mat(skin));
  skull.scale.set(1, 0.94, 0.96);
  head.add(skull);
  // 耳
  for (const sx of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), mat(skin));
    ear.position.set(sx * 0.42, -0.02, 0.02); head.add(ear);
  }
  // 顔: 性別で部品を変える。部品は頭の楕円表面に半分埋め込む (浮かせない)
  const headR = { x: 0.42, y: 0.42 * 0.94, z: 0.42 * 0.96 };
  const surfaceZ = (x, y) => headR.z * Math.sqrt(Math.max(0.05,
    1 - (x / headR.x) ** 2 - (y / headR.y) ** 2));
  const onFace = (obj, x, y, lift) => {
    const z = surfaceZ(x, y);
    obj.position.set(x, y, z + (lift || 0));
    // 部品は真正面ではなく、顔の楕円面の法線に合わせて斜めに傾ける。
    // 真正面のままだと頬のような平面部品の一部が顔に刺さる。
    const normal = new THREE.Vector3(x / (headR.x ** 2), y / (headR.y ** 2),
      z / (headR.z ** 2)).normalize();
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    head.add(obj);
    return obj;
  };
  const face = facePatternOf(cfg);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(face.eye, 12, 12),
      mat(cfg.eyeColor || face.eyeColor, { roughness: 0.35 }));
    eye.scale.set(1, face.tall, 0.35);
    onFace(eye, sx * face.eyeX, face.eyeY, -0.008);
    if (face.tilt) eye.rotateZ(sx * face.tilt);
    const hl = new THREE.Mesh(new THREE.SphereGeometry(face.sparkle ? 0.02 : 0.015, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    onFace(hl, sx * face.eyeX + 0.018, face.eyeY + 0.035, 0.012);
    if (face.sparkle) {
      const hl2 = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8),
        new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      onFace(hl2, sx * face.eyeX - 0.02, face.eyeY - 0.03, 0.012);
    }
    if (female && face.lash) { // まつ毛
      const lash = box(face.lash, 0.022, 0.015, '#2b2438', 0, 0, 0);
      onFace(lash, sx * face.eyeX, face.eyeY + face.eye * face.tall + 0.02, -0.002);
      lash.rotateZ(sx * face.lashAngle);
    }
    if (face.brow) { // 眉 (男性は全パターン、女性はパターンにより)
      const brow = box(face.brow, face.browThick || 0.028, 0.015, hair, 0, 0, 0);
      onFace(brow, sx * face.eyeX, face.browY || 0.14, -0.002);
      brow.rotateZ(sx * (face.browAngle || 0));
    }
    if (face.cheek) { // ほっぺ
      const cheek = new THREE.Mesh(new THREE.CircleGeometry(face.cheek, 14),
        new THREE.MeshBasicMaterial({ color: face.cheekColor || '#f7a8b8', transparent: true, opacity: 0.75 }));
      onFace(cheek, sx * 0.25, -0.12, 0.01);
    }
  }
  // 口: パターンで形を変える
  const mouthZ = surfaceZ(0, -0.13) - 0.004;
  if (face.mouth === 'open' || face.mouth === 'grin') {
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(face.mouthSize, 16),
      new THREE.MeshBasicMaterial({ color: '#8a3a4a' }));
    mouth.scale.set(1, face.mouth === 'grin' ? 0.75 : 1.15, 1);
    mouth.position.set(0, -0.14, mouthZ + 0.006);
    head.add(mouth);
  } else if (face.mouth === 'flat') {
    const mouth = box(face.mouthSize * 1.7, 0.016, 0.012, '#b05a6a', 0, -0.14, mouthZ + 0.004);
    head.add(mouth);
  } else if (face.mouth === 'cat') {
    for (const sx of [-1, 1]) {
      const mouth = new THREE.Mesh(new THREE.TorusGeometry(face.mouthSize * 0.62, 0.011, 8, 12, Math.PI),
        mat('#b05a6a'));
      mouth.position.set(sx * face.mouthSize * 0.62, -0.125, mouthZ);
      mouth.rotation.z = Math.PI;
      head.add(mouth);
    }
  } else { // smile / small
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(face.mouthSize, 0.013, 8, 14, Math.PI),
      mat('#b05a6a'));
    mouth.position.set(0, -0.13, mouthZ);
    mouth.rotation.z = Math.PI;
    head.add(mouth);
  }
  // 鼻: 表面に埋めた小さな丸み
  const nose = new THREE.Mesh(new THREE.SphereGeometry(face.nose, 10, 8), mat(skin));
  nose.scale.set(1, 0.85, 0.6);
  onFace(nose, 0, -0.045, -0.006);

  // 髪型: 漫画・アニメの髪型サンプルの形を、一続きの面で作る。
  // 前髪の毛先から横髪・後ろ髪の毛先まで、角度ごとに毛先の高さが
  // なめらかに変わる一枚のシェル。部品を後頭部へくっつけない。
  const hairMat = mat(hair, { roughness: 0.75, side: THREE.DoubleSide });
  const hs = cfg.hairStyle || 'bob';
  const smooth01 = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  // 両端で傾きが0になる滑らかなつなぎ (前髪→横髪の2段・ガタガタ防止)
  const smoother01 = (x) => { x = Math.min(1, Math.max(0, x));
    return x * x * x * (x * (x * 6 - 15) + 10); };
  // 毛先の高さ: 前(前髪) / 横 / 後ろ。ボブは顎〜肩、ロングは腰近くまで。
  // 前髪はへろんの参考画どおり横一線で、顔の上半分を覆う高さにする。
  // 毛先の山(ギザギザ)は残すが、山の先は横一線にそろえ、谷だけ浅く上げる。
  // 後ろ髪は頭の下半分が肌のまま見えないよう、うなじ付近まで下げる。
  // 髪型ごとの長さの違い (結んでいる髪型は短め、ボブ・ロングは長め) は保つ。
  const tipY = {
    short:    { front: 0.15, side: -0.02, back: -0.30 },
    bob:      { front: 0.125, side: -0.46, back: -0.64 },
    long:     { front: 0.125, side: -0.92, back: -1.16 },
    // 結んでいる髪型は後ろ髪を短くし、頭の形が出るようにする
    twin:     { front: 0.125, side: -0.08, back: -0.20 },
    ponytail: { front: 0.125, side: -0.18, back: -0.12 },
    mohawk:   { front: 0.18, side: 0.10, back: -0.08 },
    // 前髪各種: 横・後ろはボブと同じ長さ。前髪の切り口だけ変える。
    pattsunStraight: { front: 0.125, side: -0.46, back: -0.64 },
    pattsunRound:    { front: 0.125, side: -0.46, back: -0.64 },
    pattsunShort:    { front: 0.25, side: -0.46, back: -0.64 },
    pattsunDiagonal: { front: 0.20, side: -0.46, back: -0.64 },
    pattsunSplit:    { front: 0.125, side: -0.46, back: -0.64 },
    pattsunStraightShort: { front: 0.125, side: -0.02, back: -0.30 },
    pattsunDiagonalReverse: { front: 0.20, side: -0.46, back: -0.64 },
  }[hs] || { front: 0.125, side: -0.46, back: -0.64 };
  const hairShell = () => {
    const NA = 216, NV = 40, pos = [], idx = [];
    // 髪の上部は頭と同じ楕円を少しだけ大きくした形にする。
    // 頭 (半径 0.42 / 0.395 / 0.403) に対して各方向 +0.035 程度。
    // 途中で半径を膨らませると、円にならず変に出っ張って見える。
    const hairR = { x: 0.455, y: 0.43, z: 0.44 };
    // 高さ y での水平方向の倍率。上部は楕円そのもの、
    // 頭より下では毛先へ向けてわずかに細く落ちる。
    const scaleAtY = (y) => {
      if (y >= 0) return Math.sqrt(Math.max(0, 1 - (y / hairR.y) ** 2));
      // 毛先が頭の範囲内にある髪型 (ショート・ツイン・ポニー等) は、
      // うなじまで下げた後ろ髪が首から浮かないよう頭の楕円に沿わせる。
      // ボブ・ロングは頭より下へ真っすぐ落ちるので、わずかに細くするだけ。
      if (hs === 'bob' || hs === 'long'
        || (hs.startsWith('pattsun') && hs !== 'pattsunStraightShort'))
        return 1 - 0.07 * smooth01(-y / 0.55);
      return Math.sqrt(Math.max(0, 1 - (y / hairR.y) ** 2));
    };
    for (let i = 0; i <= NA; i++) {
      const th = (i / NA) * Math.PI * 2; // 0=正面(+z), π=後ろ
      const signed = Math.atan2(Math.sin(th), Math.cos(th));
      const a = Math.abs(signed);
      // 前髪の横一線から横髪へは、耳の後ろへ回り込む角度までかけて
      // なめらかにつなぐ。急に落とすと2段でガタガタして見える。
      // 耳の前では毛先を下げすぎず、耳が髪の前に出る形を保つ。
      let tip = tipY.front + (tipY.side - tipY.front) * smoother01((a - 1.12) / 0.62);
      tip += (tipY.back - tipY.side) * smoother01((a - 1.85) / 0.9);
      // 前髪のギザギザ: 山の先は横一線(tipY.front)にそろえたまま、
      // 山と山の谷だけを浅く上げる。前に突き出す張り出しは付けない。
      // 横髪へ移る角度では徐々に消し、耳の前・横髪の形は変えない。
      const bangFade = hs === 'pattsunShort'
        ? 1 - smoother01((a - 1.18) / 0.22)
        : 1 - smoother01((a - 0.98) / 0.24);
      if (bangFade > 0) {
        if (hs === 'pattsunStraight' || hs === 'pattsunStraightShort') {
          // パッツン: 谷を作らず、切り口を横一線にそろえる。
        } else if (hs === 'pattsunShort') {
          // 中央短め・左右長め: 中央は短く保ち、左右へ向けて
          // 切り口をなめらかに下げて横髪へつなぐ。谷間は作らない。
          const profile = [[0, 0.25], [0.48, 0.25], [0.72, 0.08],
            [0.92, -0.24], [1.18, -0.46]];
          let shaped = profile[profile.length - 1][1];
          for (let k = 1; k < profile.length; k++) {
            if (a <= profile[k][0]) {
              const [a0, y0] = profile[k - 1];
              const [a1, y1] = profile[k];
              shaped = y0 + (y1 - y0) * smoother01((a - a0) / (a1 - a0));
              break;
            }
          }
          tip = tip + (shaped - tip) * bangFade;
        } else if (hs === 'pattsunRound') {
          // 丸みパッツン: まっすぐをベースに、中央と左右の間へ
          // 小さな谷間だけを入れる。額が大きく見える谷間にはしない。
          const valley = Math.exp(-(((a - 0.62) / 0.13) ** 2));
          tip += 0.045 * valley * bangFade;
        } else if (hs === 'pattsunDiagonal') {
          // 短め直線前髪: v3の形どおり、切り口を斜めにする。
          tip += -0.11 * Math.sin(signed) * bangFade;
        } else if (hs === 'pattsunDiagonalReverse') {
          // 短め直線前髪・反対斜め: 斜めの向きを反対にする。
          tip += 0.11 * Math.sin(signed) * bangFade;
        } else if (hs === 'pattsunSplit') {
          // 分け目前髪: 谷を少なめ・深めにして、毛束が分かれて見える。
          const notch = Math.abs(Math.sin(Math.PI * signed / 0.52));
          tip += 0.10 * notch * notch * bangFade;
        } else {
          const notch = Math.abs(Math.sin(Math.PI * signed / 0.36));
          tip += 0.06 * notch * bangFade;
        }
      }
      // もみあげ付近の髪は、耳の上1/3くらいをなぞる位置まで
      // 少し下へ延ばす (耳は y=-0.02・半径0.09、上1/3は y≈0.01)。
      // 既にそれより下まで落ちている髪型 (ボブ・ロングの横髪) は変えない。
      if (hs !== 'mohawk' && tip > 0.01) {
        const burnWindow = smoother01((a - 1.14) / 0.20)
          * (1 - smoother01((a - 1.52) / 0.24));
        tip -= (tip - 0.01) * burnWindow;
      }
      if (a >= 1.68) {
        // 横〜後ろの毛先には緩い波を付ける。
        const lock = 0.5 + 0.5 * Math.cos(th * 9);
        tip -= 0.03 * lock * smooth01((a - 1.68) / 0.3);
      }
      const topY = hairR.y;
      for (let j = 0; j <= NV; j++) {
        const v = j / NV;
        const y = topY + (tip - topY) * v;
        // 縦の毛束の溝は浅くする。深いと変に盛り上がって見える。
        const groove = 1 - 0.015 * (0.5 + 0.5 * Math.cos(th * 12))
          * smooth01((0.12 - y) / 0.3);
        const r = scaleAtY(y) * groove;
        // 前髪も含め、上部は頭の表面に沿わせて前に突き出させない。
        pos.push(Math.sin(th) * hairR.x * r,
          y,
          Math.cos(th) * hairR.z * r - 0.01);
      }
    }
    for (let i = 0; i < NA; i++) for (let j = 0; j < NV; j++) {
      const p = i * (NV + 1) + j, q = p + NV + 1;
      idx.push(p, q, p + 1, q, q + 1, p + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    head.add(new THREE.Mesh(geo, hairMat));
  };
  hairShell();
  // もみあげ: ボブ・ショート・ロング・ツインテール・ポニーテールは
  // 耳の前に少しだけあると自然。先の細い毛束を垂らす。多くしない。
  if (hs === 'bob' || hs === 'short' || hs === 'long'
      || hs === 'twin' || hs === 'ponytail' || hs.startsWith('pattsun')) {
    // 出っ張らせない: 薄い毛束にし、中心は髪シェルの内側・頭の
    // 表面近くに置く。厚みがあると耳の前だけぼこっと膨らんで見える。
    const len = (hs === 'short' || hs === 'pattsunStraightShort') ? 0.18 : 0.22;
    for (const sx of [-1, 1]) {
      const burn = new THREE.Mesh(new THREE.ConeGeometry(0.022, len, 12), hairMat);
      burn.scale.set(0.45, 1, 0.32);
      burn.rotation.x = Math.PI; // 先を下へ
      burn.rotation.z = sx * 0.04;
      // 耳 (x=±0.42, y=-0.02, z=0.02, 半径0.09) のすぐ前:
      // XZはこの位置で固定し、Yだけ少し上げて上端を y=0.06 にする。
      // 耳の上端 (y=0.07) のすぐ下で、もみあげ付近の髪の毛先
      // (y≈0.01) より上まで髪本体へ重なるため、髪から伸びて見える。
      // 前後は耳の前面 (z=0.11) に接する z=0.115 に置く。
      burn.position.set(sx * 0.41, 0.06 - len / 2, 0.115);
      head.add(burn);
    }
  }
  // 毛束: 結び目から毛先へ細くなる一続きの管。ツインテール/ポニーテール用。
  const hairTail = (points, r0, rootFrac = 0.55) => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const NS = 24, NR = 14, pos = [], idx = [];
    for (let i = 0; i <= NS; i++) {
      const t = i / NS, c = curve.getPoint(t), tan = curve.getTangent(t);
      const side = new THREE.Vector3(0, 0, 1).cross(tan).normalize();
      const up = tan.clone().cross(side).normalize();
      // 根元は太く、毛先へ向けて細く尖る。途中で少し膨らむ。
      // 下の端は切りっぱなしにせず、最後の区間で尖らせる。
      const gather = rootFrac + (1 - rootFrac) * smooth01(t / 0.20);
      const tipTaper = 1 - 0.96 * smooth01((t - 0.72) / 0.28);
      const r = r0 * gather * (1 - Math.max(0, t - 0.18) * 0.92)
        * (1 + Math.sin(t * Math.PI) * 0.14) * tipTaper;
      for (let k = 0; k <= NR; k++) {
        const ph = (k / NR) * Math.PI * 2;
        const off = side.clone().multiplyScalar(Math.cos(ph) * r)
          .add(up.clone().multiplyScalar(Math.sin(ph) * r * 0.82));
        pos.push(c.x + off.x, c.y + off.y, c.z + off.z);
      }
    }
    for (let i = 0; i < NS; i++) for (let k = 0; k < NR; k++) {
      const p = i * (NR + 1) + k, q = p + NR + 1;
      idx.push(p, q, p + 1, q, q + 1, p + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    head.add(new THREE.Mesh(geo, hairMat));
  };
  if (hs === 'twin') {
    for (const sx of [-1, 1]) {
      // 結び目は頭の横上。そこから外へ膨らんで、頬の横を通って落ちる。
      hairTail([[sx * 0.36, 0.30, -0.03], [sx * 0.55, 0.22, -0.04],
        [sx * 0.62, -0.08, -0.02], [sx * 0.60, -0.48, 0.0],
        [sx * 0.54, -0.86, 0.02], [sx * 0.50, -1.08, 0.03]], 0.17, 0.42);
      const tie = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 12), mat('#e07856'));
      tie.scale.set(1, 0.82, 1); tie.position.set(sx * 0.43, 0.27, -0.03); head.add(tie);
    }
  } else if (hs === 'ponytail') {
    // 結び目で細く絞り、そこから下で膨らんで垂れる。後頭部から太く生やさない。
    hairTail([[0, 0.42, -0.30], [0, 0.40, -0.47], [0, 0.30, -0.58],
      [0, 0.02, -0.64], [0, -0.38, -0.60], [0, -0.72, -0.52], [0, -0.94, -0.46]], 0.185, 0.34);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.038, 10, 20), mat('#4a7a9e'));
    tie.position.set(0, 0.40, -0.47); tie.rotation.x = 0.45; head.add(tie);
  } else if (hs === 'mohawk') {
    for (let i = 0; i < 5; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 12), hairMat);
      spike.position.set(0, 0.54, -0.28 + i * 0.15); spike.rotation.x = -0.25 + i * 0.1;
      head.add(spike);
    }
  }
  // 頭アクセサリ: 髪の上部 (楕円 0.455/0.43/0.44) に沿わせ、浮かせない。
  const acc = cfg.accessory || 'none';
  if (acc === 'bunnyWhite' || acc === 'bunnyPink') {
    const c = acc === 'bunnyWhite' ? '#ffffff' : '#f7a8c4';
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 8, 24, Math.PI), mat(c));
    band.position.y = 0.02; band.scale.set(1.08, 1.02, 1); head.add(band);
    for (const sx of [-1, 1]) {
      const earG = new THREE.Group(); earG.position.set(sx * 0.2, 0.36, 0); earG.rotation.z = sx * -0.14;
      const outer = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.34, 6, 12), mat(c));
      outer.position.y = 0.26; outer.scale.z = 0.45; earG.add(outer);
      const inner = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.24, 6, 10), mat('#f7c8d8'));
      inner.position.set(0, 0.26, 0.035); inner.scale.z = 0.4; earG.add(inner);
      head.add(earG);
    }
  } else if (acc === 'catEars') {
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 4), mat(hair));
      ear.position.set(sx * 0.27, 0.43, 0); ear.rotation.y = Math.PI / 4; ear.rotation.z = sx * -0.15;
      head.add(ear);
      const inner = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 4), mat('#f7c8d8'));
      inner.position.set(sx * 0.27, 0.41, 0.07); inner.rotation.y = Math.PI / 4; head.add(inner);
    }
  } else if (acc === 'crown') {
    const crownMat = mat('#f2c94c', { metalness: 0.65, roughness: 0.3 });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.16, 18, 1, true),
      new THREE.MeshStandardMaterial({ color: '#f2c94c', metalness: 0.65, roughness: 0.3, side: THREE.DoubleSide }));
    band.position.y = 0.40; band.rotation.z = 0.1; head.add(band);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 6), crownMat);
      spike.position.set(Math.sin(a) * 0.26, 0.53, Math.cos(a) * 0.26); head.add(spike);
    }
    const gem = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), mat('#c94f6d', { roughness: 0.2 }));
    gem.position.set(0.03, 0.40, 0.28); head.add(gem);
  }

  // 独立装備は元のまん丸モデルの表面位置へ合わせる。
  const accHead = cfg.headAccessory || 'none';
  if (accHead === 'cap' || accHead === 'strawHat' || accHead === 'knitHat') {
    const hatColor = accHead === 'strawHat' ? '#e8d29a' : cfg.topColor;
    if (accHead === 'strawHat') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.70, 0.04, 28), mat(hatColor));
      brim.position.y = 0.24; brim.rotation.z = 0.04; head.add(brim);
    }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.455, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(hatColor));
    dome.scale.set(1, 0.86, 0.97); dome.position.y = 0.13; head.add(dome);
    if (accHead === 'cap') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.47, 0.04, 20, 1, false, -0.9, 1.8), mat(hatColor));
      brim.position.set(0, 0.19, 0.34); brim.rotation.x = 0.10; brim.scale.z = 1.2; head.add(brim);
    }
    if (accHead === 'knitHat') {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.455, 0.465, 0.15, 24, 1, true),
        mat(hatColor, { side: THREE.DoubleSide }));
      band.position.y = 0.17; band.scale.z = 0.96; head.add(band);
      const pom = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), mat('#ffffff'));
      pom.position.y = 0.55; head.add(pom);
    }
  }
  if (accHead === 'ribbon') {
    for (const sx of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mat('#c94f6d'));
      loop.scale.set(0.19, 0.11, 0.055);
      loop.position.set(sx * 0.17, 0.48, 0.18);
      loop.rotation.z = sx * 0.4; loop.rotation.y = sx * -0.3; head.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 10), mat('#a83a58'));
    knot.position.set(0, 0.48, 0.22); head.add(knot);
  }
  if (accHead === 'flower') {
    const center = new THREE.Vector3(0.34, 0.32, 0.27);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10), mat('#f7a8c4'));
      petal.scale.set(0.085, 0.055, 0.035);
      petal.position.set(center.x + Math.cos(a) * 0.095, center.y + Math.sin(a) * 0.095, center.z);
      petal.rotation.z = a; head.add(petal);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), mat('#ffd166'));
    core.position.copy(center); core.position.z += 0.035; head.add(core);
  }
  if (accHead === 'headphones') {
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.445, 0.035, 10, 28, Math.PI), mat('#3a3a44'));
    band.position.y = 0.04; head.add(band);
    for (const sx of [-1, 1]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.10, 18), mat(cfg.topColor));
      cup.rotation.z = Math.PI / 2;
      cup.position.set(sx * 0.435, -0.02, 0.01); head.add(cup);
    }
  }
  if (cfg.eyewear === 'glasses' || cfg.eyewear === 'sunglasses') {
    const frameColor = cfg.eyewear === 'glasses' ? '#3a3a44' : '#22222a';
    for (const sx of [-1, 1]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.015, 8, 24), mat(frameColor));
      ring.position.set(sx * face.eyeX, face.eyeY + 0.01, surfaceZ(sx * face.eyeX, face.eyeY) + 0.025);
      head.add(ring);
      if (cfg.eyewear === 'sunglasses') {
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.098, 24),
          new THREE.MeshStandardMaterial({ color: '#2a3444', roughness: 0.15, transparent: true, opacity: 0.82 }));
        lens.position.copy(ring.position); lens.position.z -= 0.006; head.add(lens);
      }
      const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.46, 6), mat(frameColor));
      temple.rotation.x = Math.PI / 2;
      temple.position.set(sx * 0.27, face.eyeY + 0.055, 0.16);
      head.add(temple);
    }
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.13, 6), mat(frameColor));
    bridge.rotation.z = Math.PI / 2;
    bridge.position.set(0, face.eyeY + 0.045, surfaceZ(0, face.eyeY + 0.04) + 0.02);
    head.add(bridge);
  }
  if (cfg.earAccessory === 'earrings') {
    for (const sx of [-1, 1]) {
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10),
        mat('#c9a24d', { metalness: 0.65, roughness: 0.3 }));
      drop.scale.set(0.8, 1.35, 0.8);
      drop.position.set(sx * 0.44, -0.16, 0.02); head.add(drop);
    }
  }
  if (cfg.neckAccessory === 'necklace') {
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.014, 8, 28),
      mat('#c9a24d', { metalness: 0.65, roughness: 0.3 }));
    chain.rotation.x = Math.PI / 2 - 0.42;
    chain.position.set(0, -0.38, 0.10); head.add(chain);
    const pendant = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), mat('#c94f6d', { roughness: 0.25 }));
    pendant.scale.set(0.85, 1.15, 0.55);
    pendant.position.set(0, -0.52, 0.29); head.add(pendant);
  }
  if (cfg.carryAccessory === 'bag') {
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.24, 1.0, 0.12), new THREE.Vector3(-0.05, 0.82, 0.32),
      new THREE.Vector3(0.18, 0.66, 0.30), new THREE.Vector3(0.34, 0.60, 0.10)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 20, 0.025, 8), mat('#8a6544')));
    const bagBody = box(0.34, 0.30, 0.14, cfg.bottomColor, 0.40, 0.46, 0.08);
    bagBody.rotation.z = -0.08; g.add(bagBody);
    const flap = box(0.35, 0.13, 0.15,
      '#' + new THREE.Color(cfg.bottomColor).multiplyScalar(0.82).getHexString(), 0.40, 0.58, 0.08);
    flap.rotation.z = -0.08; g.add(flap);
  }
  g.add(head);
  const plate = makeNameplate(cfg);
  if (plate) g.add(plate);
  // 腰 (y=0.58) を支点に上半身だけ折れるよう、脚・スカート・腰回り・
  // 名前プレート以外を上半身グループへ移す。見た目の位置は変えない。
  const upper = new THREE.Group();
  upper.position.y = 0.58;
  for (const child of [...g.children]) {
    if (child === legL || child === legR || child === skirtMesh ||
        child === plate || child.name === 'lowerBody') continue;
    child.position.y -= 0.58;
    upper.add(child);
  }
  g.add(upper);
  g.userData.parts = { legL, legR, shinL, shinR, armL, armR, head, skirt: skirtMesh, upper };
  g.scale.setScalar(clamp(Number(cfg.heightScale) || 1, 0.92, 1.08));
  return g;
}

// 自キャラ専用の生成: モデル種別が chara のときだけ CharaCraft モデルで作る。
// 他ユーザー・NPC・サムネイルは常に従来モデル (組み込み Phase 1 の範囲)。
// 生成に失敗したら従来モデルへ落とし、表示が止まらないようにする。
function buildSelfAvatar(cfg) {
  if (cfg && cfg.model === 'chara' && cfg.chara) {
    try {
      return buildCharaAvatar(cfg.chara, {
        heightScale: cfg.heightScale,
        nameplate: makeNameplate(cfg),
      });
    } catch (e) {
      console.warn('chara avatar build failed; fallback to round model', e);
    }
  }
  return buildAvatar(cfg);
}

const emoteMarkTextures = new Map();
function emoteMarkSprite(id) {
  const def = emoteById(id);
  if (!def) return null;
  if (!emoteMarkTextures.has(id)) {
    const tex = canvasTexture(256, 128, (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,248,236,.94)';
      ctx.strokeStyle = 'rgba(43,36,56,.25)';
      ctx.lineWidth = 4;
      const r = 34;
      ctx.beginPath();
      ctx.roundRect(28, 18, w - 56, h - 52, r);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w / 2 - 16, h - 36); ctx.lineTo(w / 2 + 16, h - 36);
      ctx.lineTo(w / 2, h - 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = id === 'heart' ? '#e0527a' : '#2b2438';
      ctx.font = 'bold ' + (def.mark.length > 2 ? 44 : 58) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(def.mark, w / 2, (h - 34) / 2 + 4);
    });
    tex.userData = { shared: true };
    emoteMarkTextures.set(id, tex);
  }
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: emoteMarkTextures.get(id), transparent: true, depthWrite: false,
  }));
  sprite.scale.set(0.62, 0.31, 1);
  sprite.position.set(0.66, 2.5, 0);
  return sprite;
}
// ハートは単純な平面形を頭上から、ひとつずつ登場させて上へ
// 上げながら消す。開始からの経過だけで位置が決まるので、
// マルチプレイ・追従でも同じ飛び方に見える。
let heartGeoShared = null;
function heartModels(avatar) {
  if (!heartGeoShared) {
    const sh = new THREE.Shape();
    sh.moveTo(0, -0.5);
    sh.bezierCurveTo(-0.55, -0.05, -0.42, 0.45, -0.2, 0.45);
    sh.bezierCurveTo(-0.07, 0.45, 0, 0.34, 0, 0.24);
    sh.bezierCurveTo(0, 0.34, 0.07, 0.45, 0.2, 0.45);
    sh.bezierCurveTo(0.42, 0.45, 0.55, -0.05, 0, -0.5);
    heartGeoShared = new THREE.ShapeGeometry(sh, 12);
    heartGeoShared.center();
    heartGeoShared.userData = { shared: true };
  }
  const group = new THREE.Group();
  const colors = ['#e0527a', '#f27ba0', '#d63d68', '#f5a3bc'];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(heartGeoShared, new THREE.MeshBasicMaterial({
      color: colors[i % colors.length], transparent: true, side: THREE.DoubleSide,
    }));
    m.userData.seed = i * 0.61803 % 1;
    m.userData.size = 0.13 + (i % 5) * 0.035;
    // 一度に全部出さず、0.16秒ずらしてひとつずつ登場させる。
    m.userData.delay = i * 0.16;
    m.visible = false;
    group.add(m);
  }
  avatar.add(group);
  return group;
}
function updateHearts(avatar, active, e, opts) {
  if (!active) {
    if (avatar.userData.hearts) {
      avatar.remove(avatar.userData.hearts);
      avatar.userData.hearts.traverse((o) => { if (o.material) o.material.dispose(); });
      avatar.userData.hearts = null;
    }
    return;
  }
  if (!avatar.userData.hearts) avatar.userData.hearts = heartModels(avatar);
  for (const m of avatar.userData.hearts.children) {
    const seed = m.userData.seed;
    // 登場前と消えた後は出さない。各ハートは約1秒かけて
    // 頭上から上へ上がり、最後に薄くなって消える。
    const life = (e - m.userData.delay) / 1.0;
    if (life <= 0 || life >= 1) {
      m.visible = false;
      continue;
    }
    m.visible = true;
    const sway = Math.sin(life * 5.2 + seed * 12) * 0.05;
    const heartBaseY = opts && opts.baseY != null ? opts.baseY : 2.02;
    m.position.set(
      (seed - 0.5) * 0.72 + sway,
      heartBaseY + life * 0.95,
      (seed * 7 % 1 - 0.5) * 0.18,
    );
    const pop = Math.min(1, life / 0.14);
    const shrink = 1 - Math.max(0, (life - 0.78) / 0.22) * 0.45;
    m.scale.setScalar(Math.max(0.001, m.userData.size * pop * shrink));
    m.rotation.set(0, Math.sin(life * 4.2 + seed * 9) * 0.22,
      Math.sin(life * 5.0 + seed * 7) * 0.14);
    m.material.opacity = Math.min(1, life / 0.12) *
      (1 - Math.max(0, (life - 0.72) / 0.28));
  }
}
// emote: {id, elapsed, seatId} | null。座位は id='sit'。
// seatId があれば椅子・ベンチ、なければ床座り (足を前へ伸ばす)。
function animateAvatar(avatar, phase, moving, dt, t, emote) {
  const p = avatar.userData.parts;
  if (!p) return;
  // 上下動は基準位置へ足す。現在位置へ足し続けると、位置を毎フレーム
  // 置き直さない場所 (アバター設定のプレビュー) でキャラが上へ逃げ続ける。
  // 外から位置を置き直されたときだけ基準を取り直す。
  const prevBodyY = avatar.userData.animBodyY || 0;
  if (avatar.userData.animBaseY == null ||
      Math.abs(avatar.position.y - (avatar.userData.animBaseY + prevBodyY)) > 0.001) {
    avatar.userData.animBaseY = avatar.position.y;
  }
  const baseY = avatar.userData.animBaseY;
  const swing = moving ? Math.sin(phase) * 0.62 : 0;
  const k = Math.min(1, dt * 14);
  let legLX = swing, legRX = -swing;
  let shinLX = moving ? Math.max(0, -Math.sin(phase)) * 0.7 : 0;
  let shinRX = moving ? Math.max(0, Math.sin(phase)) * 0.7 : 0;
  let armLX = -swing * 0.8, armRX = swing * 0.8;
  let armLZ = -0.32, armRZ = 0.32;
  let foreLX = -0.12, foreRX = -0.12;
  let headX = 0, headZ = 0, bodyX = 0, bodyY = moving
    ? Math.abs(Math.sin(phase)) * 0.045
    : (Math.sin(t * 1.8) + 1) * 0.006;
  let spinY = 0;
  let armDirect = false; // 拍手は補間の遅れで手が合わなくなるため直接当てる
  const id = emote && emote.id;
  const e = emote ? Math.max(0, emote.elapsed || 0) : 0;
  const def = id ? emoteById(id) : null;
  const prog = def && def.duration ? Math.min(1, e / def.duration) : 1;
  const env = def && def.duration ? Math.sin(Math.min(1, prog) * Math.PI) : 1;
  // 座位のなめらかさ (0..1)。一瞬で切り替えず、腰を下ろす／
  // 立ち上がる動きが少し見える時間で遷移する。座席へ座る場合は
  // 前へ回り込む時間を置いてから腰を下ろし、立つ場合は先に腰を
  // 上げてから前へ出る。開始時刻を共有するので他ユーザーにも同じ
  // 途中姿勢が見える。
  const smooth01 = (v) => {
    const x = clamp(v, 0, 1);
    return x * x * (3 - 2 * x);
  };
  let sitAmt;
  let sitTransition = 0; // 遷移の山 (前かがみ) の強さ
  if (id === 'sit') {
    sitAmt = emote && emote.seatId
      ? smooth01((e - 0.24) / 0.48) : smooth01(e / 0.65);
    sitTransition = Math.sin(clamp(sitAmt, 0, 1) * Math.PI);
  } else if (id === 'stand') {
    sitAmt = emote && emote.seatId
      ? 1 - smooth01(e / 0.48) : 1 - smooth01(e / 0.65);
    sitTransition = Math.sin(clamp(sitAmt, 0, 1) * Math.PI);
  } else {
    // 遷移情報なしで座位が外れた場合も急に戻さない。
    sitAmt = Math.max(0, (avatar.userData.sitAmt || 0) - dt / 0.65);
  }
  avatar.userData.sitAmt = sitAmt;
  // 床座り (seatId なし) と椅子座り (seatId あり) を分ける
  const floorAmt = (id === 'sit' || id === 'stand') &&
    !(emote && emote.seatId) ? sitAmt
    : Math.max(0, (avatar.userData.floorSitAmt || 0) - dt / 0.65);
  avatar.userData.floorSitAmt = floorAmt;
  if (sitTransition > 0.01) {
    bodyX += sitTransition * 0.22;
    headX += sitTransition * 0.08;
    armLX += sitTransition * -0.28;
    armRX += sitTransition * -0.28;
  }
  if (id === 'wave') {
    // 速く3往復: 振り上げた腕を左右へ3回往復させる
    const waveSwing = Math.sin(prog * Math.PI * 2 * 3) * env;
    armRZ = 0.32 + env * 2.35 + waveSwing * 0.5;
    armRX = waveSwing * 0.18;
    headZ = 0.1 * env;
  } else if (id === 'bow') {
    // 腰から上半身を前に折る (頭だけ下げない・脚はそのまま)
    bodyX = env * 0.78; headX = env * 0.12;
    armLX = armRX = env * 0.3;
    armLZ = -0.32 + env * 0.12; armRZ = 0.32 - env * 0.12;
  } else if (id === 'jump') {
    // 速く、少し高く
    bodyY += Math.sin(prog * Math.PI) * 0.62;
    armLZ = -0.32 - env * 2.0; armRZ = 0.32 + env * 2.0;
    legLX = legRX = -env * 0.4;
    shinLX = shinRX = env * 0.8;
  } else if (id === 'clap') {
    // すばやく5回 (1.0秒)。肩は x=±0.27、手は肩から0.40先で半径0.075。
    // 両手が体の前で合うには、手の中心が x=±0.07 付近まで寄る必要があり、
    // そのときの腕の z 回転は asin((0.27-0.07)/0.40)=0.524 rad。
    // 開いた位置 0.075 rad と合う位置 0.524 rad の間を5往復させる。
    // 合う瞬間は prog=0.1, 0.3, 0.5, 0.7, 0.9 の5回で、最初と最後は開いている。
    const ramp = def && def.duration
      ? clamp(Math.min(e / 0.08, (def.duration - e) / 0.08), 0, 1) : 1;
    const closeRaw = (1 - Math.cos(prog * Math.PI * 2 * 5)) / 2;
    const hit = Math.pow(closeRaw, 1.35);
    const armZ = 0.075 + hit * 0.449;
    armLX = armRX = (-1.30 - hit * 0.12) * ramp;
    armLZ = -0.32 + (armZ + 0.32) * ramp;
    armRZ = 0.32 - (armZ + 0.32) * ramp;
    bodyY += hit * 0.015 * ramp;
    armDirect = true;
  } else if (id === 'dance') {
    spinY = Math.sin(e * 2.6) * 0.55;
    bodyY += Math.abs(Math.sin(e * 5.2)) * 0.09;
    armLZ = -0.32 - (0.9 + Math.sin(e * 5.2) * 0.7);
    armRZ = 0.32 + (0.9 + Math.cos(e * 5.2) * 0.7);
    foreLX = -0.6 + Math.sin(e * 5.2) * 0.5;
    foreRX = -0.6 + Math.cos(e * 5.2) * 0.5;
    legLX = Math.sin(e * 5.2) * 0.4; legRX = -Math.sin(e * 5.2) * 0.4;
    headZ = Math.sin(e * 2.6) * 0.14;
  } else if (id === 'laugh') {
    bodyX = -0.16 * env + Math.sin(e * 14) * 0.06 * env;
    headX = -0.34 * env + Math.sin(e * 14) * 0.05 * env;
    armLX = armRX = -0.7 * env;
    armLZ = -0.32 + env * 0.3; armRZ = 0.32 - env * 0.3;
    bodyY += Math.abs(Math.sin(e * 14)) * 0.03 * env;
  } else if (id === 'surprise') {
    bodyY += env * 0.22;
    armLZ = -0.32 - env * 2.2; armRZ = 0.32 + env * 2.2;
    headX = -0.26 * env;
    legLX = legRX = -env * 0.25; shinLX = shinRX = env * 0.45;
  } else if (id === 'heart') {
    armLZ = -0.32 - env * 2.45; armRZ = 0.32 + env * 2.45;
    foreLX = foreRX = -0.85 * env;
    headZ = Math.sin(e * 3) * 0.09 * env;
    bodyY += Math.sin(prog * Math.PI) * 0.06;
  } else if (id === 'sleepy') {
    // こっくりこっくり頭が落ちる
    const nod = Math.pow(Math.max(0, Math.sin(e * 2.2)), 1.5);
    headX = (0.18 + nod * 0.34) * env;
    headZ = 0.14 * env;
    bodyX = (0.06 + nod * 0.1) * env;
    armLX = armRX = 0.08 * env;
  }
  if (sitAmt > 0.01) {
    // 椅子座り: 太ももは座面に沿って前へ、膝で曲げてすねはほぼ垂直。
    // 床座り: 足を前に伸ばし、おしりを床へ下げる (bodyY で全体を下げる)。
    const chairAmt = Math.max(0, sitAmt - floorAmt);
    const hip = -1.32 * chairAmt + -1.5 * floorAmt;
    const knee = 1.26 * chairAmt + 0.06 * floorAmt;
    const amt = Math.max(chairAmt, floorAmt);
    legLX = legLX * (1 - amt) + hip;
    legRX = legRX * (1 - amt) + hip;
    shinLX = shinLX * (1 - amt) + knee;
    shinRX = shinRX * (1 - amt) + knee;
    armLX = armLX * (1 - amt) + (-0.32) * amt;
    armRX = armRX * (1 - amt) + (-0.32) * amt;
    // 床座りは両手を横の床について支える
    armLZ = armLZ * (1 - floorAmt) + (-0.55) * floorAmt;
    armRZ = armRZ * (1 - floorAmt) + 0.55 * floorAmt;
    bodyY = bodyY * (1 - amt) - floorAmt * 0.44;
  }
  const lerpRot = (obj, axis, target) => {
    obj.rotation[axis] += (target - obj.rotation[axis]) * k;
  };
  lerpRot(p.legL, 'x', legLX); lerpRot(p.legR, 'x', legRX);
  if (p.shinL) { lerpRot(p.shinL, 'x', shinLX); lerpRot(p.shinR, 'x', shinRX); }
  if (armDirect) {
    p.armL.rotation.x = armLX; p.armR.rotation.x = armRX;
    p.armL.rotation.z = armLZ; p.armR.rotation.z = armRZ;
  } else {
    lerpRot(p.armL, 'x', armLX); lerpRot(p.armR, 'x', armRX);
    lerpRot(p.armL, 'z', armLZ); lerpRot(p.armR, 'z', armRZ);
  }
  if (p.foreL) { lerpRot(p.foreL, 'x', foreLX); lerpRot(p.foreR, 'x', foreRX); }
  lerpRot(p.head, 'x', headX); lerpRot(p.head, 'z', headZ);
  if (p.upper) p.upper.rotation.x += (bodyX - p.upper.rotation.x) * Math.min(1, dt * 10);
  else avatar.rotation.x += (bodyX - avatar.rotation.x) * Math.min(1, dt * 10);
  if (spinY) avatar.rotation.y += spinY * dt * 2.2;
  avatar.userData.animBodyY = bodyY;
  avatar.position.y = baseY + bodyY;
  // 座位だけすねを伸ばし、靴底を床へ付ける。膝の位置は動かさず、
  // すねの上端が膝から離れないよう中心も合わせて下げる。
  const chairSitAmt = Math.max(0, sitAmt - floorAmt);
  for (const shin of [p.shinL, p.shinR]) {
    if (!shin || !shin.userData.mesh || !shin.userData.shoe) continue;
    shin.userData.mesh.scale.y = 1 + chairSitAmt * 0.48;
    shin.userData.mesh.position.y = -0.045 - chairSitAmt * 0.114;
    shin.userData.shoe.position.y = -0.18 - chairSitAmt * 0.23;
  }
  // スカート: 円錐を大きく傾けると前が跳ね上がるため、少しだけ前へ倒し、
  // 前後の広がりを抑えて太ももの上にかぶせる。
  if (p.skirt && p.skirt.userData.base) {
    const base = p.skirt.userData.base;
    const longSkirt = (base.hgt || 0) > 0.5;
    p.skirt.position.y = base.y - sitAmt * 0.015;
    p.skirt.position.z = sitAmt * (longSkirt ? 0.06 : 0.035);
    p.skirt.rotation.x = -sitAmt * (longSkirt ? 0.22 : 0.27);
    p.skirt.scale.set(1 + sitAmt * 0.03, 1 - sitAmt * 0.16,
      1 - sitAmt * (longSkirt ? 0.18 : 0.26));
  }
  // 頭上マーク
  const markId = def && !def.hidden && id !== 'heart' && (def.loop || prog < 1) ? id : null;
  if (avatar.userData.markId !== markId) {
    if (avatar.userData.mark) {
      avatar.remove(avatar.userData.mark);
      avatar.userData.mark.material.dispose();
      avatar.userData.mark = null;
    }
    avatar.userData.markId = markId;
    if (markId) {
      avatar.userData.mark = emoteMarkSprite(markId);
      if (avatar.userData.mark) avatar.add(avatar.userData.mark);
    }
  }
  if (avatar.userData.mark) {
    avatar.userData.mark.position.set(0.66, 2.5 + Math.sin(t * 3.2) * 0.04, 0);
  }
  updateHearts(avatar, id === 'heart' && prog < 1, e);
  // CharaCraft モデルはまばたき・髪揺れを自前で進める
  if (avatar.userData.charaTick) avatar.userData.charaTick(dt, t, moving);
}

/* ---------------- フロア構築 ---------------- */
let townGroup = null;
let townInteriors = new Map();

function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => {
        if (m.userData && m.userData.shared) return;
        if (m.map && !(m.map.userData && m.map.userData.shared)) m.map.dispose();
        m.dispose();
      });
    }
  });
}

// 階段の形 (家の間口・奥行きに追随)。右壁沿い、下端は奥側。
// 幅1.5m・水平距離6.2mの緩い階段にし、壁と手すりの間に挟まらず、
// 上階から降り口と下りの段が見える開口にする。
function stairGeom(shape) {
  const half = shape.width / 2;
  const back = HOUSE_FRONT_Z + shape.depth;
  const width = 1.5;
  const xMax = half - 0.12;
  const zBottom = back - 0.65;
  const zTop = zBottom - 6.2;
  return {
    xMin: xMax - width, xMax, centerX: xMax - width / 2, width,
    zBottom, zTop, back, half,
  };
}
const stairProgressOf = (shape, lz) => {
  const st = stairGeom(shape);
  return clamp((st.zBottom - lz) / (st.zBottom - st.zTop), 0, 1);
};
// 展示8枠の位置 (家ローカル座標): 奥2 + 左右各2 + 入口内側2。
// 窓と重ならない位置に固定する。正面はドア両脇の内側へ寄せ、
// ウィンドウ展示・出窓・上階正面窓を避ける。右壁は側面窓と階段を
// 避けるため、窓より手前に2枠を並べる。保存データの順番は変えない。
function exhibitSpots(shape) {
  const half = shape.width / 2;
  const back = HOUSE_FRONT_Z + shape.depth;
  const centerZ = HOUSE_FRONT_Z + shape.depth / 2;
  const backX = Math.min(3.6, half - 1.1);
  const frontX = 2.45;
  const sideOff = Math.min(3.2, shape.depth / 2 - 1.4);
  return [
    { x: -backX, z: back - 0.14, ry: Math.PI },
    { x: backX, z: back - 0.14, ry: Math.PI },
    { x: -half + 0.14, z: centerZ - sideOff, ry: Math.PI / 2 },
    { x: -half + 0.14, z: centerZ + sideOff, ry: Math.PI / 2 },
    { x: half - 0.14, z: centerZ - 3.55, ry: -Math.PI / 2 },
    { x: half - 0.14, z: centerZ - 1.75, ry: -Math.PI / 2 },
    { x: -frontX, z: HOUSE_FRONT_Z + 0.14, ry: 0 },
    { x: frontX, z: HOUSE_FRONT_Z + 0.14, ry: 0 },
  ];
}
const ROOM_EXHIBIT_SPOTS = exhibitSpots(normalizeHouseShape(null));
function furnitureOf(fd, data, shape) {
  const items = fd && fd.interior ? normalizeFurniture(fd.interior.furniture) : null;
  const list = items || defaultFurniture(
    data && data.exterior ? data.exterior.preset : 'house',
    !!(data && data.occupied));
  const sh = shape || normalizeHouseShape(null);
  // 旧形式 (slot のみ) は決め位置へ移行して位置・向きを持つ形にする
  return list.map((it) => {
    if (typeof it.x === 'number') return it;
    const [sx, sz] = furnitureSlotPos(it.slot, sh);
    const off = it.id === 'chair' ? [1.25, 0.3] : [0, 0];
    const ry = it.id === 'bookshelf' ? Math.PI / 2 : 0;
    return { ...it, x: sx + off[0], z: sz + off[1], ry };
  });
}
function furnitureSlotPos(slot, shape) {
  const half = shape.width / 2;
  const back = HOUSE_FRONT_Z + shape.depth;
  const centerZ = HOUSE_FRONT_Z + shape.depth / 2;
  // 家具は人間らしい大きさのまま、入口から奥への中央通路と
  // 展示壁の前を空けて壁際・隅へ散らす。
  const pos = {
    center: [0, centerZ + 0.8],
    left: [-half + 2.4, centerZ + 0.6],
    'back-left': [-half + 2.0, back - 2.4],
    'front-left': [-half + 0.8, HOUSE_FRONT_Z + 1.0],
    'front-right': [half - 0.8, HOUSE_FRONT_Z + 1.0],
    // 旧スロット名。奥中央ではなく左壁沿いに置き、通路と展示を塞がない
    'back-center': [-half + 0.55, centerZ + 0.8],
    'left-wall': [-half + 1.0, centerZ + 2.8],
    'right-wall': [half - 0.8, HOUSE_FRONT_Z + 2.4],
  };
  return pos[slot] || pos.center;
}
// 家具の当たり判定 (ラグ以外)。向きを反映した占有範囲。
// 配置可否の占有範囲 (FURNITURE_SIZES) とは別に、見た目の実寸で
// 判定する。丸テーブルは直径1.56mで、配置用の奥行き1.0mのままだと
// 前後から体が0.28m入り、観葉植物の葉・ランプの笠・ソファの肘掛けも
// 配置用範囲より張り出していた。
const furnitureFootprintsCache = new WeakMap();
function furnitureFootprints(fd, data, shape, floor = 1) {
  // 歩行判定のたびに家具一覧を正規化し直さない。
  if (data && typeof data === 'object') {
    const hit = furnitureFootprintsCache.get(data);
    if (hit && hit.floor === floor && hit.interior === data.interior &&
        hit.building === data.building && hit.exterior === data.exterior &&
        hit.occupied === data.occupied) return hit.footprints;
    const footprints = furnitureFootprintsUncached(fd, data, shape);
    furnitureFootprintsCache.set(data, { floor, interior: data.interior,
      building: data.building, exterior: data.exterior,
      occupied: data.occupied, footprints });
    return footprints;
  }
  return furnitureFootprintsUncached(fd, data, shape);
}
function furnitureFootprintsUncached(fd, data, shape) {
  const visualSizes = {
    table: [1.5, 0.95], chair: [0.52, 0.55], sofa: [2.16, 0.92],
    plant: [1.0, 1.0], lamp: [0.6, 0.6], bookshelf: [1.72, 0.48],
    bed: [1.32, 2.34],
  };
  return furnitureOf(fd, data, shape)
    .filter((it) => it.id !== 'rug')
    .map((it) => {
      if (it.id === 'table' && furnitureVariantOf(it) === 'round-white') {
        return { x: it.x, z: it.z, w: 1.56, d: 1.56 };
      }
      const [w, d] = visualSizes[it.id] || [0.6, 0.6];
      const c = Math.abs(Math.cos(it.ry || 0));
      const s = Math.abs(Math.sin(it.ry || 0));
      return { x: it.x, z: it.z, w: w * c + d * s, d: w * s + d * c };
    });
}
// 家具を共通部品として置く。配置は決められた位置で、
// 展示枠・階段・入口を塞がない。
function* addFurniture(g, fd, baseY, shape, data) {
  const items = furnitureOf(fd, data, shape);
  let fg = g;
  const wood = (w, h, d, color, x, y, z) => {
    const m = boxSurf(w, h, d, 'oak', color, x, y, z);
    fg.add(m); return m;
  };
  const plain = (geo, color, x, y, z, opts) => {
    const m = new THREE.Mesh(geo, mat(color, opts || {}));
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    fg.add(m); return m;
  };
  for (const item of items) {
    fg = new THREE.Group();
    fg.userData.furnitureUid = item.uid || '';
    fg.position.set(item.x, baseY, item.z);
    fg.rotation.y = item.ry || 0;
    g.add(fg);
    const x = 0, z = 0;
    const variantId = furnitureVariantOf(item);
    const variant = FURNITURE_CATALOG[item.id].variants[variantId];
    if (item.id === 'rug') {
      const square = variantId === 'square-blue';
      const rug = new THREE.Mesh(square
        ? new THREE.BoxGeometry(2.7, 0.035, 2.7)
        : new THREE.CircleGeometry(1.55, 28),
        surfMat('cloth', variant.color, 3.1, 3.1));
      if (!square) rug.rotation.x = -Math.PI / 2;
      if (variantId === 'oval-green') rug.scale.set(1.25, 1, 0.78);
      // ラグ面は靴底 (アバター原点+約0.025) より下に置く。
      // 高いとラグの上に立つと靴がラグに沈んで見える。
      rug.position.set(x, 0.02, z);
      rug.receiveShadow = true;
      fg.add(rug);
      const inner = new THREE.Mesh(square
        ? new THREE.BoxGeometry(1.9, 0.04, 1.9)
        : new THREE.CircleGeometry(1.12, 28),
        surfMat('cloth', variant.accent, 2.2, 2.2));
      if (!square) inner.rotation.x = -Math.PI / 2;
      if (variantId === 'oval-green') inner.scale.set(1.25, 1, 0.78);
      inner.position.set(x, 0.026, z);
      fg.add(inner);
    } else if (item.id === 'table') {
      if (variantId === 'round-white') {
        plain(new THREE.CylinderGeometry(0.78, 0.78, 0.08, 28),
          variant.color, x, 0.72, z);
        plain(new THREE.CylinderGeometry(0.09, 0.13, 0.7, 12),
          variant.accent, x, 0.36, z);
      } else {
        const top = wood(1.5, 0.08, 0.95, variant.color, x, 0.72, z);
        if (variantId === 'glass') {
          top.material = mat(variant.color, { transparent: true, opacity: 0.55 });
        }
        for (const [lx, lz] of [[-0.65, -0.38], [0.65, -0.38], [-0.65, 0.38], [0.65, 0.38]]) {
          wood(0.08, 0.7, 0.08, variant.accent, x + lx, 0.36, z + lz);
        }
      }
      plain(new THREE.CylinderGeometry(0.16, 0.2, 0.22, 12), '#7fb3d5', x - 0.35, 0.87, z);
      addInstanced(fg, plantAssetGeo('plant:leaf-spray-broad'),
        plantAssetMaterial('plant:leaf-spray-broad'), [{
          pos: new THREE.Vector3(x - 0.35, 0.92, z),
          ry: 0.7, rx: 0.18, rz: -0.12, order: 'YXZ',
          sx: 0.42, sy: 0.42, sz: 0.42, color: '#7ec98a',
        }]);
    } else if (item.id === 'chair') {
      const cx = x, cz = z;
      wood(0.52, 0.07, 0.5, variant.color, cx, 0.46, cz);
      wood(0.52, variantId === 'cushion-red' ? 0.5 : 0.62, 0.07, variant.color, cx, 0.82, cz + 0.24);
      for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) {
        wood(0.06, 0.46, 0.06, variant.accent, cx + lx, 0.23, cz + lz);
      }
    } else if (item.id === 'sofa') {
      // 座面上面は床から0.50m。椅子と同じ高さにし、座ったときに
      // おしりが座面へ乗り、靴底も床へ届く。左右に1人ずつ座れる
      // クッションを分け、肘掛けの内側へ体がめり込まない幅にする。
      plain(new THREE.BoxGeometry(2.05, 0.34, 0.60), variant.color, x, 0.22, z + 0.12,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(2.05, 0.72, 0.24), variant.accent, x, 0.66, z + 0.32,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(0.26, 0.56, 0.78), variant.accent, x - 0.95, 0.48, z + 0.03,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(0.26, 0.56, 0.78), variant.accent, x + 0.95, 0.48, z + 0.03,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(0.82, 0.14, 0.56), '#a8d8c8', x - 0.45, 0.43, z + 0.04,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(0.82, 0.14, 0.56), '#f2d5a8', x + 0.45, 0.43, z + 0.04,
        { roughness: 1 });
    } else if (item.id === 'plant') {
      plain(new THREE.CylinderGeometry(0.26, 0.2, 0.42, 12), variant.accent, x, 0.21, z);
      // 鉢植えも共有の茎と葉房を使い、球の葉塊にはしない。
      const stems = [];
      const sprays = [];
      const sprayDefs = [
        [0, 0.82, 0, 0.72, '#6a9a62'], [-0.28, 0.68, 0.1, 0.55, '#7fae72'],
        [0.27, 0.72, -0.08, 0.58, '#93ba7e'], [0.04, 1.08, 0.06, 0.5, '#84b478'],
        [-0.16, 0.96, -0.16, 0.46, '#5e9455'], [0.2, 0.94, 0.18, 0.44, '#76a86a'],
      ];
      sprayDefs.forEach(([lx, ly0, lz, sc0, color0], i) => {
        const ly = variantId === 'tall' ? ly0 * 1.45 : ly0;
        const sc = variantId === 'tall' ? sc0 * 0.85 : sc0;
        const color = variantId === 'flower' && i % 2 ? variant.color : color0;
        stems.push(segmentInstance(
          { x: x + lx * 0.25, y: 0.38, z: z + lz * 0.25 },
          { x: x + lx, y: ly, z: z + lz }, 0.022, '#6a5138'));
        sprays.push({
          pos: new THREE.Vector3(x + lx, ly, z + lz),
          ry: i * 1.13, rx: (i % 3 - 1) * 0.22, rz: (i % 2 ? -0.18 : 0.18),
          order: 'YXZ', sx: sc, sy: sc, sz: sc, color,
        });
      });
      addInstanced(fg, plantAssetGeo('plant:shrub-stem'),
        plantAssetMaterial('plant:shrub-stem'), stems);
      addInstanced(fg, plantAssetGeo('plant:leaf-spray-broad'),
        plantAssetMaterial('plant:leaf-spray-broad'), sprays);
    } else if (item.id === 'lamp') {
      plain(new THREE.CylinderGeometry(0.2, 0.24, 0.06, 14), variant.accent, x, 0.03, z);
      plain(new THREE.CylinderGeometry(0.035, 0.035, 1.45, 8), variant.accent, x, 0.76, z);
      const shade = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.3, 0.42, 16, 1, true),
        mat(variant.color, { emissive: variant.color, emissiveIntensity: 0.35,
          side: THREE.DoubleSide }));
      shade.position.set(x, 1.62, z);
      fg.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10),
        sharedFlameMat());
      bulb.position.set(x, 1.56, z);
      fg.add(bulb);
    } else if (item.id === 'bookshelf') {
      wood(1.7, 1.9, 0.08, variant.color, x, 0.98, z + 0.2);
      wood(0.08, 1.9, 0.44, variant.color, x - 0.82, 0.98, z);
      wood(0.08, 1.9, 0.44, variant.color, x + 0.82, 0.98, z);
      const bookColors = ['#c94f6d', '#4a7a9e', '#5a9e7a', '#e8a13a',
        '#7a6ac9', '#b85a4a', '#3a8a7a', '#e8dcc8'];
      for (let shelf = 0; shelf < 3; shelf++) {
        const sy = 0.32 + shelf * 0.58;
        wood(1.62, 0.06, 0.42, variant.accent, x, sy, z);
        for (let i = 0; i < 9; i++) {
          if ((i + shelf * 3) % 7 === 5) continue;
          plain(new THREE.BoxGeometry(0.11, 0.36 + ((i * 7 + shelf) % 3) * 0.05, 0.28),
            bookColors[(i + shelf * 3) % bookColors.length],
            x - 0.68 + i * 0.16, sy + 0.24, z - 0.02);
        }
      }
      wood(1.7, 0.08, 0.46, variant.color, x, 1.96, z);
    } else if (item.id === 'bed') {
      wood(1.3, 0.28, 2.25, variant.accent, x, 0.24, z);
      plain(new THREE.BoxGeometry(1.22, 0.22, 2.14), '#fff6ea', x, 0.48, z,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(1.24, 0.14, 1.45), variant.color, x, 0.58, z + 0.3,
        { roughness: 1 });
      plain(new THREE.BoxGeometry(0.72, 0.16, 0.42), '#ffffff', x, 0.62, z - 0.78,
        { roughness: 1 });
      wood(1.3, 0.85, 0.09, variant.accent, x, 0.62, z - 1.12);
    }
    yield; // 家具1点ごとに区切る
  }
}

// 室内の質感一式: 床・壁 (レンガ/木は奥壁アクセント)・天井と梁・
// 巾木・側壁の窓枠。壁紙色は質感の上にかかる。
// 間口・奥行き (shape) に合わせて広さが変わる。正面は z=-8 固定。
function* addInteriorRoom(g, fd, baseY, height, occupied, opts) {
  const o = opts || {};
  const shape = o.shape || normalizeHouseShape(null);
  const W = shape.width, D = shape.depth, half = W / 2;
  const front = HOUSE_FRONT_Z, back = front + D, centerZ = front + D / 2;
  const st = stairGeom(shape);
  const interior = normalizeInterior(fd.interior, 1);
  const wallColor = fd.wallColor || '#efe6d8';
  const accent = interior.wallMaterial === 'brick' ||
    interior.wallMaterial === 'wood';
  const sideWallMat = accent ? 'plaster' : interior.wallMaterial;
  if (o.floor !== false) {
    const floorMesh = planeSurf(W, D, interior.floorMaterial,
      occupied ? '#ffffff' : '#c9ced4');
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(0, baseY + (o.floorY == null ? 0.01 : o.floorY), centerZ);
    g.add(floorMesh);
    yield;
  }
  const lining = (w, x, z, ry, materialId) => {
    const m = planeSurf(w, height, materialId, wallColor);
    m.position.set(x, baseY + height / 2, z);
    m.rotation.y = ry;
    g.add(m);
  };
  lining(W, 0, back - 0.12, Math.PI, interior.wallMaterial); // 奥壁 (アクセント)
  yield;
  lining(D, -half + 0.12, centerZ, Math.PI / 2, sideWallMat);
  yield;
  lining(D, half - 0.12, centerZ, -Math.PI / 2, sideWallMat);
  yield;
  if (o.frontFull) {
    lining(W, 0, front + 0.12, 0, sideWallMat);
  } else {
    const segW = (W - 1.6) / 2;
    const segX = 0.8 + segW / 2;
    lining(segW, -segX, front + 0.12, 0, sideWallMat);
    lining(segW, segX, front + 0.12, 0, sideWallMat);
    const header = planeSurf(1.6, height - 2.4, sideWallMat, wallColor);
    header.position.set(0, baseY + 2.4 + (height - 2.4) / 2, front + 0.12);
    g.add(header);
  }
  yield;
  // 天井 (漆喰) と木の梁。階段開口がある階は開口を空ける。
  const rightW = half - st.xMin;
  const ceilingPieces = o.ceilingOpening
    ? [[st.xMin + half, D, (-half + st.xMin) / 2, centerZ],
       [rightW, st.zTop - front, st.xMin + rightW / 2, (front + st.zTop) / 2],
       [rightW, back - st.zBottom, st.xMin + rightW / 2, (st.zBottom + back) / 2]]
    : [[W, D, 0, centerZ]];
  for (const [cw, cd, cx, cz] of ceilingPieces) {
    if (cw <= 0.02 || cd <= 0.02) continue;
    const ceiling = planeSurf(cw, cd, 'plaster', '#f7f0e2');
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(cx, baseY + height - 0.02, cz);
    g.add(ceiling);
    yield;
  }
  for (const bz of [centerZ - D * 0.375, centerZ - D * 0.125,
      centerZ + D * 0.125, centerZ + D * 0.375]) {
    if (o.ceilingOpening && bz > st.zTop - 0.2 && bz < st.zBottom + 0.2) {
      // 階段開口を横切る梁は開口の手前で止め、頭をぶつけない。
      const bw = st.xMin + half;
      g.add(boxSurf(bw, 0.18, 0.26, 'wood', '#9a7350',
        (-half + st.xMin) / 2, baseY + height - 0.12, bz));
    } else {
      g.add(boxSurf(W, 0.18, 0.26, 'wood', '#9a7350', 0, baseY + height - 0.12, bz));
    }
  }
  // 天井ランプ (夜に灯る)。広い室内に3灯、中央通路の視界を
  // 塞がないよう左右へずらして並べる。
  const lampSpots = [[-2.4, centerZ - D * 0.28], [2.4, centerZ],
    [-2.4, centerZ + D * 0.28]];
  for (const [lx, lz] of lampSpots) {
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.42, 6),
      mat('#46525f'));
    cord.position.set(lx, baseY + height - 0.24, lz);
    g.add(cord);
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.28, 0.26, 16, 1, true),
      sharedLampShadeMat());
    shade.position.set(lx, baseY + height - 0.54, lz);
    g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10),
      sharedFlameMat());
    bulb.position.set(lx, baseY + height - 0.61, lz);
    g.add(bulb);
  }
  yield;
  // 巾木
  const skirtY = baseY + 0.09;
  g.add(boxSurf(W, 0.18, 0.05, 'wood', '#a87f5c', 0, skirtY, back - 0.15));
  g.add(boxSurf(0.05, 0.18, D, 'wood', '#a87f5c', -half + 0.15, skirtY, centerZ));
  g.add(boxSurf(0.05, 0.18, D, 'wood', '#a87f5c', half - 0.15, skirtY, centerZ));
  if (!o.frontFull) {
    const segW = (W - 1.6) / 2;
    const segX = 0.8 + segW / 2;
    g.add(boxSurf(segW, 0.18, 0.05, 'wood', '#a87f5c', -segX, skirtY, front + 0.15));
    g.add(boxSurf(segW, 0.18, 0.05, 'wood', '#a87f5c', segX, skirtY, front + 0.15));
  }
  // 側壁の窓 (木枠 + 桟 + ガラス)。外の空と天候が見える。
  for (const side of [-1, 1]) {
    const wx = side * (half - 0.14), wy = baseY + height * 0.58;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.45),
      sharedWindowGlassMat(occupied));
    glass.position.set(wx, wy, centerZ);
    glass.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    g.add(glass);
    g.add(boxSurf(0.09, 1.6, 0.12, 'wood', '#8a6544', wx, wy, centerZ - 0.71));
    g.add(boxSurf(0.09, 1.6, 0.12, 'wood', '#8a6544', wx, wy, centerZ + 0.71));
    g.add(boxSurf(0.09, 0.12, 1.54, 'wood', '#8a6544', wx, wy + 0.8, centerZ));
    g.add(boxSurf(0.09, 0.12, 1.54, 'wood', '#8a6544', wx, wy - 0.8, centerZ));
    g.add(boxSurf(0.06, 1.45, 0.06, 'wood', '#9a7350', wx, wy, centerZ));
    g.add(boxSurf(0.06, 0.06, 1.3, 'wood', '#9a7350', wx, wy, centerZ));
    g.add(boxSurf(0.22, 0.07, 1.66, 'wood', '#a87f5c',
      side * (half - 0.2), wy - 0.9, centerZ));
    yield;
  }
  // ドア枠 (木)
  if (!o.frontFull) {
    g.add(boxSurf(0.12, 2.4, 0.3, 'wood', '#8a6544', -0.84, baseY + 1.2, front + 0.05));
    g.add(boxSurf(0.12, 2.4, 0.3, 'wood', '#8a6544', 0.84, baseY + 1.2, front + 0.05));
    g.add(boxSurf(1.8, 0.14, 0.3, 'wood', '#8a6544', 0, baseY + 2.47, front + 0.05));
  }
  yield;
  if (o.furniture !== false && o.data) {
    yield* addFurniture(g, fd, baseY, shape, o.data);
  }
}


const hasExhibits = (data) => !!data && data.exhibits.some(exhibitHasContent);





/* ---------------- 街 ----------------
   中央公園と5つの通り。家に入ると展示8枠・BGM・壁紙のある
   室内に入る。表示は街・家・屋台・中央公園だけ。 */
// 地区・通り・区画は town-layout.js のデータ定義から生成する。
// 地区を足しても既存建物の住所・座標・部屋対応は変わらない。
const TOWN_PLOTS = buildTownPlots();
const TOWN_BOUNDS = townBounds();
const TOWN_STREETS = [];
for (const district of TOWN_DISTRICTS) {
  for (const street of district.streets || []) {
    TOWN_STREETS.push(Object.assign({}, street, {
      districtId: district.id, districtName: district.name,
      z: ((district.origin && district.origin.z) || 0) + street.z,
      x: (district.origin && district.origin.x) || 0,
    }));
  }
}
const townPlotById = (id) => TOWN_PLOTS.find((p) => p.roomId === id) || null;
const townPlotByBuildingId = (bid) =>
  TOWN_PLOTS.find((p) => p.buildingId === bid) || null;
function plotLocal(plot, pos) {
  const dx = pos.x - plot.x, dz = pos.z - plot.z;
  const c = Math.cos(plot.rotY), s = Math.sin(plot.rotY);
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}
function plotWorld(plot, lx, lz, y) {
  const c = Math.cos(plot.rotY), s = Math.sin(plot.rotY);
  return new THREE.Vector3(
    plot.x + lx * c + lz * s, y || 0, plot.z - lx * s + lz * c);
}
const plotFrontPos = (plot, dist) => new THREE.Vector3(
  plot.x + plot.front.x * dist, 0, plot.z + plot.front.z * dist);

// 屋台44基を中央公園と東西の市場レーンへ配置する
function buildTownStalls() {
  const spots = buildTownStallSpots();
  return STALL_DEFS.map((def, i) => Object.assign({}, spots[i], { def, id: def.id }));
}
const TOWN_PLAZA = Object.assign(
  { x: 0, z: 0, halfX: 26, halfZ: 18.1, fountainRadius: 3.45 },
  (TOWN_DISTRICTS[0] && TOWN_DISTRICTS[0].plaza) || {});
const TOWN_STALLS = buildTownStalls();
const townStallById = (id) => TOWN_STALLS.find((s) => s.id === id) || null;

// townInteriors: roomId -> Group (近くの建物だけ内装を出す)
let townWater = null;
let townDistrictGroups = new Map(); // districtId -> Group (距離で描画を切る)
let townFountain = null;
let townInteriorCheckAt = 0;
let townDoors = []; // {plot, group, leaves:[{pivot,dir}], openness, type}
let townBenchSeats = []; // 座れるベンチ {x,z,y,ry,id}
let townStreetObstacles = { trees: [], lamps: [], benches: [] };
let pendingTownDetails = []; // 近づいたときだけ読む看板・路面・屋台質感
let vacantSignMat = null;

function townSignTexture(main, sub, bg) {
  const key = 'town|' + main + '|' + (sub || '') + '|' + (bg || '');
  return cachedTextTexture(key, () => canvasTexture(
    Math.round(384 * QUALITY.signTextureScale),
    Math.round(128 * QUALITY.signTextureScale), (ctx, w, h) => {
    ctx.fillStyle = bg || '#fff8ec'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e07856'; ctx.lineWidth = 8; ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = '#2b2438'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 40px sans-serif';
    const lines = wrapText(ctx, main, w - 36, 2);
    lines.forEach((ln, i) => ctx.fillText(ln, w / 2, h / 2 - 14 + (i - (lines.length - 1) / 2) * 44));
    if (sub) {
      ctx.font = '24px sans-serif'; ctx.fillStyle = 'rgba(43,36,56,.68)';
      ctx.fillText(sub, w / 2, h - 24);
    }
  }));
}
function addInstanced(parent, geo, material, items, opts = {}) {
  if (!items.length) return null;
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  let maxScale = 0;
  items.forEach((it, i) => {
    dummy.position.copy(it.pos);
    dummy.rotation.order = it.order || 'XYZ';
    dummy.rotation.set(it.rx || 0, it.ry || 0, it.rz || 0);
    dummy.scale.set(it.sx || 1, it.sy || 1, it.sz || 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (it.color) mesh.setColorAt(i, color.set(it.color));
    min.min(it.pos);
    max.max(it.pos);
    maxScale = Math.max(maxScale,
      Math.abs(it.sx || 1), Math.abs(it.sy || 1), Math.abs(it.sz || 1));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  // インスタンス全体の境界を持たせ、画面外・影の範囲外の区画を
  // 描画対象から外せるようにする。
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const center = min.clone().add(max).multiplyScalar(0.5);
  const radius = center.distanceTo(max) +
    (geo.boundingSphere ? geo.boundingSphere.radius : 0.5) * maxScale + 0.05;
  mesh.boundingSphere = new THREE.Sphere(center, radius);
  mesh.frustumCulled = true;
  mesh.castShadow = opts.castShadow !== false;
  mesh.receiveShadow = opts.receiveShadow !== false;
  parent.add(mesh);
  return mesh;
}
function gableRoofGeo() {
  return sharedGeo('gable-roof', () => {
    // 幅x=1・奥行きz=1・高さy=1、棟はx方向。底面は開いたまま。
    const v = [
      // 前面の斜面 (z=-0.5 -> 棟)
      -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 1, 0,
      -0.5, 0, -0.5, 0.5, 1, 0, -0.5, 1, 0,
      // 背面の斜面
      0.5, 0, 0.5, -0.5, 0, 0.5, -0.5, 1, 0,
      0.5, 0, 0.5, -0.5, 1, 0, 0.5, 1, 0,
      // 左の三角
      -0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 1, 0,
      // 右の三角
      0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 1, 0,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    // 屋根材テクスチャ用UV。斜面は v を斜面長/奥行き比で縮め、
    // 瓦や板の実寸が斜面でも保たれるようにする。
    const uv = [
      0, 0, 1, 0, 1, 0.54, 0, 0, 1, 0.54, 0, 0.54,
      0, 0, 1, 0, 1, 0.54, 0, 0, 1, 0.54, 0, 0.54,
      0, 0, 1, 0, 0.5, 0.54,
      0, 0, 1, 0, 0.5, 0.54,
    ];
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  });
}

/* ---- 建物部品カタログ ----
   建物の見た目は個別コードではなく、部品の組み合わせ (データ) で表す。
   部品定義は「共通ジオメトリをどう並べるか」だけを持ち、建物データは
   { part, variant, color, at, scale, ry } の列。販売用・季節用・入居者用
   部品はカタログへ定義を足すだけで追加できる (未知部品は無視され、
   建物自体は preset から生成されて表示される)。
   入口・当たり判定・ウィンドウ展示・看板文字の位置はアンカーで固定し、
   部品を変えても入室や展示は壊れない。柵・植栽等は入口の動線
   (|x| < 1.2 の正面) を避けて配置する。 */
const BUILDING_ANCHORS = {
  width: 14, depth: 16, height: 3.4, frontZ: HOUSE_FRONT_Z,
  door: { x: 0, width: 1.6, height: 2.4 },
  windowDisplay: { x: -4.55, y: 1.75, z: HOUSE_FRONT_Z - 0.22, w: 1.95, h: 1.3 },
  sign: { x: 0, y: 3.0, z: HOUSE_FRONT_Z - 0.18, w: 3.7, h: 1.05 },
};
const shape = (geo, at, scale, colorRole, extra) =>
  Object.assign({ geo, at, scale, colorRole }, extra || {});
const PART_CATALOG = {
  // 土台は外周だけ。実際の寸法は expandBuildingParts が家の
  // 間口・奥行きから決める (全面板だと室内床を覆ってしまう)。
  foundation: { label: '土台', shapes: [
    shape('box', [0, 0.09, -4.1], [7.5, 0.18, 0.3], 'fixed', { color: '#e8dcc8' }),
    shape('box', [0, 0.09, 4.1], [7.5, 0.18, 0.3], 'fixed', { color: '#e8dcc8' }),
    shape('box', [-3.6, 0.09, 0], [0.3, 0.18, 7.9], 'fixed', { color: '#e8dcc8' }),
    shape('box', [3.6, 0.09, 0], [0.3, 0.18, 7.9], 'fixed', { color: '#e8dcc8' })] },
  step: { label: '玄関ステップ', shapes: [
    shape('box', [0, 0.07, HOUSE_FRONT_Z - 0.45], [2.2, 0.14, 0.9], 'fixed', { color: '#d9c8ae' })] },
  wall: { label: '壁', shapes: [
    shape('box', [0, 0, 0], [1, 1, 1], 'wall')] },
  roof: { label: '屋根', defaultVariant: 'gable', variants: {
    gable: [shape('gable', [0, 3.4, 0], [7.9, 1.7, 8.9], 'roof')],
    hip: [shape('hip', [0, 4.25, 0], [5.6, 1.7, 6.3], 'roof')],
    // 平面型 (陸屋根): 防水面のスラブ、屋上縁のパラペット、笠木、排水口。
    // パラペットは外壁材・外壁色、防水面は屋根色がかかる。
    flat: [
      shape('box', [0, 3.58, 0], [7.9, 0.36, 8.9], 'roof'),
      shape('box', [0, 3.98, -4.34], [7.9, 0.8, 0.22], 'wall'),
      shape('box', [0, 3.98, 4.34], [7.9, 0.8, 0.22], 'wall'),
      shape('box', [-3.84, 3.98, 0], [0.22, 0.8, 8.9], 'wall'),
      shape('box', [3.84, 3.98, 0], [0.22, 0.8, 8.9], 'wall'),
      shape('box', [0, 4.42, -4.34], [8.02, 0.1, 0.34], 'fixed', { color: '#d8cfc0' }),
      shape('box', [0, 4.42, 4.34], [8.02, 0.1, 0.34], 'fixed', { color: '#d8cfc0' }),
      shape('box', [-3.84, 4.42, 0], [0.34, 0.1, 9.02], 'fixed', { color: '#d8cfc0' }),
      shape('box', [3.84, 4.42, 0], [0.34, 0.1, 9.02], 'fixed', { color: '#d8cfc0' }),
      shape('cylinder', [3.35, 3.79, 3.85], [0.42, 0.06, 0.42], 'fixed', { color: '#5a646e' }),
      shape('cylinder', [3.35, 3.82, 3.85], [0.26, 0.05, 0.26], 'fixed', { color: '#39434e' }),
    ],
  } },
  door: { label: 'ドア', defaultVariant: 'double', variants: {
    double: [
      shape('box', [-0.62, 1.18, 0.22], [0.74, 2.36, 0.07], 'door', { ry: -0.85 }),
      shape('box', [0.62, 1.18, 0.22], [0.74, 2.36, 0.07], 'door', { ry: 0.85 }),
    ],
    single: [
      shape('box', [0.55, 1.18, 0.3], [0.9, 2.36, 0.07], 'door', { ry: 0.95 }),
      shape('box', [-0.45, 1.9, 0.02], [0.7, 0.8, 0.05], 'windowglass', { color: '#cfeaf5' }),
    ],
  } },
  window: { label: '窓', defaultVariant: 'standard', variants: {
    standard: [shape('box', [0, 0, 0], [2.3, 1.55, 0.07], 'windowglass', { color: '#bfe3f2' })],
    large: [shape('box', [0, 0, 0], [2.7, 2.0, 0.07], 'windowglass', { color: '#bfe3f2' })],
    round: [shape('cylinder', [0, 0.25, 0], [1.5, 0.08, 1.5], 'windowglass',
      { color: '#cfeaf5', rx: Math.PI / 2 })],
    small: [shape('box', [0, 0, 0], [1.25, 1.1, 0.07], 'windowglass', { color: '#cfeaf5' })],
  } },
  awning: { label: 'ひさし', defaultVariant: 'standard', variants: {
    standard: [shape('box', [0, 0, 0], [5.8, 0.12, 1.15], 'accent', { rx: -0.28 })],
    wide: [shape('box', [0, 0, 0], [7.2, 0.12, 1.5], 'accent', { rx: -0.28 })],
    striped: [-2.4, -1.2, 0, 1.2, 2.4].map((x, i) =>
      shape('box', [x, 0, 0], [1.2, 0.12, 1.3], i % 2 ? 'fixed' : 'accent',
        { rx: -0.28, color: '#fff8ec' })),
  } },
  // 看板板は文字面 (3.7x1.05) の後ろの額縁。板前面は文字面より後ろで
  // 文字面と重ならず、四辺とも 0.07 の均一な縁になる。
  signboard: { label: '看板板', shapes: [
    shape('box', [0, 0, 0.09], [3.84, 1.19, 0.06], 'fixed', { color: '#a87f63' })] },
  chimney: { label: '煙突', shapes: [
    shape('box', [0, 0, 0], [0.55, 1.1, 0.55], 'fixed', { color: '#c9a189' }),
    shape('box', [0, 0.62, 0], [0.75, 0.16, 0.75], 'fixed', { color: '#a87f63' })] },
  balcony: { label: 'バルコニー', defaultVariant: 'wood', variants: {
    // 床板 + ブラケット + 手すり (正面と両側面)。原点は壁面、+z へ張り出す。
    wood: [
      shape('box', [0, 0, 0.45], [2.2, 0.12, 0.9], 'fixed', { color: '#c98a5a' }),
      shape('box', [0, 1.02, -0.04], [0.98, 2.04, 0.07], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [0, 2.08, -0.02], [1.1, 0.1, 0.1], 'fixed', { color: '#8a6544' }),
      shape('box', [-0.85, -0.28, 0.32], [0.1, 0.55, 0.1], 'fixed', { color: '#a87448', rx: 0.6 }),
      shape('box', [0.85, -0.28, 0.32], [0.1, 0.55, 0.1], 'fixed', { color: '#a87448', rx: 0.6 }),
      shape('box', [0, 0.92, 0.88], [2.2, 0.09, 0.07], 'fixed', { color: '#b87a4e' }),
      shape('box', [0, 0.18, 0.88], [2.2, 0.07, 0.06], 'fixed', { color: '#b87a4e' }),
      shape('box', [-1.06, 0.5, 0.88], [0.08, 0.95, 0.08], 'fixed', { color: '#a87448' }),
      shape('box', [-0.53, 0.5, 0.88], [0.06, 0.85, 0.06], 'fixed', { color: '#b87a4e' }),
      shape('box', [0, 0.5, 0.88], [0.06, 0.85, 0.06], 'fixed', { color: '#b87a4e' }),
      shape('box', [0.53, 0.5, 0.88], [0.06, 0.85, 0.06], 'fixed', { color: '#b87a4e' }),
      shape('box', [1.06, 0.5, 0.88], [0.08, 0.95, 0.08], 'fixed', { color: '#a87448' }),
      shape('box', [-1.06, 0.92, 0.45], [0.07, 0.09, 0.9], 'fixed', { color: '#b87a4e' }),
      shape('box', [1.06, 0.92, 0.45], [0.07, 0.09, 0.9], 'fixed', { color: '#b87a4e' }),
      shape('box', [-1.06, 0.5, 0.45], [0.06, 0.85, 0.06], 'fixed', { color: '#b87a4e' }),
      shape('box', [1.06, 0.5, 0.45], [0.06, 0.85, 0.06], 'fixed', { color: '#b87a4e' }),
    ],
    iron: [
      shape('box', [0, 0, 0.45], [2.2, 0.09, 0.9], 'fixed', { color: '#6a7885' }),
      shape('box', [0, 1.02, -0.04], [0.98, 2.04, 0.07], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [0, 2.08, -0.02], [1.1, 0.1, 0.1], 'fixed', { color: '#8a6544' }),
      shape('box', [-0.85, -0.28, 0.32], [0.07, 0.55, 0.07], 'fixed', { color: '#46525f', rx: 0.6 }),
      shape('box', [0.85, -0.28, 0.32], [0.07, 0.55, 0.07], 'fixed', { color: '#46525f', rx: 0.6 }),
      shape('box', [0, 0.94, 0.88], [2.2, 0.06, 0.06], 'fixed', { color: '#39434e' }),
      shape('box', [0, 0.14, 0.88], [2.2, 0.05, 0.05], 'fixed', { color: '#46525f' }),
      shape('box', [-1.06, 0.5, 0.88], [0.06, 0.95, 0.06], 'fixed', { color: '#39434e' }),
      shape('box', [-0.71, 0.5, 0.88], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
      shape('box', [-0.35, 0.5, 0.88], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
      shape('box', [0, 0.5, 0.88], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
      shape('box', [0.35, 0.5, 0.88], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
      shape('box', [0.71, 0.5, 0.88], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
      shape('box', [1.06, 0.5, 0.88], [0.06, 0.95, 0.06], 'fixed', { color: '#39434e' }),
      shape('box', [-1.06, 0.94, 0.45], [0.06, 0.06, 0.9], 'fixed', { color: '#39434e' }),
      shape('box', [1.06, 0.94, 0.45], [0.06, 0.06, 0.9], 'fixed', { color: '#39434e' }),
      shape('box', [-1.06, 0.5, 0.45], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
      shape('box', [1.06, 0.5, 0.45], [0.04, 0.85, 0.04], 'fixed', { color: '#5a6a7a' }),
    ],
    glass: [
      shape('box', [0, 0, 0.45], [2.2, 0.1, 0.9], 'fixed', { color: '#cfc8ba' }),
      shape('box', [0, 1.02, -0.04], [0.98, 2.04, 0.07], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [0, 2.08, -0.02], [1.1, 0.1, 0.1], 'fixed', { color: '#8a6544' }),
      shape('box', [-0.85, -0.28, 0.32], [0.07, 0.55, 0.07], 'fixed', { color: '#8a949e', rx: 0.6 }),
      shape('box', [0.85, -0.28, 0.32], [0.07, 0.55, 0.07], 'fixed', { color: '#8a949e', rx: 0.6 }),
      shape('box', [0, 0.52, 0.88], [2.08, 0.78, 0.04], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [-1.06, 0.52, 0.45], [0.04, 0.78, 0.82], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [1.06, 0.52, 0.45], [0.04, 0.78, 0.82], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [0, 0.95, 0.88], [2.2, 0.07, 0.09], 'fixed', { color: '#8a6544' }),
      shape('box', [-1.06, 0.95, 0.45], [0.09, 0.07, 0.9], 'fixed', { color: '#8a6544' }),
      shape('box', [1.06, 0.95, 0.45], [0.09, 0.07, 0.9], 'fixed', { color: '#8a6544' }),
      shape('box', [-1.06, 0.5, 0.88], [0.06, 0.95, 0.06], 'fixed', { color: '#6a7885' }),
      shape('box', [1.06, 0.5, 0.88], [0.06, 0.95, 0.06], 'fixed', { color: '#6a7885' }),
    ],
  } },
  roofterrace: { label: '屋上テラス', defaultVariant: 'standard', variants: {
    standard: [
      // ウッドデッキ (基準13m×15m。家寸法へは倍率で合わせる)
      shape('box', [0, 0.07, 0], [13, 0.14, 15], 'fixed', { color: '#c9a06e' }),
      // ベンチとテーブル (人間らしい大きさのまま)
      shape('box', [-3.4, 0.42, 3.8], [2.2, 0.14, 0.62], 'fixed', { color: '#b87a4e' }),
      shape('box', [-3.4, 0.82, 4.14], [2.2, 0.62, 0.1], 'fixed', { color: '#a87448' }),
      shape('box', [-4.3, 0.22, 3.8], [0.12, 0.36, 0.5], 'fixed', { color: '#8a6544' }),
      shape('box', [-2.5, 0.22, 3.8], [0.12, 0.36, 0.5], 'fixed', { color: '#8a6544' }),
      shape('cylinder', [0.8, 0.72, 3.4], [1.15, 0.09, 1.15], 'fixed', { color: '#e8dcc8' }),
      shape('cylinder', [0.8, 0.38, 3.4], [0.12, 0.62, 0.12], 'fixed', { color: '#6a7885' }),
      // プランター (四隅寄り)
      shape('box', [-5.2, 0.36, -6.2], [1.25, 0.44, 0.62], 'fixed', { color: '#b87a4e' }),
      shape('leafspray', [-5.5, 0.78, -6.2], [0.62, 0.55, 0.62], 'fixed', { color: '#5a9e7a' }),
      shape('leafspray', [-4.9, 0.86, -6.2], [0.68, 0.62, 0.68], 'fixed', { color: '#7ec98a' }),
      shape('box', [5.2, 0.36, -6.2], [1.25, 0.44, 0.62], 'fixed', { color: '#b87a4e' }),
      shape('leafspray', [4.9, 0.86, -6.2], [0.68, 0.62, 0.68], 'fixed', { color: '#7ec98a' }),
      shape('leafspray', [5.5, 0.78, -6.2], [0.62, 0.55, 0.62], 'fixed', { color: '#f2b8c6' }),
      shape('box', [5.2, 0.36, 6.2], [1.25, 0.44, 0.62], 'fixed', { color: '#b87a4e' }),
      shape('leafspray', [5.2, 0.84, 6.2], [0.78, 0.68, 0.78], 'fixed', { color: '#5a9e7a' }),
      shape('box', [-5.2, 0.36, 6.2], [1.25, 0.44, 0.62], 'fixed', { color: '#b87a4e' }),
      shape('leafspray', [-5.2, 0.84, 6.2], [0.78, 0.68, 0.78], 'fixed', { color: '#7ec98a' }),
      // パーゴラ (奥側)
      shape('box', [-5, 1.25, 6.4], [0.14, 2.36, 0.14], 'fixed', { color: '#8a6544' }),
      shape('box', [5, 1.25, 6.4], [0.14, 2.36, 0.14], 'fixed', { color: '#8a6544' }),
      shape('box', [-5, 1.25, 2.4], [0.14, 2.36, 0.14], 'fixed', { color: '#8a6544' }),
      shape('box', [5, 1.25, 2.4], [0.14, 2.36, 0.14], 'fixed', { color: '#8a6544' }),
      shape('box', [0, 2.5, 6.4], [10.4, 0.13, 0.16], 'fixed', { color: '#a87448' }),
      shape('box', [0, 2.5, 2.4], [10.4, 0.13, 0.16], 'fixed', { color: '#a87448' }),
      shape('box', [-5, 2.62, 4.4], [0.13, 0.11, 4.4], 'fixed', { color: '#b87a4e' }),
      shape('box', [-2.5, 2.62, 4.4], [0.13, 0.11, 4.4], 'fixed', { color: '#b87a4e' }),
      shape('box', [0, 2.62, 4.4], [0.13, 0.11, 4.4], 'fixed', { color: '#b87a4e' }),
      shape('box', [2.5, 2.62, 4.4], [0.13, 0.11, 4.4], 'fixed', { color: '#b87a4e' }),
      shape('box', [5, 2.62, 4.4], [0.13, 0.11, 4.4], 'fixed', { color: '#b87a4e' }),
      // 周囲の手すり (落下防止。歩ける範囲の縁に付く)
      shape('box', [0, 0.98, -7.42], [12.95, 0.08, 0.08], 'fixed', { color: '#8a6544' }),
      shape('box', [0, 0.98, 7.42], [12.95, 0.08, 0.08], 'fixed', { color: '#8a6544' }),
      shape('box', [-6.42, 0.98, 0], [0.08, 0.08, 14.9], 'fixed', { color: '#8a6544' }),
      shape('box', [6.42, 0.98, 0], [0.08, 0.08, 14.9], 'fixed', { color: '#8a6544' }),
      shape('box', [0, 0.55, -7.42], [12.95, 0.06, 0.06], 'fixed', { color: '#a87448' }),
      shape('box', [0, 0.55, 7.42], [12.95, 0.06, 0.06], 'fixed', { color: '#a87448' }),
      shape('box', [-6.42, 0.55, 0], [0.06, 0.06, 14.9], 'fixed', { color: '#a87448' }),
      shape('box', [6.42, 0.55, 0], [0.06, 0.06, 14.9], 'fixed', { color: '#a87448' }),
    ],
  } },
  fence: { label: '柵', defaultVariant: 'wood', variants: {
    wood: [
      shape('box', [0, 0.55, 0], [2.4, 0.09, 0.06], 'fixed', { color: '#c98a5a' }),
      shape('box', [0, 0.25, 0], [2.4, 0.09, 0.06], 'fixed', { color: '#c98a5a' }),
      shape('box', [-1.1, 0.4, 0], [0.1, 0.8, 0.1], 'fixed', { color: '#b87a4e' }),
      shape('box', [0, 0.4, 0], [0.1, 0.8, 0.1], 'fixed', { color: '#b87a4e' }),
      shape('box', [1.1, 0.4, 0], [0.1, 0.8, 0.1], 'fixed', { color: '#b87a4e' }),
    ],
    hedge: [
      shape('shrubstem', [-0.9, 0.3, 0], [0.07, 0.6, 0.07], 'fixed', { color: '#5a4632' }),
      shape('shrubstem', [-0.3, 0.34, 0.05], [0.07, 0.68, 0.07], 'fixed', { color: '#5a4632' }),
      shape('shrubstem', [0.3, 0.32, -0.04], [0.07, 0.64, 0.07], 'fixed', { color: '#5a4632' }),
      shape('shrubstem', [0.9, 0.28, 0.03], [0.07, 0.56, 0.07], 'fixed', { color: '#5a4632' }),
      shape('hedgespray', [-1.0, 0.68, 0.05], [0.42, 0.36, 0.42], 'fixed', { color: '#6fa862' }),
      shape('hedgespray', [-0.55, 0.8, -0.08], [0.46, 0.4, 0.46], 'fixed', { color: '#5a9e6a' }),
      shape('hedgespray', [-0.1, 0.72, 0.1], [0.44, 0.38, 0.44], 'fixed', { color: '#7ec98a' }),
      shape('hedgespray', [0.35, 0.84, -0.06], [0.46, 0.4, 0.46], 'fixed', { color: '#5a9e6a' }),
      shape('hedgespray', [0.8, 0.7, 0.08], [0.44, 0.38, 0.44], 'fixed', { color: '#8fc46e' }),
      shape('hedgespray', [1.08, 0.62, -0.04], [0.38, 0.34, 0.38], 'fixed', { color: '#6fa862' }),
    ],
  } },
  planter: { label: '植栽', shapes: [
    shape('box', [0, 0.25, 0], [0.9, 0.5, 0.6], 'fixed', { color: '#b87a4e' }),
    shape('leafspray', [-0.28, 0.66, 0.05], [0.4, 0.36, 0.4], 'fixed', { color: '#6fa862' }),
    shape('leafspray', [0.05, 0.78, -0.08], [0.44, 0.4, 0.44], 'fixed', { color: '#5a9e6a' }),
    shape('leafspray', [0.3, 0.64, 0.1], [0.38, 0.34, 0.38], 'fixed', { color: '#7ec98a' }),
    shape('flowerhead', [-0.18, 0.92, 0.12], [0.72, 0.72, 0.72], 'fixed', { color: '#f28bb4' }),
    shape('flowerhead', [0.16, 0.98, 0.02], [0.66, 0.66, 0.66], 'fixed', { color: '#ffd166' }),
    shape('flowerhead', [0.02, 0.88, 0.22], [0.6, 0.6, 0.6], 'fixed', { color: '#ffffff' }),
  ] },
  // ガス灯風の玄関ランプ: 台座・柱・ランタン枠・炎・笠
  lamp: { label: '玄関ガス灯', shapes: [
    shape('cylinder', [0, 0.16, 0], [0.42, 0.32, 0.42], 'fixed', { color: '#3d4754' }),
    shape('cylinder', [0, 1.15, 0], [0.11, 2.0, 0.11], 'fixed', { color: '#46525f' }),
    shape('cylinder', [0, 2.12, 0], [0.24, 0.1, 0.24], 'fixed', { color: '#2f3842' }),
    shape('box', [0, 2.42, 0], [0.4, 0.52, 0.4], 'lampglass', { color: '#ffe9b8' }),
    shape('sphere', [0, 2.4, 0], [0.16, 0.34, 0.16], 'flame', { color: '#ffb84d' }),
    shape('box', [-0.21, 2.42, -0.21], [0.05, 0.58, 0.05], 'fixed', { color: '#2f3842' }),
    shape('box', [0.21, 2.42, -0.21], [0.05, 0.58, 0.05], 'fixed', { color: '#2f3842' }),
    shape('box', [-0.21, 2.42, 0.21], [0.05, 0.58, 0.05], 'fixed', { color: '#2f3842' }),
    shape('box', [0.21, 2.42, 0.21], [0.05, 0.58, 0.05], 'fixed', { color: '#2f3842' }),
    shape('hip', [0, 2.82, 0], [0.78, 0.34, 0.78], 'fixed', { color: '#39434e' }),
    shape('sphere', [0, 3.04, 0], [0.11, 0.11, 0.11], 'fixed', { color: '#c9a24d' }),
  ] },
  porch: { label: '玄関ポーチ', defaultVariant: 'standard', variants: {
    standard: [
      shape('box', [0, 0.09, -0.58], [2.7, 0.18, 1.16], 'fixed', { color: '#d9c8ae' }),
      shape('box', [0, 2.58, -0.62], [2.9, 0.12, 1.35], 'roof', { rx: -0.2 }),
      shape('box', [-1.22, 1.32, -1.08], [0.13, 2.5, 0.13], 'fixed', { color: '#8a6544' }),
      shape('box', [1.22, 1.32, -1.08], [0.13, 2.5, 0.13], 'fixed', { color: '#8a6544' }),
      shape('box', [0, 2.42, -1.08], [2.6, 0.14, 0.12], 'fixed', { color: '#8a6544' }),
    ],
    wide: [
      shape('box', [0, 0.09, -0.62], [4.3, 0.18, 1.24], 'fixed', { color: '#d9c8ae' }),
      shape('box', [0, 2.58, -0.66], [4.5, 0.12, 1.45], 'roof', { rx: -0.2 }),
      shape('box', [-1.95, 1.32, -1.14], [0.13, 2.5, 0.13], 'fixed', { color: '#8a6544' }),
      shape('box', [1.95, 1.32, -1.14], [0.13, 2.5, 0.13], 'fixed', { color: '#8a6544' }),
      shape('box', [0, 2.42, -1.14], [4.05, 0.14, 0.12], 'fixed', { color: '#8a6544' }),
    ],
  } },
  baywindow: { label: '出窓', defaultVariant: 'square', variants: {
    square: [
      shape('box', [0, 1.72, -0.27], [1.55, 1.78, 0.55], 'wall'),
      shape('box', [0, 1.8, -0.57], [1.28, 1.38, 0.06], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [-0.76, 1.8, -0.3], [0.58, 1.38, 0.05], 'windowglass', { color: '#cfeaf5', ry: 0.62 }),
      shape('box', [0.76, 1.8, -0.3], [0.58, 1.38, 0.05], 'windowglass', { color: '#cfeaf5', ry: -0.62 }),
      shape('box', [0, 2.7, -0.3], [1.78, 0.14, 0.88], 'roof'),
      shape('box', [0, 0.8, -0.3], [1.7, 0.12, 0.8], 'fixed', { color: '#e8dcc8' }),
    ],
    round: [
      shape('cylinder', [0, 1.72, -0.04], [1.55, 1.78, 1.55], 'wall'),
      shape('cylinder', [0, 1.82, -0.1], [1.38, 1.36, 1.38], 'windowglass', { color: '#cfeaf5' }),
      shape('cylinder', [0, 2.68, -0.04], [1.78, 0.15, 1.78], 'roof'),
      shape('cylinder', [0, 0.8, -0.04], [1.7, 0.12, 1.7], 'fixed', { color: '#e8dcc8' }),
    ],
  } },
  tower: { label: '塔の張り出し', defaultVariant: 'segment', variants: {
    segment: [
      shape('cylinder', [0, 1.7, 0], [1.72, 3.4, 1.72], 'wall'),
      shape('box', [0, 2.05, -0.87], [0.56, 0.95, 0.06], 'windowglass', { color: '#cfeaf5' }),
      shape('box', [0, 2.05, -0.9], [0.68, 0.08, 0.05], 'fixed', { color: '#8a6544' }),
      shape('box', [0, 1.55, -0.9], [0.68, 0.08, 0.05], 'fixed', { color: '#8a6544' }),
      shape('cylinder', [0, 3.36, 0], [1.86, 0.15, 1.86], 'fixed', { color: '#e8dcc8' }),
    ],
    roof: [
      shape('hip', [0, 0.78, 0], [2.35, 1.56, 2.35], 'roof'),
      shape('sphere', [0, 1.68, 0], [0.16, 0.16, 0.16], 'fixed', { color: '#c9a24d' }),
      shape('cylinder', [0, 1.5, 0], [0.07, 0.34, 0.07], 'fixed', { color: '#8a6a4a' }),
    ],
  } },
};
const part = (id, variant, at, extra) => Object.assign(
  { part: id, variant: variant || '', color: '', at: at || [0, 0, 0],
    scale: [1, 1, 1], ry: 0 }, extra || {});
// プリセットは部品組み合わせの生成器。options で部品種別を差し替え、
// shape (間口・奥行き・階高・屋根傾斜・ポーチ・出窓・塔) で形を変える。
// 正面 z=-8 (入口・看板・ウィンドウ展示のアンカー) は固定し、
// 奥行きは後ろへ、間口は敷地内 (最大18m) で左右へ広げる。
function buildPresetParts(preset, roofStyle, options, floors, shapeRaw, lotRaw) {
  const o = options || {};
  const A = BUILDING_ANCHORS;
  const shape = normalizeHouseShape(shapeRaw);
  const lot = lotRaw || {};
  const lotWidth = Number(lot.lotWidth) || 20.4;
  const lotFront = Number(lot.lotFront) || 9.4;
  const lotBack = Number(lot.lotBack) || 9.6;
  const W = shape.width, D = shape.depth, half = W / 2;
  const front = HOUSE_FRONT_Z, back = front + D, centerZ = front + D / 2;
  const nFloors = Math.min(MAX_BUILDING_FLOORS, Math.max(1, Math.trunc(floors) || 1));
  const totalH = floorBaseY(shape, nFloors + 1);
  const signY = clamp(shape.floorHeights[0] - 0.62, 2.55, A.sign.y);
  const parts = [
    part('foundation', '', [0, 0, centerZ],
      { scale: [(W + 0.5) / 7.5, 1, (D + 0.5) / 8.5] }),
    part('step'),
  ];
  for (let f = 1; f <= nFloors; f++) {
    const baseY = floorBaseY(shape, f);
    const h = floorHeightOf(shape, f);
    const cy = baseY + h / 2;
    // 壁 (1階の入口開口はアンカー固定: 正面中央 1.6m 幅・高さ2.4m)
    parts.push(part('wall', '', [0, cy, back], { scale: [W, h, 0.2] }));
    parts.push(part('wall', '', [-half, cy, centerZ], { scale: [0.2, h, D] }));
    parts.push(part('wall', '', [half, cy, centerZ], { scale: [0.2, h, D] }));
    if (f === 1) {
      const segW = (W - A.door.width) / 2;
      const segX = A.door.width / 2 + segW / 2;
      parts.push(part('wall', '', [-segX, cy, front], { scale: [segW, h, 0.2] }));
      parts.push(part('wall', '', [segX, cy, front], { scale: [segW, h, 0.2] }));
      parts.push(part('wall', '', [0, baseY + (A.door.height + h) / 2, front],
        { scale: [A.door.width, h - A.door.height, 0.2] }));
    } else {
      parts.push(part('wall', '', [0, cy, front], { scale: [W, h, 0.2] }));
      parts.push(part('wall', '', [0, baseY + 0.09, front - 0.08],
        { scale: [W + 0.15, 0.18, 0.12] }));
    }
    if (f === 1) {
      parts.push(part('door', o.door || (preset === 'house' ? 'single' : 'double'),
        [A.door.x, 0, A.frontZ]));
      const displayWindow = o.window ||
        (preset === 'shop' ? 'large' : 'standard');
      const displayWindowWidth = {
        standard: 2.3, large: 2.7, round: 1.5, small: 1.25,
      }[displayWindow] || 2.3;
      parts.push(part('window', displayWindow,
        [A.windowDisplay.x, A.windowDisplay.y, front - 0.12],
        // 大きい窓でも室内の正面展示へ被らない幅に収める。
        { scale: [Math.min(1, 2.3 / displayWindowWidth), 1, 1] }));
      const rightX = Math.min(4.3, half - 0.8);
      if (shape.bayWindow !== 'none') {
        parts.push(part('baywindow', shape.bayWindow, [rightX, 0, front]));
      } else {
        parts.push(part('window', 'small', [rightX, 1.9, front - 0.12]));
      }
      // 広い正面の両端にも窓を置く。ただしウィンドウ展示・出窓・
      // 室内展示と重なる幅では出さない。
      for (const wx of [-half + 1.1, half - 1.1]) {
        if (shape.tower === (wx < 0 ? 'left' : 'right')) continue;
        if (wx < 0 && wx + 0.625 >= -5.78) continue;
        if (wx > 0 && wx - 0.625 <= 5.35) continue;
        parts.push(part('window', 'small', [wx, 1.9, front - 0.12]));
      }
      parts.push(part('signboard', '', [A.sign.x, signY, A.sign.z - 0.02]));
      if (shape.porch !== 'none') {
        parts.push(part('porch', shape.porch, [0, 0, front]));
      }
      parts.push(part('window', 'small', [-half - 0.12, 1.9, centerZ],
        { ry: -Math.PI / 2 }));
      parts.push(part('window', 'small', [half + 0.12, 1.9, centerZ],
        { ry: Math.PI / 2 }));
    } else {
      const wy = baseY + h * 0.58;
      for (const wx of [-W * 0.31, 0, W * 0.31]) {
        parts.push(part('window', wx === 0 ? 'standard' : 'small',
          [wx, wy, front - 0.12]));
      }
      parts.push(part('window', 'small', [-half - 0.12, wy, centerZ],
        { ry: -Math.PI / 2 }));
      parts.push(part('window', 'small', [half + 0.12, wy, centerZ],
        { ry: Math.PI / 2 }));
      // 背面の窓 (背面バルコニーの位置合わせ用)
      parts.push(part('window', 'standard', [0, wy, back + 0.12]));
      // バルコニーは2階以上の階にだけ付く。位置・大きさ・手すり・
      // プランターを選べ、区画からはみ出さない深さに自動で収める。
      const balcony = o.balcony ||
        (preset === 'gallery' ? 'iron'
          : (preset === 'cafe' || preset === 'house') ? 'wood' : 'none');
      if (balcony !== 'none') {
        const pos = ['front', 'side', 'back'].includes(o.balconyPosition)
          ? o.balconyPosition : 'front';
        const sizeScale = { small: 0.72, standard: 1, wide: 1.45 }[
          o.balconySize] || 1;
        const wantDepth = { small: 0.8, standard: 1, wide: 1.12 }[
          o.balconySize] || 1;
        const by = baseY + 0.02;
        let at, ry, room;
        if (pos === 'side') {
          // 塔と反対側の側面窓に合わせる
          const sideSign = shape.tower === 'right' ? -1 : 1;
          at = [sideSign * (half + 0.08), by, centerZ];
          ry = sideSign * Math.PI / 2;
          room = lotWidth / 2 - half - 0.18;
        } else if (pos === 'back') {
          at = [0, by, back + 0.08];
          ry = 0;
          room = lotBack - back - 0.18;
        } else {
          at = [0, by, front - 0.08];
          ry = Math.PI;
          room = lotFront + HOUSE_FRONT_Z - 0.18;
        }
        // 張り出しは部品の奥行き約0.98m × scale。浅い場合は
        // ジュリエットバルコニーとして区画内に収める。
        const depthScale = clamp(Math.min(wantDepth, room / 0.98), 0.1, 1.12);
        const widthScale = pos === 'side'
          ? Math.min(sizeScale, Math.max(0.6, (D - 1.6) / 2.2))
          : Math.min(sizeScale, Math.max(0.6, (W - 1.2) / 2.2));
        parts.push(part('balcony', balcony, at,
          { ry, scale: [widthScale, 1, depthScale] }));
        if (o.balconyPlanter === 'standard') {
          const px = 0.78 * widthScale, pz = 0.52 * depthScale;
          const cos = Math.cos(ry), sin = Math.sin(ry);
          parts.push(part('planter', '', [
            at[0] + px * cos + pz * sin,
            by + 0.08,
            at[2] - px * sin + pz * cos,
          ], { ry, scale: [0.72, 0.72, 0.72 * Math.min(1, depthScale)] }));
        }
      }
    }
    // 塔の張り出し (階ごとに積む。正面角で区画内に収める)
    if (shape.tower !== 'none') {
      const tx = (shape.tower === 'left' ? -1 : 1) * (half - 0.28);
      parts.push(part('tower', 'segment', [tx, baseY + h / 2 - 1.7, front + 0.28],
        { scale: [1, h / 3.4, 1] }));
    }
  }
  if (shape.tower !== 'none') {
    const tx = (shape.tower === 'left' ? -1 : 1) * (half - 0.28);
    parts.push(part('tower', 'roof', [tx, totalH, front + 0.28]));
  }
  // 屋根は最上階へ移る。傾斜は roofHeight で変える。
  const style = roofStyle || 'gable';
  const roofSy = shape.roofHeight / 1.7;
  if (style === 'hip') {
    parts.push(part('roof', 'hip',
      [0, totalH + shape.roofHeight / 2 - 4.25, centerZ],
      { scale: [(W + 0.4) / 5.6, roofSy, (D + 0.2) / 6.3] }));
  } else if (style === 'flat') {
    // 平面型 (陸屋根)。1階建てでも屋上テラスを使える。
    const sy = Math.max(0.55, roofSy);
    parts.push(part('roof', 'flat', [0, totalH + 0.18 * sy - 3.58, centerZ],
      { scale: [(W + 0.3) / 7.9, sy, (D + 0.2) / 8.9] }));
    if ((o.roofTerrace || 'standard') !== 'none') {
      const towerSign = shape.tower === 'left' ? -1
        : shape.tower === 'right' ? 1 : 0;
      parts.push(part('roofterrace', 'standard', [
        0.2 - towerSign * 0.3, totalH + 0.36 * sy, centerZ,
      ], {
        scale: [Math.max(0.55, (W - 0.7) / 13), 1,
          Math.max(0.55, (D - 0.7) / 15)],
      }));
    }
  } else {
    parts.push(part('roof', 'gable', [0, totalH - 3.4, centerZ],
      { scale: [(W + 0.4) / 7.9, roofSy, (D + 0.2) / 8.9] }));
  }
  const awning = o.awning || { gallery: 'standard', cafe: 'striped',
    house: 'standard', shop: 'wide' }[preset] || 'standard';
  if (awning !== 'none' && shape.porch === 'none') {
    parts.push(part('awning', awning,
      [0, Math.min(2.62, shape.floorHeights[0] - 0.42), front - 0.55],
      { scale: [1, 1, 1] }));
  }
  const fence = o.fence || { gallery: 'none', cafe: 'wood',
    house: 'wood', shop: 'none' }[preset] || 'none';
  if (fence !== 'none') {
    // 前面境界に沿わせ、中央の門 (幅2.2m) を空ける。
    // 柵1枚を伸ばさず、人間らしい寸法のまま並べる。
    const segLen = lotWidth / 2 - 1.1;
    const count = Math.max(1, Math.round(segLen / 2.4));
    const step = segLen / count;
    for (const side of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const fx = side * (1.1 + step * (i + 0.5));
        parts.push(part('fence', fence, [fx, 0, -lotFront + 0.06],
          { scale: [step / 2.4, 1, 1] }));
      }
    }
  }
  const chimney = o.chimney ||
    ((preset === 'house' || preset === 'cafe') ? 'standard' : 'none');
  if (chimney !== 'none') {
    parts.push(part('chimney', '', [half - 1.2,
      totalH + (style === 'flat' ? 1.0 : shape.roofHeight * 0.62),
      Math.min(back - 1.1, centerZ + 1.2)]));
  }
  const lamp = o.lamp || (preset !== 'house' ? 'gas' : 'none');
  if (lamp !== 'none') {
    parts.push(part('lamp', '', [-2.35, 0, front - 0.75]));
    parts.push(part('lamp', '', [2.35, 0, front - 0.75]));
  }
  const planter = o.planter || 'standard';
  if (planter !== 'none') {
    const px = Math.min(lotWidth / 2 - 1.05, half + 0.35);
    if (shape.tower !== 'left') {
      parts.push(part('planter', '', [-px, 0, front - 0.85]));
    }
    if (shape.tower !== 'right') {
      parts.push(part('planter', '', [px, 0, front - 0.85]));
    }
  }
  return parts;
}
// 保存済み部品があればそれを使い、無ければ preset から生成する。
// 壁・屋根を欠く部品列 (古い形式・部分データ) でも建物が表示できるよう、
// その場合は preset の躯体へ装飾部品だけを足す。
// 部品解決・歩行範囲・当たり判定形状は、歩行判定とカメラ判定で
// 毎フレーム何度も必要になる。データが差し替わるまでは同じ結果を
// 使い回し、歩行中の再生成とGCでフレームを落とさない。
const resolvedPartsCache = new WeakMap();
function resolveBuildingParts(data, plot) {
  if (!data || typeof data !== 'object') {
    return resolveBuildingPartsUncached(data, plot);
  }
  const hit = resolvedPartsCache.get(data);
  if (hit && hit.plotId === plot.id && hit.exterior === data.exterior &&
      hit.building === data.building) return hit.resolved;
  const resolved = resolveBuildingPartsUncached(data, plot);
  resolvedPartsCache.set(data, { plotId: plot.id,
    exterior: data.exterior, building: data.building, resolved });
  return resolved;
}
function resolveBuildingPartsUncached(data, plot) {
  const ext = normalizeExterior(data.exterior, plot.num);
  const floors = buildingFloors(data);
  // 1階建てではバルコニーを表示しない (選択自体は保持され、
  // 2階以上へ増築すると戻る)。屋上テラスは平面型屋根のときだけ。
  const normalizeWindowParts = (list) => list.filter((p) => {
    if (p.part !== 'window') return true;
    const at = p.at || [0, 0, 0];
    const frontWindow = Math.abs(at[2] - (HOUSE_FRONT_Z - 0.12)) < 0.35 &&
      at[1] < floorHeightOf(ext.shape, 1) + 0.5;
    if (!frontWindow) return true;
    const half = ext.shape.width / 2;
    // 既存の正面端の窓がウィンドウ展示・出窓・室内展示へ
    // 重なる場合は表示しない (保存データ自体は書き換えない)。
    if (Math.abs(at[0]) >= half - 1.6) {
      if (at[0] < 0 && at[0] + 0.625 >= -5.78) return false;
      if (at[0] > 0 && at[0] - 0.625 <= 5.35) return false;
    }
    return true;
  }).map((p) => {
    if (p.part !== 'window') return p;
    const at = p.at || [0, 0, 0];
    const frontWindow = Math.abs(at[2] - (HOUSE_FRONT_Z - 0.12)) < 0.35 &&
      at[1] < floorHeightOf(ext.shape, 1) + 0.5;
    // 既存のウィンドウ展示の窓は、室内の正面展示へ被らない位置へ寄せる。
    if (frontWindow && at[0] < -2.8 && at[0] > -5.2) {
      const width = { standard: 2.3, large: 2.7, round: 1.5, small: 1.25 }[
        p.variant] || 2.3;
      const scale = Array.isArray(p.scale) ? [...p.scale] : [1, 1, 1];
      scale[0] = Math.min(scale[0] || 1, 2.3 / width);
      return { ...p,
        at: [BUILDING_ANCHORS.windowDisplay.x,
          BUILDING_ANCHORS.windowDisplay.y, HOUSE_FRONT_Z - 0.12],
        scale };
    }
    return p;
  });
  const saved = normalizeWindowParts((ext.parts || []).filter((p) =>
    PART_CATALOG[p.part] &&
    !(floors < 2 && p.part === 'balcony') &&
    !(ext.roofStyle !== 'flat' && p.part === 'roofterrace')));
  const hasShell = saved.some((p) => p.part === 'wall') &&
    saved.some((p) => p.part === 'roof');
  // 保存済み部品は1階建て前提のものがあり得るため、増築時は
  // プリセット＋部品選択から階数分を生成し直す (屋根は最上階へ)。
  const normalizeOutdoorParts = (list) => list.map((part) => {
    if (part.part === 'balcony') {
      let floor = 2, best = 1e9;
      for (let f = 2; f <= Math.max(2, floors); f++) {
        const d = Math.abs((part.at || [0, 0, 0])[1] -
          floorBaseY(ext.shape, f));
        if (d < best) { best = d; floor = f; }
      }
      return { ...part, at: [part.at[0],
        floorBaseY(ext.shape, floor) + 0.02, part.at[2]] };
    }
    if (part.part === 'roofterrace') {
      const totalH = [1, 2, 3].slice(0, floors)
        .reduce((sum, f) => sum + floorHeightOf(ext.shape, f), 0);
      const sy = Math.max(0.55, ext.shape.roofHeight / 1.7);
      const centerZ = HOUSE_FRONT_Z + ext.shape.depth / 2;
      return { ...part,
        at: [0.2, totalH + 0.36 * sy, centerZ],
        scale: [Math.max(0.55, (ext.shape.width - 0.7) / 13), 1,
          Math.max(0.55, (ext.shape.depth - 0.7) / 15)] };
    }
    return part;
  });
  if (hasShell && floors === 1 && !ext.shapeSet && !ext.legacyParts) {
    return { ext, parts: normalizeOutdoorParts(saved) };
  }
  const ui = exteriorUiOptions(ext);
  const base = buildPresetParts(ext.preset, ext.roofStyle,
    Object.assign({}, ext.options, ui), floors, ext.shape, plot);
  // 旧寸法の部品列は選択だけ引き継ぎ、位置は新寸法の生成結果を使う
  if (floors > 1 || ext.legacyParts) {
    return { ext, parts: normalizeOutdoorParts(base) };
  }
  const shellIds = ['foundation', 'step', 'wall', 'roof', 'door',
    'window', 'awning', 'signboard', 'porch', 'baywindow', 'tower',
    'roofterrace'];
  return { ext, parts: normalizeOutdoorParts(base.concat(saved.filter((p) => !shellIds.includes(p.part)))) };
}

// ベランダ・屋上テラスの歩ける範囲。部品の位置・倍率から決めるので、
// 外観を変えても出入り口と床の高さが表示と一致する。
const outdoorAreasCache = new WeakMap();
function outdoorAreasOf(data, plot, resolvedParts) {
  if (data && typeof data === 'object' && plot) {
    const hit = outdoorAreasCache.get(data);
    if (hit && hit.plotId === plot.id && hit.exterior === data.exterior &&
        hit.building === data.building &&
        (!resolvedParts || hit.resolvedParts === resolvedParts)) {
      return hit.areas;
    }
    const areas = outdoorAreasOfUncached(data, plot, resolvedParts);
    outdoorAreasCache.set(data, { plotId: plot.id,
      exterior: data.exterior, building: data.building,
      resolvedParts: resolvedParts ||
        resolveBuildingParts(data, plot).parts, areas });
    return areas;
  }
  return outdoorAreasOfUncached(data, plot, resolvedParts);
}
function outdoorAreasOfUncached(data, plot, resolvedParts) {
  if (!data || !plot) return [];
  const shape = houseShapeOf(data);
  const floors = buildingFloors(data);
  const parts = resolvedParts || resolveBuildingParts(data, plot).parts;
  const areas = [];
  for (const part of parts) {
    const at = part.at || [0, 0, 0];
    const scale = part.scale || [1, 1, 1];
    if (part.part === 'balcony' && floors >= 2) {
      let floor = 2, best = 1e9;
      for (let f = 2; f <= floors; f++) {
        const d = Math.abs(at[1] - floorBaseY(shape, f));
        if (d < best) { best = d; floor = f; }
      }
      const ry = part.ry || 0;
      const out = { x: Math.round(Math.sin(ry)), z: Math.round(Math.cos(ry)) };
      const depth = 0.9 * (scale[2] || 1);
      const width = 2.2 * (scale[0] || 1);
      // 壁とベランダ床の境目に判定の隙間を作らない。歩ける範囲を
      // 室内側へ少し伸ばし、出入り口で階下へ落ちないようにする。
      const walkDepth = depth + 0.24;
      const cx = at[0] + out.x * (depth / 2 - 0.12);
      const cz = at[2] + out.z * (depth / 2 - 0.12);
      areas.push({
        kind: 'balcony', label: 'ベランダ', floor,
        y: floorBaseY(shape, floor) + 0.08,
        cx, cz,
        hw: (out.x ? walkDepth : width) / 2,
        hd: (out.z ? walkDepth : width) / 2,
        out, wallX: at[0], wallZ: at[2],
      });
    }
    if (part.part === 'roofterrace') {
      areas.push({
        kind: 'terrace', label: '屋上テラス', floor: floors,
        y: at[1] + 0.14, cx: at[0], cz: at[2],
        hw: 6.5 * (scale[0] || 1), hd: 7.5 * (scale[2] || 1),
        out: { x: 0, z: 0 }, wallX: at[0], wallZ: at[2],
      });
    }
  }
  return areas;
}
// 屋上テラスの床にある階段開口。ここはテラスの床ではないので、
// テラス判定から外して階段の高さ計算に任せる (外さないと降りられない)。
function isTerraceStairOpening(data, local) {
  if (!data || !local) return false;
  const stair = stairGeom(houseShapeOf(data));
  return local.x >= stair.xMin && local.x <= stair.xMax &&
    local.z > stair.zTop && local.z < stair.zBottom + 0.4;
}
function outdoorAreaAt(data, plot, local, y, margin = 0) {
  return outdoorAreasOf(data, plot).find((area) =>
    !(area.kind === 'terrace' && isTerraceStairOpening(data, local)) &&
    Math.abs(local.x - area.cx) <= area.hw - margin &&
    Math.abs(local.z - area.cz) <= area.hd - margin &&
    Math.abs(y - area.y) < 1.25) || null;
}

// 部品列を共通ジオメトリ×素材別のインスタンス一覧へ展開する。
// geoItems は Map<'geo|surfaceId', items[]>。surfaceId が空なら無地。
function expandBuildingParts(plot, data, geoItems) {
  const { ext, parts } = resolveBuildingParts(data, plot);
  const roleColor = (shapeDef, partDef) => {
    if (shapeDef.colorRole === 'wall') return ext.wallColor;
    if (shapeDef.colorRole === 'roof') return ext.roofColor;
    if (shapeDef.colorRole === 'accent') return data.occupied ? ext.roofColor : '#9aa5b8';
    if (shapeDef.colorRole === 'door') return data.occupied ? '#8a5a3a' : '#7a8aa0';
    if (shapeDef.colorRole === 'main') return partDef.color || shapeDef.color || '#ffffff';
    return shapeDef.color || '#ffffff';
  };
  // 部品ごとの素材。壁・屋根は入居者の選択、それ以外は部品の材質。
  // 看板板は無地のまま (茶色い板が目立つ問題を再発させない)。
  const partSurface = (p, shapeDef) => {
    if (shapeDef.colorRole === 'wall') return ext.wallMaterial;
    if (shapeDef.colorRole === 'roof') {
      // 平面型屋根の防水面は瓦・板葺きではなく屋上防水の質感にする
      return p.part === 'roof' && p.variant === 'flat'
        ? 'rooftop' : ext.roofMaterial;
    }
    if (shapeDef.colorRole === 'windowglass') {
      return data.occupied ? 'windowglass-occupied' : 'windowglass-vacant';
    }
    if (shapeDef.colorRole === 'lampglass') return 'lampglass';
    if (shapeDef.colorRole === 'flame') return 'flame';
    if (p.part === 'foundation' || p.part === 'step') return 'stone';
    if (p.part === 'chimney') return 'brick';
    if (p.part === 'balcony') {
      // 手すりの材質で質感を変える (ガラス面は windowglass 側)
      return p.variant === 'iron' ? 'metal'
        : p.variant === 'glass' ? 'stonefloor' : 'wood';
    }
    if (p.part === 'roofterrace') return 'wood';
    if (shapeDef.geo === 'leafspray' || shapeDef.geo === 'flowerhead') return 'leaf';
    if (shapeDef.geo === 'hedgespray') return 'hedgeleaf';
    if (shapeDef.geo === 'shrubstem') return 'bark';
    if (p.part === 'fence' && p.variant === 'hedge') return 'hedgeleaf';
    if (p.part === 'door' || p.part === 'fence' ||
        p.part === 'planter' || p.part === 'porch') return 'wood';
    if (p.part === 'awning') return 'canvas';
    return '';
  };
  for (const rawP of parts) {
    if (rawP.part === 'door') continue; // ドアは開閉アニメーション側で描く
    // 看板板は保存済みデータの位置・倍率によらず文字面アンカーへ揃える
    // (旧データの拡大倍率で茶色い板がはみ出すのを防ぐ)。
    const p = rawP.part === 'signboard'
      ? Object.assign({}, rawP, {
          at: [BUILDING_ANCHORS.sign.x,
            clamp(ext.shape.floorHeights[0] - 0.62, 2.55, BUILDING_ANCHORS.sign.y),
            BUILDING_ANCHORS.sign.z - 0.02],
          scale: [1, 1, 1], ry: 0 })
      : rawP;
    const def = PART_CATALOG[p.part];
    if (!def) continue; // 未知部品は無視 (建物自体は表示される)
    if (p.part === 'foundation') {
      // 土台は外周だけにする。全面の板にすると上面 (y=0.18) が
      // 室内床・ラグ・足元を覆い、床材の質感が見えなくなる。
      // 保存済み部品の位置・倍率によらず現在の家の寸法へ揃える。
      const shape = ext.shape;
      const half = shape.width / 2;
      const front = HOUSE_FRONT_Z, back = front + shape.depth;
      const centerZ = front + shape.depth / 2;
      const key = 'box|stone';
      if (!geoItems.has(key)) geoItems.set(key, []);
      const strips = [
        // [中心x, 中心z, 幅, 奥行き] 内側の縁は壁の内側へ出さない
        [0, front - 0.1, shape.width + 0.5, 0.3],
        [0, back + 0.1, shape.width + 0.5, 0.3],
        [-half - 0.1, centerZ, 0.3, shape.depth - 0.1],
        [half + 0.1, centerZ, 0.3, shape.depth - 0.1],
      ];
      for (const [lx, lz, sx, sz] of strips) {
        geoItems.get(key).push({
          pos: plotWorld(plot, lx, lz, 0.09),
          ry: plot.rotY, order: 'YXZ',
          sx, sy: 0.18, sz, color: '#e8dcc8',
        });
      }
      continue;
    }
    const shapes = (def.variants && def.variants[p.variant]) ||
      def.shapes ||
      (def.variants && def.variants[def.defaultVariant]) || [];
    const cos = Math.cos(p.ry || 0), sin = Math.sin(p.ry || 0);
    for (const sh of shapes) {
      const lx = p.at[0] + sh.at[0] * cos + sh.at[2] * sin;
      const lz = p.at[2] - sh.at[0] * sin + sh.at[2] * cos;
      const key = sh.geo + '|' + partSurface(p, sh);
      if (!geoItems.has(key)) geoItems.set(key, []);
      geoItems.get(key).push({
        pos: plotWorld(plot, lx, lz, p.at[1] + sh.at[1]),
        ry: plot.rotY + (p.ry || 0) + (sh.ry || 0),
        rx: sh.rx || 0, rz: sh.rz || 0, order: 'YXZ',
        sx: sh.scale[0] * p.scale[0],
        sy: sh.scale[1] * p.scale[1],
        sz: sh.scale[2] * p.scale[2],
        color: roleColor(sh, p),
      });
    }
  }
}

// 編集UI用: 現在の部品列から選択肢の現在値を取り出す
function exteriorUiOptions(ext) {
  const parts = ext.parts || buildPresetParts(ext.preset, ext.roofStyle,
    ext.options, 1, ext.shape);
  const variantOf = (id, fallback) => {
    const found = parts.find((x) => x.part === id);
    return found ? (found.variant || fallback) : 'none';
  };
  const o = ext.options || {};
  const savedBalcony = parts.find((x) => x.part === 'balcony');
  const derivedBalconyPosition = savedBalcony
    ? (Math.abs(savedBalcony.at[0]) > 5 ? 'side'
      : savedBalcony.at[2] > 3 ? 'back' : 'front')
    : 'front';
  const derivedBalconySize = savedBalcony
    ? (savedBalcony.scale[0] > 1.2 ? 'wide'
      : savedBalcony.scale[0] < 0.85 ? 'small' : 'standard')
    : 'standard';
  return {
    preset: ext.preset,
    awning: o.awning || variantOf('awning', 'standard'),
    window: o.window || variantOf('window', 'standard'),
    fence: o.fence || variantOf('fence', 'wood'),
    door: o.door || variantOf('door',
      ext.preset === 'house' ? 'single' : 'double'),
    balcony: o.balcony || (savedBalcony
      ? (savedBalcony.variant || 'wood')
      : ext.preset === 'gallery' ? 'iron'
        : (ext.preset === 'cafe' || ext.preset === 'house') ? 'wood' : 'none'),
    balconyPosition: o.balconyPosition || derivedBalconyPosition,
    balconySize: o.balconySize || derivedBalconySize,
    balconyPlanter: o.balconyPlanter ||
      (parts.some((x) => x.part === 'planter' && x.at[1] > 2)
        ? 'standard' : 'none'),
    roofTerrace: o.roofTerrace ||
      (parts.some((x) => x.part === 'roofterrace') ? 'standard' : 'standard'),
    chimney: o.chimney ||
      (parts.some((x) => x.part === 'chimney') ? 'standard' : 'none'),
    lamp: o.lamp || (parts.some((x) => x.part === 'lamp') ? 'gas' : 'none'),
    planter: o.planter ||
      (parts.some((x) => x.part === 'planter') ? 'standard' : 'none'),
  };
}
function* buildTownInterior(plot, onGroup) {
  const data = state.rooms[plot.id];
  const floors = buildingFloors(data);
  const shape = houseShapeOf(data);
  const half = shape.width / 2, back = HOUSE_FRONT_Z + shape.depth;
  const centerZ = HOUSE_FRONT_Z + shape.depth / 2;
  const stair = stairGeom(shape);
  const g = new THREE.Group();
  g.position.set(plot.x, 0, plot.z);
  g.rotation.y = plot.rotY;
  // 完成まで待たず、できた部分から画面へ出す。展示額縁も
  // 家具や階段の完成を待たずに表示・画像取得へ進める。
  // ただし「登録済み＝完成」にはしない。途中で失敗したら
  // queueTownInterior が作りかけを捨てて作り直す。
  g.userData.interiorComplete = false;
  if (onGroup) onGroup(g);
  const target = loadContextTarget();
  const preferredFloor = target && target.kind === 'room' &&
    String(target.id) === String(plot.id)
    ? clamp(target.floor || 1, 1, floors) : 1;
  const floorOrder = [preferredFloor,
    ...Array.from({ length: floors }, (_, i) => i + 1)
      .filter((f) => f !== preferredFloor)];
  for (const f of floorOrder) {
    const fd = floorDataOf(data, f);
    const baseY = floorBaseY(shape, f);
    const floorH = floorHeightOf(shape, f);
    // 入った階の展示額縁とプレビュー取得を、床・壁・家具より先に
    // 始める。未設定スロットには額縁もプレースホルダーも出さない。
    exhibitSpots(shape).forEach((spot, i) => {
      const ex = fd.exhibits[i];
      if (!exhibitHasContent(ex)) return;
      const world = plotWorld(plot, spot.x, spot.z, baseY + 1.72);
      const frame = makeExhibitFrame(ex, 1.7, 1.28,
        { kind: 'room', id: plot.id, index: i, floor: f,
          x: world.x, z: world.z,
          distance: Math.hypot(player.pos.x - world.x,
            player.pos.z - world.z) });
      frame.position.set(spot.x, baseY + 1.72, spot.z);
      frame.rotation.y = spot.ry;
      g.add(frame);
    });
    yield;
    // 床 (2階以上は階段開口を空ける。床材は階ごと)
    const interior = normalizeInterior(fd.interior, plot.num);
    if (f > 1) {
      const slab = (w, d, x, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d),
          surfMat(interior.floorMaterial, '#ffffff', w, d));
        m.position.set(x, baseY - 0.07, z);
        m.castShadow = true; m.receiveShadow = true;
        g.add(m);
      };
      slab(stair.xMin + half, shape.depth, (-half + stair.xMin) / 2, centerZ);
      slab(stair.width + 0.12, stair.zTop - HOUSE_FRONT_Z, stair.centerX,
        (HOUSE_FRONT_Z + stair.zTop) / 2);
      slab(stair.width + 0.12, back - stair.zBottom, stair.centerX,
        (stair.zBottom + back) / 2);
      // 降り口が一目で分かるよう、開口の縁を明るい木で囲む。
      g.add(boxSurf(stair.width + 0.18, 0.09, 0.12, 'wood', '#c99a62',
        stair.centerX, baseY + 0.035, stair.zTop - 0.03));
      g.add(boxSurf(0.12, 0.09, stair.zBottom - stair.zTop, 'wood', '#c99a62',
        stair.xMin - 0.03, baseY + 0.035,
        (stair.zBottom + stair.zTop) / 2));
      // 階段開口の手すり。上端の降り口側は空け、横からでも
      // 降り口へ回り込める。段そのものは手すりの向こうに見える。
      const railFrom = stair.zTop + 1.15;
      g.add(boxSurf(0.07, 0.07, stair.zBottom - railFrom, 'wood', '#8a6544',
        stair.xMin, baseY + 0.95, (stair.zBottom + railFrom) / 2));
      for (let rz = railFrom; rz <= stair.zBottom - 0.05; rz += 0.85) {
        g.add(boxSurf(0.06, 0.95, 0.06, 'wood', '#8a6544',
          stair.xMin, baseY + 0.48, rz));
      }
      const downPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.42),
        new THREE.MeshBasicMaterial({
          map: signTexture('↓ ' + (f - 1) + 'F', '', '#fff3df'),
          side: THREE.DoubleSide,
        }));
      downPlate.position.set(stair.xMin - 0.55, baseY + 1.55, stair.zTop - 0.35);
      downPlate.rotation.y = -Math.PI / 2;
      g.add(downPlate);
    }
    // 室内: 床・壁 (壁紙色×質感)・天井と梁・巾木・窓枠・ドア枠。
    // 2階以上は床スラブが床なので平面は張らない。
    // 家具より展示プレビューを先に出す。家具は額縁の後で生成する。
    yield* addInteriorRoom(g, fd, baseY, floorH, data.occupied, {
      floor: f === 1, floorY: 0.01, frontFull: f > 1,
      ceilingOpening: f < floors ||
        (f === floors && outdoorAreasOf(data, plot)
          .some((area) => area.kind === 'terrace')),
      shape, data, furniture: false,
    });
    yield;
    // 階数プレート
    if (floors > 1) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.4),
        new THREE.MeshBasicMaterial({
          map: signTexture(f + 'F', '', '#fff3df'), side: THREE.DoubleSide,
        }));
      plate.position.set(-half + 0.6, baseY + floorH - 0.7, HOUSE_FRONT_Z + 0.2);
      g.add(plate);
    }
    yield* addFurniture(g, fd, baseY, shape, data);
    yield;
    // ベランダへのガラス戸 (室内側)。壁の向こうのベランダへ出られる。
    for (const area of outdoorAreasOf(data, plot)) {
      if (area.kind !== 'balcony' || area.floor !== f) continue;
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.98, 2.04, 0.06),
        mat('#cfeaf5', { transparent: true, opacity: 0.55 }));
      if (area.out.z !== 0) {
        door.position.set(0, baseY + 1.04,
          area.out.z < 0 ? HOUSE_FRONT_Z + 0.06 : back - 0.06);
      } else {
        door.rotation.y = Math.PI / 2;
        door.position.set(area.out.x * (half - 0.06), baseY + 1.04, area.cz);
      }
      g.add(door);
    }
    // 上階・屋上テラスへの階段
    const terraceArea = outdoorAreasOf(data, plot)
      .find((area) => area.kind === 'terrace') || null;
    if (f < floors || (f === floors && terraceArea)) {
      const rise = f < floors ? floorH : terraceArea.y - baseY;
      const run = stair.zBottom - stair.zTop;
      const steps = 18;
      for (let i = 0; i < steps; i++) {
        const t = (i + 0.5) / steps;
        const z = stair.zBottom - t * run;
        const topY = baseY + ((i + 1) / steps) * rise;
        g.add(boxSurf(stair.width, 0.14, 0.48, 'oak', '#e8c9a0',
          stair.centerX, topY - 0.07, z));
        // 段鼻を濃くして、上からでも下りの段が読めるようにする。
        g.add(boxSurf(stair.width, 0.035, 0.07, 'wood', '#8a6544',
          stair.centerX, topY + 0.008, z - 0.21));
      }
      // 側桁と斜め手すり。水平な棒を浮かせず、段の傾きに合わせる。
      const slope = Math.atan2(rise, run);
      const slopeLen = Math.hypot(rise, run);
      for (const sx of [stair.xMin + 0.04, stair.xMax - 0.04]) {
        const stringer = boxSurf(0.08, 0.34, slopeLen, 'wood', '#9a7350',
          sx, baseY + rise / 2 - 0.12, (stair.zBottom + stair.zTop) / 2);
        stringer.rotation.x = slope;
        g.add(stringer);
      }
      const handrail = boxSurf(0.07, 0.07, slopeLen, 'wood', '#8a6544',
        stair.xMin + 0.04, baseY + rise / 2 + 0.95,
        (stair.zBottom + stair.zTop) / 2);
      handrail.rotation.x = slope;
      g.add(handrail);
      for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        const z = stair.zBottom - t * run;
        g.add(boxSurf(0.06, 0.95, 0.06, 'wood', '#8a6544',
          stair.xMin + 0.04, baseY + t * rise + 0.48, z));
      }
      const upPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.42),
        new THREE.MeshBasicMaterial({
          map: signTexture(f < floors ? '↑ ' + (f + 1) + 'F' : '↑ 屋上',
            '', '#fff3df'),
          side: THREE.DoubleSide,
        }));
      upPlate.position.set(stair.xMin - 0.55, baseY + 1.55, stair.zBottom - 0.35);
      upPlate.rotation.y = -Math.PI / 2;
      g.add(upPlate);
      if (f === floors && terraceArea) {
        // 屋上への出入り口枠
        g.add(boxSurf(1.05, 0.1, 0.12, 'wood', '#8a6544',
          stair.centerX, terraceArea.y + 0.03, stair.zTop - 0.25));
        g.add(boxSurf(0.1, 0.1, 1.1, 'wood', '#8a6544',
          stair.xMin - 0.03, terraceArea.y + 0.03, stair.zTop + 0.25));
      }
    }
  }
  g.userData.interiorComplete = true;
  return g;
}
const townInteriorQueued = new Set();
function queueTownInterior(plot, distance) {
  if (townInteriorQueued.has(plot.id)) return;
  const existingInterior = townInteriors.get(plot.id);
  if (existingInterior && existingInterior.userData.interiorComplete) return;
  const target = loadContextTarget();
  const inside = townPlotInside(player.pos);
  const wanted = (target && target.kind === 'room' &&
      String(target.id) === String(plot.id)) ||
    (inside && inside.plot.id === plot.id);
  // 入っていない室内は、近くを通るだけでは読み込まない。
  if (!wanted) return;
  townInteriorQueued.add(plot.id);
  queueAsset({
    id: 'town:interior:' + plot.id, manifestId: 'town:interior',
    distance, loadRadius: Infinity,
    position: { x: plot.x, z: plot.z },
    priority: distance < 10 ? PRIORITY.operation : PRIORITY.near,
    label: plot.address + 'の室内', cache: false,
    meta: { kind: 'interior', spaceKind: 'room', spaceId: plot.id },
    load: function* () {
      try {
        if (!townGroup) return true;
        const distNow = Math.hypot(player.pos.x - plot.x, player.pos.z - plot.z);
        const inside = townPlotInside(player.pos);
        const target = loadContextTarget();
        const isTarget = target && target.kind === 'room' &&
          String(target.id) === String(plot.id);
        if (!isTarget &&
            !(inside && inside.plot.id === plot.id)) return true;
        const partial = townInteriors.get(plot.id);
        if (partial && partial.userData.interiorComplete) return true;
        if (partial) {
          // 前回途中で失敗した作りかけ。額縁のクリック判定ごと
          // 捨ててから作り直し、欠けたまま固定しない。
          townGroup.remove(partial);
          disposeGroup(partial);
          townInteriors.delete(plot.id);
          clickables = clickables.filter((c) =>
            !(c.userData.exhibitRef && c.userData.exhibitRef.kind === 'room' &&
              c.userData.exhibitRef.id === plot.id &&
              c.userData.townWindow !== true));
        }
        yield* buildTownInterior(plot, (g) => {
          townInteriors.set(plot.id, g);
          townGroup.add(g);
        });
        return true;
      } finally {
        townInteriorQueued.delete(plot.id);
      }
    },
  });
}
// 移動に合わせた順次ロードの付け替え。
// 近くなったセル・室内を優先し、遠くなった未開始は取り消し、
// 詳細は簡略表示へ戻してキャッシュを空ける。
function queueNearTownDetails() {
  if (loginLoadPaused()) return;
  for (const item of pendingTownDetails) {
    if (item.done || item.queued) continue;
    const near = item.nearCheck ? item.nearCheck(player.pos)
      : { dist: Math.hypot(player.pos.x - item.x, player.pos.z - item.z),
          x: item.x, z: item.z };
    if (near.dist > item.radius) {
      if (item.queued) assetQueue.cancel(item.id);
      continue;
    }
    item.queued = true;
    queueAsset({
      id: item.id, manifestId: item.manifestId, distance: near.dist,
      loadRadius: item.radius + 6, position: { x: near.x, z: near.z },
      priority: item.priority, label: item.label, cache: false,
      meta: item.meta || { kind: 'town-detail' },
      onCancel: () => { item.queued = false; },
      load: function* () {
        try {
          yield* item.load();
          item.done = true;
          return true;
        } finally {
          item.queued = false;
        }
      },
    });
  }
  pendingTownDetails = pendingTownDetails.filter((item) => !item.done);
}
let townInteriorCheckPos = null;
function updateTownInteriors(force) {
  if (loginLoadPaused() || !townGroup) return;
  const now = performance.now();
  if (!force && now - townInteriorCheckAt < 600) return;
  // 歩行・視点操作中は、少し動くまで全体走査とキュー並べ替えを
  // 繰り返さない (600ms周期の引っかかりを避ける)。近づいた先の
  // 読み込みは移動量で追いつく。
  const operating = player.moving || joy.active || viewJoy.active ||
    !!drag || Object.values(keys).some(Boolean);
  if (!force && operating && townInteriorCheckPos &&
      now - townInteriorCheckAt < 2500 &&
      Math.hypot(player.pos.x - townInteriorCheckPos.x,
        player.pos.z - townInteriorCheckPos.z) < 5) return;
  townInteriorCheckAt = now;
  townInteriorCheckPos = { x: player.pos.x, z: player.pos.z };
  for (const district of TOWN_DISTRICTS) {
    const dg = townDistrictGroups.get(district.id);
    if (!dg) continue;
    const ox = (district.origin && district.origin.x) || 0;
    const oz = (district.origin && district.origin.z) || 0;
    dg.visible = Math.hypot(player.pos.x - ox, player.pos.z - oz) < 240;
  }
  // 移動先・入室状態に合わせて全体を並べ替える。家の中なら家の中の
  // もの全部を先頭へ、屋外なら近いものから。固定順で背景を先にしない。
  syncLoadContextFromLocation(force ? 'town-force' : 'movement');
  const insideNow = townPlotInside(player.pos);
  if (insideNow) {
    // 家の中では外の街並み・街灯・飾り・歩行キャラを新たに読まない。
    // 家の中の展示・室内・家具・BGMが終わればロードは止まる。
    assetQueue.cancelWhere((task) => {
      const kind = task.meta && task.meta.kind;
      return ['town-cell', 'street-furniture', 'seasonal', 'town-detail',
        'avatar-npc', 'avatar-walker'].includes(kind);
    });
    for (const cell of townCells) {
      cell.queued = false;
      cell.furnitureQueued = false;
      cell.seasonalQueued = false;
    }
  } else {
    queueNearTownDetails();
  }
  for (const cell of townCells) {
    const dist = townCellDistance(cell, player.pos);
    if (!insideNow && dist <= QUALITY.detailRadius) queueTownCell(cell, dist);
    if (!insideNow && dist <= QUALITY.furnitureRadius) {
      queueTownFurniture(cell, dist);
    }
    if (!insideNow && seasonalStage === 'christmas' &&
        dist <= QUALITY.detailRadius) {
      queueChristmasCellDecor(cell, dist);
    }
    if (!insideNow && seasonalStage === 'newyear' &&
        dist <= QUALITY.detailRadius) {
      queueNewYearCellDecor(cell, dist);
    }
    if (dist > QUALITY.furnitureRadius + 16 && cell.furnitureBuilt) {
      evictTownFurniture(cell);
    }
    if (dist > QUALITY.detailRadius + 18 && cell.built) {
      evictTownCell(cell);
    } else if (dist > QUALITY.detailRadius + 8) {
      assetQueue.cancel('town:cell:' + cell.key);
      cell.queued = false;
    }
    if (dist > QUALITY.furnitureRadius + 8) {
      assetQueue.cancel('town:furniture:' + cell.key);
      cell.furnitureQueued = false;
    }
    if (dist > QUALITY.detailRadius + 8 && cell.seasonalQueued) {
      assetQueue.cancel('town:seasonal:' + cell.key);
      cell.seasonalQueued = false;
    }
  }
  const inside = townPlotInside(player.pos);
  for (const plot of TOWN_PLOTS) {
    const dist = Math.hypot(player.pos.x - plot.x, player.pos.z - plot.z);
    const target = loadContextTarget();
    const want = (inside && inside.plot.id === plot.id) ||
      (target && target.kind === 'room' &&
        String(target.id) === String(plot.id));
    const has = townInteriors.has(plot.id);
    const complete = has &&
      townInteriors.get(plot.id).userData.interiorComplete;
    if (want && !complete) {
      queueTownInterior(plot, dist);
    } else if (!want && has && dist > 12) {
      const g = townInteriors.get(plot.id);
      townGroup.remove(g);
      disposeGroup(g);
      townInteriors.delete(plot.id);
      clickables = clickables.filter((c) =>
        !(c.userData.exhibitRef && c.userData.exhibitRef.kind === 'room' &&
          c.userData.exhibitRef.id === plot.id && c.userData.townWindow !== true));
    } else if (!want && townInteriorQueued.has(plot.id)) {
      assetQueue.cancel('town:interior:' + plot.id);
      townInteriorQueued.delete(plot.id);
    }
  }
  // 遠くなった展示・歩行キャラの未開始分は残さない。必要なものが
  // 終わったらキューが空になり、読み込み中表示も止まる。
  assetQueue.cancelWhere((task) => {
    const kind = task.meta && task.meta.kind;
    if (!['exhibit-image', 'avatar-npc', 'avatar-walker'].includes(kind)) {
      return false;
    }
    if (task.priority < 0) return false;
    if (!task.position) return false;
    const d = Math.hypot(player.pos.x - task.position.x,
      player.pos.z - task.position.z);
    return d > QUALITY.detailRadius + 12;
  });
  assetQueue.trimCaches();
}



// 玄関ドア: 通常は閉まっていて、人が近づくと滑らかに開く。
// 片開きは1枚+固定ガラス、両開きは2枚。蝶番を軸に内側へ開く。
function buildTownDoor(plot, data) {
  const ext = normalizeExterior(data.exterior, plot.num);
  const type = exteriorUiOptions(ext).door === 'single' ? 'single' : 'double';
  const g = new THREE.Group();
  g.position.set(plot.x, 0, plot.z);
  g.rotation.y = plot.rotY;
  const doorColor = data.occupied ? '#8a5a3a' : '#7a8aa0';
  const frameMat = surfMat('wood', '#6e4a2e', 1.8, 2.5);
  // 枠
  for (const fx of [-0.86, 0.86]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.5, 0.18), frameMat);
    post.position.set(fx, 1.25, HOUSE_FRONT_Z - 0.02); post.castShadow = true; g.add(post);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.16, 0.18), frameMat);
  lintel.position.set(0, 2.52, HOUSE_FRONT_Z - 0.02); g.add(lintel);
  const leaves = [];
  const makeLeaf = (hingeX, dir, width) => {
    const pivot = new THREE.Group();
    pivot.position.set(hingeX, 0, HOUSE_FRONT_Z - 0.02);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(width, 2.36, 0.07),
      surfMat('wood', doorColor, width, 2.36));
    leaf.position.set(dir * width / 2, 1.18, 0);
    leaf.castShadow = true;
    pivot.add(leaf);
    // 框とガラス小窓、取っ手
    const panel = new THREE.Mesh(new THREE.BoxGeometry(width * 0.62, 0.85, 0.03),
      surfMat('wood', '#' + new THREE.Color(doorColor).multiplyScalar(0.82).getHexString(), width, 0.85));
    panel.position.set(dir * width / 2, 0.72, -0.05);
    pivot.add(panel);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(width * 0.55, 0.62, 0.03),
      sharedMat('#cfeaf5', { roughness: 0.25 }));
    glass.position.set(dir * width / 2, 1.82, -0.045);
    pivot.add(glass);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10),
      sharedMat('#c9a24d', { metalness: 0.6, roughness: 0.35 }));
    knob.position.set(dir * (width - 0.14), 1.05, -0.09);
    pivot.add(knob);
    g.add(pivot);
    leaves.push({ pivot, dir });
  };
  if (type === 'double') {
    makeLeaf(-0.79, 1, 0.78);
    makeLeaf(0.79, -1, 0.78);
  } else {
    makeLeaf(0.79, -1, 0.92);
    // 固定ガラスの袖壁
    const side = new THREE.Mesh(new THREE.BoxGeometry(0.62, 2.36, 0.06),
      surfMat('wood', doorColor, 0.62, 2.36));
    side.position.set(-0.48, 1.18, HOUSE_FRONT_Z - 0.02); g.add(side);
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.42, 1.5, 0.03),
      sharedMat('#cfeaf5', { roughness: 0.25 }));
    sideGlass.position.set(-0.48, 1.45, HOUSE_FRONT_Z - 0.06); g.add(sideGlass);
  }
  const door = { plot, group: g, leaves, openness: 0, type };
  townDoors.push(door);
  return g;
}
// ドア開閉の更新: プレイヤー・他ユーザー・案内役のうち一番近い人で決める。
// 追従中も player.pos が操作側位置になるためそのまま効く。
function updateTownDoors(dt) {
  if (!townDoors.length) return;
  const people = [player.pos];
  for (const npc of npcs) people.push(npc.pos);
  for (const u of remoteUsers.values()) {
    if (u.floor === TOWN_FLOOR) people.push(u.pos);
  }
  for (const door of townDoors) {
    const dx = player.pos.x - door.plot.x, dz = player.pos.z - door.plot.z;
    if (dx * dx + dz * dz > 60 * 60 && door.openness <= 0) continue;
    const doorPos = plotWorld(door.plot, 0, HOUSE_FRONT_Z, 0);
    let nearest = Infinity;
    for (const pos of people) {
      const d = Math.hypot(pos.x - doorPos.x, pos.z - doorPos.z);
      if (d < nearest) nearest = d;
    }
    const target = doorTargetOpenness(nearest);
    door.openness = doorStepOpenness(door.openness, target, dt);
    const angle = doorAngleOf(door.openness);
    for (const leaf of door.leaves) {
      // 内側 (家の中) へ開く。dir=1 の扉は反時計回り、dir=-1 は時計回り
      leaf.pivot.rotation.y = leaf.dir > 0 ? -angle : angle;
    }
  }
}

// 街の順次ロード: 通りごとのセルに分け、近いセルから詳細を作る。
// 遠いセルは色だけの簡略表示 (家・屋根・看板板・木・街灯) を先に出し、
// 近づいたら詳細に差し替える。遠くなったら詳細を片付けて簡略へ戻す。
let townCells = [];
let townCellByKey = new Map();
const townCellKeyOf = (plot) => plot.districtId + ':' + plot.streetId;
function townCellDistance(cell, pos) {
  let best = Infinity;
  for (const plot of cell.plots) {
    const d = Math.hypot(pos.x - plot.x, pos.z - plot.z);
    if (d < best) best = d;
  }
  return best;
}
function removeClickablesIn(group) {
  const inside = new Set();
  group.traverse((o) => inside.add(o));
  clickables = clickables.filter((c) => !inside.has(c));
}
function queueTownCell(cell, distance) {
  // 撮影ステージでは街の区画詳細 (他家・公園) を読み込まない。
  if (PHOTO_STAGE) return;
  if (cell.built || cell.queued) return;
  cell.queued = true;
  queueAsset({
    id: 'town:cell:' + cell.key, manifestId: 'town:cell',
    distance, loadRadius: QUALITY.detailRadius + 4,
    position: cell.center, label: cell.streetName + 'の家', cache: false,
    meta: { kind: 'town-cell', cellKey: cell.key },
    onCancel: () => { cell.queued = false; },
    load: function* () {
      try { yield* buildTownCell(cell); }
      finally { cell.queued = false; }
      return true;
    },
  });
}
function queueTownFurniture(cell, distance) {
  // 撮影ステージでは街の備品 (街灯・木・ベンチ) を読み込まない。
  if (PHOTO_STAGE) return;
  if (cell.furnitureBuilt || cell.furnitureQueued) return;
  cell.furnitureQueued = true;
  queueAsset({
    id: 'town:furniture:' + cell.key, manifestId: 'town:street-furniture',
    distance, loadRadius: QUALITY.furnitureRadius + 4,
    position: cell.center, label: cell.streetName + 'の街灯と木', cache: false,
    meta: { kind: 'street-furniture', cellKey: cell.key },
    onCancel: () => { cell.furnitureQueued = false; },
    load: function* () {
      try { yield* buildTownFurniture(cell); }
      finally { cell.furnitureQueued = false; }
      return true;
    },
  });
}
function evictTownFurniture(cell) {
  if (!cell.furnitureBuilt) return;
  cell.group.remove(cell.furnitureDetailed);
  disposeGroup(cell.furnitureDetailed);
  cell.furnitureDetailed = new THREE.Group();
  cell.group.add(cell.furnitureDetailed);
  cell.furnitureBuilt = false;
  cell.furniturePlaceholder.visible = true;
}
function evictTownCell(cell) {
  if (cell.built) {
    removeClickablesIn(cell.detailed);
    townDoors = townDoors.filter((d) => d.cellKey !== cell.key);
    cell.group.remove(cell.detailed);
    disposeGroup(cell.detailed);
    cell.detailed = new THREE.Group();
    cell.group.add(cell.detailed);
    cell.built = false;
  }
  evictTownFurniture(cell);
  cell.placeholder.visible = true;
  for (const sign of cell.placeholderSigns) {
    if (!clickables.includes(sign)) clickables.push(sign);
  }
}

function buildTown(focus) {
  const focusPos = focus || player.pos;
  const g = new THREE.Group();
  townInteriors = new Map();
  townDistrictGroups = new Map();
  townDoors = [];
  townBenchSeats = [];
  pendingTownDetails = [];
  seasonalGroup = null;
  seasonalStats = null;
  seasonalCollisionCircles = [];
  const white = sharedMat('#ffffff');
  const districtGroupOf = (districtId) => {
    if (!townDistrictGroups.has(districtId)) {
      const dg = new THREE.Group();
      townDistrictGroups.set(districtId, dg);
      g.add(dg);
    }
    return townDistrictGroups.get(districtId);
  };
  streetLampPositions = [];
  const crosswalks = [];
  townCells = [];
  townCellByKey = new Map();

  // 地面 (芝) と通り・広場。大きさは街レイアウトの範囲から決める
  const townW = TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX + 12;
  const townD = TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ + 12;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(townW, townD),
    surfMat('grass', '#ffffff', townW, townD));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((TOWN_BOUNDS.minX + TOWN_BOUNDS.maxX) / 2, -0.02,
    (TOWN_BOUNDS.minZ + TOWN_BOUNDS.maxZ) / 2);
  g.add(ground);
  // 拡張予定地: 区画線と看板だけ置き、将来地区を足す方向を示す
  for (const area of TOWN_EXPANSION_AREAS) {
    const lot = new THREE.Mesh(new THREE.PlaneGeometry(area.w, area.d),
      mat('#c8d4ae'));
    lot.rotation.x = -Math.PI / 2;
    lot.position.set(area.x, 0.004, area.z);
    g.add(lot);
    for (let x = -area.w / 2 + 10.2; x < area.w / 2; x += 20.4) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.18, area.d - 0.6),
        mat('#ffffff'));
      line.rotation.x = -Math.PI / 2;
      line.position.set(area.x + x, 0.01, area.z);
      g.add(line);
    }
    const board = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 1.9),
      new THREE.MeshBasicMaterial({ color: '#f2f7e8', side: THREE.DoubleSide }));
    pendingTownDetails.push({
      id: 'town:expansion-sign:' + area.id, manifestId: 'town:sign',
      x: area.x, z: area.z, radius: QUALITY.signRadius,
      label: '拡張予定地の看板', meta: { kind: 'town-detail' },
      load: function* () {
        if (board.parent) {
          board.material.map = townSignTexture(
            area.name, 'この先に新しい地区ができます', '#f2f7e8');
          board.material.needsUpdate = true;
          lot.material = surfMat('gravel', '#d8e4c4', area.w, area.d);
        }
        yield;
      },
    });
    board.position.set(area.x, 1.7, area.z + (area.z < 0 ? area.d / 2 - 0.4 : -area.d / 2 + 0.4));
    g.add(board);
    g.add(box(0.14, 1.4, 0.14, '#8a6a4a', area.x - 2.6, 0.7, board.position.z));
    g.add(box(0.14, 1.4, 0.14, '#8a6a4a', area.x + 2.6, 0.7, board.position.z));
  }
  // 通りごとに路面の素材と色味を変え、質感で場所が分かるようにする
  const STREET_SURFACES = {
    chuo: ['asphalt', '#ffffff'],
    sakura: ['plaza', '#f2d8dc'],
    momiji: ['asphalt', '#e8d8c8'],
    aozora: ['sidewalk', '#d8e6f0'],
    hoshizora: ['asphalt', '#c8d2e8'],
  };
  const roadLines = [];
  const roadUpgrades = [];
  for (const street of TOWN_STREETS) {
    const isCentral = street.z === 0;
    const roadW = street.roadWidth || (isCentral ? 9.4 : 6.4);
    const walkW = street.sidewalkWidth || 1.4;
    const roadLen = TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX;
    const [roadSurface, roadTint] = STREET_SURFACES[street.id] || ['asphalt', '#ffffff'];
    const streetDist = Math.abs(focusPos.z - street.z);
    const detailedRoad = isCentral || streetDist <= QUALITY.nearDetailRadius;
    const simpleRoadColor = roadSurface === 'plaza' ? '#c9b4a4'
      : roadSurface === 'sidewalk' ? '#aebfcc' : '#6d7278';
    // 中央通りは広場の矩形で路面・歩道・縁石を止め、広場を
    // 道が横切る形にしない。他の通りは全長を1枚で敷く。
    const segments = isCentral
      ? [[TOWN_BOUNDS.minX, -TOWN_PLAZA.halfX],
         [TOWN_PLAZA.halfX, TOWN_BOUNDS.maxX]]
      : [[TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX]];
    for (const [segMinX, segMaxX] of segments) {
      const segLen = segMaxX - segMinX;
      const segX = (segMinX + segMaxX) / 2;
      const road = new THREE.Mesh(
        new THREE.PlaneGeometry(segLen, roadW),
        detailedRoad
          ? registerWetMaterial(surfMat(roadSurface, roadTint, segLen, roadW))
          : mat(simpleRoadColor));
      road.rotation.x = -Math.PI / 2;
      road.position.set(segX, 0.005, street.z);
      road.receiveShadow = true;
      g.add(road);
      if (!detailedRoad) {
        roadUpgrades.push({ mesh: road, surface: roadSurface, tint: roadTint,
          w: segLen, d: roadW, wet: true, streetName: street.name,
          distance: streetDist });
      }
      for (const side of [-1, 1]) {
        roadLines.push({
          pos: new THREE.Vector3(segX, 0.018,
            street.z + side * (roadW / 2 - 0.35)),
          sx: segLen, sy: 0.015, sz: 0.16, color: '#e8e4d8',
        });
        const walk = new THREE.Mesh(new THREE.PlaneGeometry(segLen, walkW),
          detailedRoad
            ? registerWetMaterial(surfMat('sidewalk', '#f7ecd4', segLen, walkW))
            : mat('#d8cbb2'));
        walk.rotation.x = -Math.PI / 2;
        walk.position.set(segX, 0.012,
          street.z + side * (roadW / 2 + walkW / 2));
        walk.receiveShadow = true;
        g.add(walk);
        const curb = new THREE.Mesh(
          new THREE.BoxGeometry(segLen, 0.14, 0.28),
          detailedRoad ? surfMat('stone', '#cfc8ba', segLen, 0.3)
            : mat('#b8b0a0'));
        curb.position.set(segX, 0.07,
          street.z + side * (roadW / 2 + 0.14));
        curb.receiveShadow = true;
        g.add(curb);
        if (!detailedRoad) {
          roadUpgrades.push({ mesh: walk, surface: 'sidewalk',
            tint: '#f7ecd4', w: segLen, d: walkW, wet: true,
            streetName: street.name, distance: streetDist });
          roadUpgrades.push({ mesh: curb, surface: 'stone',
            tint: '#cfc8ba', w: segLen, d: 0.3, wet: false,
            streetName: street.name, distance: streetDist });
        }
      }
    }
    for (let x = TOWN_BOUNDS.minX + 4; x <= TOWN_BOUNDS.maxX - 4; x += 4) {
      if (isCentral && Math.abs(x) < TOWN_PLAZA.halfX + 1) continue;
      roadLines.push({
        pos: new THREE.Vector3(x, 0.02, street.z),
        sx: 2.2, sy: 0.015, sz: 0.22,
        color: isCentral ? '#f7d774' : '#f4f1e6',
      });
    }
    // 横断歩道 (東西レーンとの交差部)
    for (const cx of [-TOWN_MARKET_LANE_X, TOWN_MARKET_LANE_X]) {
      for (let i = 0; i < 5; i++) {
        crosswalks.push({
          pos: new THREE.Vector3(cx - 1.6 + i * 0.8, 0.03, street.z),
          sx: 0.45, sy: 0.02, sz: roadW - 0.6, color: '#ffffff',
        });
      }
    }
  }
  for (const lx of [-TOWN_MARKET_LANE_X, TOWN_MARKET_LANE_X]) {
    // 市場レーンは砂利敷き
    const laneLen = TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ;
    const lane = new THREE.Mesh(new THREE.PlaneGeometry(5, laneLen),
      surfMat('gravel', '#e6d3ae', 5, laneLen));
    lane.rotation.x = -Math.PI / 2; lane.position.set(lx, 0.008, 0);
    lane.receiveShadow = true; g.add(lane);
  }
  // 中央公園: 52m × 36.2m。土台は色だけの芝と石の十字路だけを
  // 先に出し、芝生の質感・木・花壇・ベンチは区画ごとに遅延ロードする。
  // 中央は球ではなく、水盤・上段の鉢・放物線の水流・波紋まで見える噴水。
  const plazaFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(TOWN_PLAZA.halfX * 2, TOWN_PLAZA.halfZ * 2),
    mat('#8fbf74'));
  plazaFloor.rotation.x = -Math.PI / 2;
  plazaFloor.position.set(TOWN_PLAZA.x, 0.014, TOWN_PLAZA.z);
  plazaFloor.receiveShadow = true;
  g.add(plazaFloor);
  for (const [pw, pd] of [[TOWN_PLAZA.halfX * 2, 5.2],
      [5.2, TOWN_PLAZA.halfZ * 2]]) {
    const parkPath = new THREE.Mesh(new THREE.PlaneGeometry(pw, pd),
      registerWetMaterial(surfMat('plaza', '#f0e0cc', pw, pd)));
    parkPath.rotation.x = -Math.PI / 2;
    parkPath.position.set(TOWN_PLAZA.x, 0.018, TOWN_PLAZA.z);
    parkPath.receiveShadow = true;
    g.add(parkPath);
  }
  const plazaDisc = new THREE.Mesh(new THREE.CircleGeometry(11.2, 64),
    surfMat('sidewalk', '#f7ecd4', 22.4, 22.4));
  plazaDisc.rotation.x = -Math.PI / 2;
  plazaDisc.position.set(TOWN_PLAZA.x, 0.02, TOWN_PLAZA.z);
  plazaDisc.receiveShadow = true;
  g.add(plazaDisc);
  const plazaRing = new THREE.Mesh(new THREE.RingGeometry(4.1, 6.9, 64),
    registerWetMaterial(surfMat('plaza', '#e8d3b8', 13.8, 13.8)));
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.set(TOWN_PLAZA.x, 0.024, TOWN_PLAZA.z);
  plazaRing.receiveShadow = true;
  g.add(plazaRing);

  townFountain = new THREE.Group();
  townFountain.position.set(TOWN_PLAZA.x, 0, TOWN_PLAZA.z);
  const stoneMat = surfMat('stone', '#f0e2cc', 18, 1);
  const basinWall = new THREE.Mesh(
    new THREE.CylinderGeometry(3.15, 3.35, 0.72, 36, 1, true), stoneMat);
  basinWall.position.y = 0.36;
  basinWall.castShadow = true; basinWall.receiveShadow = true;
  townFountain.add(basinWall);
  const basinRim = new THREE.Mesh(
    new THREE.TorusGeometry(3.15, 0.14, 10, 40), stoneMat);
  basinRim.rotation.x = Math.PI / 2;
  basinRim.position.y = 0.74;
  basinRim.castShadow = true;
  townFountain.add(basinRim);
  const basinFloor = new THREE.Mesh(
    new THREE.CircleGeometry(3.15, 36),
    surfMat('stone', '#cdbb9e', 6.3, 6.3));
  basinFloor.rotation.x = -Math.PI / 2;
  basinFloor.position.y = 0.08;
  townFountain.add(basinFloor);
  townWater = new THREE.Mesh(new THREE.CircleGeometry(2.98, 40),
    new THREE.MeshStandardMaterial({
      color: '#69b7dd', roughness: 0.18, metalness: 0,
      transparent: true, opacity: 0.88,
    }));
  townWater.rotation.x = -Math.PI / 2;
  townWater.position.y = 0.64;
  townFountain.add(townWater);

  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.58, 1.35, 18), stoneMat);
  pedestal.position.y = 1.18;
  pedestal.castShadow = true;
  townFountain.add(pedestal);
  const upperBowl = new THREE.Mesh(
    new THREE.CylinderGeometry(1.18, 0.42, 0.42, 28), stoneMat);
  upperBowl.position.y = 1.98;
  upperBowl.castShadow = true;
  townFountain.add(upperBowl);
  const upperRim = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.075, 8, 32), stoneMat);
  upperRim.rotation.x = Math.PI / 2;
  upperRim.position.y = 2.19;
  townFountain.add(upperRim);
  const upperWater = new THREE.Mesh(new THREE.CircleGeometry(1.05, 28),
    townWater.material);
  upperWater.rotation.x = -Math.PI / 2;
  upperWater.position.y = 2.16;
  townFountain.add(upperWater);
  const spout = new THREE.Mesh(
    new THREE.CylinderGeometry(0.10, 0.20, 0.72, 14), stoneMat);
  spout.position.y = 2.48;
  spout.castShadow = true;
  townFountain.add(spout);
  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.10, 0.18, 14),
    sharedMat('#8a6a4a', { metalness: 0.45, roughness: 0.4 }));
  nozzle.position.y = 2.88;
  townFountain.add(nozzle);

  // 水流は共有ジオメトリの細い管を放射状に置く。遠くでも
  // 噴水だと分かるよう、頂部から水盤まで途切れずに見せる。
  const jetMat = new THREE.MeshStandardMaterial({
    color: '#bfe9ff', roughness: 0.12, transparent: true, opacity: 0.72,
    emissive: '#5aa8cf', emissiveIntensity: 0.18, depthWrite: false,
  });
  const jetCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.94, 0),
    new THREE.Vector3(0.48, 3.42, 0),
    new THREE.Vector3(1.18, 3.28, 0),
    new THREE.Vector3(1.92, 2.45, 0),
    new THREE.Vector3(2.48, 0.72, 0),
  ]);
  const jetGeo = sharedGeo('fountain-jet',
    () => new THREE.TubeGeometry(jetCurve, 24, 0.035, 6, false));
  const fallCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.02, 2.16, 0),
    new THREE.Vector3(1.28, 1.72, 0),
    new THREE.Vector3(1.48, 1.12, 0),
    new THREE.Vector3(1.62, 0.68, 0),
  ]);
  const fallGeo = sharedGeo('fountain-fall',
    () => new THREE.TubeGeometry(fallCurve, 16, 0.026, 6, false));
  const jets = new THREE.Group();
  for (let i = 0; i < 10; i++) {
    const jet = new THREE.Mesh(jetGeo, jetMat);
    jet.rotation.y = (i / 10) * Math.PI * 2;
    jets.add(jet);
    const fall = new THREE.Mesh(fallGeo, jetMat);
    fall.rotation.y = ((i + 0.5) / 10) * Math.PI * 2;
    jets.add(fall);
  }
  townFountain.add(jets);
  const ripples = [];
  for (let i = 0; i < 3; i++) {
    const ripple = new THREE.Mesh(
      new THREE.RingGeometry(0.46, 0.52, 40),
      new THREE.MeshBasicMaterial({
        color: '#e8f8ff', transparent: true, opacity: 0.45,
        depthWrite: false, side: THREE.DoubleSide,
      }));
    ripple.rotation.x = -Math.PI / 2;
    ripple.position.y = 0.665;
    townFountain.add(ripple);
    ripples.push(ripple);
  }
  townFountain.userData = { jets, jetMat, ripples, upperWater };
  g.add(townFountain);

  // 建物: 部品カタログの組み合わせを地区ごとに展開する

  addInstanced(g, unitBoxGeo(), white, roadLines);
  addInstanced(g, unitBoxGeo(), white, crosswalks);
  // 遠い通りの路面質感は後から差し替える
  const upgradesByStreet = new Map();
  for (const up of roadUpgrades) {
    const key = up.streetName || 'street';
    if (!upgradesByStreet.has(key)) upgradesByStreet.set(key, []);
    upgradesByStreet.get(key).push(up);
  }
  for (const [streetName, list] of upgradesByStreet) {
    const street = TOWN_STREETS.find((st) => st.name === streetName);
    pendingTownDetails.push({
      id: 'town:road:' + streetName, manifestId: 'surface:procedural',
      x: focusPos.x, z: street ? street.z : focusPos.z,
      nearCheck: (pos) => ({ dist: Math.abs(pos.z - (street ? street.z : pos.z)),
        x: pos.x, z: street ? street.z : pos.z }),
      radius: QUALITY.nearDetailRadius, label: streetName + 'の路面',
      meta: { kind: 'town-detail' },
      load: function* () {
        for (const up of list) {
          if (up.mesh.parent) {
            const m = surfMat(up.surface, up.tint, up.w, up.d);
            up.mesh.material = up.wet ? registerWetMaterial(m) : m;
          }
          yield;
        }
      },
    });
  }

  // セルは通りを3棟ごとに分ける。通り全体を一度に作らず、
  // 近い区画だけ詳細化し、遠い区画は簡略表示のままにする。
  const plotsByStreet = new Map();
  for (const plot of TOWN_PLOTS) {
    // 撮影ステージでは対象の家の区画だけを作る (他家は作らない)。
    if (PHOTO_STAGE && plot.id !== stageRoomId()) continue;
    const key = townCellKeyOf(plot);
    if (!plotsByStreet.has(key)) plotsByStreet.set(key, []);
    plotsByStreet.get(key).push(plot);
  }
  for (const [streetKey, streetPlots] of plotsByStreet) {
    const sorted = [...streetPlots].sort((a, b) => a.x - b.x || a.z - b.z);
    for (let start = 0, chunk = 0; start < sorted.length; start += 3, chunk++) {
      const plots = sorted.slice(start, start + 3);
      const first = plots[0];
      const key = streetKey + ':' + chunk;
      const group = new THREE.Group();
      districtGroupOf(first.districtId).add(group);
      const cell = {
        key, districtId: first.districtId, streetId: first.streetId,
        streetName: first.street, streetZ: first.streetZ,
        isCentral: first.streetZ === 0 &&
          plots.some((plot) => plot.roomId === '01'),
        center: {
          x: plots.reduce((sum, plot) => sum + plot.x, 0) / plots.length,
          z: plots.reduce((sum, plot) => sum + plot.z, 0) / plots.length,
        },
        plots, trees: [], lamps: [], benches: [], stalls: [],
        seasonalBuilt: false, seasonalQueued: false,
        group,
        placeholder: new THREE.Group(),
        detailed: new THREE.Group(),
        furniturePlaceholder: new THREE.Group(),
        furnitureDetailed: new THREE.Group(),
        placeholderSigns: [],
        built: false, queued: false,
        furnitureBuilt: false, furnitureQueued: false,
      };
      group.add(cell.placeholder);
      group.add(cell.detailed);
      group.add(cell.furniturePlaceholder);
      group.add(cell.furnitureDetailed);
      townCells.push(cell);
      townCellByKey.set(key, cell);
    }
  }
  // 中央公園は四つの区画に分け、近い区画だけ詳細化する。
  // 公園を広げても、遠い区画の木・花・ベンチは最初から作らない。
  // 撮影ステージでは中央公園の区画を作らない。
  for (const qx of PHOTO_STAGE ? [] : [-1, 1]) {
    for (const qz of [-1, 1]) {
      const key = 'park:' + (qx < 0 ? 'w' : 'e') + (qz < 0 ? 'n' : 's');
      const group = new THREE.Group();
      districtGroupOf(TOWN_DISTRICTS[0].id).add(group);
      const cell = {
        key, districtId: TOWN_DISTRICTS[0].id, streetId: 'chuo',
        streetName: '中央公園', streetZ: 0, isCentral: false,
        parkQuadrant: { x: qx, z: qz },
        center: { x: qx * TOWN_PLAZA.halfX / 2,
          z: qz * TOWN_PLAZA.halfZ / 2 },
        plots: [], trees: [], lamps: [], benches: [], stalls: [],
        seasonalBuilt: false, seasonalQueued: false,
        group,
        placeholder: new THREE.Group(),
        detailed: new THREE.Group(),
        furniturePlaceholder: new THREE.Group(),
        furnitureDetailed: new THREE.Group(),
        placeholderSigns: [],
        built: false, queued: false,
        furnitureBuilt: false, furnitureQueued: false,
      };
      group.add(cell.placeholder);
      group.add(cell.detailed);
      group.add(cell.furniturePlaceholder);
      group.add(cell.furnitureDetailed);
      townCells.push(cell);
      townCellByKey.set(key, cell);
    }
  }
  // 簡略表示: 色だけの家・屋根・芝生・看板板 (質感生成なし)
  for (const cell of townCells) {
    const walls = [], roofs = [], flatRoofs = [], lawns = [];
    for (const plot of cell.plots) {
      const data = state.rooms[plot.id];
      const ext = normalizeExterior(data.exterior, plot.num);
      const shape = houseShapeOf(data);
      const floors = buildingFloors(data);
      const wallH = shape.floorHeights.slice(0, floors)
        .reduce((a, b) => a + b, 0);
      walls.push({
        pos: plotWorld(plot, 0, HOUSE_FRONT_Z + shape.depth / 2, wallH / 2),
        ry: plot.rotY, sx: shape.width, sy: wallH, sz: shape.depth,
        color: ext.wallColor,
      });
      if (ext.roofStyle === 'flat') {
        // 陸屋根の簡略表示も平らにする。切妻で代用すると、詳細表示が
        // 出るまでの間、屋上テラスとカメラの間を屋根が塞いでしまう。
        // 高さは詳細表示の防水スラブ (上面 wallH+0.36*sy) に合わせる。
        // 固定値 0.36 のままだと屋根高さが低い家 (sy=0.55) では
        // スラブ上面がテラスデッキ (wallH+0.338) より上に出て、
        // 簡略表示の間デッキと足元を覆ってしまう。
        const flatSy = Math.max(0.55, shape.roofHeight / 1.7);
        flatRoofs.push({
          pos: plotWorld(plot, 0, HOUSE_FRONT_Z + shape.depth / 2,
            wallH + 0.18 * flatSy),
          ry: plot.rotY, sx: shape.width + 0.3, sy: 0.36 * flatSy,
          sz: shape.depth + 0.2, color: ext.roofColor,
        });
      } else {
        roofs.push({
          pos: plotWorld(plot, 0, HOUSE_FRONT_Z + shape.depth / 2,
            wallH + shape.roofHeight / 2),
          ry: plot.rotY, sx: shape.width + 0.5, sy: shape.roofHeight,
          sz: shape.depth + 0.5, color: ext.roofColor,
        });
      }
      const lotCenterZ = (plot.lotBack - plot.lotFront) / 2;
      // 簡略表示の芝生は敷地全体を覆う箱なので、上面を室内床
      // (y=0.01) より下へ置く。上へ出すと、詳細表示が出る前に
      // 室内へ入ったとき床材の質感を緑一色で覆ってしまう。
      lawns.push({
        pos: plotWorld(plot, 0, lotCenterZ, -0.015), ry: plot.rotY,
        sx: plot.lotWidth - 0.1, sy: 0.04, sz: plot.lotDepth - 0.1,
        color: data.occupied ? '#8fbf74' : '#a8c496',
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(
        BUILDING_ANCHORS.sign.w, BUILDING_ANCHORS.sign.h),
        new THREE.MeshBasicMaterial({
          color: data.occupied ? '#fff8ec' : '#eef1f6' }));
      sign.position.copy(plotWorld(plot, BUILDING_ANCHORS.sign.x,
        BUILDING_ANCHORS.sign.z,
        clamp(shape.floorHeights[0] - 0.62, 2.55, BUILDING_ANCHORS.sign.y)));
      sign.rotation.y = plot.rotY + Math.PI;
      sign.userData.townBuildingId = plot.buildingId;
      cell.placeholder.add(sign);
      cell.placeholderSigns.push(sign);
      clickables.push(sign);
    }
    addInstanced(cell.placeholder, unitBoxGeo(), white, walls);
    addInstanced(cell.placeholder, gableRoofGeo(),
      sharedMat('#ffffff', { side: THREE.DoubleSide }), roofs);
    addInstanced(cell.placeholder, unitBoxGeo(), white, flatRoofs);
    addInstanced(cell.placeholder, unitBoxGeo(), white, lawns);
  }

  // 撮影ステージでは屋台を作らない。
  if (!PHOTO_STAGE) buildTownStallMeshes(g, focusPos);

  // 木・街灯・ベンチの配置計画。座席と街灯位置は先に登録し、
  // 見た目の詳細はセルごとに順次作る (簡略表示を先に出す)。
  const streetsForPlan = [];
  for (const district of TOWN_DISTRICTS) {
    for (const street of district.streets || []) {
      streetsForPlan.push(Object.assign({}, street, {
        z: ((district.origin && district.origin.z) || 0) + street.z,
      }));
    }
  }
  const plan = planStreetFurniture(streetsForPlan, TOWN_PLOTS, TOWN_STALLS,
    Object.assign({ benchRadius: 13 }, TOWN_PLAZA));
  // 木・街灯・ベンチの当たり判定は配置計画そのものを使う。
  // 表示の詳細化・簡略化で判定が変わらないようにする。
  townStreetObstacles = plan;
  const cellForPoint = (x, z) => {
    if (Math.abs(x) <= TOWN_PLAZA.halfX &&
        Math.abs(z) <= TOWN_PLAZA.halfZ) {
      const key = 'park:' + (x < 0 ? 'w' : 'e') + (z < 0 ? 'n' : 's');
      const parkCell = townCellByKey.get(key);
      if (parkCell) return parkCell;
      // 公園区画が無い場合 (撮影ステージ) は最寄り区画へ寄せる。
      // その区画の詳細化はされないため、表示には出ない。
    }
    let best = townCells[0], bestDist = Infinity;
    for (const cell of townCells) {
      const d = Math.hypot(x - cell.center.x, z - cell.center.z);
      if (d < bestDist) { bestDist = d; best = cell; }
    }
    return best;
  };
  for (const tree of plan.trees) cellForPoint(tree.x, tree.z).trees.push(tree);
  for (const lamp of plan.lamps) {
    cellForPoint(lamp.x, lamp.z).lamps.push(lamp);
    streetLampPositions.push(new THREE.Vector3(lamp.x, 3.32, lamp.z));
  }
  for (const bench of plan.benches) {
    cellForPoint(bench.x, bench.z).benches.push(bench);
    const c = Math.cos(bench.ry), sn = Math.sin(bench.ry);
    for (const lx of [-0.48, 0.48]) {
      townBenchSeats.push({
        id: 'bench:' + bench.x.toFixed(1) + ',' + bench.z.toFixed(1) + ':' + lx,
        x: bench.x + lx * c + (-0.02) * sn,
        z: bench.z - lx * sn + (-0.02) * c,
        y: 0.02, ry: bench.ry + Math.PI,
      });
    }
  }
  for (const stall of TOWN_STALLS) {
    cellForPoint(stall.x, stall.z).stalls.push(stall);
  }
  for (const cell of townCells) {
    const poles = [], glasses = [], benchBoards = [], benchLegsSimple = [];
    const plantItems = new Map();
    const pushPlant = (assetId, item) => {
      if (!plantItems.has(assetId)) plantItems.set(assetId, []);
      plantItems.get(assetId).push(item);
    };
    const shadeColor = (hex, f) =>
      '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();
    for (const tree of cell.trees) {
      // 遠景でも球にはせず、詳細と同じ幹・枝・葉房の骨格を間引く。
      const v = treeVariant(tree.x, tree.z, tree.streetId);
      const arch = treeArchitecture(v, 'simple');
      for (const seg of arch.segments) {
        const item = segmentInstance(seg.from, seg.to, seg.radius,
          shadeColor(v.species.trunk, seg.shade));
        item.pos.x += tree.x; item.pos.z += tree.z;
        pushPlant(seg.asset, item);
      }
      for (const root of arch.roots) {
        pushPlant(root.asset, {
          pos: new THREE.Vector3(tree.x + root.x, root.y, tree.z + root.z),
          ry: root.ry, sx: root.scale, sy: root.scale, sz: root.scale,
          color: shadeColor(v.species.trunk, root.shade),
        });
      }
      for (const spray of arch.sprays) {
        pushPlant(spray.asset, {
          pos: new THREE.Vector3(tree.x + spray.x, spray.y, tree.z + spray.z),
          ry: spray.ry, rx: spray.rx, rz: spray.rz, order: 'YXZ',
          sx: spray.scale, sy: spray.scale, sz: spray.scale,
          color: shadeColor(v.leafColor, spray.shade),
        });
      }
    }
    for (const lamp of cell.lamps) {
      poles.push({ pos: new THREE.Vector3(lamp.x, 1.65, lamp.z),
        sx: 0.13, sy: 3.3, sz: 0.13, color: '#46525f' });
      glasses.push({ pos: new THREE.Vector3(lamp.x, 3.32, lamp.z),
        sx: 0.46, sy: 0.62, sz: 0.46, color: '#ffe9b8' });
    }
    // ベンチは座席判定が最初からあるため、簡略表示でも必ず見せる。
    // クリスマス飾りが先に来て詳細化が遅れても、座れるのに
    // ベンチが見えない状態にしない。
    for (const bench of cell.benches) {
      const c = Math.cos(bench.ry), sn = Math.sin(bench.ry);
      const at = (lx, ly, lz) => new THREE.Vector3(
        bench.x + lx * c + lz * sn, ly, bench.z - lx * sn + lz * c);
      for (const off of [-0.16, 0, 0.16]) {
        benchBoards.push({ pos: at(0, 0.46, off), ry: bench.ry,
          sx: 1.9, sy: 0.07, sz: 0.13, color: '#c98a5a' });
      }
      for (const off of [0.68, 0.9]) {
        benchBoards.push({ pos: at(0, off, 0.3), ry: bench.ry, rx: -0.16,
          order: 'YXZ', sx: 1.9, sy: 0.16, sz: 0.06, color: '#b87a4e' });
      }
      for (const lx of [-0.8, 0.8]) {
        benchLegsSimple.push({ pos: at(lx, 0.23, 0), ry: bench.ry,
          sx: 0.08, sy: 0.46, sz: 0.5, color: '#46525f' });
        benchLegsSimple.push({ pos: at(lx, 0.62, 0.3), ry: bench.ry,
          rx: -0.16, order: 'YXZ', sx: 0.08, sy: 0.62, sz: 0.07,
          color: '#46525f' });
      }
    }
    for (const [assetId, items] of plantItems) {
      addInstanced(cell.furniturePlaceholder,
        plantAssetGeo(assetId, true), plantAssetMaterial(assetId), items,
        { castShadow: false });
    }
    addInstanced(cell.furniturePlaceholder, unitBoxGeo(), white, poles,
      { castShadow: false });
    addInstanced(cell.furniturePlaceholder, unitBoxGeo(),
      sharedLampGlassMat(), glasses, { castShadow: false });
    addInstanced(cell.furniturePlaceholder, unitBoxGeo(), white,
      benchBoards, { castShadow: false });
    addInstanced(cell.furniturePlaceholder, unitBoxGeo(), white,
      benchLegsSimple, { castShadow: false });
  }
  // クリスマスステージは通常ステージへ別レイヤーで重ねる。中央ツリーと
  // 路面の雪は先に出し、家・街灯・屋台・公園の飾りは近い区画から積む。
  if (seasonalStage === 'christmas') {
    buildChristmasBase(g);
    const seasonalCells = [...townCells].sort((a, b) =>
      townCellDistance(a, focusPos) - townCellDistance(b, focusPos));
    for (const cell of seasonalCells) {
      const dist = townCellDistance(cell, focusPos);
      if (dist <= QUALITY.detailRadius) queueChristmasCellDecor(cell, dist);
    }
  }
  // お正月ステージも通常ステージへ別レイヤーで重ねる。公園の飾りは
  // 先に出し、門松は近い区画から積む。
  if (seasonalStage === 'newyear') {
    buildNewYearBase(g);
    const seasonalCells = [...townCells].sort((a, b) =>
      townCellDistance(a, focusPos) - townCellDistance(b, focusPos));
    for (const cell of seasonalCells) {
      const dist = townCellDistance(cell, focusPos);
      if (dist <= QUALITY.detailRadius) queueNewYearCellDecor(cell, dist);
    }
  }
  // 近いセルから順次ロード。遠いセルは近づくまで簡略表示のまま。
  const sortedCells = [...townCells].sort((a, b) =>
    townCellDistance(a, focusPos) - townCellDistance(b, focusPos));
  for (const cell of sortedCells) {
    const dist = townCellDistance(cell, focusPos);
    if (dist <= QUALITY.detailRadius) queueTownCell(cell, dist);
    if (dist <= QUALITY.furnitureRadius) queueTownFurniture(cell, dist);
  }
  queueNearTownDetails();
  return g;
}

function* buildTownCell(cell) {
  const dg = cell.detailed;
  // 途中で取り消された／失敗した再試行でも、作りかけを二重に積まない
  // (街灯・木の buildTownFurniture と同じ扱い)。看板・額縁のクリック
  // 判定とドア登録も作りかけ分を先に外す。
  removeClickablesIn(dg);
  for (const child of [...dg.children]) {
    dg.remove(child);
    disposeGroup(child);
  }
  townDoors = townDoors.filter((d) => d.cellKey !== cell.key);
  const districtGeoItems = new Map([[cell.districtId, new Map()]]);
  const lotHedgeSprays = [], lotHedgeStems = [], lotPosts = [], lotStones = [];
  const pushLocal = (list, plot, lx, ly, lz, sx, sy, sz, color, extra) => {
    list.push(Object.assign({
      pos: plotWorld(plot, lx, lz, ly), ry: plot.rotY, sx, sy, sz, color,
    }, extra || {}));
  };
  const pushHedge = (plot, cx, cz, length, alongZ, color, seed) => {
    const shade = (f) => '#' + new THREE.Color(color)
      .multiplyScalar(f).getHexString();
    hedgeSprayLayout(length, seed).forEach((spray, i) => {
      const lx = alongZ ? cx + spray.z : cx + spray.x;
      const lz = alongZ ? cz + spray.x : cz + spray.z;
      lotHedgeSprays.push({
        pos: plotWorld(plot, lx, lz, spray.y),
        ry: plot.rotY + spray.ry, rx: spray.rx, rz: spray.rz,
        order: 'YXZ', sx: spray.scale, sy: spray.scale, sz: spray.scale,
        color: shade(spray.shade),
      });
      if (i % 2 === 0) {
        const base = plotWorld(plot, lx, lz, 0.02);
        const top = plotWorld(plot, lx, lz, spray.y + 0.08);
        lotHedgeStems.push(segmentInstance(
          { x: base.x, y: base.y, z: base.z },
          { x: top.x, y: top.y, z: top.z }, 0.018, '#5a4632'));
      }
    });
  };
  const sortedPlots = [...cell.plots].sort((a, b) =>
    Math.hypot(player.pos.x - a.x, player.pos.z - a.z) -
    Math.hypot(player.pos.x - b.x, player.pos.z - b.z));
  for (const plot of sortedPlots) {
    const data = state.rooms[plot.id];
    // 敷地 (庭・前庭): 芝生、門から玄関への敷石、境界の生垣と門柱。
    // 前面の生垣は中央の門 (幅2.2m) を空け、柵を選んだ家では
    // 柵自体が前面境界になるため生垣を重ねない。
    const lotCenterZ = (plot.lotBack - plot.lotFront) / 2;
    const lawn = new THREE.Mesh(
      new THREE.PlaneGeometry(plot.lotWidth - 0.1, plot.lotDepth - 0.1),
      surfMat('grass', data.occupied ? '#eef5e2' : '#f4f2e8',
        plot.lotWidth, plot.lotDepth));
    lawn.rotation.x = -Math.PI / 2;
    // 室内床 (y=0.01) との間隔を確保し、床材が芝生に隠れたり
    // ちらついたりしないようにする。
    lawn.position.copy(plotWorld(plot, 0, lotCenterZ, 0.002));
    lawn.receiveShadow = true;
    dg.add(lawn);
    yield;
    for (let pz = -plot.lotFront + 0.4; pz < HOUSE_FRONT_Z - 0.05; pz += 0.58) {
      pushLocal(lotStones, plot, 0, 0.035, pz, 1.05, 0.06, 0.44, '#d8cfc0');
    }
    const hedgeColor = data.occupied ? '#5a9e7a' : '#8aa88e';
    const fenceUi = exteriorUiOptions(
      normalizeExterior(data.exterior, plot.num)).fence;
    if (fenceUi === 'none') {
      const segLen = plot.lotWidth / 2 - 1.1;
      const segX = 1.1 + segLen / 2;
      pushHedge(plot, -segX, -plot.lotFront + 0.17, segLen, false,
        hedgeColor, plot.num * 10 + 1);
      pushHedge(plot, segX, -plot.lotFront + 0.17, segLen, false,
        hedgeColor, plot.num * 10 + 2);
    }
    for (const sideSign of [-1, 1]) {
      pushHedge(plot, sideSign * (plot.lotWidth / 2 - 0.17), lotCenterZ,
        plot.lotDepth - 0.3, true, hedgeColor,
        plot.num * 10 + (sideSign < 0 ? 3 : 4));
    }
    pushHedge(plot, 0, plot.lotBack - 0.17, plot.lotWidth - 0.3, false,
      hedgeColor, plot.num * 10 + 5);
    for (const gx of [-1.18, 1.18]) {
      pushLocal(lotPosts, plot, gx, 0.55, -plot.lotFront + 0.12,
        0.2, 1.1, 0.2, '#8a6a4a');
      pushLocal(lotPosts, plot, gx, 1.16, -plot.lotFront + 0.12,
        0.3, 0.12, 0.3, '#c9a24d');
    }
    yield;
    expandBuildingParts(plot, data, districtGeoItems.get(plot.districtId));
    yield;
    dg.add(buildTownDoor(plot, data));
    yield;
    const doorEntry = townDoors[townDoors.length - 1];
    if (doorEntry) doorEntry.cellKey = cell.key;

    // 看板文字: 入居済みは部屋名/所有者、空きは「空き」+住所 (アンカー固定)
    const signMain = data.occupied ? houseSignOf(data, plot.id) : '空き';
    const floorsLabel = buildingFloors(data) > 1
      ? '・' + buildingFloors(data) + '階建て' : '';
    const signSub = data.occupied
      ? plot.address + floorsLabel + (data.owner ? ' / ' + data.owner : '')
      : plot.address + floorsLabel;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(
      BUILDING_ANCHORS.sign.w, BUILDING_ANCHORS.sign.h),
      new THREE.MeshBasicMaterial({
        map: townSignTexture(signMain, signSub, data.occupied ? '#fff8ec' : '#eef1f6'),
      }));
    sign.position.copy(plotWorld(plot, BUILDING_ANCHORS.sign.x,
      BUILDING_ANCHORS.sign.z,
      clamp(houseShapeOf(data).floorHeights[0] - 0.62, 2.55,
        BUILDING_ANCHORS.sign.y)));
    sign.rotation.y = plot.rotY + Math.PI;
    sign.userData.townBuildingId = plot.buildingId;
    dg.add(sign);
    clickables.push(sign);
    yield;

    // ウィンドウ代表展示 (入居済みのみ、最初に見つかった展示。アンカー固定)
    if (data.occupied) {
      const idx = data.exhibits.findIndex(exhibitHasContent);
      if (idx >= 0) {
        const frame = makeExhibitFrame(data.exhibits[idx],
          BUILDING_ANCHORS.windowDisplay.w, BUILDING_ANCHORS.windowDisplay.h,
          { kind: 'room', id: plot.id, index: idx, floor: 1, window: true,
            x: plot.x, z: plot.z,
            distance: Math.hypot(player.pos.x - plot.x, player.pos.z - plot.z) });
        frame.position.copy(plotWorld(plot, BUILDING_ANCHORS.windowDisplay.x,
          BUILDING_ANCHORS.windowDisplay.z, BUILDING_ANCHORS.windowDisplay.y));
        frame.rotation.y = plot.rotY + Math.PI;
        frame.traverse((o) => { o.userData.townWindow = true; });
        dg.add(frame);
      }
    }
    yield; // 1棟ごとに区切り、描画や操作を止めない
  }
  // セルごとの部品インスタンシング (ジオメトリ×素材ごと)
  const partGeos = {
    box: unitBoxGeo(),
    gable: gableRoofGeo(),
    hip: sharedGeo('hip-roof', () => {
      const geo = new THREE.CylinderGeometry(0.02, 1, 1, 4, 1);
      geo.rotateY(Math.PI / 4);
      return geo;
    }),
    sphere: sharedGeo('part-sphere', () => new THREE.SphereGeometry(0.5, 10, 8)),
    leafspray: plantAssetGeo('plant:leaf-spray-broad'),
    hedgespray: plantAssetGeo('plant:hedge-spray'),
    shrubstem: plantAssetGeo('plant:shrub-stem'),
    flowerhead: plantAssetGeo('plant:flower-head'),
    cylinder: sharedGeo('part-cylinder',
      () => new THREE.CylinderGeometry(0.5, 0.5, 1, 18)),
  };
  for (const [districtId, items] of districtGeoItems) {
    const white = sharedMat('#ffffff');
    for (const [key, list] of items) {
      const [geoId, surfaceId] = key.split('|');
      const material = DYNAMIC_SURFACES[surfaceId]
        ? DYNAMIC_SURFACES[surfaceId]()
        : surfaceId
          ? surfaceMaterial(THREE, surfaceId, {
              instanced: true,
              side: ['gable', 'leafspray', 'hedgespray', 'flowerhead'].includes(geoId)
                ? THREE.DoubleSide : THREE.FrontSide,
            })
          : (geoId === 'gable'
              ? sharedMat('#ffffff', { side: THREE.DoubleSide }) : white);
      addInstanced(dg, partGeos[geoId] || partGeos.box, material, list);
      yield; // 素材ごとに区切り、質感生成を固めない
    }
  }

  // 屋台44基
  addInstanced(dg, plantAssetGeo('plant:hedge-spray'),
    plantAssetMaterial('plant:hedge-spray'), lotHedgeSprays);
  yield;
  addInstanced(dg, plantAssetGeo('plant:shrub-stem'),
    plantAssetMaterial('plant:shrub-stem'), lotHedgeStems);
  yield;
  addInstanced(dg, unitBoxGeo(),
    surfaceMaterial(THREE, 'wood', { instanced: true }), lotPosts);
  yield;
  addInstanced(dg, unitBoxGeo(),
    surfaceMaterial(THREE, 'stone', { instanced: true }), lotStones);
  yield;
  cell.built = true;
  cell.placeholder.visible = false;
  for (const sign of cell.placeholderSigns) {
    const i = clickables.indexOf(sign);
    if (i >= 0) clickables.splice(i, 1);
  }
}

function buildTownStallMeshes(g, focusPos) {
  const stallBase = [], stallCanopy = [], stallPole = [];
  const white = sharedMat('#ffffff');
  if (!vacantSignMat) {
    vacantSignMat = new THREE.MeshBasicMaterial({
      map: townSignTexture('空き', '', '#eef1f6'),
    });
    vacantSignMat.userData.shared = true;
  }
  for (const stall of TOWN_STALLS) {
    const data = state.booths[stall.id];
    const local = (list, lx, ly, lz, sx, sy, sz, color, extra) => {
      const c = Math.cos(stall.rotY), s = Math.sin(stall.rotY);
      list.push(Object.assign({
        pos: new THREE.Vector3(
          stall.x + lx * c + lz * s, ly, stall.z - lx * s + lz * c),
        ry: stall.rotY, sx, sy, sz, color,
      }, extra || {}));
    };
    local(stallBase, 0, 0.48, 0, 2.2, 0.95, 1.1, data.occupied ? '#f2d5a8' : '#d8dde6');
    local(stallCanopy, 0, 2.28, 0, 2.8, 0.12, 1.8,
      data.occupied ? '#e07856' : '#9aa5b8', { rx: 0.16, order: 'YXZ' });
    local(stallPole, -1.05, 1.1, 0.45, 0.09, 2.2, 0.09, '#8a6a4a');
    local(stallPole, 1.05, 1.1, 0.45, 0.09, 2.2, 0.09, '#8a6a4a');
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.55),
      data.occupied
        ? new THREE.MeshBasicMaterial({ color: '#fff8ec' })
        : vacantSignMat);
    sign.userData.stallData = data;
    const c = Math.cos(stall.rotY), s = Math.sin(stall.rotY);
    sign.position.set(stall.x + 0.62 * s, 1.95, stall.z + 0.62 * c);
    sign.rotation.y = stall.rotY;
    sign.userData.townStallId = stall.id;
    g.add(sign);
    clickables.push(sign);
    if (data.occupied) {
      // 看板文字と代表展示は近い屋台から順次作る (簡略表示は色だけの板)
      const dist = Math.hypot(focusPos.x - stall.x, focusPos.z - stall.z);
      pendingTownDetails.push({
        id: 'town:stall:' + stall.id, manifestId: 'town:sign',
        x: stall.x, z: stall.z, radius: QUALITY.signRadius,
        label: '屋台の看板',
        meta: { kind: 'stall-detail', spaceKind: 'stall', spaceId: stall.id },
        load: function* () {
          if (!sign.parent) return;
          sign.material = new THREE.MeshBasicMaterial({
            map: townSignTexture(data.sign || data.name,
              data.owner ? 'by ' + data.owner : '', '#fff8ec'),
          });
          const idx = data.exhibits.findIndex(exhibitHasContent);
          if (idx >= 0) {
            const frame = makeExhibitFrame(data.exhibits[idx], 1.35, 0.95,
              { kind: 'stall', id: stall.id, index: idx, floor: 1,
                window: true, x: stall.x, z: stall.z, distance: dist });
            frame.position.set(stall.x + 0.62 * s, 1.25, stall.z + 0.62 * c);
            frame.rotation.y = stall.rotY;
            frame.traverse((o) => { o.userData.townWindow = true; });
            g.add(frame);
          }
          yield;
        },
      });
    }
  }
  const baseMesh = addInstanced(g, unitBoxGeo(), white, stallBase);
  const canopyMesh = addInstanced(g, unitBoxGeo(), white, stallCanopy);
  const poleMesh = addInstanced(g, unitBoxGeo(), white, stallPole);
  const nearestStall = [...TOWN_STALLS].sort((a, b) =>
    Math.hypot(focusPos.x - a.x, focusPos.z - a.z) -
    Math.hypot(focusPos.x - b.x, focusPos.z - b.z))[0] || { x: 0, z: 0 };
  pendingTownDetails.push({
    id: 'town:stall-surfaces', manifestId: 'surface:procedural',
    x: nearestStall.x, z: nearestStall.z, radius: QUALITY.signRadius,
    nearCheck: (pos) => {
      let best = { dist: Infinity, x: pos.x, z: pos.z };
      for (const stall of TOWN_STALLS) {
        const dist = Math.hypot(pos.x - stall.x, pos.z - stall.z);
        if (dist < best.dist) best = { dist, x: stall.x, z: stall.z };
      }
      return best;
    },
    priority: PRIORITY.background, label: '屋台の質感',
    meta: { kind: 'town-detail' },
    load: function* () {
      if (baseMesh && baseMesh.parent) {
        baseMesh.material = surfaceMaterial(THREE, 'wood', { instanced: true });
      }
      if (canopyMesh && canopyMesh.parent) {
        canopyMesh.material = surfaceMaterial(THREE, 'canvas', { instanced: true });
      }
      if (poleMesh && poleMesh.parent) {
        poleMesh.material = surfaceMaterial(THREE, 'wood', { instanced: true });
      }
      yield;
    },
  });
}


/* ---- クリスマスステージ (通常ステージとは別レイヤー) ----
   中央公園の中央ツリーと路面の雪は土台として先に出し、家・街灯・
   屋台・公園の飾りは近い区画から順次ロードする。家に入ったら
   contextScoreFor が季節飾りを家の中のもの全部より後ろへ回すため、
   室内・展示プレビュー・BGMの順序を壊さない。 */
const CHRISTMAS_COLORS = ['#e23b3b', '#f2b705', '#2f9e6e', '#3a7bd5',
  '#ff7bac', '#fff3c4'];
function seasonalRnd(seed) {
  let x = (Math.trunc(seed) * 1103515245 + 12345) >>> 0;
  x ^= x >> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >> 16;
  return (x % 10000) / 10000;
}
function seasonalBasicMat() {
  if (!seasonalLightMat) {
    seasonalLightMat = new THREE.MeshBasicMaterial({
      color: '#ffffff', transparent: true, opacity: 0.96,
    });
    seasonalLightMat.userData.shared = true;
  }
  return seasonalLightMat;
}
function seasonalSnowMat() {
  return sharedMat('#f7fbff', {
    roughness: 0.62, transparent: true, opacity: 0.94,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}
function seasonalSphereGeo() {
  return sharedGeo('seasonal-sphere', () =>
    new THREE.SphereGeometry(0.5, 10, 8));
}
function seasonalBulbGeo() {
  return sharedGeo('seasonal-bulb', () =>
    new THREE.SphereGeometry(0.5, 7, 5));
}
function seasonalWreathGeo() {
  return sharedGeo('seasonal-wreath', () =>
    new THREE.TorusGeometry(0.34, 0.095, 8, 20));
}
function addSeasonalBulbs(parent, items) {
  if (!items.length) return;
  addInstanced(parent, seasonalBulbGeo(), seasonalBasicMat(), items,
    { castShadow: false, receiveShadow: false });
  if (seasonalStats) seasonalStats.bulbs += items.length;
}
function addSeasonalOrnaments(parent, items) {
  if (!items.length) return;
  addInstanced(parent, seasonalSphereGeo(),
    sharedMat('#ffffff', { roughness: 0.32, metalness: 0.18 }), items,
    { castShadow: false });
  if (seasonalStats) seasonalStats.ornaments += items.length;
}
function seasonalGarlandItems(from, to, sag, count, seed, size = 0.11) {
  const items = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    items.push({
      pos: new THREE.Vector3(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * sag,
        from.z + (to.z - from.z) * t),
      sx: size, sy: size, sz: size,
      color: CHRISTMAS_COLORS[(i + Math.trunc(seed)) %
        CHRISTMAS_COLORS.length],
    });
  }
  return items;
}
function buildSnowman(x, z, ry, scale, scarfColor) {
  const g = new THREE.Group();
  g.position.set(x, 0.04, z);
  g.rotation.y = ry;
  g.scale.setScalar(scale);
  const snow = sharedMat('#ffffff', { roughness: 0.58 });
  const lower = new THREE.Mesh(seasonalSphereGeo(), snow);
  lower.scale.set(1.05, 0.92, 1.05); lower.position.y = 0.48;
  lower.castShadow = true; lower.receiveShadow = true; g.add(lower);
  const upper = new THREE.Mesh(seasonalSphereGeo(), snow);
  upper.scale.set(0.72, 0.68, 0.72); upper.position.y = 1.18;
  upper.castShadow = true; g.add(upper);
  const head = new THREE.Mesh(seasonalSphereGeo(), snow);
  head.scale.set(0.5, 0.48, 0.5); head.position.y = 1.72;
  head.castShadow = true; g.add(head);
  const coal = sharedMat('#26303a', { roughness: 0.45 });
  for (const ex of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(seasonalBulbGeo(), coal);
    eye.scale.setScalar(0.055); eye.position.set(ex, 1.80, 0.235); g.add(eye);
  }
  for (const by of [1.28, 1.08, 0.88]) {
    const button = new THREE.Mesh(seasonalBulbGeo(), coal);
    button.scale.setScalar(0.065); button.position.set(0, by, 0.34); g.add(button);
  }
  const carrot = new THREE.Mesh(
    sharedGeo('seasonal-carrot', () =>
      new THREE.ConeGeometry(0.055, 0.34, 10)),
    sharedMat('#ef7d1a', { roughness: 0.55 }));
  carrot.rotation.x = Math.PI / 2;
  carrot.position.set(0, 1.70, 0.38); g.add(carrot);
  const scarf = new THREE.Mesh(
    sharedGeo('seasonal-scarf', () =>
      new THREE.TorusGeometry(0.27, 0.075, 8, 18)),
    sharedMat(scarfColor, { roughness: 0.8 }));
  scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.47; g.add(scarf);
  const scarfTail = box(0.16, 0.48, 0.045, scarfColor, 0.20, 1.18, 0.31);
  scarfTail.rotation.z = -0.12; g.add(scarfTail);
  const hatMat = sharedMat('#26303a', { roughness: 0.5 });
  const brim = new THREE.Mesh(
    sharedGeo('seasonal-hat-brim', () =>
      new THREE.CylinderGeometry(0.34, 0.34, 0.045, 18)), hatMat);
  brim.position.y = 1.98; g.add(brim);
  const hat = new THREE.Mesh(
    sharedGeo('seasonal-hat', () =>
      new THREE.CylinderGeometry(0.23, 0.25, 0.34, 18)), hatMat);
  hat.position.y = 2.16; hat.castShadow = true; g.add(hat);
  const armMat = sharedMat('#6e4a2e', { roughness: 0.9 });
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      sharedGeo('seasonal-arm', () =>
        new THREE.CylinderGeometry(0.025, 0.035, 0.78, 7)), armMat);
    arm.position.set(side * 0.48, 1.28, 0);
    arm.rotation.z = side * 1.05;
    g.add(arm);
  }
  if (seasonalStats) seasonalStats.snowmen += 1;
  return g;
}
function buildChristmasTree(parent) {
  const g = new THREE.Group();
  g.position.set(TOWN_PLAZA.x, 0, TOWN_PLAZA.z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.38, 2.1, 12),
    surfMat('wood', '#6e4a2e', 1, 2));
  trunk.position.y = 1.35; trunk.castShadow = true; g.add(trunk);
  const tiers = [
    { y: 2.75, r: 3.05, h: 2.55 },
    { y: 4.15, r: 2.62, h: 2.35 },
    { y: 5.45, r: 2.14, h: 2.15 },
    { y: 6.65, r: 1.62, h: 1.95 },
    { y: 7.75, r: 1.08, h: 1.75 },
  ];
  const greenMats = ['#17603a', '#1d7042', '#155734', '#207a49', '#17603a']
    .map((c) => sharedMat(c, { roughness: 0.82 }));
  const ornaments = [], bulbs = [], snowPatches = [];
  const undersideMat = sharedMat('#06301e', {
    roughness: 0.96, side: THREE.DoubleSide,
  });
  tiers.forEach((tier, ti) => {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(tier.r, tier.h, 22, 1, true), greenMats[ti]);
    cone.name = 'christmas-tree-tier';
    cone.position.y = tier.y; cone.castShadow = true;
    cone.receiveShadow = true; g.add(cone);
    // 段の下側は平らな底面ではなく、中心へ上がる濃い緑の裏面にする。
    // 下の段へ少し重なるため、下から見ても白い楕円や隙間にならない。
    const undersideH = Math.min(0.42, tier.h * 0.22);
    const underside = new THREE.Mesh(
      new THREE.CylinderGeometry(tier.r * 0.30, tier.r * 0.995,
        undersideH, 22, 1, true), undersideMat);
    underside.name = 'christmas-tree-underside';
    underside.position.y = tier.y - tier.h / 2 - 0.07 + undersideH / 2;
    underside.receiveShadow = true; g.add(underside);
    // 雪は一周する円錐にせず、葉の斜面上部へまだらに積もらせる。
    // 一周させると下から見たときに段間の白い帯になるため。
    const snowCount = 16 - ti * 2;
    for (let i = 0; i < snowCount; i++) {
      const t = seasonalRnd(ti * 2000 + i * 53 + 7);
      const a = i * 2.399963 + ti * 0.9 + t * 0.45;
      const frac = 0.50 + t * 0.34;
      const yy = tier.y - tier.h / 2 + frac * tier.h;
      const rr = tier.r * (1 - frac) + 0.06;
      snowPatches.push({
        pos: new THREE.Vector3(Math.sin(a) * rr, yy, Math.cos(a) * rr),
        sx: 0.46 - ti * 0.04, sy: 0.09, sz: 0.27,
        rx: Math.atan2(tier.r, tier.h) * 0.75, ry: a, order: 'YXZ',
      });
    }
    const count = 34 - ti * 4;
    for (let i = 0; i < count; i++) {
      const t = seasonalRnd(ti * 1000 + i * 37 + 11);
      const a = i * 2.399963 + ti * 0.7 + t * 0.35;
      const yy = tier.y - tier.h / 2 + 0.28 + t * (tier.h - 0.55);
      const rr = tier.r * (1 - (yy - (tier.y - tier.h / 2)) / tier.h) + 0.055;
      ornaments.push({
        pos: new THREE.Vector3(Math.sin(a) * rr, yy, Math.cos(a) * rr),
        sx: 0.17, sy: 0.17, sz: 0.17,
        color: CHRISTMAS_COLORS[(i + ti * 2) % CHRISTMAS_COLORS.length],
      });
    }
  });
  for (let i = 0; i < 150; i++) {
    const t = i / 149;
    const y = 1.95 + t * 6.65;
    const tier = tiers[Math.min(tiers.length - 1,
      Math.floor(t * tiers.length))];
    const local = Math.max(0, Math.min(1,
      (y - (tier.y - tier.h / 2)) / tier.h));
    const r = tier.r * (1 - local) + 0.10;
    const a = t * Math.PI * 2 * 5.2;
    bulbs.push({
      pos: new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r),
      sx: 0.115, sy: 0.115, sz: 0.115,
      color: CHRISTMAS_COLORS[i % CHRISTMAS_COLORS.length],
    });
  }
  const snowMesh = addInstanced(g, seasonalSphereGeo(),
    sharedMat('#ffffff', {
      roughness: 0.62, transparent: true, opacity: 0.92,
    }), snowPatches, { castShadow: false });
  if (snowMesh) snowMesh.name = 'christmas-tree-snow';
  addSeasonalOrnaments(g, ornaments);
  addSeasonalBulbs(g, bulbs);
  // 星は板を十字に組んで、どの向きからも星らしく見せる。
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5;
    const r = i % 2 === 0 ? 0.62 : 0.27;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) starShape.moveTo(x, y); else starShape.lineTo(x, y);
  }
  starShape.closePath();
  const starGeo = new THREE.ShapeGeometry(starShape);
  const starMat = new THREE.MeshBasicMaterial({
    color: '#ffd94d', side: THREE.DoubleSide,
  });
  for (const ry of [0, Math.PI / 2]) {
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.y = 9.25; star.rotation.y = ry; g.add(star);
  }
  // 噴水の外側へプレゼントを置く。箱の対角まで当たり判定に入れ、
  // 体が箱へ入る位置まで進めないようにする。
  const presentColors = ['#c62828', '#1565c0', '#2e7d32', '#ef6c00',
    '#6a1b9a', '#00838f'];
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + 0.18;
    const r = 4.35 + (i % 2) * 0.45;
    const size = 0.52 + (i % 3) * 0.13;
    const present = box(size, size * 0.72, size,
      presentColors[i % presentColors.length],
      Math.sin(a) * r, 0.08 + size * 0.36, Math.cos(a) * r);
    present.rotation.y = a + 0.35; present.castShadow = true; g.add(present);
    const ribbonA = box(size * 1.02, size * 0.76, 0.09, '#fff3c4',
      present.position.x, present.position.y, present.position.z);
    ribbonA.rotation.y = present.rotation.y; g.add(ribbonA);
    const ribbonB = box(0.09, size * 0.76, size * 1.02, '#fff3c4',
      present.position.x, present.position.y, present.position.z);
    ribbonB.rotation.y = present.rotation.y; g.add(ribbonB);
    seasonalCollisionCircles.push({
      x: present.position.x, z: present.position.z, r: size * 0.72,
    });
  }
  parent.add(g);
  if (seasonalStats) {
    seasonalStats.centralTree = true;
    seasonalStats.centralTreeHeight = 9.9;
    seasonalStats.presents += 10;
  }
  return g;
}
function buildChristmasSnowGround(parent) {
  const snowMat = seasonalSnowMat();
  let pieces = 0;
  const addPlane = (w, d, x, z, y = 0.038) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), snowMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.renderOrder = 1;
    parent.add(m);
    pieces++;
    return m;
  };
  // 道路・歩道・市場レーン・中央公園・拡張予定地へ雪を積もらせる。
  // 家の中へは入れない。前庭だけは家の飾り側で薄く重ねる。
  for (const street of TOWN_STREETS) {
    const isCentral = street.z === 0;
    const roadW = street.roadWidth || (isCentral ? 9.4 : 6.4);
    const walkW = street.sidewalkWidth || 1.4;
    const segments = isCentral
      ? [[TOWN_BOUNDS.minX, -TOWN_PLAZA.halfX],
         [TOWN_PLAZA.halfX, TOWN_BOUNDS.maxX]]
      : [[TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX]];
    for (const [minX, maxX] of segments) {
      const len = maxX - minX, cx = (minX + maxX) / 2;
      addPlane(len, roadW + 0.18, cx, street.z, 0.040);
      for (const side of [-1, 1]) {
        addPlane(len, walkW + 0.22, cx,
          street.z + side * (roadW / 2 + walkW / 2), 0.044);
      }
    }
  }
  for (const lx of [-TOWN_MARKET_LANE_X, TOWN_MARKET_LANE_X]) {
    addPlane(5.3, TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ, lx, 0, 0.042);
  }
  addPlane(TOWN_PLAZA.halfX * 2 + 0.4, TOWN_PLAZA.halfZ * 2 + 0.4,
    TOWN_PLAZA.x, TOWN_PLAZA.z, 0.046);
  for (const area of TOWN_EXPANSION_AREAS) {
    addPlane(area.w, area.d, area.x, area.z, 0.040);
  }
  // 雪の盛り上がりと吹きだまり。平らな白面だけにしない。
  const drifts = [];
  const pushDrift = (x, z, sx, sz, seed) => {
    drifts.push({
      pos: new THREE.Vector3(x, 0.055, z),
      ry: seasonalRnd(seed) * Math.PI,
      sx, sy: 0.16 + seasonalRnd(seed + 1) * 0.13, sz,
      color: seasonalRnd(seed + 2) > 0.35 ? '#ffffff' : '#e8f2ff',
    });
  };
  for (const street of TOWN_STREETS) {
    const roadW = street.roadWidth || 6.4;
    for (let x = TOWN_BOUNDS.minX + 2; x < TOWN_BOUNDS.maxX; x += 3.4) {
      if (street.z === 0 && Math.abs(x) < TOWN_PLAZA.halfX + 1) continue;
      for (const side of [-1, 1]) {
        pushDrift(x + seasonalRnd(x * 3 + street.z) * 1.4,
          street.z + side * (roadW / 2 + 0.55),
          1.5 + seasonalRnd(x + side) * 1.8, 0.75,
          x * 10 + street.z + side);
      }
      if (Math.trunc(x) % 7 === 0) {
        pushDrift(x, street.z + (seasonalRnd(x) - 0.5) * roadW * 0.55,
          2.4, 1.1, x * 17 + street.z);
      }
    }
  }
  for (let i = 0; i < 90; i++) {
    const x = (seasonalRnd(i * 31 + 7) * 2 - 1) * (TOWN_PLAZA.halfX - 1);
    const z = (seasonalRnd(i * 43 + 13) * 2 - 1) * (TOWN_PLAZA.halfZ - 1);
    if (Math.hypot(x, z) < 4.2) continue;
    pushDrift(x, z, 1.2 + seasonalRnd(i) * 2.2,
      0.8 + seasonalRnd(i + 5) * 1.3, i * 19);
  }
  addInstanced(parent, seasonalSphereGeo(),
    sharedMat('#ffffff', { roughness: 0.66 }), drifts,
    { castShadow: false });
  if (seasonalStats) {
    seasonalStats.snowGroundPieces += pieces;
    seasonalStats.snowDrifts += drifts.length;
  }
}
function buildChristmasBase(parent) {
  seasonalStats = {
    stage: 'christmas', centralTree: false, centralTreeHeight: 0,
    snowGroundPieces: 0, snowDrifts: 0, snowmen: 0, wreaths: 0,
    bulbs: 0, ornaments: 0, garlands: 0, presents: 0,
    houseDecor: 0, lampDecor: 0, stallDecor: 0, parkTreeDecor: 0,
    builtCells: [], queuedCells: [],
  };
  const g = new THREE.Group();
  g.name = 'christmas-stage';
  parent.add(g);
  seasonalGroup = g;
  buildChristmasSnowGround(g);
  buildChristmasTree(g);
  g.add(buildSnowman(5.8, 5.4, -0.55, 1.0, '#c62828'));
  g.add(buildSnowman(-5.8, 5.4, 0.55, 0.92, '#1565c0'));
  g.add(buildSnowman(7.2, -5.6, 2.65, 0.86, '#2e7d32'));
  // 雪だるまは枝の腕の先 (中心から約0.84×倍率) まで判定に入れる。
  seasonalCollisionCircles.push(
    { x: 5.8, z: 5.4, r: 0.84 }, { x: -5.8, z: 5.4, r: 0.77 },
    { x: 7.2, z: -5.6, r: 0.72 });
  // 公園の入口と十字路へガーランドを渡す。
  const bulbs = [];
  const spans = [
    [new THREE.Vector3(-5.2, 3.35, 10.5), new THREE.Vector3(5.2, 3.35, 10.5)],
    [new THREE.Vector3(-5.2, 3.35, -10.5), new THREE.Vector3(5.2, 3.35, -10.5)],
    [new THREE.Vector3(-14, 3.35, -5.2), new THREE.Vector3(-14, 3.35, 5.2)],
    [new THREE.Vector3(14, 3.35, -5.2), new THREE.Vector3(14, 3.35, 5.2)],
  ];
  spans.forEach(([a, b], i) => {
    const items = seasonalGarlandItems(a, b, 0.72, 24, i * 7, 0.13);
    bulbs.push(...items);
    const wireGeo = new THREE.BufferGeometry().setFromPoints(
      items.map((item) => item.pos));
    const wire = new THREE.Line(wireGeo, new THREE.LineBasicMaterial({
      color: '#234d33', transparent: true, opacity: 0.85,
    }));
    wire.renderOrder = 2;
    g.add(wire);
    seasonalStats.garlands++;
  });
  addSeasonalBulbs(g, bulbs);
  return g;
}
function* buildChristmasCellDecor(cell) {
  if (!seasonalGroup || seasonalStage !== 'christmas') return;
  // 途中で取り消された／失敗した再試行でも、作りかけの飾りと
  // 当たり判定を二重に積まない。
  if (cell.seasonalGroup) {
    seasonalGroup.remove(cell.seasonalGroup);
    disposeGroup(cell.seasonalGroup);
    cell.seasonalGroup = null;
  }
  seasonalCollisionCircles = seasonalCollisionCircles
    .filter((c) => c.cellKey !== cell.key);
  const g = new THREE.Group();
  g.name = 'christmas-cell:' + cell.key;
  cell.seasonalGroup = g;
  seasonalGroup.add(g);
  if (cell.parkQuadrant) {
    const qx = cell.parkQuadrant.x, qz = cell.parkQuadrant.z;
    const spots = [
      [qx * 12.5, qz * 11.5, Math.atan2(-qx, -qz), 0.92, '#c62828'],
      [qx * 20.5, qz * 5.5, Math.atan2(-qx, 0), 0.78, '#1565c0'],
    ];
    for (const [x, z, ry, scale, color] of spots) {
      g.add(buildSnowman(x, z, ry, scale, color));
      seasonalCollisionCircles.push({ x, z, r: 0.84 * scale, cellKey: cell.key });
    }
  }
  const bulbs = [], ornaments = [], wreaths = [], bows = [];
  const snowRoofs = [], snowBoxes = [], frontSnow = [];
  const snowmanBodies = [], snowmanHeads = [], carrots = [], scarves = [];
  for (const plot of cell.plots) {
    const data = state.rooms[plot.id];
    const shape = houseShapeOf(data);
    const floors = buildingFloors(data);
    const wallH = shape.floorHeights.slice(0, floors)
      .reduce((a, b) => a + b, 0);
    const ext = normalizeExterior(data.exterior, plot.num);
    const roofCenterZ = HOUSE_FRONT_Z + shape.depth / 2;
    if (ext.roofStyle === 'flat') {
      // 屋上テラスがある家では、雪の上面をデッキ上面
      // (wallH+0.36*sy+0.14) より下に置く。固定値 wallH+0.42 の
      // ままだと屋根高さが低い家では雪箱がデッキと足元を覆う。
      // デッキの周囲に雪の縁として見える高さにする。
      const flatSy = Math.max(0.55, shape.roofHeight / 1.7);
      const hasTerrace = outdoorAreasOf(data, plot)
        .some((area) => area.kind === 'terrace');
      const snowTop = hasTerrace
        ? wallH + 0.36 * flatSy + 0.11 : wallH + 0.42;
      snowBoxes.push({
        pos: plotWorld(plot, 0, roofCenterZ, snowTop - 0.08),
        ry: plot.rotY, sx: shape.width + 0.45, sy: 0.16,
        sz: shape.depth + 0.45, color: '#ffffff',
      });
    } else {
      snowRoofs.push({
        pos: plotWorld(plot, 0, roofCenterZ, wallH + 0.045),
        ry: plot.rotY, sx: shape.width + 0.62,
        sy: shape.roofHeight + 0.10, sz: shape.depth + 0.62,
        color: '#ffffff',
      });
    }
    // 前庭の雪は門から玄関への敷石の道 (|x|<0.65) を避け、上面も
    // 敷石の上面 (y=0.065) より下に置く。全面に敷くと敷石が雪に
    // 隠れて道が見えなくなる。
    {
      const snowSegW = (plot.lotWidth - 0.18) / 2 - 0.65;
      for (const sideSign of [-1, 1]) {
        frontSnow.push({
          pos: plotWorld(plot, sideSign * (0.65 + snowSegW / 2),
            (-plot.lotFront + HOUSE_FRONT_Z - 0.02) / 2, 0.032),
          ry: plot.rotY, sx: snowSegW, sy: 0.025,
          sz: Math.max(0.4, plot.lotFront + HOUSE_FRONT_Z - 0.02),
          color: '#f7fbff',
        });
      }
    }
    // 玄関脇のリースとリボン。看板・ウィンドウ展示・入口は塞がない。
    const wreathPos = plotWorld(plot, 1.52, HOUSE_FRONT_Z - 0.18, 1.82);
    wreaths.push({
      pos: wreathPos, ry: plot.rotY + Math.PI,
      sx: 1, sy: 1, sz: 1, color: '#1d7042',
    });
    bows.push({
      pos: plotWorld(plot, 1.52, HOUSE_FRONT_Z - 0.30, 1.42),
      ry: plot.rotY, sx: 0.34, sy: 0.16, sz: 0.08, color: '#c62828',
    });
    seasonalStats.wreaths++;
    seasonalStats.houseDecor++;
    // 軒先と玄関回りのイルミネーション。
    const eaveY = Math.min(shape.floorHeights[0] - 0.18, 3.05);
    for (let i = 0; i <= 14; i++) {
      const lx = -shape.width / 2 + 0.25 +
        i / 14 * (shape.width - 0.5);
      bulbs.push({
        pos: plotWorld(plot, lx, HOUSE_FRONT_Z - 0.24,
          eaveY - Math.sin(i / 14 * Math.PI * 4) * 0.07),
        sx: 0.105, sy: 0.105, sz: 0.105,
        color: CHRISTMAS_COLORS[(i + plot.num) %
          CHRISTMAS_COLORS.length],
      });
    }
    for (let i = 0; i < 7; i++) {
      const y = 0.45 + i * 0.34;
      for (const lx of [-1.08, 1.08]) {
        bulbs.push({
          pos: plotWorld(plot, lx, HOUSE_FRONT_Z - 0.22, y),
          sx: 0.09, sy: 0.09, sz: 0.09,
          color: CHRISTMAS_COLORS[(i + plot.num + (lx > 0 ? 2 : 0)) %
            CHRISTMAS_COLORS.length],
        });
      }
    }
    if (plot.num % 5 === 0) {
      const side = plot.num % 10 === 0 ? -1 : 1;
      const base = plotWorld(plot, side * 5.5, HOUSE_FRONT_Z - 0.82, 0);
      snowmanBodies.push({
        pos: new THREE.Vector3(base.x, 0.42, base.z),
        sx: 0.82, sy: 0.76, sz: 0.82, color: '#ffffff',
      });
      snowmanHeads.push({
        pos: new THREE.Vector3(base.x, 1.08, base.z),
        sx: 0.52, sy: 0.50, sz: 0.52, color: '#ffffff',
      });
      const face = plotWorld(plot, side * 5.5, HOUSE_FRONT_Z - 1.13, 1.08);
      carrots.push({
        pos: face, ry: plot.rotY + Math.PI, rx: Math.PI / 2,
        order: 'YXZ', sx: 0.8, sy: 0.8, sz: 0.8, color: '#ef7d1a',
      });
      scarves.push({
        pos: new THREE.Vector3(base.x, 0.86, base.z),
        ry: plot.rotY, sx: 0.58, sy: 0.13, sz: 0.58,
        color: CHRISTMAS_COLORS[plot.num % CHRISTMAS_COLORS.length],
      });
      seasonalStats.snowmen++;
      seasonalCollisionCircles.push({ x: base.x, z: base.z, r: 0.55, cellKey: cell.key });
    }
  }
  yield;
  for (const lamp of cell.lamps) {
    const inPark = Math.abs(lamp.x) <= TOWN_PLAZA.halfX &&
      Math.abs(lamp.z) <= TOWN_PLAZA.halfZ;
    const ry = inPark ? Math.atan2(-lamp.x, -lamp.z) : 0;
    wreaths.push({
      pos: new THREE.Vector3(lamp.x, 2.48, lamp.z),
      ry, sx: 0.92, sy: 0.92, sz: 0.92, color: '#1d7042',
    });
    bows.push({
      pos: new THREE.Vector3(
        lamp.x + Math.sin(ry) * 0.10, 2.10,
        lamp.z + Math.cos(ry) * 0.10),
      ry, sx: 0.30, sy: 0.14, sz: 0.08, color: '#c62828',
    });
    seasonalStats.wreaths++;
    seasonalStats.lampDecor++;
    for (let i = 0; i < 14; i++) {
      const t = i / 13, a = t * Math.PI * 4;
      bulbs.push({
        pos: new THREE.Vector3(
          lamp.x + Math.sin(a) * 0.17, 0.55 + t * 2.35,
          lamp.z + Math.cos(a) * 0.17),
        sx: 0.09, sy: 0.09, sz: 0.09,
        color: CHRISTMAS_COLORS[(i + Math.trunc(lamp.x + lamp.z)) %
          CHRISTMAS_COLORS.length],
      });
    }
  }
  for (const stall of cell.stalls || []) {
    const c = Math.cos(stall.rotY), s = Math.sin(stall.rotY);
    const local = (lx, ly, lz) => new THREE.Vector3(
      stall.x + lx * c + lz * s, ly, stall.z - lx * s + lz * c);
    snowBoxes.push({
      pos: local(0, 2.42, 0), ry: stall.rotY, rx: 0.16, order: 'YXZ',
      sx: 2.86, sy: 0.13, sz: 1.86, color: '#ffffff',
    });
    wreaths.push({
      pos: local(-0.92, 1.55, 0.62), ry: stall.rotY,
      sx: 0.78, sy: 0.78, sz: 0.78, color: '#1d7042',
    });
    bows.push({
      pos: local(-0.92, 1.22, 0.70), ry: stall.rotY,
      sx: 0.26, sy: 0.12, sz: 0.07, color: '#c62828',
    });
    seasonalStats.wreaths++;
    seasonalStats.stallDecor++;
    bulbs.push(...seasonalGarlandItems(
      local(-1.32, 2.28, 0.88), local(1.32, 2.28, 0.88),
      0.28, 16, stall.x + stall.z, 0.105));
    seasonalStats.garlands++;
  }
  for (const tree of cell.trees) {
    const inPark = Math.abs(tree.x) <= TOWN_PLAZA.halfX &&
      Math.abs(tree.z) <= TOWN_PLAZA.halfZ;
    const v = treeVariant(tree.x, tree.z, tree.streetId);
    const crownY = (v.species.trunkH + v.species.crownLift) * v.scale;
    const crownR = v.species.crown[0] * v.scale * 0.82;
    const count = inPark ? 26 : 12;
    for (let i = 0; i < count; i++) {
      const a = i * 2.399963 + seasonalRnd(i + tree.x) * 0.5;
      const yy = crownY - v.species.crown[1] * v.scale * 0.42 +
        seasonalRnd(i * 7 + tree.z) * v.species.crown[1] * v.scale * 0.9;
      const rr = crownR * (0.72 + seasonalRnd(i * 11 + tree.x) * 0.34);
      const item = {
        pos: new THREE.Vector3(
          tree.x + Math.sin(a) * rr, yy, tree.z + Math.cos(a) * rr),
        sx: inPark ? 0.13 : 0.10, sy: inPark ? 0.13 : 0.10,
        sz: inPark ? 0.13 : 0.10,
        color: CHRISTMAS_COLORS[(i + Math.trunc(tree.x)) %
          CHRISTMAS_COLORS.length],
      };
      if (i % 2 === 0) bulbs.push(item); else ornaments.push(item);
    }
    snowBoxes.push({
      pos: new THREE.Vector3(tree.x,
        crownY + v.species.crown[1] * v.scale * 0.48, tree.z),
      sx: crownR * 1.15, sy: 0.18, sz: crownR * 1.15,
      color: '#ffffff',
    });
    if (inPark) seasonalStats.parkTreeDecor++;
  }
  yield;
  addInstanced(g, gableRoofGeo(),
    sharedMat('#ffffff', { side: THREE.DoubleSide, roughness: 0.66 }),
    snowRoofs, { castShadow: false });
  addInstanced(g, unitBoxGeo(),
    sharedMat('#ffffff', { roughness: 0.66 }), snowBoxes,
    { castShadow: false });
  addInstanced(g, unitBoxGeo(), seasonalSnowMat(), frontSnow,
    { castShadow: false });
  addInstanced(g, seasonalWreathGeo(),
    sharedMat('#ffffff', { roughness: 0.85 }), wreaths,
    { castShadow: false });
  addInstanced(g, unitBoxGeo(),
    sharedMat('#ffffff', { roughness: 0.65 }), bows,
    { castShadow: false });
  addInstanced(g, seasonalSphereGeo(),
    sharedMat('#ffffff', { roughness: 0.62 }), snowmanBodies,
    { castShadow: false });
  addInstanced(g, seasonalSphereGeo(),
    sharedMat('#ffffff', { roughness: 0.62 }), snowmanHeads,
    { castShadow: false });
  addInstanced(g, sharedGeo('seasonal-carrot', () =>
    new THREE.ConeGeometry(0.055, 0.34, 10)),
  sharedMat('#ffffff', { roughness: 0.55 }), carrots,
  { castShadow: false });
  addInstanced(g, unitBoxGeo(),
    sharedMat('#ffffff', { roughness: 0.8 }), scarves,
    { castShadow: false });
  addSeasonalOrnaments(g, ornaments);
  addSeasonalBulbs(g, bulbs);
  if (seasonalStats && !seasonalStats.builtCells.includes(cell.key)) {
    seasonalStats.builtCells.push(cell.key);
  }
  return true;
}
function queueChristmasCellDecor(cell, distance) {
  // 撮影ステージでは季節飾りの区画詳細を読み込まない。
  if (PHOTO_STAGE) return;
  if (seasonalStage !== 'christmas' || cell.seasonalBuilt ||
      cell.seasonalQueued) return;
  cell.seasonalQueued = true;
  if (seasonalStats && !seasonalStats.queuedCells.includes(cell.key)) {
    seasonalStats.queuedCells.push(cell.key);
  }
  queueAsset({
    id: 'town:seasonal:' + cell.key, manifestId: 'seasonal:christmas',
    distance, loadRadius: QUALITY.detailRadius + 4, position: cell.center,
    label: cell.streetName + 'のクリスマス飾り', cache: false,
    meta: { kind: 'seasonal', cellKey: cell.key },
    onCancel: () => { cell.seasonalQueued = false; },
    load: function* () {
      try {
        yield* buildChristmasCellDecor(cell);
        cell.seasonalBuilt = true;
        return true;
      } finally {
        cell.seasonalQueued = false;
      }
    },
  });
}
// ---- お正月ステージ (1月1日〜7日) ----
// 門松と家の注連縄は部品ごとに共通ジオメトリへまとめ、区画ごとに
// InstancedMesh で出す (全戸分でも描画コールは部品の数だけ)。
// 門松は門の入口に大きめに置き、通りから見えるようにする。
// 公園の飾り (注連縄門・大きな門松・紅白幕・看板・鏡餅・凧) は
// buildNewYearBase が先に出す。室内には何も出さない。
function newYearCutStalkGeo(rTop, rBottom, h, drop) {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, 7, 1);
  geo.translate(0, h / 2, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    // 切り口は手前 (-z) が低く、奥が高い斜めにする。
    const plane = h - ((pos.getZ(i) + rTop) / (2 * rTop)) * drop;
    if (pos.getY(i) > plane) pos.setY(i, plane);
  }
  geo.computeVertexNormals();
  return geo;
}
function newYearBambooGeo() {
  return sharedGeo('newyear-bamboo', () => {
    const stalk = (h, x, z, drop) => {
      const cut = newYearCutStalkGeo(0.052, 0.06, h, drop);
      // 節の輪 (少し太い短い円柱) を高さの約6割に付ける。
      const node = new THREE.CylinderGeometry(0.058, 0.058, 0.045, 7);
      node.translate(0, h * 0.58, 0);
      const merged = mergeGeometries([cut, node]);
      merged.translate(x, 0, z);
      return merged;
    };
    // 定番の3本組: 中央が一番高く、左右が一段ずつ低い。
    return mergeGeometries([
      stalk(1.42, 0, 0.03, 0.10),
      stalk(1.24, -0.088, -0.045, 0.09),
      stalk(1.08, 0.088, -0.045, 0.08),
    ]);
  });
}
function newYearKadomatsuBaseGeo() {
  return sharedGeo('newyear-kadomatsu-base', () => {
    const g = new THREE.CylinderGeometry(0.185, 0.205, 0.17, 10);
    g.translate(0, 0.085, 0);
    return g;
  });
}
function newYearKadomatsuBandGeo() {
  return sharedGeo('newyear-kadomatsu-band', () => {
    const g = new THREE.CylinderGeometry(0.148, 0.152, 0.07, 9);
    g.translate(0, 0.66, 0);
    return g;
  });
}
function newYearPineGeo() {
  return sharedGeo('newyear-pine', () =>
    new THREE.ConeGeometry(0.17, 0.6, 7));
}
function newYearPlumBranchGeo() {
  return sharedGeo('newyear-plum-branch', () => {
    const g = new THREE.CylinderGeometry(0.011, 0.017, 0.52, 5);
    g.translate(0, 0.26, 0);
    return g;
  });
}
function newYearPlumGeo() {
  return sharedGeo('newyear-plum', () =>
    new THREE.SphereGeometry(0.5, 6, 5));
}
function newYearTasselStemGeo() {
  return sharedGeo('newyear-tassel-stem', () =>
    new THREE.CylinderGeometry(0.028, 0.028, 0.14, 6));
}
function newYearTasselGeo() {
  return sharedGeo('newyear-tassel', () =>
    new THREE.ConeGeometry(0.095, 0.44, 7));
}
function newYearDaidaiLeafGeo() {
  return sharedGeo('newyear-daidai-leaf', () =>
    new THREE.ConeGeometry(0.055, 0.16, 6));
}
// 家の玄関用の注連縄: ドア幅に合わせた小さな弧 (両端が高く中央が垂れる)。
function newYearHouseShimenawaRopeGeo() {
  return sharedGeo('newyear-house-shimenawa-rope', () => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.98, 0, 0),
      new THREE.Vector3(0, -0.30, 0),
      new THREE.Vector3(0.98, 0, 0));
    return new THREE.TubeGeometry(curve, 12, 0.06, 7);
  });
}
// 家用の紙垂: 上下2枚をくの字に折った形を1つのジオメトリにまとめる。
function newYearHouseShideGeo() {
  return sharedGeo('newyear-house-shide', () => {
    const upper = new THREE.BoxGeometry(0.085, 0.17, 0.012);
    upper.rotateX(0.45);
    upper.translate(0, -0.085, 0);
    const lower = new THREE.BoxGeometry(0.085, 0.17, 0.012);
    lower.rotateX(-0.45);
    lower.translate(0, -0.235, 0);
    return mergeGeometries([upper, lower]);
  });
}
// 提灯: 球を少し潰し、上下に口金を付けた形を1つにまとめる。
function newYearLanternGeo() {
  return sharedGeo('newyear-lantern', () => {
    const body = new THREE.SphereGeometry(0.17, 10, 8);
    body.scale(1, 0.82, 1);
    const top = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 8);
    top.translate(0, 0.155, 0);
    const bottom = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 8);
    bottom.translate(0, -0.155, 0);
    return mergeGeometries([body, top, bottom]);
  });
}
function buildShimenawaGate(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const wood = sharedMat('#7a5a38', { roughness: 0.85 });
  const up = new THREE.Vector3(0, 1, 0);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(
      sharedGeo('newyear-gate-post', () =>
        new THREE.CylinderGeometry(0.09, 0.11, 3.0, 8)), wood);
    post.position.set(side * 2.9, 1.5, 0);
    post.castShadow = true;
    g.add(post);
    const w = new THREE.Vector3(side * 2.9, 0, 0)
      .applyAxisAngle(up, ry).add(new THREE.Vector3(x, 0, z));
    seasonalCollisionCircles.push({ x: w.x, z: w.z, r: 0.18 });
  }
  // 注連縄: 両端から中央へ垂れる太縄に、房と紙垂を下げる。
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-2.9, 2.86, 0),
    new THREE.Vector3(0, 2.02, 0),
    new THREE.Vector3(2.9, 2.86, 0));
  const rope = new THREE.Mesh(
    sharedGeo('newyear-shimenawa-rope', () =>
      new THREE.TubeGeometry(curve, 16, 0.085, 7)),
    sharedMat('#c9a86a', { roughness: 0.95 }));
  rope.castShadow = true;
  g.add(rope);
  const tasselMat = sharedMat('#b8934f', { roughness: 0.95 });
  for (const t of [0.25, 0.5, 0.75]) {
    const p = curve.getPoint(t);
    const stem = new THREE.Mesh(newYearTasselStemGeo(), tasselMat);
    stem.position.set(p.x, p.y - 0.10, p.z);
    g.add(stem);
    const tassel = new THREE.Mesh(newYearTasselGeo(), tasselMat);
    tassel.position.set(p.x, p.y - 0.39, p.z);
    g.add(tassel);
  }
  const shideMat = sharedMat('#f7f5ee', {
    roughness: 0.6, side: THREE.DoubleSide,
  });
  for (const t of [0.12, 0.38, 0.62, 0.88]) {
    const p = curve.getPoint(t);
    const shide = new THREE.Group();
    shide.position.set(p.x, p.y - 0.06, p.z);
    const upper = new THREE.Mesh(
      sharedGeo('newyear-shide', () =>
        new THREE.BoxGeometry(0.085, 0.17, 0.012)), shideMat);
    upper.position.y = -0.085;
    upper.rotation.x = 0.45;
    const lower = new THREE.Mesh(
      sharedGeo('newyear-shide', () =>
        new THREE.BoxGeometry(0.085, 0.17, 0.012)), shideMat);
    lower.position.y = -0.235;
    lower.rotation.x = -0.45;
    shide.add(upper);
    shide.add(lower);
    g.add(shide);
  }
  // 提灯: 縄の下に赤提灯を5つ下げ、入口を目立たせる。
  const lanternMat = sharedMat('#d23c2e', { roughness: 0.5 });
  const dropMat = sharedMat('#3a2e22', { roughness: 0.8 });
  for (const t of [0.18, 0.34, 0.5, 0.66, 0.82]) {
    const p = curve.getPoint(t);
    const drop = new THREE.Mesh(
      sharedGeo('newyear-lantern-drop', () =>
        new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5)), dropMat);
    drop.position.set(p.x, p.y - 0.16, p.z);
    g.add(drop);
    const lantern = new THREE.Mesh(newYearLanternGeo(), lanternMat);
    lantern.position.set(p.x, p.y - 0.42, p.z);
    lantern.castShadow = true;
    g.add(lantern);
    if (seasonalStats) seasonalStats.lanterns++;
  }
  parent.add(g);
  if (seasonalStats) seasonalStats.shimenawa++;
  return g;
}
function buildKagamiMochi(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  // 三方 (台) の上に大小2段の鏡餅と橙。
  g.add(box(0.68, 0.06, 0.68, '#8a5a33', 0, 0.33, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(box(0.07, 0.30, 0.07, '#8a5a33', sx * 0.26, 0.15, sz * 0.26));
    }
  }
  const mochiMat = sharedMat('#fdfdf8', { roughness: 0.45 });
  const lower = new THREE.Mesh(seasonalSphereGeo(), mochiMat);
  lower.scale.set(0.56, 0.32, 0.56);
  lower.position.y = 0.51;
  lower.castShadow = true;
  g.add(lower);
  const upper = new THREE.Mesh(seasonalSphereGeo(), mochiMat);
  upper.scale.set(0.40, 0.24, 0.40);
  upper.position.y = 0.76;
  upper.castShadow = true;
  g.add(upper);
  const daidai = new THREE.Mesh(seasonalBulbGeo(),
    sharedMat('#f08c1e', { roughness: 0.5 }));
  daidai.scale.setScalar(0.15);
  daidai.position.y = 0.93;
  g.add(daidai);
  const leaf = new THREE.Mesh(
    sharedGeo('newyear-daidai-leaf', () =>
      new THREE.ConeGeometry(0.055, 0.16, 6)),
    sharedMat('#2e7d32', { roughness: 0.7 }));
  leaf.rotation.z = -0.7;
  leaf.position.set(0.05, 1.01, 0);
  g.add(leaf);
  parent.add(g);
  seasonalCollisionCircles.push({ x, z, r: 0.5 });
  if (seasonalStats) seasonalStats.kagamiMochi++;
  return g;
}
function buildNewYearKite(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  // 展示台の支柱と横木。
  const poleMat = sharedMat('#6e4a2e', { roughness: 0.9 });
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(
      sharedGeo('newyear-kite-pole', () =>
        new THREE.CylinderGeometry(0.032, 0.038, 1.45, 6)), poleMat);
    pole.position.set(side * 0.42, 0.74, 0.18);
    pole.rotation.x = 0.18;
    g.add(pole);
  }
  g.add(box(0.95, 0.05, 0.05, '#6e4a2e', 0, 1.42, 0.16));
  const kite = new THREE.Group();
  kite.position.set(0, 1.18, -0.02);
  kite.rotation.x = -0.30;
  g.add(kite);
  kite.add(box(0.95, 1.25, 0.03, '#f5f1e6', 0, 0, 0));
  const sun = new THREE.Mesh(
    sharedGeo('newyear-kite-sun', () =>
      new THREE.CircleGeometry(0.29, 20)),
    sharedMat('#d23c2e', { roughness: 0.55 }));
  sun.position.set(0, 0.20, 0.018);
  kite.add(sun);
  kite.add(box(0.95, 0.24, 0.036, '#20548c', 0, -0.44, 0));
  for (const e of [-1, 1]) {
    kite.add(box(0.045, 1.25, 0.036, '#2b3a4a', e * 0.452, 0, 0));
    kite.add(box(0.95, 0.045, 0.036, '#2b3a4a', 0, e * 0.602, 0));
  }
  // 尾: 白と赤の小片を交互に垂らす (静止した飾り)。
  for (let i = 0; i < 5; i++) {
    const seg = box(0.17, 0.10, 0.012, i % 2 ? '#d23c2e' : '#f5f1e6',
      Math.sin(i * 0.7) * 0.10, -0.72 - i * 0.12, 0.05 + i * 0.04);
    seg.rotation.set(0.25, i % 2 ? 0.5 : -0.5, 0.15);
    kite.add(seg);
  }
  parent.add(g);
  seasonalCollisionCircles.push({ x, z, r: 0.55 });
  if (seasonalStats) seasonalStats.kites++;
  return g;
}
// 広場用の大きな門松: 家の門松と同じ部品ジオメトリを通常メッシュで
// 組む (基数が少ないので InstancedMesh にはしない)。
function buildKadomatsuUnit(parent, x, z, ry, scale) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  g.scale.setScalar(scale);
  const base = new THREE.Mesh(newYearKadomatsuBaseGeo(),
    sharedMat('#c8a165', { roughness: 0.9 }));
  base.castShadow = true;
  g.add(base);
  g.add(new THREE.Mesh(newYearKadomatsuBandGeo(),
    sharedMat('#a33327', { roughness: 0.7 })));
  const bamboo = new THREE.Mesh(newYearBambooGeo(),
    sharedMat('#7fae4c', { roughness: 0.55 }));
  bamboo.castShadow = true;
  g.add(bamboo);
  const pineMat = sharedMat('#256b41', { roughness: 0.85 });
  [-0.85, 0, 0.85].forEach((a) => {
    const pine = new THREE.Mesh(newYearPineGeo(), pineMat);
    pine.position.set(Math.sin(a) * 0.14, 0.52, Math.cos(a) * 0.14);
    pine.rotation.order = 'YXZ';
    pine.rotation.y = a;
    pine.rotation.x = 0.5;
    g.add(pine);
  });
  const branchA = Math.PI - 0.55;
  const branch = new THREE.Mesh(newYearPlumBranchGeo(),
    sharedMat('#5a4632', { roughness: 0.9 }));
  branch.position.set(Math.sin(branchA) * 0.10, 0.78,
    Math.cos(branchA) * 0.10);
  branch.rotation.order = 'YXZ';
  branch.rotation.y = branchA;
  branch.rotation.x = 0.42;
  g.add(branch);
  const bDir = new THREE.Vector3(
    Math.sin(branchA) * Math.sin(0.42), Math.cos(0.42),
    Math.cos(branchA) * Math.sin(0.42));
  const PLUM_TONES = ['#f4a9c0', '#ffffff', '#e5534b', '#f4a9c0'];
  [0.35, 0.58, 0.8, 0.98].forEach((f, i) => {
    const plum = new THREE.Mesh(newYearPlumGeo(),
      sharedMat(PLUM_TONES[i % PLUM_TONES.length], { roughness: 0.5 }));
    const len = 0.52 * f;
    plum.position.set(
      Math.sin(branchA) * 0.10 + bDir.x * len,
      0.78 + bDir.y * len,
      Math.cos(branchA) * 0.10 + bDir.z * len);
    plum.scale.setScalar(0.055);
    g.add(plum);
  });
  parent.add(g);
  seasonalCollisionCircles.push({ x, z, r: 0.30 * scale });
  if (seasonalStats) seasonalStats.plazaKadomatsu++;
  return g;
}
let kohakuTextureCache = null;
function kohakuStripeTexture() {
  if (kohakuTextureCache) return kohakuTextureCache;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const stripes = 16;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? '#f7f5ee' : '#d23c2e';
    ctx.fillRect(Math.floor(i * canvas.width / stripes), 0,
      Math.ceil(canvas.width / stripes) + 1, canvas.height);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, 0, canvas.width, 10);
  kohakuTextureCache = new THREE.CanvasTexture(canvas);
  kohakuTextureCache.colorSpace = THREE.SRGBColorSpace;
  return kohakuTextureCache;
}
// 紅白幕: 柱3本と横木に、紅白の縦縞の幕を張る。
function buildKohakuCurtain(parent, x, z, ry, length) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const postMat = sharedMat('#6e4a2e', { roughness: 0.9 });
  for (const px of [-length / 2, 0, length / 2]) {
    const post = new THREE.Mesh(
      sharedGeo('newyear-kohaku-post', () =>
        new THREE.CylinderGeometry(0.045, 0.055, 1.95, 7)), postMat);
    post.position.set(px, 0.975, 0);
    post.castShadow = true;
    g.add(post);
  }
  const barGeo = new THREE.CylinderGeometry(0.03, 0.03, length, 6);
  barGeo.rotateZ(Math.PI / 2);
  const bar = new THREE.Mesh(barGeo, postMat);
  bar.position.y = 1.9;
  g.add(bar);
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.95, 0.03),
    new THREE.MeshStandardMaterial({
      map: kohakuStripeTexture(), roughness: 0.85,
      side: THREE.DoubleSide,
    }));
  panel.position.y = 1.38;
  panel.castShadow = true;
  g.add(panel);
  parent.add(g);
  // 幕をすり抜けないよう、柱と幕の下に当たり判定を並べる。
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let d = -length / 2 + 0.7; d < length / 2; d += 1.4) {
    seasonalCollisionCircles.push({
      x: x + d * c, z: z - d * s, r: 0.8,
    });
  }
  if (seasonalStats) seasonalStats.kohaku++;
  return g;
}
// 空の凧: 広場の空に揚げたままの凧 (静止)。糸は地面の糸巻きまで引く。
function buildSkyKite(parent, x, y, z, ry, anchor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.rotation.x = -0.42;
  g.add(box(1.5, 1.95, 0.03, '#f5f1e6', 0, 0, 0));
  const sun = new THREE.Mesh(
    sharedGeo('newyear-skykite-sun', () =>
      new THREE.CircleGeometry(0.45, 20)),
    sharedMat('#d23c2e', { roughness: 0.55 }));
  sun.position.set(0, 0.32, 0.018);
  g.add(sun);
  g.add(box(1.5, 0.38, 0.036, '#20548c', 0, -0.68, 0));
  for (const e of [-1, 1]) {
    g.add(box(0.06, 1.95, 0.036, '#2b3a4a', e * 0.72, 0, 0));
    g.add(box(1.5, 0.06, 0.036, '#2b3a4a', 0, e * 0.945, 0));
  }
  for (let i = 0; i < 6; i++) {
    const seg = box(0.26, 0.15, 0.012, i % 2 ? '#d23c2e' : '#f5f1e6',
      Math.sin(i * 0.7) * 0.16, -1.12 - i * 0.19, 0.08 + i * 0.05);
    seg.rotation.set(0.25, i % 2 ? 0.5 : -0.5, 0.15);
    g.add(seg);
  }
  parent.add(g);
  const from = new THREE.Vector3(x, y - 1.1, z);
  const to = new THREE.Vector3(anchor.x, 0.12, anchor.z);
  const dir = to.clone().sub(from);
  const len = dir.length();
  const string = new THREE.Mesh(
    sharedGeo('newyear-skykite-string', () =>
      new THREE.CylinderGeometry(0.012, 0.012, 1, 5)),
    sharedMat('#9a938a', { roughness: 0.8 }));
  string.scale.y = len;
  string.position.copy(from).add(to).multiplyScalar(0.5);
  string.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(string);
  const spool = new THREE.Mesh(
    sharedGeo('newyear-skykite-spool', () =>
      new THREE.CylinderGeometry(0.09, 0.09, 0.3, 8)),
    sharedMat('#6e4a2e', { roughness: 0.9 }));
  spool.position.set(anchor.x, 0.15, anchor.z);
  spool.rotation.z = 0.5;
  parent.add(spool);
  seasonalCollisionCircles.push({ x: anchor.x, z: anchor.z, r: 0.2 });
  if (seasonalStats) seasonalStats.skyKites++;
  return g;
}
let newYearSignTextureCache = null;
function newYearSignTexture() {
  if (newYearSignTextureCache) return newYearSignTextureCache;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 440;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fdf6e3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#b02a20';
  ctx.lineWidth = 18;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);
  ctx.lineWidth = 5;
  ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#b02a20';
  ctx.font = 'bold 185px "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
  ctx.fillText('謹賀新年', canvas.width / 2, 185);
  ctx.fillStyle = '#5a4632';
  ctx.font = '58px "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
  ctx.fillText('あけましておめでとうございます', canvas.width / 2, 345);
  newYearSignTextureCache = new THREE.CanvasTexture(canvas);
  newYearSignTextureCache.colorSpace = THREE.SRGBColorSpace;
  return newYearSignTextureCache;
}
// 謹賀新年の立て看板: 柱2本と板に文字面を貼る。
function buildNewYearSign(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const postMat = sharedMat('#6e4a2e', { roughness: 0.9 });
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const px of [-1.55, 1.55]) {
    const post = new THREE.Mesh(
      sharedGeo('newyear-sign-post', () =>
        new THREE.BoxGeometry(0.14, 2.3, 0.14)), postMat);
    post.position.set(px, 1.15, 0);
    post.castShadow = true;
    g.add(post);
    seasonalCollisionCircles.push({
      x: x + px * c, z: z - px * s, r: 0.16,
    });
  }
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 1.55, 0.07),
    sharedMat('#fdf6e3', { roughness: 0.8 }));
  board.position.y = 1.62;
  board.castShadow = true;
  g.add(board);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(3.38, 1.45),
    new THREE.MeshStandardMaterial({
      map: newYearSignTexture(), roughness: 0.8,
    }));
  face.position.set(0, 1.62, 0.045);
  g.add(face);
  parent.add(g);
  if (seasonalStats) seasonalStats.signs++;
  return g;
}
function buildNewYearBase(parent) {
  seasonalStats = {
    stage: 'newyear', kadomatsu: 0, shimenawa: 0, kagamiMochi: 0,
    kites: 0, builtCells: [], queuedCells: [],
    houseShimenawa: 0, plazaKadomatsu: 0, kohaku: 0, skyKites: 0,
    signs: 0, lanterns: 0,
  };
  const g = new THREE.Group();
  g.name = 'newyear-stage';
  parent.add(g);
  seasonalGroup = g;
  // 公園の東西の入口に大きな注連縄を渡す。
  buildShimenawaGate(g,
    TOWN_PLAZA.x + TOWN_PLAZA.halfX - 1.4, TOWN_PLAZA.z, Math.PI / 2);
  buildShimenawaGate(g,
    TOWN_PLAZA.x - TOWN_PLAZA.halfX + 1.4, TOWN_PLAZA.z, Math.PI / 2);
  // 入口の両脇に大きな門松を通路に向けて立てる。
  buildKadomatsuUnit(g, 22.5, 3.6, 0, 2.3);
  buildKadomatsuUnit(g, 22.5, -3.6, Math.PI, 2.3);
  buildKadomatsuUnit(g, -22.5, 3.6, 0, 2.3);
  buildKadomatsuUnit(g, -22.5, -3.6, Math.PI, 2.3);
  // 東西の通路の両側 (円盤の外側) に紅白幕を張る。
  buildKohakuCurtain(g, 17.25, 3.3, 0, 8.5);
  buildKohakuCurtain(g, 17.25, -3.3, 0, 8.5);
  buildKohakuCurtain(g, -17.25, 3.3, 0, 8.5);
  buildKohakuCurtain(g, -17.25, -3.3, 0, 8.5);
  // 謹賀新年の看板を東西の入口の脇に、外向きに立てる。
  buildNewYearSign(g, 23.4, -5.6, Math.PI / 2);
  buildNewYearSign(g, -23.4, 5.6, -Math.PI / 2);
  // 鏡餅と凧は十字路・噴水・ベンチ・木・街灯と重ならない四隅寄りに。
  buildKagamiMochi(g, 8.2, 11.8, Math.atan2(-8.2, -11.8));
  buildKagamiMochi(g, -8.2, -11.8, Math.atan2(8.2, 11.8));
  buildNewYearKite(g, -8.2, 11.8, Math.atan2(8.2, -11.8));
  buildNewYearKite(g, 8.2, -11.8, Math.atan2(-8.2, 11.8));
  // 南北の通路の突き当たりに大きな鏡餅を飾る。
  const bigMochiA = buildKagamiMochi(g, 0, 15.4, Math.PI);
  bigMochiA.scale.setScalar(2.1);
  seasonalCollisionCircles.push({ x: 0, z: 15.4, r: 1.15 });
  const bigMochiB = buildKagamiMochi(g, 0, -15.4, 0);
  bigMochiB.scale.setScalar(2.1);
  seasonalCollisionCircles.push({ x: 0, z: -15.4, r: 1.15 });
  // 空に凧を揚げる (静止した飾り。糸は地面の糸巻きまで引く)。
  buildSkyKite(g, -9, 14.5, -5, 0.4, { x: -4.5, z: -2 });
  buildSkyKite(g, 11, 16, 3, -0.5, { x: 15, z: 5.5 });
  buildSkyKite(g, 0, 15, 9.5, 0.1, { x: 4, z: 12 });
  return g;
}
function* buildNewYearCellDecor(cell) {
  if (!seasonalGroup || seasonalStage !== 'newyear') return;
  // 途中で取り消された／失敗した再試行でも、作りかけの飾りと
  // 当たり判定を二重に積まない (クリスマス区画飾りと同じ扱い)。
  if (cell.seasonalGroup) {
    seasonalGroup.remove(cell.seasonalGroup);
    disposeGroup(cell.seasonalGroup);
    cell.seasonalGroup = null;
  }
  seasonalCollisionCircles = seasonalCollisionCircles
    .filter((c) => c.cellKey !== cell.key);
  const g = new THREE.Group();
  g.name = 'newyear-cell:' + cell.key;
  cell.seasonalGroup = g;
  seasonalGroup.add(g);
  const bamboo = [], bases = [], bands = [], pines = [];
  const branches = [], plums = [];
  const houseRopes = [], houseTasselStems = [], houseTassels = [];
  const houseShides = [], houseDaidais = [], houseLeaves = [];
  const BAMBOO_TONES = ['#7fae4c', '#74a245', '#88b657'];
  const PINE_TONES = ['#1e5c38', '#256b41', '#1a5231'];
  const PLUM_TONES = ['#f4a9c0', '#ffffff', '#e5534b', '#f4a9c0'];
  // 門松は門の入口 (敷地前面の生垣の内側) に大きめに置く。玄関脇では
  // 家の周りの植木に隠れて通りから見えなかったため、敷石の道の
  // 入口両脇へ移した。生垣 (高さ約1m) より高くし、通り側から
  // はっきり見えるようにする。敷石の道 (|x|<0.65) と門柱
  // (±1.18) には重ねない。
  const KADO = 1.45;
  for (const plot of cell.plots) {
    for (const sideSign of [-1, 1]) {
      const anchor = plotWorld(plot, sideSign * 1.62,
        -plot.lotFront + 0.45, 0);
      const c = Math.cos(plot.rotY), s = Math.sin(plot.rotY);
      const local = (ox, oz, y) => new THREE.Vector3(
        anchor.x + ox * c + oz * s, y, anchor.z - ox * s + oz * c);
      const tone = BAMBOO_TONES[
        (plot.num + (sideSign > 0 ? 1 : 0)) % BAMBOO_TONES.length];
      bamboo.push({ pos: anchor, ry: plot.rotY, sx: KADO, sy: KADO, sz: KADO, color: tone });
      bases.push({ pos: anchor, ry: plot.rotY, sx: KADO, sy: KADO, sz: KADO, color: '#c8a165' });
      bands.push({ pos: anchor, ry: plot.rotY, sx: KADO, sy: KADO, sz: KADO, color: '#a33327' });
      // 松は竹の背面と両脇に3本、外向きに傾けて広げる。
      [-0.85, 0, 0.85].forEach((a, i) => {
        pines.push({
          pos: local(Math.sin(a) * 0.14 * KADO, Math.cos(a) * 0.14 * KADO, 0.52 * KADO),
          ry: plot.rotY + a, rx: 0.5, order: 'YXZ',
          sx: KADO, sy: KADO, sz: KADO,
          color: PINE_TONES[(plot.num + i) % PINE_TONES.length],
        });
      });
      // 梅は手前右の枝に。枝の向きに沿って花を付ける。
      const branchA = Math.PI - 0.55;
      const bDir = new THREE.Vector3(
        Math.sin(branchA) * Math.sin(0.42), Math.cos(0.42),
        Math.cos(branchA) * Math.sin(0.42));
      const bBase = { ox: Math.sin(branchA) * 0.10 * KADO, oz: Math.cos(branchA) * 0.10 * KADO };
      branches.push({
        pos: local(bBase.ox, bBase.oz, 0.78 * KADO),
        ry: plot.rotY + branchA, rx: 0.42, order: 'YXZ',
        sx: KADO, sy: KADO, sz: KADO,
      });
      [0.35, 0.58, 0.8, 0.98].forEach((f, i) => {
        const len = 0.52 * KADO * f;
        plums.push({
          pos: local(
            bBase.ox + bDir.x * len + (seasonalRnd(plot.num * 7 + i) - 0.5) * 0.05,
            bBase.oz + bDir.z * len + (seasonalRnd(plot.num * 13 + i) - 0.5) * 0.05,
            0.78 * KADO + bDir.y * len),
          sx: 0.055 * KADO, sy: 0.055 * KADO, sz: 0.055 * KADO,
          color: PLUM_TONES[(plot.num + i) % PLUM_TONES.length],
        });
      });
      seasonalCollisionCircles.push({
        x: anchor.x, z: anchor.z, r: 0.30 * KADO, cellKey: cell.key,
      });
      if (seasonalStats) seasonalStats.kadomatsu++;
    }
    // 家の注連縄: 玄関ドアの上、看板の下端に沿って縄を渡し、房・
    // 紙垂・橙を下げる。看板 (ドアの真上) と重ならないよう、縄の
    // 高さは看板の下端から決める (看板位置の計算は詳細表示と同じ)。
    // 縄の垂れは浅くし、飾りがドアの上部に収まるようにする。
    const frontZ = HOUSE_FRONT_Z - 0.30;
    const houseData = state.rooms[plot.id];
    const signY = clamp(houseShapeOf(houseData).floorHeights[0] - 0.62,
      2.55, BUILDING_ANCHORS.sign.y);
    const ropeY = signY - BUILDING_ANCHORS.sign.h / 2 + 0.06;
    const SAG = 0.45;
    houseRopes.push({
      pos: plotWorld(plot, 0, frontZ, ropeY), ry: plot.rotY,
      sx: 1, sy: SAG, sz: 1, color: '#c9a86a',
    });
    const curvePt = (t) => ({
      x: 0.98 * (2 * t - 1), y: -0.6 * t * (1 - t) * SAG,
    });
    for (const t of [0.28, 0.5, 0.72]) {
      const p = curvePt(t);
      houseTasselStems.push({
        pos: plotWorld(plot, p.x, frontZ, ropeY + p.y - 0.09),
        ry: plot.rotY, sx: 0.85, sy: 0.85, sz: 0.85, color: '#b8934f',
      });
      houseTassels.push({
        pos: plotWorld(plot, p.x, frontZ, ropeY + p.y - 0.34),
        ry: plot.rotY, sx: 0.85, sy: 0.85, sz: 0.85, color: '#b8934f',
      });
    }
    for (const t of [0.1, 0.38, 0.62, 0.9]) {
      const p = curvePt(t);
      houseShides.push({
        pos: plotWorld(plot, p.x, frontZ, ropeY + p.y - 0.05),
        ry: plot.rotY, sx: 1.15, sy: 1.15, sz: 1.15, color: '#f7f5ee',
      });
    }
    houseDaidais.push({
      pos: plotWorld(plot, 0, frontZ, ropeY + 0.06),
      sx: 0.15, sy: 0.15, sz: 0.15, color: '#f08c1e',
    });
    houseLeaves.push({
      pos: plotWorld(plot, 0.05, frontZ, ropeY + 0.13),
      ry: plot.rotY, rz: -0.7, sx: 0.8, sy: 0.8, sz: 0.8,
      color: '#2e7d32',
    });
    if (seasonalStats) seasonalStats.houseShimenawa++;
  }
  yield;
  addInstanced(g, newYearBambooGeo(),
    sharedMat('#ffffff', { roughness: 0.55 }), bamboo, { castShadow: false });
  addInstanced(g, newYearKadomatsuBaseGeo(),
    sharedMat('#ffffff', { roughness: 0.9 }), bases, { castShadow: false });
  addInstanced(g, newYearKadomatsuBandGeo(),
    sharedMat('#ffffff', { roughness: 0.7 }), bands, { castShadow: false });
  addInstanced(g, newYearPineGeo(),
    sharedMat('#ffffff', { roughness: 0.85 }), pines, { castShadow: false });
  addInstanced(g, newYearPlumBranchGeo(),
    sharedMat('#5a4632', { roughness: 0.9 }), branches, { castShadow: false });
  addInstanced(g, newYearPlumGeo(),
    sharedMat('#ffffff', { roughness: 0.5 }), plums, { castShadow: false });
  addInstanced(g, newYearHouseShimenawaRopeGeo(),
    sharedMat('#ffffff', { roughness: 0.95 }), houseRopes,
    { castShadow: false });
  addInstanced(g, newYearTasselStemGeo(),
    sharedMat('#ffffff', { roughness: 0.95 }), houseTasselStems,
    { castShadow: false });
  addInstanced(g, newYearTasselGeo(),
    sharedMat('#ffffff', { roughness: 0.95 }), houseTassels,
    { castShadow: false });
  addInstanced(g, newYearHouseShideGeo(),
    sharedMat('#ffffff', { roughness: 0.6 }), houseShides,
    { castShadow: false });
  addInstanced(g, seasonalBulbGeo(),
    sharedMat('#ffffff', { roughness: 0.5 }), houseDaidais,
    { castShadow: false });
  addInstanced(g, newYearDaidaiLeafGeo(),
    sharedMat('#ffffff', { roughness: 0.7 }), houseLeaves,
    { castShadow: false });
  if (seasonalStats && !seasonalStats.builtCells.includes(cell.key)) {
    seasonalStats.builtCells.push(cell.key);
  }
  return true;
}
function queueNewYearCellDecor(cell, distance) {
  // 撮影ステージでは季節飾りの区画詳細を読み込まない。
  if (PHOTO_STAGE) return;
  if (seasonalStage !== 'newyear' || cell.seasonalBuilt ||
      cell.seasonalQueued) return;
  cell.seasonalQueued = true;
  if (seasonalStats && !seasonalStats.queuedCells.includes(cell.key)) {
    seasonalStats.queuedCells.push(cell.key);
  }
  queueAsset({
    id: 'town:seasonal:' + cell.key, manifestId: 'seasonal:newyear',
    distance, loadRadius: QUALITY.detailRadius + 4, position: cell.center,
    label: cell.streetName + 'のお正月飾り', cache: false,
    meta: { kind: 'seasonal', cellKey: cell.key },
    onCancel: () => { cell.seasonalQueued = false; },
    load: function* () {
      try {
        yield* buildNewYearCellDecor(cell);
        cell.seasonalBuilt = true;
        return true;
      } finally {
        cell.seasonalQueued = false;
      }
    },
  });
}
function seasonalStageSnapshot() {
  const info = seasonalStageInfo(nowServerMs(), seasonalStageOverride);
  return {
    ...info,
    activeStage: seasonalStage,
    groupPresent: !!seasonalGroup,
    stats: seasonalStats ? {
      ...seasonalStats,
      builtCells: [...seasonalStats.builtCells],
      queuedCells: [...seasonalStats.queuedCells],
    } : null,
  };
}
function maybeRefreshSeasonalStage(reason) {
  const next = seasonalStageAt(nowServerMs(), seasonalStageOverride);
  if (next === seasonalStage) return false;
  // キャラメイク・モーダル・ログイン切り替えの最中に街を作り替えない。
  // 閉じた後／提示後の確認で切り替える。
  if (!bootPlayable || avatarSettingsOpen || modalIsOpen() ||
      loginLoadPaused()) return false;
  seasonalStage = next;
  showTown(player.pos);
  syncLoadContextFromLocation('seasonal-stage-' + reason);
  return true;
}

function mergeGeometries(parts) {
  let total = 0;
  const prepared = parts.map((geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    total += g.getAttribute('position').count;
    return g;
  });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  let off = 0;
  for (const g of prepared) {
    pos.set(g.getAttribute('position').array, off * 3);
    nor.set(g.getAttribute('normal').array, off * 3);
    const uvAttr = g.getAttribute('uv');
    if (uvAttr) uv.set(uvAttr.array, off * 2);
    off += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}
// 花びら・葉の共通形。長さ方向に反り、中央に稜を持たせる。
// 平らな円盤や潰した球ではなく、向きを付けたときに立体に見える。
function petalGeometry(length, width, curl, ridge, rows = 5, cols = 5) {
  const pos = [], uv = [], idx = [];
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const w = width * Math.sin(Math.PI * (0.12 + t * 0.82)) *
      (1 - t * 0.18);
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1) * 2 - 1;
      pos.push(t * length,
        curl * t * t + ridge * (1 - Math.abs(u)) -
          Math.abs(u) * width * 0.16,
        u * w);
      uv.push(t, (u + 1) / 2);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
function flowerHeadGeometry(kind) {
  const parts = [];
  const addPetals = (count, length, width, curl, tilt, y) => {
    for (let i = 0; i < count; i++) {
      const petal = petalGeometry(length, width, curl, 0.012);
      petal.rotateZ(tilt);
      petal.translate(0.018, y || 0, 0);
      petal.rotateY((i / count) * Math.PI * 2 + kind * 0.37);
      parts.push(petal);
    }
  };
  if (kind === 0) {
    // マーガレット系: 細い花びらが少し反って開く
    addPetals(12, 0.16, 0.035, 0.035, 0.10, 0);
  } else if (kind === 1) {
    // チューリップ系: 幅広い花びらが立ち上がって杯になる
    addPetals(6, 0.20, 0.075, 0.055, 0.92, -0.035);
    addPetals(3, 0.16, 0.062, 0.04, 1.12, -0.02);
  } else if (kind === 2) {
    // パンジー系: 大きな花びらが下向きに垂れる
    addPetals(5, 0.17, 0.095, -0.045, -0.34, 0.01);
  } else {
    // ラベンダー系: 曲がった穂に小さなつぼみが並ぶ
    for (let i = 0; i < 13; i++) {
      const t = i / 12;
      const bud = new THREE.SphereGeometry(0.035 - t * 0.010, 8, 6);
      bud.scale(0.82, 1.35, 0.82);
      bud.translate(Math.sin(i * 2.4) * 0.035,
        -0.015 + t * 0.30, Math.cos(i * 2.4) * 0.035);
      parts.push(bud);
    }
  }
  return mergeGeometries(parts);
}
function flowerStemGeometry(bend) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(bend * 0.25, 0.34, 0),
    new THREE.Vector3(bend * 0.72, 0.68, 0),
    new THREE.Vector3(bend, 1, 0),
  ]);
  return new THREE.TubeGeometry(curve, 10, 0.018, 6, false);
}
function flowerLeafGeometry() {
  const leaf = petalGeometry(0.30, 0.075, -0.075, 0.018);
  leaf.rotateZ(0.28);
  return leaf;
}
function* buildTownFurniture(cell) {
  if (cell.furnitureBuilt) return cell.furnitureDetailed;
  const g = cell.furnitureDetailed;
  // 途中で取り消された再試行でも、作りかけを二重に積まない。
  for (const child of [...g.children]) {
    g.remove(child);
    disposeGroup(child);
  }
  const white = sharedMat('#ffffff');
  const plantItems = new Map();
  const pushPlant = (assetId, item) => {
    if (!plantItems.has(assetId)) plantItems.set(assetId, []);
    plantItems.get(assetId).push(item);
  };
  const lampDark = [], lampGlass = [], lampFlame = [], lampCap = [];
  const benches = [], benchLegs = [], flowerCenters = [], flowerLeaves = [], flowerBeds = [];
  const flowerHeads = [[], [], [], []];
  const flowerStems = [[], [], []];
  const monthNow = new Date().getMonth() + 1;
  const shadeColor = (hex, f) => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();
  let itemCount = 0;
  for (const tree of cell.trees) {
    if (++itemCount % 2 === 0) yield;
    const v = treeVariant(tree.x, tree.z, tree.streetId);
    const arch = treeArchitecture(v, 'detailed');
    const leafBase = seasonalLeafColor(v.speciesId, v.leafColor, monthNow);
    for (const seg of arch.segments) {
      const item = segmentInstance(seg.from, seg.to, seg.radius,
        shadeColor(v.species.trunk, seg.shade));
      item.pos.x += tree.x; item.pos.z += tree.z;
      pushPlant(seg.asset, item);
    }
    for (const root of arch.roots) {
      pushPlant(root.asset, {
        pos: new THREE.Vector3(tree.x + root.x, root.y, tree.z + root.z),
        ry: root.ry, sx: root.scale, sy: root.scale, sz: root.scale,
        color: shadeColor(v.species.trunk, root.shade),
      });
    }
    for (const spray of arch.sprays) {
      pushPlant(spray.asset, {
        pos: new THREE.Vector3(tree.x + spray.x, spray.y, tree.z + spray.z),
        ry: spray.ry, rx: spray.rx, rz: spray.rz, order: 'YXZ',
        sx: spray.scale, sy: spray.scale, sz: spray.scale,
        color: shadeColor(leafBase, spray.shade),
      });
    }
  }
  for (const lamp of cell.lamps) {
    if (++itemCount % 2 === 0) yield;
    const x = lamp.x, lz = lamp.z;
    lampDark.push({ pos: new THREE.Vector3(x, 0.22, lz), sx: 0.52, sy: 0.44, sz: 0.52, color: '#3d4754' });
    lampDark.push({ pos: new THREE.Vector3(x, 1.65, lz), sx: 0.13, sy: 2.9, sz: 0.13, color: '#46525f' });
    lampDark.push({ pos: new THREE.Vector3(x, 2.95, lz), sx: 0.3, sy: 0.12, sz: 0.3, color: '#2f3842' });
    lampGlass.push({ pos: new THREE.Vector3(x, 3.32, lz), sx: 0.46, sy: 0.62, sz: 0.46, color: '#ffe9b8' });
    lampFlame.push({ pos: new THREE.Vector3(x, 3.3, lz), sx: 0.2, sy: 0.42, sz: 0.2, color: '#ffb84d' });
    for (const [ox, oz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]]) {
      lampDark.push({ pos: new THREE.Vector3(x + ox, 3.32, lz + oz), sx: 0.06, sy: 0.7, sz: 0.06, color: '#2f3842' });
    }
    lampDark.push({ pos: new THREE.Vector3(x, 3.66, lz), sx: 0.62, sy: 0.08, sz: 0.62, color: '#2f3842' });
    lampCap.push({ pos: new THREE.Vector3(x, 3.88, lz), sx: 0.95, sy: 0.42, sz: 0.95, color: '#39434e' });
    lampFlame.push({ pos: new THREE.Vector3(x, 4.16, lz), sx: 0.13, sy: 0.13, sz: 0.13, color: '#c9a24d' });
    if (!townLampGlowMat) {
      townLampGlowMat = new THREE.SpriteMaterial({
        map: radialGlowTexture('rgba(255,205,120,.95)', 'rgba(255,160,60,.32)'),
        transparent: true, opacity: 0, depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      townLampGlowMat.userData.shared = true;
    }
    const glow = new THREE.Sprite(townLampGlowMat);
    glow.position.set(x, 3.32, lz);
    glow.scale.set(3.1, 3.1, 1);
    g.add(glow);
  }
  if (cell.parkQuadrant) {
    const lawn = new THREE.Mesh(new THREE.PlaneGeometry(
      TOWN_PLAZA.halfX - 2.6, TOWN_PLAZA.halfZ - 2.6),
      surfMat('grass', '#dff0c8', TOWN_PLAZA.halfX, TOWN_PLAZA.halfZ));
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.set(cell.center.x, 0.016, cell.center.z);
    lawn.receiveShadow = true;
    g.add(lawn);
    yield;
  }
  // ベンチ (広場周り、座れる): 板張り座面・背もたれ・鉄脚
  for (const bench of cell.benches) {
    if (++itemCount % 2 === 0) yield;
    const c = Math.cos(bench.ry), sn = Math.sin(bench.ry);
    const at = (lx, ly, lz) => new THREE.Vector3(
      bench.x + lx * c + lz * sn, ly, bench.z - lx * sn + lz * c);
    for (const off of [-0.16, 0, 0.16]) {
      benches.push({ pos: at(0, 0.46, off), ry: bench.ry, sx: 1.9, sy: 0.07, sz: 0.13, color: '#c98a5a' });
    }
    for (const off of [0.68, 0.9]) {
      benches.push({ pos: at(0, off, 0.3), ry: bench.ry, rx: -0.16, order: 'YXZ', sx: 1.9, sy: 0.16, sz: 0.06, color: '#b87a4e' });
    }
    for (const lx of [-0.8, 0.8]) {
      benchLegs.push({ pos: at(lx, 0.23, 0), ry: bench.ry, sx: 0.08, sy: 0.46, sz: 0.5, color: '#46525f' });
      benchLegs.push({ pos: at(lx, 0.62, 0.3), ry: bench.ry, rx: -0.16, order: 'YXZ', sx: 0.08, sy: 0.62, sz: 0.07, color: '#46525f' });
    }
  }
  // 公園の旗は各区画の隅に1本だけ置き、中央・ベンチ・屋台・門動線を塞がない。
  if (cell.parkQuadrant) {
    const flagColors = ['#e07856', '#4a9eb8', '#e8b84b', '#5a9e7a'];
    const flagColorIndex = (cell.parkQuadrant.x > 0 ? 1 : 0) +
      (cell.parkQuadrant.z > 0 ? 2 : 0);
    const flagSpots = [[cell.parkQuadrant.x * 20.5,
      cell.parkQuadrant.z * 15]];
    for (let i = 0; i < flagSpots.length; i++) {
      const [fx, fz] = flagSpots[i];
      const a = Math.atan2(fx, fz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 4.4, 10),
        surfMat('wood', '#8a6544', 0.3, 4.4));
      pole.position.set(fx, 2.2, fz); pole.castShadow = true; g.add(pole);
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10),
        sharedMat('#c9a24d', { metalness: 0.6, roughness: 0.35 }));
      finial.position.set(fx, 4.48, fz); g.add(finial);
      const flagGeo = new THREE.PlaneGeometry(1.15, 0.62, 8, 1);
      const fpa = flagGeo.getAttribute('position');
      for (let vi = 0; vi < fpa.count; vi++) {
        const vx = fpa.getX(vi);
        fpa.setZ(vi, Math.sin((vx + 0.575) * 4.2) * 0.09 * (vx + 0.575));
      }
      flagGeo.computeVertexNormals();
      const flag = new THREE.Mesh(flagGeo,
        fabricMat(flagColors[flagColorIndex % flagColors.length], { side: THREE.DoubleSide }));
      flag.position.set(fx + Math.cos(a) * 0.6, 4.05,
        fz - Math.sin(a) * 0.6);
      flag.rotation.y = a + Math.PI / 2;
      flag.castShadow = true;
      g.add(flag);
      yield;
    }
  }
  // 花壇は噴水周りの四つの弧に分け、公園区画ごとに遅延ロードする。
  // 東西南北の歩行線を開け、株ごとに種類・茎の曲がり・花の向き・
  // 高さを決定的にばらつかせる。花の局所+Y軸を顔・杯・穂の向きとし、
  // 真上には向けず、茎先で横向きから斜め下向きへ自然に傾ける。
  if (cell.parkQuadrant) {
    const palettes = [
      ['#ffffff', '#f28bb4', '#ffd166'],
      ['#e86a92', '#f2c94c', '#c94f6d'],
      ['#c39bd3', '#7a6ac9', '#f28bb4'],
      ['#8a7ad8', '#6a5ac9', '#b8a8e8'],
    ];
    const hash = (n) => {
      let x = (Math.trunc(n) * 1103515245 + 12345) >>> 0;
      x ^= x >> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >> 16;
      return (x % 10000) / 10000;
    };
    let plantIndex = 0;
    for (let arc = 0; arc < 4; arc++) {
      for (let j = 0; j < 30; j++, plantIndex++) {
        const i = plantIndex;
        const h1 = hash(i * 17 + 3), h2 = hash(i * 29 + 11);
        const h3 = hash(i * 43 + 7), h4 = hash(i * 59 + 19);
        const a = arc * Math.PI / 2 + Math.PI / 4 +
          (j / 29 - 0.5) * 1.08 + (h1 - 0.5) * 0.05;
        const r = 4.65 + (j % 3) * 0.52 + (h2 - 0.5) * 0.22;
        const fx = Math.sin(a) * r, fz = Math.cos(a) * r;
        if ((fx < 0) !== (cell.parkQuadrant.x < 0) ||
            (fz < 0) !== (cell.parkQuadrant.z < 0)) continue;
        const kind = (arc + j + (h3 > 0.72 ? 1 : 0)) % 4;
        const stemKind = i % 3;
        const bend = [0.05, 0.13, 0.22][stemKind];
        const stemH = kind === 3 ? 0.72 + h4 * 0.24
          : 0.48 + h4 * 0.30;
        const leanDir = a + (h1 - 0.5) * 2.4;
        const lean = 0.08 + h2 * 0.30;
        // 茎ジオメトリの先端 (bend, stemH) を同じ回転で移し、
        // 花の付け根を茎先から浮かせない。
        const stemTipOut = bend * Math.cos(lean) +
          stemH * Math.sin(lean);
        const topX = fx + Math.sin(leanDir) * stemTipOut;
        const topZ = fz + Math.cos(leanDir) * stemTipOut;
        const topY = 0.14 - bend * Math.sin(lean) +
          stemH * Math.cos(lean);
        if (j % 2 === 0) {
          for (let bedSpray = 0; bedSpray < 3; bedSpray++) {
            const ba = a + bedSpray * 2.1 + h2;
            flowerBeds.push({
              pos: new THREE.Vector3(
                fx + Math.sin(ba) * 0.16, 0.08 + bedSpray * 0.035,
                fz + Math.cos(ba) * 0.16),
              sx: 0.52 + h3 * 0.18, sy: 0.52 + h3 * 0.18,
              sz: 0.52 + h3 * 0.18,
              ry: ba, rx: (h1 - 0.5) * 0.5, rz: (h2 - 0.5) * 0.5,
              order: 'YXZ',
              color: h3 > 0.5 ? '#527a4a' : '#456f42',
            });
          }
        }
        flowerStems[stemKind].push({
          pos: new THREE.Vector3(fx, 0.14, fz),
          sx: 1, sy: stemH, sz: 1,
          ry: leanDir - Math.PI / 2, rz: -lean, order: 'YXZ',
          color: kind === 3 ? '#5e7a52' : '#4e7a46',
        });
        // 茎の途中と株元から、向きと垂れ方の違う葉を出す。
        for (let leafIndex = 0; leafIndex < 3; leafIndex++) {
          const lh = hash(i * 71 + leafIndex * 13 + 5);
          const leafY = leafIndex === 2 ? 0.20
            : 0.24 + stemH * (0.22 + leafIndex * 0.24);
          const leafDir = leanDir + (leafIndex - 1) * 1.55 +
            (lh - 0.5) * 0.7;
          flowerLeaves.push({
            pos: new THREE.Vector3(
              fx + Math.sin(leafDir) * 0.035, leafY,
              fz + Math.cos(leafDir) * 0.035),
            sx: 0.82 + lh * 0.45, sy: 1, sz: 1,
            ry: leafDir - Math.PI / 2,
            rz: -0.18 - lh * 0.42, order: 'YXZ',
            color: lh > 0.5 ? '#5e9455' : '#6fa862',
          });
        }
        // 鉛直からの傾き。マーガレットは横向き前後、チューリップは
        // 斜めに傾いた杯、パンジーは横から斜め下向き、ラベンダーは
        // 斜めに倒れた穂にする。どの種類も真上には向けない。
        const headTilt = kind === 0 ? 1.12 + h3 * 0.48
          : kind === 1 ? 0.48 + h3 * 0.42
          : kind === 2 ? 1.35 + h3 * 0.55
          : 0.62 + h3 * 0.55;
        const headDir = leanDir + (h4 - 0.5) * 1.05;
        const headRoll = (h2 - 0.5) * 0.22;
        const headScale = 0.92 + h1 * 0.38;
        // Euler YXZ で ry=headDir、rx=headTilt とすると、局所+Y軸が
        // headDir 方位へ headTilt だけ倒れた向きになる。
        flowerHeads[kind].push({
          pos: new THREE.Vector3(topX, topY, topZ),
          sx: headScale, sy: headScale, sz: headScale,
          ry: headDir, rx: headTilt, rz: headRoll,
          order: 'YXZ',
          color: palettes[kind][i % palettes[kind].length],
        });
        if (kind !== 3) {
          const faceOut = 0.026 * headScale;
          flowerCenters.push({
            pos: new THREE.Vector3(
              topX + Math.sin(headDir) * Math.sin(headTilt) * faceOut,
              topY + Math.cos(headTilt) * faceOut,
              topZ + Math.cos(headDir) * Math.sin(headTilt) * faceOut),
            sx: headScale, sy: headScale, sz: headScale,
            ry: headDir, rx: headTilt, rz: headRoll, order: 'YXZ',
            color: kind === 2 ? '#f2c94c' : '#d99a35',
          });
        }
        if (i % 10 === 9) yield;
      }
    }
  }
  yield;

  for (const [assetId, items] of plantItems) {
    addInstanced(g, plantAssetGeo(assetId),
      plantAssetMaterial(assetId), items);
    yield;
  }
  addInstanced(g, unitBoxGeo(), white, lampDark);
  yield;
  addInstanced(g, unitBoxGeo(), sharedLampGlassMat(), lampGlass);
  yield;
  addInstanced(g, sharedGeo('lamp-flame', () => new THREE.SphereGeometry(0.5, 10, 8)),
    sharedFlameMat(), lampFlame);
  yield;
  addInstanced(g, sharedGeo('hip-roof', () => {
    const geo = new THREE.CylinderGeometry(0.02, 1, 1, 4, 1);
    geo.rotateY(Math.PI / 4);
    return geo;
  }), white, lampCap);
  yield;
  // 水たまり (雨・雪のあとに現れる)
  if (cell.parkQuadrant) {
    const rnd = seededRandom(24680 +
      (cell.parkQuadrant.x > 0 ? 10 : 0) +
      (cell.parkQuadrant.z > 0 ? 20 : 0));
    const puddleGeo = sharedGeo('puddle', () => new THREE.CircleGeometry(0.5, 20));
    for (let i = 0; i < 5; i++) {
        const puddle = new THREE.Mesh(puddleGeo, sharedPuddleMat());
        puddle.rotation.x = -Math.PI / 2;
        puddle.position.set(cell.center.x + (rnd() - 0.5) * 18, 0.035,
          cell.center.z + (rnd() - 0.5) * 12);
        puddle.scale.set(1.6 + rnd() * 2.6, 0.9 + rnd() * 1.4, 1);
        puddle.renderOrder = 2;
        g.add(puddle);
    }
  }
  addInstanced(g, unitBoxGeo(),
    surfaceMaterial(THREE, 'wood', { instanced: true }), benches);
  yield;
  addInstanced(g, unitBoxGeo(), white, benchLegs);
  yield;
  addInstanced(g, plantAssetGeo('plant:hedge-spray'),
    plantAssetMaterial('plant:hedge-spray'), flowerBeds);
  yield;
  const flowerMat = sharedMat('#ffffff', { side: THREE.DoubleSide });
  for (let stemKind = 0; stemKind < flowerStems.length; stemKind++) {
    const bend = [0.05, 0.13, 0.22][stemKind];
    addInstanced(g, sharedGeo('plant:flower-stem-' + stemKind,
      () => flowerStemGeometry(bend)), white, flowerStems[stemKind]);
    yield;
  }
  for (let kind = 0; kind < flowerHeads.length; kind++) {
    addInstanced(g, sharedGeo('plant:flower-head-' + kind,
      () => flowerHeadGeometry(kind)), flowerMat, flowerHeads[kind]);
    yield;
  }
  addInstanced(g, sharedGeo('plant:flower-center', () => {
    const geo = new THREE.SphereGeometry(0.055, 12, 8);
    geo.scale(1, 0.58, 1);
    return geo;
  }), white, flowerCenters);
  yield;
  addInstanced(g, plantAssetGeo('plant:flower-leaf'),
    flowerMat, flowerLeaves);
  yield;
  cell.furnitureBuilt = true;
  cell.furniturePlaceholder.visible = false;
  return g;
}


function showTown(focus) {
  assetQueue.cancelWhere((task) => task.id.startsWith('town:'));
  townInteriorQueued.clear();
  // 旧い街の展示額縁を登録に残さない。残すと保存のたびに額縁が
  // 増えたように見え、仮画像の再試行も重複する。
  for (const frame of exhibitPreviewFrames) {
    clearTimeout(frame.retryTimer);
    clearTimeout(frame.watchdogTimer);
  }
  exhibitPreviewFrames.clear();
  if (townGroup) { scene.remove(townGroup); disposeGroup(townGroup); }
  clickables = [];
  townInteriors = new Map();
  townGroup = buildTown(focus || player.pos);
  scene.add(townGroup);
  // 空と霧は updateSky が時刻・天候で決める
  syncLoadContextFromLocation('town-shown');
}
function refreshScene() {
  showTown();
}
function spawnTown() {
  if (tour.active) stopTour('');
  player.pos.set(0, 0, 12);
  showTown(player.pos);
  player.yaw = Math.PI; camYaw = Math.PI; camPitch = 0.3;
  placeNpcs();
  locationInfo = detectLocation();
  syncLoadContextFromLocation('spawn-town');
  renderRoomPanel();
  bgmMode = 'none'; bgmKey = '';
  updateBgmForLocation();
}
function teleportToBuilding(idOrNum, inside, floor) {
  if (tour.active) stopTour('');
  // 移動したら場所メニューは閉じた状態にする (入室直後に室内が見える)
  placeMenuOpen = false;
  const plot = typeof idOrNum === 'string' && idOrNum.startsWith('bld-')
    ? townPlotByBuildingId(idOrNum)
    : TOWN_PLOTS.find((pl) => pl.num === Number(idOrNum) || pl.roomId === String(idOrNum));
  if (!plot) return;
  if (!townGroup) {
    // 家直リンク (?building= / 旧 ?room=) 起動は spawnTown を通らず
    // ここへ来る。街が無いままだと updateTownInteriors と
    // queueLoadContextTargetAssets が室内を積めず、入室しても
    // 壁・床・展示・家具が永久に出ない。状態取得が起動の800ms待ち
    // より先に終わると reconcileBootStateLoad も bootPlayable 前で
    // 捨てられ、誰も街を作らないため、移動の入口で必ず用意する。
    showTown(player.pos);
  }
  const data = state.rooms[plot.id];
  const targetFloor = inside
    ? clamp(Math.trunc(floor) || 1, 1, buildingFloors(data)) : 1;
  if (inside) {
    // 入口から4.8m入った位置。広い室内と展示が前方に見渡せ、
    // 三人称カメラも入口壁に張り付かず、姿が画面を埋めない。
    player.pos.copy(plotWorld(plot, 0, HOUSE_FRONT_Z + 4.8,
      floorBaseY(houseShapeOf(data), targetFloor)));
    player.yaw = Math.atan2(-plot.front.x, -plot.front.z);
  } else {
    player.pos.copy(plotFrontPos(plot, plot.lotFront + 1.2));
    player.pos.y = 0;
    player.yaw = Math.atan2(-plot.front.x, -plot.front.z);
  }
  player.buildingFloor = targetFloor;
  player.stairBase = null;
  camYaw = player.yaw;
  camPitch = inside ? -0.02 : 0.28;
  camDist = inside ? 4.8 : 6.2;
  placeNpcs();
  // 移動先の家の中のものを、積む前からキューの先頭へ入れる。
  refreshLoadContext(inside ? 'enter-house' : 'move-to-house-front', {
    focusX: player.pos.x, focusZ: player.pos.z, floor: targetFloor,
    insideKind: inside ? 'room' : '', insideId: inside ? plot.id : '',
    destinationKind: 'room', destinationId: plot.id,
    destinationFloor: targetFloor,
    modalKind: '', modalSpaceKind: '', modalSpaceId: '',
  });
  updateTownInteriors(true);
  locationInfo = detectLocation();
  syncLoadContextFromLocation(inside ? 'entered-house' : 'at-house-front',
    inside ? {} : { destinationKind: 'room', destinationId: plot.id,
      destinationFloor: 1 });
  renderRoomPanel();
  bgmMode = 'none'; bgmKey = '';
  updateBgmForLocation();
  toast(plot.address + ' ' + data.name +
    (inside && targetFloor > 1 ? ' ' + targetFloor + 'F' : '') +
    (inside ? ' に入りました' : ' の前に移動しました'));
}
// 自分の家へはいつでも移動できる。屋外でも別の家の中でも同じ。
// 家が無い人は、ログインして地図から空き家を選ぶ導線へ案内する。
function myHouseRoomId() {
  if (authUser && authUser.roomId) return authUser.roomId;
  if (authUser && authUser.superuser) return '01';
  return null;
}
function myHomeButtonHtml(id) {
  const roomId = myHouseRoomId();
  if (roomId) {
    const plot = townPlotById(roomId);
    return '<button class="btn primary" id="' + id + '">自分の家へ' +
      (plot ? '（' + escapeHtml(plot.address) + '）' : '') + '</button>';
  }
  if (authUser && authUser.needsHouse) {
    return '<button class="btn primary" id="' + id +
      '">地図から空き家を選んで家を持つ</button>';
  }
  return '<button class="btn primary" id="' + id +
    '">ログインして家を持つ</button>';
}
function goMyHome() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  const roomId = myHouseRoomId();
  if (roomId) {
    closeModal();
    teleportToBuilding(roomId, true);
    return;
  }
  if (authUser && authUser.needsHouse) { openHouseMap(); return; }
  toast('家を持つにはログインしてください。ログインすると地図から空き家を選べます');
  openLogin();
}
function bindMyHomeButton(id) {
  const btn = $(id);
  if (btn) btn.addEventListener('click', goMyHome);
}
function teleportToStall(def) {
  if (tour.active) stopTour('');
  const stall = townStallById(def.id);
  if (!stall) return;
  const fx = Math.sin(stall.rotY), fz = Math.cos(stall.rotY);
  player.pos.set(stall.x + fx * 2.6, 0, stall.z + fz * 2.6);
  player.yaw = Math.atan2(-fx, -fz); camYaw = player.yaw; camPitch = 0.28;
  placeNpcs();
  locationInfo = detectLocation();
  syncLoadContextFromLocation('move-to-stall', {
    destinationKind: 'stall', destinationId: stall.id, destinationFloor: 1,
  });
  renderRoomPanel();
  bgmMode = 'none'; bgmKey = '';
  updateBgmForLocation();
}
function buildingDirectLink(id) {
  const plot = townPlotById(id);
  return location.origin + location.pathname + '?building=' +
    (plot ? plot.buildingId : id);
}


/* ---------------- プレイヤー / NPC ---------------- */
const player = {
  pos: new THREE.Vector3(0, 0, 12.5), yaw: Math.PI, phase: 0, moving: false,
  avatar: null, firstPerson: false,
  buildingFloor: 1, // 街の建物内で今いる階
  outdoorArea: '', // ベランダ・屋上テラスにいる間だけ入る
  stairBase: null, // 階段を上り下り中、その下の階
};
let camYaw = Math.PI, camPitch = 0.32, camDist = 6.2;
// 視点入力 (ドラッグ・スティック) は camYaw/camPitch へ入り、
// 実際に描く向きはそこへ滑らかに追いつく。ポインタイベントの
// 到着間隔が描画より粗い端末でも、視点が段々に跳ばない。
let camYawView = camYaw, camPitchView = camPitch;
// 室内カメラの頭からのずれ。壁際で目標位置が変わっても、
// 数フレーム止まってから跳ぶのではなく滑らかに移る。
let cameraSmoothOffset = null;
let cameraContextKey = '';

function refreshPlayerAvatar() {
  if (player.avatar) { scene.remove(player.avatar); disposeGroup(player.avatar); }
  player.avatar = buildSelfAvatar(state.avatar);
  player.avatar.position.copy(player.pos);
  player.avatar.rotation.y = player.yaw;
  syncPlayerAvatarVisibility();
  scene.add(player.avatar);
}


/* ---------------- 家具配置モード ----------------
   自分の家の中で「家具」ボタンから直接始める。設定画面は経由しない。
   家具を1つ選ぶと部屋の中で半透明で出し、ドラッグかボタンで動かし、
   回転・確定・取消ができる。確定した時点でそのまま保存する。
   置けない場所では理由を出し、確定できない。 */
let furniturePlacement = null;
let furniturePaletteContext = null;
let furniturePaletteSaving = false;
let furnitureMenuCategory = 'relax';
let furnitureMenuSelectedId = 'sofa';
let furnitureMenuSelectedVariant = 'green';
let furnitureActionContext = null;
const FURNITURE_MENU_CATEGORIES = [
  { id: 'relax', label: 'くつろぐ', items: ['sofa', 'chair', 'bed', 'rug'] },
  { id: 'work', label: '机・収納', items: ['table', 'bookshelf'] },
  { id: 'decor', label: '飾る・灯り', items: ['plant', 'lamp'] },
];
function isFurnitureOwner(id) {
  if (followMode.active || !authUser || !authUser.sessionToken) return false;
  return authUser.roomId === id ||
    (!!authUser.superuser && myHouseRoomId() === id);
}
function currentFurnitureContext() {
  const loc = detectLocation();
  if (loc.kind !== 'room' || loc.area || !isFurnitureOwner(loc.id)) {
    return null;
  }
  return { id: loc.id,
    floor: clamp(loc.floor || player.buildingFloor || 1, 1,
      buildingFloors(state.rooms[loc.id])) };
}
function furnitureItemsForContext(context) {
  const data = state.rooms[context.id];
  return furnitureOf(floorDataOf(data, context.floor), data,
    houseShapeOf(data)).map((it) => ({ ...it }));
}
async function saveFurnitureItems(context, items, message) {
  if (furniturePaletteSaving) return false;
  furniturePaletteSaving = true;
  refreshFurniturePalette();
  refreshFurnitureActionBar();
  try {
    const draft = JSON.parse(JSON.stringify(state.rooms[context.id]));
    draft.building = normalizeBuilding(draft.building);
    let target = draft;
    if (context.floor > 1) {
      if (!draft.building.upper[String(context.floor)]) {
        draft.building.upper[String(context.floor)] = emptyFloorData();
      }
      target = draft.building.upper[String(context.floor)];
    }
    target.interior = Object.assign({}, target.interior || {}, {
      furniture: normalizeFurniture(items),
    });
    const saved = await saveSharedSpace('room', context.id, draft);
    if (!saved) return false;
    refreshScene();
    locationInfo = detectLocation();
    renderRoomPanel();
    if (message) toast(message);
    return true;
  } finally {
    furniturePaletteSaving = false;
    refreshFurniturePalette();
    refreshFurnitureActionBar();
  }
}
function furnitureSampleImage(id, variantId) {
  const item = FURNITURE_CATALOG[id];
  const variant = item.variants[variantId] ||
    item.variants[Object.keys(item.variants)[0]];
  const c = variant.color, a = variant.accent;
  const shapes = {
    rug: variantId === 'square-blue'
      ? '<rect x="55" y="62" width="150" height="82" rx="8" fill="' + c + '"/><rect x="78" y="78" width="104" height="50" rx="6" fill="' + a + '"/>'
      : '<ellipse cx="130" cy="104" rx="88" ry="46" fill="' + c + '"/><ellipse cx="130" cy="104" rx="58" ry="28" fill="' + a + '"/>',
    table: variantId === 'round-white'
      ? '<ellipse cx="130" cy="72" rx="78" ry="24" fill="' + c + '" stroke="' + a + '" stroke-width="5"/><rect x="122" y="88" width="16" height="58" fill="' + a + '"/><ellipse cx="130" cy="150" rx="42" ry="9" fill="' + a + '"/>'
      : '<rect x="48" y="62" width="164" height="18" rx="5" fill="' + c + '"/><path d="M62 80v68M198 80v68M82 80v52M178 80v52" stroke="' + a + '" stroke-width="10"/>',
    chair: '<rect x="82" y="34" width="96" height="76" rx="10" fill="' + c + '"/><rect x="72" y="104" width="116" height="18" rx="7" fill="' + c + '"/><path d="M84 122v42M176 122v42" stroke="' + a + '" stroke-width="10"/>',
    sofa: '<rect x="42" y="58" width="176" height="66" rx="18" fill="' + a + '"/><rect x="34" y="88" width="38" height="58" rx="14" fill="' + a + '"/><rect x="188" y="88" width="38" height="58" rx="14" fill="' + a + '"/><rect x="72" y="96" width="54" height="38" rx="9" fill="' + c + '"/><rect x="134" y="96" width="54" height="38" rx="9" fill="' + c + '"/>',
    plant: '<path d="M130 112c0-34-28-38-42-66M130 112c2-42 28-48 42-78M130 112V42" stroke="#4a7a52" stroke-width="8" fill="none"/><circle cx="82" cy="48" r="24" fill="' + c + '"/><circle cx="178" cy="40" r="27" fill="' + c + '"/><circle cx="130" cy="34" r="25" fill="' + c + '"/><path d="M96 112h68l-10 52H106z" fill="' + a + '"/>',
    lamp: '<path d="M92 42h76l24 58H68z" fill="' + c + '" stroke="' + a + '" stroke-width="5"/><rect x="124" y="100" width="12" height="52" fill="' + a + '"/><ellipse cx="130" cy="158" rx="46" ry="9" fill="' + a + '"/>',
    bookshelf: '<rect x="58" y="28" width="144" height="140" rx="6" fill="' + c + '"/><path d="M58 74h144M58 120h144" stroke="' + a + '" stroke-width="8"/><path d="M78 44v26M98 40v30M122 46v24M150 40v30M176 44v26M84 90v26M112 86v30M142 90v26M170 86v30M92 134v28M124 130v32M158 134v28" stroke="#c94f6d" stroke-width="13"/>',
    bed: '<rect x="48" y="48" width="164" height="34" rx="8" fill="' + a + '"/><rect x="48" y="82" width="164" height="58" rx="10" fill="#fff6ea"/><rect x="48" y="104" width="164" height="42" rx="9" fill="' + c + '"/><rect x="62" y="86" width="58" height="24" rx="8" fill="#fff"/>',
  };
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 190">' +
    '<rect width="260" height="190" rx="18" fill="#f7ecd4"/>' +
    '<ellipse cx="130" cy="164" rx="96" ry="13" fill="#e3d2b2"/>' +
    (shapes[id] || shapes.chair) + '</svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
function furniturePaletteEl() {
  let palette = document.getElementById('furniturePalette');
  if (palette) return palette;
  palette = document.createElement('section');
  palette.id = 'furniturePalette';
  palette.className = 'hidden';
  palette.setAttribute('aria-label', '家具メニュー');
  document.body.appendChild(palette);
  return palette;
}
function closeFurniturePalette() {
  furniturePaletteContext = null;
  furniturePaletteEl().classList.add('hidden');
  document.body.classList.remove('furniture-palette-open');
}
function openFurniturePalette(context) {
  const current = context || currentFurnitureContext();
  if (!current) {
    toast('家具は自分の家の中で置き直せます');
    return false;
  }
  if (modalIsOpen()) closeModal();
  closeFurnitureActionBar();
  furniturePaletteContext = { ...current };
  furniturePaletteEl().classList.remove('hidden');
  document.body.classList.add('furniture-palette-open');
  refreshFurniturePalette();
  return true;
}
function startFurnitureAdjustment(context, item, currentItems) {
  startFurniturePlacement({
    plot: townPlotById(context.id), data: state.rooms[context.id],
    floor: context.floor, shape: houseShapeOf(state.rooms[context.id]),
    item: { ...item },
    others: currentItems.filter((o) => o.uid !== item.uid),
    returnContext: context,
    mode: 'adjust',
    onDone: async (placed) => saveFurnitureItems(context,
      currentItems.map((o) => o.uid === placed.uid ? placed : o),
      FURNITURE_CATALOG[placed.id].label + 'の位置を決めました'),
  });
}
function refreshFurniturePalette() {
  const palette = furniturePaletteEl();
  if (!furniturePaletteContext) {
    palette.classList.add('hidden');
    document.body.classList.remove('furniture-palette-open');
    return;
  }
  const current = currentFurnitureContext();
  if (!current || current.id !== furniturePaletteContext.id ||
      current.floor !== furniturePaletteContext.floor) {
    closeFurniturePalette();
    return;
  }
  const context = furniturePaletteContext;
  const items = furnitureItemsForContext(context);
  const category = FURNITURE_MENU_CATEGORIES.find(
    (c) => c.id === furnitureMenuCategory) || FURNITURE_MENU_CATEGORIES[0];
  if (!category.items.includes(furnitureMenuSelectedId)) {
    furnitureMenuSelectedId = category.items[0];
  }
  const selected = FURNITURE_CATALOG[furnitureMenuSelectedId];
  if (!selected.variants[furnitureMenuSelectedVariant]) {
    furnitureMenuSelectedVariant = Object.keys(selected.variants)[0];
  }
  const disabled = furniturePaletteSaving ? ' disabled' : '';
  palette.innerHTML =
    '<div class="furniture-palette-head"><strong>家具メニュー（' +
    context.floor + 'F）</strong>' +
    '<button type="button" id="furniturePaletteClose">閉じる</button></div>' +
    '<div class="furniture-menu-tabs" role="tablist">' +
    FURNITURE_MENU_CATEGORIES.map((c) =>
      '<button type="button" role="tab" data-furniture-category="' + c.id +
      '" class="' + (c.id === category.id ? 'active' : '') + '"' + disabled +
      '>' + c.label + '</button>').join('') + '</div>' +
    '<div class="furniture-menu-items">' +
    category.items.map((fid) =>
      '<button type="button" data-furniture-select="' + fid + '" class="' +
      (fid === furnitureMenuSelectedId ? 'active' : '') + '"' + disabled +
      '>' + FURNITURE_CATALOG[fid].label + '</button>').join('') + '</div>' +
    '<div class="furniture-sample">' +
    '<img id="furnitureSampleImage" alt="' + selected.label + 'のサンプル画像" src="' +
    furnitureSampleImage(furnitureMenuSelectedId,
      furnitureMenuSelectedVariant) + '">' +
    '<div class="furniture-sample-side"><strong>' + selected.label +
    '</strong><label>種類<select id="furnitureMenuVariant"' + disabled + '>' +
    Object.entries(selected.variants).map(([vid, variant]) =>
      '<option value="' + vid + '"' +
      (vid === furnitureMenuSelectedVariant ? ' selected' : '') + '>' +
      variant.label + '</option>').join('') + '</select></label>' +
    '<button type="button" id="furnitureMenuInstall" class="primary"' +
    disabled + '>この家具を設置する</button>' +
    '<span class="muted">設置しながら移動と向き変更ができます（' +
    items.length + ' / ' + FURNITURE_MAX + '点）</span></div></div>' +
    '<h3>設置済みの家具</h3>' +
    '<p class="furniture-palette-note">部屋の家具をタップすると、' +
    '移動・向き変更・撤去ができます。</p>' +
    (items.length ? items.map((item, i) =>
      '<div class="furniture-palette-row"><strong>' +
      escapeHtml(FURNITURE_CATALOG[item.id].label) + '</strong>' +
      '<select data-palette-existing-variant="' + i + '" aria-label="' +
      escapeHtml(FURNITURE_CATALOG[item.id].label) + 'の種類"' + disabled + '>' +
      Object.entries(FURNITURE_CATALOG[item.id].variants)
        .map(([vid, variant]) => '<option value="' + vid + '"' +
          (furnitureVariantOf(item) === vid ? ' selected' : '') + '>' +
          variant.label + '</option>').join('') + '</select>' +
      '<button type="button" data-palette-move="' + i + '"' + disabled +
      '>移動</button>' +
      '<button type="button" class="danger" data-palette-remove="' + i + '"' +
      disabled + '>撤去</button></div>').join('')
      : '<p class="muted">家具は置かれていません。</p>');
  palette.querySelector('#furniturePaletteClose')
    .addEventListener('click', closeFurniturePalette);
  palette.querySelectorAll('[data-furniture-category]').forEach((btn) => {
    btn.addEventListener('click', () => {
      furnitureMenuCategory = btn.dataset.furnitureCategory;
      const next = FURNITURE_MENU_CATEGORIES.find(
        (c) => c.id === furnitureMenuCategory);
      furnitureMenuSelectedId = next.items[0];
      furnitureMenuSelectedVariant = Object.keys(
        FURNITURE_CATALOG[furnitureMenuSelectedId].variants)[0];
      refreshFurniturePalette();
    });
  });
  palette.querySelectorAll('[data-furniture-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      furnitureMenuSelectedId = btn.dataset.furnitureSelect;
      furnitureMenuSelectedVariant = Object.keys(
        FURNITURE_CATALOG[furnitureMenuSelectedId].variants)[0];
      refreshFurniturePalette();
    });
  });
  palette.querySelector('#furnitureMenuVariant')
    .addEventListener('change', (e) => {
      furnitureMenuSelectedVariant = e.target.value;
      refreshFurniturePalette();
    });
  palette.querySelector('#furnitureMenuInstall')
    .addEventListener('click', () => {
      const currentItems = furnitureItemsForContext(context);
      if (currentItems.length >= FURNITURE_MAX) {
        toast('家具は' + FURNITURE_MAX + '点までです');
        return;
      }
      const fid = furnitureMenuSelectedId;
      const variant = furnitureMenuSelectedVariant;
      closeFurniturePalette();
      startFurniturePlacement({
        plot: townPlotById(context.id), data: state.rooms[context.id],
        floor: context.floor, shape: houseShapeOf(state.rooms[context.id]),
        item: {
          v: 2,
          uid: 'f' + Date.now().toString(36) +
            Math.floor(Math.random() * 1e6).toString(36),
          id: fid, slot: FURNITURE_CATALOG[fid].slot,
          variant, ry: 0, tier: 'free',
        },
        others: currentItems,
        returnContext: context,
        mode: 'install',
        onDone: async (placed) => {
          const nextItems = [...currentItems, placed];
          const saved = await saveFurnitureItems(context, nextItems,
            FURNITURE_CATALOG[fid].label +
            'を設置しました。そのまま移動・向き変更できます');
          if (saved) startFurnitureAdjustment(context, placed, nextItems);
          return saved;
        },
      });
    });
  palette.querySelectorAll('[data-palette-move]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const currentItems = furnitureItemsForContext(context);
      const item = currentItems[Number(btn.dataset.paletteMove)];
      if (!item) return;
      closeFurniturePalette();
      startFurnitureAdjustment(context, item, currentItems);
    });
  });
  palette.querySelectorAll('[data-palette-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const currentItems = furnitureItemsForContext(context);
      const item = currentItems[Number(btn.dataset.paletteRemove)];
      if (!item) return;
      await saveFurnitureItems(context,
        currentItems.filter((o) => o.uid !== item.uid),
        FURNITURE_CATALOG[item.id].label + 'を撤去しました');
    });
  });
  palette.querySelectorAll('[data-palette-existing-variant]')
    .forEach((sel) => {
      sel.addEventListener('change', async () => {
        const currentItems = furnitureItemsForContext(context);
        const item = currentItems[Number(sel.dataset.paletteExistingVariant)];
        if (!item) return;
        item.variant = sel.value;
        await saveFurnitureItems(context, currentItems,
          FURNITURE_CATALOG[item.id].label + 'の種類を変えました');
      });
    });
}
function furnitureActionBarEl() {
  let bar = document.getElementById('furnitureActionBar');
  if (bar) return bar;
  bar = document.createElement('section');
  bar.id = 'furnitureActionBar';
  bar.className = 'hidden';
  bar.setAttribute('aria-label', '設置済み家具の操作');
  document.body.appendChild(bar);
  return bar;
}
function closeFurnitureActionBar() {
  furnitureActionContext = null;
  furnitureActionBarEl().classList.add('hidden');
  document.body.classList.remove('furniture-action-open');
}
function openFurnitureActionBar(context, uid) {
  if (!currentFurnitureContext()) return false;
  closeFurniturePalette();
  furnitureActionContext = { ...context, uid };
  furnitureActionBarEl().classList.remove('hidden');
  document.body.classList.add('furniture-action-open');
  refreshFurnitureActionBar();
  return !!furnitureActionContext;
}
function refreshFurnitureActionBar() {
  const bar = furnitureActionBarEl();
  if (!furnitureActionContext) {
    bar.classList.add('hidden');
    document.body.classList.remove('furniture-action-open');
    return;
  }
  const context = furnitureActionContext;
  const current = currentFurnitureContext();
  const items = current ? furnitureItemsForContext(context) : [];
  const item = items.find((o) => o.uid === context.uid);
  if (!current || current.id !== context.id ||
      current.floor !== context.floor || !item) {
    closeFurnitureActionBar();
    return;
  }
  const disabled = furniturePaletteSaving ? ' disabled' : '';
  bar.innerHTML = '<strong>' +
    escapeHtml(FURNITURE_CATALOG[item.id].label) + '</strong>' +
    '<button type="button" id="furnitureActionMove"' + disabled +
    '>移動</button>' +
    '<button type="button" id="furnitureActionRotate"' + disabled +
    '>向き変更</button>' +
    '<button type="button" id="furnitureActionRemove" class="danger"' +
    disabled + '>撤去</button>' +
    '<button type="button" id="furnitureActionClose">閉じる</button>';
  bar.querySelector('#furnitureActionClose')
    .addEventListener('click', closeFurnitureActionBar);
  bar.querySelector('#furnitureActionMove').addEventListener('click', () => {
    const currentItems = furnitureItemsForContext(context);
    const currentItem = currentItems.find((o) => o.uid === context.uid);
    if (!currentItem) return;
    closeFurnitureActionBar();
    startFurnitureAdjustment(context, currentItem, currentItems);
  });
  bar.querySelector('#furnitureActionRotate')
    .addEventListener('click', async () => {
      const currentItems = furnitureItemsForContext(context);
      const currentItem = currentItems.find((o) => o.uid === context.uid);
      if (!currentItem) return;
      const cand = { ...currentItem, ry: Math.atan2(
        Math.sin((currentItem.ry || 0) + Math.PI / 4),
        Math.cos((currentItem.ry || 0) + Math.PI / 4)) };
      const data = state.rooms[context.id];
      const reason = furniturePlacementReason(cand,
        currentItems.filter((o) => o.uid !== cand.uid),
        houseShapeOf(data), context.floor);
      if (reason) {
        toast('その向きにはできません（' + reason + '）');
        return;
      }
      await saveFurnitureItems(context,
        currentItems.map((o) => o.uid === cand.uid ? cand : o),
        FURNITURE_CATALOG[cand.id].label + 'の向きを変えました');
    });
  bar.querySelector('#furnitureActionRemove')
    .addEventListener('click', async () => {
      const currentItems = furnitureItemsForContext(context);
      const currentItem = currentItems.find((o) => o.uid === context.uid);
      if (!currentItem) return;
      const saved = await saveFurnitureItems(context,
        currentItems.filter((o) => o.uid !== currentItem.uid),
        FURNITURE_CATALOG[currentItem.id].label + 'を撤去しました');
      if (saved) closeFurnitureActionBar();
    });
}
function furniturePlacementBar() {
  let bar = document.getElementById('furniturePlaceBar');
  if (bar) return bar;
  bar = document.createElement('div');
  bar.id = 'furniturePlaceBar';
  bar.className = 'hidden';
  bar.innerHTML =
    '<div id="furniturePlaceTitle"></div>' +
    '<div id="furniturePlaceStatus" aria-live="polite"></div>' +
    '<div class="furniture-place-btns">' +
    '<button type="button" data-place-move="left" aria-label="左へ">←</button>' +
    '<button type="button" data-place-move="forward" aria-label="奥へ">↑</button>' +
    '<button type="button" data-place-move="back" aria-label="手前へ">↓</button>' +
    '<button type="button" data-place-move="right" aria-label="右へ">→</button>' +
    '<button type="button" id="furniturePlaceRotate">回転</button>' +
    '<button type="button" id="furniturePlaceCancel">取消</button>' +
    '<button type="button" id="furniturePlaceConfirm" class="primary">ここに置く</button>' +
    '</div>' +
    '<div class="furniture-place-hint">家具をドラッグしても動かせます。' +
    '歩行と視点もそのまま使えます。</div>';
  document.body.appendChild(bar);
  bar.querySelectorAll('[data-place-move]').forEach((btn) => {
    let timer = 0;
    const step = () => moveFurniturePlacement(btn.dataset.placeMove);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      step();
      clearInterval(timer);
      timer = setInterval(step, 170);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) {
      btn.addEventListener(ev, () => clearInterval(timer));
    }
  });
  bar.querySelector('#furniturePlaceRotate')
    .addEventListener('click', () => {
      const p = furniturePlacement;
      if (!p) return;
      p.item.ry = Math.atan2(
        Math.sin((p.item.ry || 0) + Math.PI / 4),
        Math.cos((p.item.ry || 0) + Math.PI / 4));
      syncFurniturePlacement();
    });
  bar.querySelector('#furniturePlaceCancel')
    .addEventListener('click', () => endFurniturePlacement(false));
  bar.querySelector('#furniturePlaceConfirm')
    .addEventListener('click', () => endFurniturePlacement(true));
  return bar;
}
function moveFurniturePlacement(dir) {
  const p = furniturePlacement;
  if (!p) return;
  // ボタンの向きは今見ている方向を基準にする。
  const fwdWorld = { x: Math.sin(camYawView), z: Math.cos(camYawView) };
  const c = Math.cos(p.plot.rotY), s = Math.sin(p.plot.rotY);
  const fwd = { x: fwdWorld.x * c - fwdWorld.z * s,
    z: fwdWorld.x * s + fwdWorld.z * c };
  const right = { x: fwd.z, z: -fwd.x };
  const vec = dir === 'forward' ? fwd
    : dir === 'back' ? { x: -fwd.x, z: -fwd.z }
    : dir === 'right' ? right : { x: -right.x, z: -right.z };
  const step = 0.25;
  p.item.x = Math.round((p.item.x + vec.x * step) * 100) / 100;
  p.item.z = Math.round((p.item.z + vec.z * step) * 100) / 100;
  syncFurniturePlacement();
}
function syncFurniturePlacement() {
  const p = furniturePlacement;
  if (!p) return;
  p.ghostItem.position.set(p.item.x, p.baseY, p.item.z);
  p.ghostItem.rotation.y = p.item.ry || 0;
  const fp = furnitureFootprint(p.item);
  p.ring.position.set(p.item.x, p.baseY + 0.03, p.item.z);
  p.ring.scale.set(fp.w + 0.24, 1, fp.d + 0.24);
  p.reason = furniturePlacementReason(p.item, p.others, p.shape, p.floor);
  const ok = p.reason === '';
  p.ring.material.color.set(ok ? '#2e9e62' : '#d64545');
  p.ghost.traverse((o) => {
    if (o.material && o.material.emissive) {
      o.material.emissive.set(ok ? '#14532d' : '#7f1d1d');
      o.material.emissiveIntensity = ok ? 0.18 : 0.45;
    }
  });
  const label = FURNITURE_CATALOG[p.item.id].label;
  document.getElementById('furniturePlaceTitle').textContent =
    p.mode === 'install'
      ? label + 'を設置しています'
      : label + 'を移動・向き変更しています';
  const status = document.getElementById('furniturePlaceStatus');
  status.textContent = ok
    ? (p.mode === 'install'
      ? 'この場所に設置できます。移動と向き変更をしてから「設置する」で確定します。'
      : 'この場所に置けます。移動と向き変更をしてから「ここに置く」で確定します。')
    : 'ここには置けません（' + p.reason + '）';
  status.classList.toggle('ng', !ok);
  const confirmBtn = document.getElementById('furniturePlaceConfirm');
  confirmBtn.textContent = p.mode === 'install' ? '設置する' : 'ここに置く';
  confirmBtn.disabled = !ok;
  document.getElementById('furniturePlaceCancel').textContent =
    p.mode === 'adjust' ? '完了' : '取消';
}
function startFurniturePlacement(opts) {
  if (furniturePlacement) {
    void endFurniturePlacement(false, { returnPalette: false });
  }
  const { plot, data, floor, shape, others, onDone, returnContext } = opts;
  const mode = opts.mode || 'adjust';
  const item = { ...opts.item };
  const baseY = floorBaseY(shape, floor);
  // 配置する家具が画面の中で見える立ち位置へ移ってから始める。
  // 奥まった場所に置かれた家具を探す状態にしない。壁際から見ると
  // カメラが壁に寄って家具が画面端へ切れるため、部屋の内側寄りで
  // 家具の斜め手前に立つ。
  {
    const halfW = shape.width / 2 - 1.2;
    const backZ = HOUSE_FRONT_Z + shape.depth - 1.2;
    const isNew = typeof item.x !== 'number' || typeof item.z !== 'number';
    const viewX = isNew ? -2.4
      : clamp(item.x - 2.4, -halfW, halfW);
    const viewZ = isNew ? HOUSE_FRONT_Z + 3.6
      : clamp(item.z - 3.2, HOUSE_FRONT_Z + 1.2, backZ);
    player.pos.copy(plotWorld(plot, viewX, viewZ, baseY));
    player.buildingFloor = floor;
    player.outdoorArea = '';
    player.stairBase = null;
    const into = plotWorld(plot, 0, 1, 0).sub(plotWorld(plot, 0, 0, 0));
    camYaw = camYawView = Math.atan2(into.x, into.z);
    camPitch = camPitchView = -0.18;
    player.yaw = camYaw;
  }
  if (typeof item.x !== 'number' || typeof item.z !== 'number') {
    // 新しい家具は自分の目の前に出す。そこが塞がっていれば、
    // 目の前の周りで一番近い置ける場所へ出す。
    const local = plotLocal(plot, player.pos);
    const half = shape.width / 2, back = HOUSE_FRONT_Z + shape.depth;
    const fp0 = furnitureFootprint({ ...item, x: 0, z: 0, ry: item.ry || 0 });
    // 部屋ローカルで、立ち位置から奥へ3.2m・横へ1.8mの斜め前に出す。
    // 自キャラの真後ろに隠れず、ソファのような幅のある家具でも
    // 全体が見える位置にする (入口は HOUSE_FRONT_Z 側、奥は +z)。
    // 横は入口の通り道 (中央) と反対側へ寄せる。
    const front = {
      x: clamp(local.x - 1.8,
        -half + fp0.w / 2 + 0.3, half - fp0.w / 2 - 0.3),
      z: clamp(local.z + 3.2,
        HOUSE_FRONT_Z + fp0.d / 2 + 0.3, back - fp0.d / 2 - 0.3),
    };
    item.x = Math.round(front.x * 20) / 20;
    item.z = Math.round(front.z * 20) / 20;
    item.ry = item.ry || 0;
    if (furniturePlacementReason(item, others, shape, floor)) {
      let found = null;
      for (let r = 0.3; r <= 3.6 && !found; r += 0.3) {
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
          const cand = { ...item,
            x: Math.round((front.x + Math.cos(a) * r) * 20) / 20,
            z: Math.round((front.z + Math.sin(a) * r) * 20) / 20 };
          if (!furniturePlacementReason(cand, others, shape, floor)) {
            found = cand;
            break;
          }
        }
      }
      if (found) { item.x = found.x; item.z = found.z; }
    }
  }
  // 既存家具を動かす間は元の家具を隠し、半透明の1点だけを見せる。
  const hiddenOriginals = [];
  if (item.uid && townGroup) {
    const itemWorld0 = plotWorld(plot, item.x, item.z, baseY);
    townGroup.traverse((o) => {
      if (o.userData && o.userData.furnitureUid === item.uid && o.visible) {
        const world = new THREE.Vector3();
        o.getWorldPosition(world);
        if (world.distanceTo(itemWorld0) < 0.12) {
          o.visible = false;
          hiddenOriginals.push(o);
        }
      }
    });
  }
  // 見本の家具を部屋の中に出す (半透明。確定するまで保存しない)。
  const ghost = new THREE.Group();
  ghost.position.set(plot.x, 0, plot.z);
  ghost.rotation.y = plot.rotY;
  const gen = addFurniture(ghost,
    { interior: { furniture: [item] } }, baseY, shape, data);
  for (const step of gen) { void step; }
  const ghostItem = ghost.children[0];
  ghost.traverse((o) => {
    o.castShadow = false;
    if (o.material) {
      o.material = o.material.clone();
      o.material.transparent = true;
      o.material.opacity = Math.min(o.material.opacity ?? 1, 0.82);
      o.material.depthWrite = false;
    }
  });
  const ring = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.02, 1)),
    new THREE.LineBasicMaterial({ color: '#2e9e62' }));
  ghost.add(ring);
  scene.add(ghost);
  furniturePlacement = { plot, floor, shape, item, others, baseY, mode,
    ghost, ghostItem, ring, onDone, returnContext, hiddenOriginals,
    reason: '', dragging: false };
  closeFurniturePalette();
  closeFurnitureActionBar();
  document.body.classList.add('furniture-placing');
  furniturePlacementBar().classList.remove('hidden');
  syncFurniturePlacement();
  // 配置中の家具が画面に入るよう、視点を家具の方へ向ける。
  const itemWorld = plotWorld(plot, item.x, item.z, baseY);
  const toItem = itemWorld.clone().sub(player.pos);
  if (Math.hypot(toItem.x, toItem.z) > 0.3) {
    camYaw = camYawView = Math.atan2(toItem.x, toItem.z);
    camPitch = camPitchView = -0.38;
    camDist = Math.max(camDist, 6.8);
  }
  updateCameraView(1);
}
async function endFurniturePlacement(confirmed, opts) {
  const p = furniturePlacement;
  if (!p) return false;
  furniturePlacement = null;
  scene.remove(p.ghost);
  disposeGroup(p.ghost);
  for (const original of p.hiddenOriginals || []) original.visible = true;
  furniturePlacementBar().classList.add('hidden');
  document.body.classList.remove('furniture-placing');
  let saved = false;
  if (confirmed && !p.reason && p.onDone) {
    saved = await p.onDone({ ...p.item });
  } else if (!confirmed) {
    toast(p.mode === 'adjust'
      ? '移動・向き変更を終えました' : '設置を取り消しました');
  }
  // 設置直後に調整モードへ移った場合は、家具メニューを重ねて開かない。
  if (!furniturePlacement &&
      (!opts || opts.returnPalette !== false) && p.returnContext) {
    openFurniturePalette(p.returnContext);
  }
  return saved;
}

/* ---------------- エモーション / 座る ---------------- */
const playerEmote = { id: null, startedAt: 0, seatId: null, lastAt: 0 };
const SEAT_TRANSITION_SEC = 0.75;
let seatTransition = null;
let pendingEmoteAfterStand = null;
const seatSmooth01 = (v) => {
  const x = clamp(v, 0, 1);
  return x * x * (3 - 2 * x);
};
function seatApproachPos(seat) {
  return new THREE.Vector3(
    seat.x + Math.sin(seat.ry) * 0.88,
    seat.floorY || 0,
    seat.z + Math.cos(seat.ry) * 0.88);
}
function finishSeatTransition() {
  if (!seatTransition) return;
  const tr = seatTransition;
  seatTransition = null;
  if (tr.kind === 'sit') {
    player.pos.copy(tr.seatPos);
    player.yaw = tr.seat.ry;
  } else {
    player.pos.copy(tr.approachPos);
    player.yaw = tr.seat.ry;
    if (playerEmote.id === 'stand') {
      playerEmote.id = null; playerEmote.seatId = null;
    }
    updatePlayerHeight();
    if (pendingEmoteAfterStand) {
      const id = pendingEmoteAfterStand;
      pendingEmoteAfterStand = null;
      startEmoteNow(id);
    }
  }
  updateSeatButton(true);
  pollMultiSoon();
}
function updateSeatTransition(nowMs) {
  if (!seatTransition) return false;
  const tr = seatTransition;
  const p = tr.holdProgress == null
    ? clamp(((nowMs || Date.now()) - tr.startedAt) / 1000 /
      SEAT_TRANSITION_SEC, 0, 1)
    : clamp(tr.holdProgress, 0, 1);
  if (tr.kind === 'sit') {
    if (p < 0.32) {
      // まず座席の前へ回り込み、座面へ向く。
      const q = seatSmooth01(p / 0.32);
      player.pos.lerpVectors(tr.fromPos, tr.approachPos, q);
      player.yaw = angleLerp(tr.fromYaw, tr.seat.ry, q);
    } else {
      // 後ろへ下がりながら腰を下ろす。
      const q = seatSmooth01((p - 0.32) / 0.68);
      player.pos.lerpVectors(tr.approachPos, tr.seatPos, q);
      player.yaw = tr.seat.ry;
    }
  } else if (p < 0.64) {
    // 先に腰を上げ、座席の前へ出る。
    const q = seatSmooth01(p / 0.64);
    player.pos.lerpVectors(tr.fromPos, tr.approachPos, q);
    player.yaw = tr.seat.ry;
  } else {
    player.pos.copy(tr.approachPos);
    player.yaw = tr.seat.ry;
  }
  if (p >= 1) finishSeatTransition();
  return true;
}
function startSeatTransition(kind, seat) {
  const now = Date.now();
  seatTransition = {
    kind, seat, startedAt: now,
    fromPos: player.pos.clone(), fromYaw: player.yaw,
    approachPos: seatApproachPos(seat),
    seatPos: new THREE.Vector3(seat.x, seat.y, seat.z),
  };
  playerEmote.id = kind === 'sit' ? 'sit' : 'stand';
  playerEmote.startedAt = now;
  playerEmote.seatId = seat.id;
  playerEmote.lastAt = now;
  player.moving = false;
  updateSeatButton(true);
  pollMultiSoon();
  setTimeout(pollMultiSoon, SEAT_TRANSITION_SEC * 1000 + 60);
}
function currentEmoteForAnim() {
  if (!playerEmote.id) return null;
  const def = emoteById(playerEmote.id);
  if (!def) return null;
  const elapsed = seatTransition && seatTransition.holdProgress != null
    ? seatTransition.holdProgress * SEAT_TRANSITION_SEC
    : (Date.now() - playerEmote.startedAt) / 1000;
  if (def.duration && elapsed > def.duration) {
    if (playerEmote.id === 'stand' && seatTransition) {
      finishSeatTransition();
    } else if (playerEmote.id === 'stand') {
      playerEmote.id = null; playerEmote.seatId = null;
      updatePlayerHeight();
    } else {
      playerEmote.id = null; playerEmote.seatId = null;
    }
    return null;
  }
  return { id: playerEmote.id, elapsed, seatId: playerEmote.seatId };
}
function startEmoteNow(id) {
  const now = Date.now();
  playerEmote.id = id; playerEmote.startedAt = now; playerEmote.seatId = null;
  playerEmote.lastAt = now;
  npcReactToEmote(id);
  pollMultiSoon();
}
function triggerEmote(id) {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  const def = emoteById(id);
  if (!def || def.hidden) return;
  // ポーズがポップアップに隠れないよう、押した直後に閉じる
  const popup = document.getElementById('emotePopup');
  if (popup) popup.classList.add('hidden');
  emoteEditMode = false;
  const now = Date.now();
  if (now - playerEmote.lastAt < 900 && playerEmote.id !== 'sit') return;
  if (id === 'sit') {
    if (playerEmote.id === 'sit') { standUp(); return; }
    if (playerEmote.id === 'stand') return;
    playerEmote.lastAt = now;
    playerEmote.id = 'sit'; playerEmote.startedAt = now; playerEmote.seatId = null;
    // 床座りはアニメーション側でおしりを床へ下げる (位置は変えない)
    toast('座りました（移動で立ちます）');
    npcReactToEmote(id);
    pollMultiSoon();
    return;
  }
  if (playerEmote.id === 'sit' || playerEmote.id === 'stand') {
    // 立ち上がる動きを見せてから次のポーズへ移る。
    standUp(id);
    return;
  }
  playerEmote.lastAt = now;
  startEmoteNow(id);
}
function standUp(pendingId) {
  if (playerEmote.id === 'stand') {
    if (typeof pendingId === 'string') pendingEmoteAfterStand = pendingId;
    return;
  }
  if (playerEmote.id !== 'sit') return;
  pendingEmoteAfterStand = typeof pendingId === 'string' ? pendingId : null;
  const seat = playerEmote.seatId ? findSeatById(playerEmote.seatId) : null;
  if (seat) {
    startSeatTransition('stand', seat);
    return;
  }
  const now = Date.now();
  playerEmote.id = 'stand'; playerEmote.startedAt = now;
  playerEmote.seatId = null; playerEmote.lastAt = now;
  updateSeatButton(true);
  pollMultiSoon();
  setTimeout(() => {
    if (playerEmote.id === 'stand' && !seatTransition) {
      playerEmote.id = null;
      updatePlayerHeight();
      if (pendingEmoteAfterStand) {
        const id = pendingEmoteAfterStand;
        pendingEmoteAfterStand = null;
        startEmoteNow(id);
      }
      pollMultiSoon();
    }
  }, SEAT_TRANSITION_SEC * 1000 + 60);
}
// 座れる場所: 街のベンチ + 家の中の椅子・ソファ
function availableSeats() {
  const seats = [];
  for (const b of townBenchSeats) seats.push({ ...b, floorY: 0, label: 'ベンチ' });
  const inside = townPlotInside(player.pos);
  if (inside) {
    const plot = inside.plot;
    const data = state.rooms[plot.id];
    const shape = houseShapeOf(data);
    const floor = clamp(player.buildingFloor, 1, buildingFloors(data));
    const fd = floorDataOf(data, floor);
    const baseY = floorBaseY(shape, floor);
    for (const item of furnitureOf(fd, data, shape)) {
      if (item.id === 'chair') {
        const w = plotWorld(plot, item.x, item.z, 0);
        seats.push({
          id: 'chair:' + plot.id + ':' + floor + ':' + item.uid,
          x: w.x, z: w.z, y: baseY + 0.02, floorY: baseY,
          ry: plot.rotY + (item.ry || 0) + Math.PI, label: '椅子',
        });
      } else if (item.id === 'sofa') {
        // 左右2席。中心は各クッションの前寄りで、膝とすねが
        // ソファ前面へ出る位置にする。座面上面0.50mに対しアバター原点は床+0.04mで、
        // おしりがクッション上面へ乗り、脚は前へ出て靴底が床へ付く。
        for (const off of [-0.45, 0.45]) {
          const depth = -0.02;
          const lx = item.x + off * Math.cos(item.ry || 0) +
            depth * Math.sin(item.ry || 0);
          const lz = item.z - off * Math.sin(item.ry || 0) +
            depth * Math.cos(item.ry || 0);
          const w = plotWorld(plot, lx, lz, 0);
          seats.push({
            id: 'sofa:' + plot.id + ':' + floor + ':' + item.uid + ':' + off,
            x: w.x, z: w.z, y: baseY + 0.04, floorY: baseY,
            ry: plot.rotY + (item.ry || 0) + Math.PI, label: 'ソファ',
          });
        }
      }
    }
  }
  return seats;
}
function findSeatById(id) {
  return availableSeats().find((seat) => seat.id === id) ||
    townBenchSeats.find((seat) => seat.id === id) || null;
}
function seatOccupied(seatId) {
  for (const u of remoteUsers.values()) {
    if (u.emote && u.emote.seatId === seatId) return true;
  }
  return false;
}
let nearestSeat = null;
let seatButtonAt = 0;
let seatButtonState = '';
const SEAT_ICONS = {
  // 座る姿: 頭・背中・座面・膝から下
  sit: '<circle cx="9" cy="4.5" r="2.4"/><path d="M9 7.5v6h7l1.5 6M9 10l5 2M7 20v-6.5h10"/>',
  // 立つ姿: 頭・胴・腕・脚
  stand: '<circle cx="12" cy="4" r="2.4"/><path d="M12 7v6M12 9l-4 3M12 9l4 3M12 13l-3.5 7M12 13l3.5 7"/>',
};
function setSeatButton(btn, state, label, disabled) {
  if (seatButtonState === state && btn.disabled === !!disabled) return;
  seatButtonState = state;
  btn.disabled = !!disabled;
  btn.title = label;
  btn.setAttribute('aria-label', label);
  btn.dataset.state = state;
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
    'stroke-linejoin="round" aria-hidden="true">' +
    SEAT_ICONS[state === 'stand' ? 'stand' : 'sit'] + '</svg>';
  btn.classList.remove('hidden');
}
function updateSeatButton(force) {
  const btn = document.getElementById('btnSeat');
  if (!btn) return;
  if (followMode.active || tour.active) {
    btn.classList.add('hidden');
    seatButtonState = '';
    return;
  }
  if (playerEmote.id === 'sit') {
    const moving = !!seatTransition;
    setSeatButton(btn, 'stand', moving ? '座っています…' : '立つ', moving);
    return;
  }
  if (playerEmote.id === 'stand') {
    setSeatButton(btn, 'stand', '立っています…', true);
    return;
  }
  // 毎フレーム全座席を走査してDOMを書き換えない
  const now = performance.now();
  if (!force && now - seatButtonAt < 150) return;
  seatButtonAt = now;
  // ソファの片側が使用中でも、空いているもう片側を選ぶ。
  let best = null, bestD = 1.9;
  let occupiedBest = null, occupiedD = 1.9;
  for (const seat of availableSeats()) {
    const d = Math.hypot(player.pos.x - seat.x, player.pos.z - seat.z);
    if (seatOccupied(seat.id)) {
      if (d < occupiedD) { occupiedD = d; occupiedBest = seat; }
    } else if (d < bestD) { bestD = d; best = seat; }
  }
  nearestSeat = best;
  if (best) {
    setSeatButton(btn, 'sit', best.label + 'に座る', false);
  } else if (occupiedBest) {
    setSeatButton(btn, 'occupied', occupiedBest.label + 'は使用中', true);
  } else {
    btn.classList.add('hidden');
    seatButtonState = '';
  }
}
function sitOnNearestSeat() {
  if (playerEmote.id === 'sit') { standUp(); return; }
  if (playerEmote.id === 'stand' || seatTransition) return;
  // 表示時ではなく押した時点で空席を選び直す。
  let seat = null, bestD = 1.9;
  for (const candidate of availableSeats()) {
    if (seatOccupied(candidate.id)) continue;
    const d = Math.hypot(player.pos.x - candidate.x,
      player.pos.z - candidate.z);
    if (d < bestD) { bestD = d; seat = candidate; }
  }
  if (!seat) return;
  nearestSeat = seat;
  startSeatTransition('sit', seat);
}
function npcReactToEmote(id) {
  for (const npc of npcs) {
    if (npc.pos.distanceTo(player.pos) > 5) continue;
    npc.emote = {
      id: id === 'bow' ? 'bow' : id === 'clap' ? 'clap' : 'wave',
      startedAt: Date.now(),
    };
    npc.yaw = Math.atan2(player.pos.x - npc.pos.x, player.pos.z - npc.pos.z);
    showBubble(npc, id === 'heart' ? 'ありがとうございます！'
      : id === 'sleepy' ? 'お疲れさまです。ゆっくりどうぞ。'
      : 'こんにちは！', 3600);
  }
}
const EMOTE_ICONS = {
  wave: '<path d="M7 11V5.5a1.5 1.5 0 0 1 3 0V10m0-5.5v-1a1.5 1.5 0 0 1 3 0V10m0-6a1.5 1.5 0 0 1 3 0v7m0-5a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7h-1c-3 0-5-1.6-6.4-4.4L3 11.6c-.4-1 .8-1.9 1.7-1.2L7 12"/>',
  bow: '<circle cx="15" cy="5" r="2.4"/><path d="M13 8 8 12l2 4M8 12l-3 3M10 16l-1 5M10 16l4 3 1 2"/>',
  jump: '<path d="M12 19V6M6 11l6-6 6 6"/><path d="M5 21h14"/>',
  clap: '<path d="M8 12V6a1.6 1.6 0 0 1 3.2 0V5a1.6 1.6 0 0 1 3.2 0v1a1.6 1.6 0 0 1 3.2 0v6a6.5 6.5 0 0 1-13 0v-3a1.6 1.6 0 0 1 3.2 0"/><path d="M4 3l1.5 1.5M20 3l-1.5 1.5M12 2v2.5"/>',
  dance: '<path d="M9 18V6l10-2v11"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="15" r="2.5"/>',
  laugh: '<circle cx="12" cy="12" r="9"/><path d="M7 14s1.8 2.6 5 2.6S17 14 17 14"/><path d="M8.5 9.5h.01M15.5 9.5h.01" stroke-width="3"/>',
  surprise: '<path d="M12 4v9"/><path d="M12 17.5h.01" stroke-width="3.4"/><circle cx="12" cy="12" r="9.5"/>',
  heart: '<path d="M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 7a4.6 4.6 0 0 1 8 2.8c0 5.7-8 10.7-8 10.7Z"/>',
  sleepy: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
  sit: '<path d="M7 4v9h9"/><path d="M7 13h10l1 7M7 20v-7"/>',
};
let emoteEditMode = false;
function emoteButtonHtml(id, editMode) {
  const def = emoteById(id);
  return '<button type="button" class="emote-btn" data-emote="' + id +
    '" title="' + def.label + '" aria-label="' + def.label + '">' +
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" ' +
    'stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (EMOTE_ICONS[id] || '') + '</svg><span>' + def.label + '</span>' +
    (editMode
      ? '<span class="emote-move"><i data-move="-1" aria-label="前へ">←</i>' +
        '<i data-move="1" aria-label="後ろへ">→</i></span>' : '') +
    '</button>';
}
function renderEmoteBar() {
  const bar = document.getElementById('emoteBar');
  if (!bar) return;
  const order = normalizeEmoteOrder(state.emoteOrder);
  bar.innerHTML = order.map((id) => emoteButtonHtml(id, false)).join('') +
    '<button type="button" class="emote-btn emote-edit" id="emoteEditBtn" ' +
    'title="並び替え" aria-label="エモーションの並び替え">並替</button>';
  bar.querySelectorAll('.emote-btn[data-emote]').forEach((btn) => {
    btn.addEventListener('click', () => triggerEmote(btn.dataset.emote));
    let pressTimer = null;
    btn.addEventListener('pointerdown', () => {
      pressTimer = setTimeout(openEmotePopup, 650);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) =>
      btn.addEventListener(ev, () => clearTimeout(pressTimer)));
  });
  const editBtn = document.getElementById('emoteEditBtn');
  if (editBtn) editBtn.addEventListener('click', openEmotePopup);
  renderEmotePopup();
}
function renderEmotePopup() {
  const grid = document.getElementById('emotePopupGrid');
  if (!grid) return;
  const order = normalizeEmoteOrder(state.emoteOrder);
  grid.innerHTML = order.map((id) => emoteButtonHtml(id, true)).join('');
  grid.querySelectorAll('.emote-btn[data-emote]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const move = e.target.closest('[data-move]');
      if (move) {
        moveEmote(btn.dataset.emote, Number(move.dataset.move));
        return;
      }
      triggerEmote(btn.dataset.emote);
    });
  });
}
function openEmotePopup() {
  emoteEditMode = true;
  renderEmotePopup();
  const popup = document.getElementById('emotePopup');
  if (popup) popup.classList.remove('hidden');
}
function closeEmotePopup() {
  emoteEditMode = false;
  const popup = document.getElementById('emotePopup');
  if (popup) popup.classList.add('hidden');
}
function moveEmote(id, dir) {
  const order = normalizeEmoteOrder(state.emoteOrder);
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  state.emoteOrder = order;
  renderEmoteBar();
  saveState(true); // ログイン時はDB、未ログイン時は端末へ
}
function setupEmoteUi() {
  const wrap = document.createElement('div');
  wrap.id = 'emoteWrap';
  wrap.innerHTML = '<div id="emoteBar" aria-label="エモーション"></div>';
  document.body.appendChild(wrap);
  const popup = document.createElement('div');
  popup.id = 'emotePopup';
  popup.className = 'hidden';
  popup.innerHTML =
    '<div class="emote-popup-head"><span>エモーションの並び替え</span>' +
    '<button type="button" id="emotePopupClose">完了</button></div>' +
    '<div id="emotePopupGrid"></div>';
  document.body.appendChild(popup);
  const seat = document.createElement('button');
  seat.type = 'button';
  seat.id = 'btnSeat';
  seat.className = 'hidden';
  document.body.appendChild(seat);
  seat.addEventListener('click', sitOnNearestSeat);
  document.getElementById('emotePopupClose')
    .addEventListener('click', closeEmotePopup);
  renderEmoteBar();
}

const NPC_DEFS = [
  { name: '案内役ミカ', cfg: { gender: 'female', facePattern: 6, skin: '#ffe0bd', hairStyle: 'twin', hairColor: '#c94f6d',
      topStyle: 'sailor', topColor: '#ffffff', bottomType: 'miniSkirt', bottomColor: '#4a5a7a', accessory: 'catEars' },
    lines: [
      'こんにちは！案内役のミカです。街の歩き方を説明しますね。',
      '移動はWASDキーか左のジョイスティック、視点はドラッグか右のジョイスティックです。',
      'ここは街です。中央公園と5つの通りに家が並んでいます。家に入ると展示が見られます。',
      '額縁をクリックすると展示の詳細とリンクが開きます。',
      '左上の表示が今いる場所です。メニューボタンで家の一覧や屋台へ行けます。',
      '自分の家では、「家具」ボタンから家具メニューを開いて設置できます。置いた家具をタップすると移動・向き変更・撤去もできます。展示・BGM・看板・外観は設定ボタンから変えられます。',
      'Googleログインすると、地図から空き家を選んで自分の家を持てます。',
      'チャットは左下のボタンから。近くにいる人に届きます。',
      '再生ボタンの自動巡回では、展示のある家を順に眺めます。手動操作で止まります。',
    ] },
  { name: '案内役ソラ', cfg: { gender: 'male', facePattern: 2, skin: '#f2c9a0', hairStyle: 'short', hairColor: '#3a4a6a',
      topStyle: 'hoodie', topColor: '#5a9e7a', bottomType: 'longPants', bottomColor: '#5a4a3a', accessory: 'none' },
    lines: [
      'やあ、案内役のソラだよ。街の仕組みを説明するね。',
      '家の中では、その家に設定されている曲が流れるよ。外では鳴らないよ。音量は上部で調整できる。',
      '目のボタンかVキーで一人称と三人称を切り替えられる。ホイールでカメラ距離も変えられるよ。',
      '他の訪問者のアバターも街に表示される。頭上の名前がその人の名前だよ。',
      '右下の顔ボタンでエモーションができるよ。ベンチに近づくと座れるよ。',
      '広場と市場レーンの屋台にも展示があるよ。メニューから屋台へ行けるよ。',
      '家の看板をクリックすると住所と入居情報が出るよ。増築した家は中の階段で上の階へ行けるよ。',
      '名前とアバターは上部のボタンで設定できるよ。着せ替えは部位ごとに選べるよ。',
      '夜になるとガス灯と窓明かりがつくよ。天候も移り変わるよ。',
    ] }
];
// 案内役は初期表示の後に順次生成する。生成前は色だけの簡略表示を置く。
function npcPlaceholder(def) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.72, 4, 10),
    new THREE.MeshStandardMaterial({
      color: def.cfg.topColor || '#7fb3d5', roughness: 0.8 }));
  body.position.y = 0.95;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 12),
    new THREE.MeshStandardMaterial({ color: def.cfg.skin || '#ffe0bd',
      roughness: 0.7 }));
  head.position.y = 1.72;
  g.add(head);
  g.userData.placeholder = true;
  return g;
}
const npcs = NPC_DEFS.map((def, i) => {
  const avatar = npcPlaceholder(def);
  scene.add(avatar);
  return { def, avatar, built: false,
    pos: new THREE.Vector3(i === 0 ? 4 : -5, 0, 11),
    target: null, wait: Math.random() * 3, phase: 0, yaw: Math.PI, greetAt: 0, lineIndex: 0, bubbleUntil: 0 };
});
function queueNpcs() {
  if (loginLoadPaused() || townPlotInside(player.pos)) return;
  npcs.forEach((npc, i) => {
    if (npc.built || npc.queued) return;
    // 生成に失敗したら毎フレーム作り直さない。少し待って再試行する。
    if (npc.retryAt && performance.now() < npc.retryAt) return;
    const dist = npc.pos.distanceTo(player.pos);
    if (dist > QUALITY.walkerRadius) return;
    npc.queued = true;
    queueAsset({
      id: 'avatar:npc:' + i, manifestId: 'avatar:body',
      distance: dist, loadRadius: QUALITY.walkerRadius + 6,
      position: { x: npc.pos.x, z: npc.pos.z },
      priority: PRIORITY.visible + i, label: npc.def.name, cache: false,
      meta: { kind: 'avatar-npc' },
      onCancel: () => { npc.queued = false; },
      load: () => {
        npc.queued = false;
        if (npc.built) return true;
        let built;
        try {
          built = buildAvatar(
            Object.assign({}, npc.def.cfg, { name: npc.def.name }));
        } catch (e) {
          npc.retryAt = performance.now() + 3000;
          throw e;
        }
        built.position.copy(npc.avatar.position);
        built.rotation.y = npc.avatar.rotation.y;
        scene.remove(npc.avatar);
        disposeGroup(npc.avatar);
        npc.avatar = built;
        npc.built = true;
        scene.add(built);
        return true;
      },
    });
  });
}
function placeNpcs() {
  // 撮影ステージでは案内NPCを置かない (隔離・単独表示)。
  if (PHOTO_STAGE) return;
  npcs.forEach((npc, i) => {
    npc.pos.set(i === 0 ? 5.5 : -6.5, 0, 7.4);
    npc.target = null; npc.wait = 1 + i;
  });
}
function updateNpcs(dt, t) {
  queueNpcs();
  for (const npc of npcs) {
    let moving = false;
    if (npc.wait > 0) { npc.wait -= dt; }
    else {
      if (!npc.target) {
        // 中央公園と中央通りを歩く (噴水は避ける)
        const ta = Math.random() * Math.PI * 2;
        const tr = 11 + Math.random() * 6;
        const tx = Math.sin(ta) * tr;
        const tz = Math.cos(ta) * Math.min(tr, 15.5);
        npc.target = new THREE.Vector3(tx, 0, tz);
      }
      const to = npc.target.clone().sub(npc.pos); to.y = 0;
      const d = to.length();
      if (d < 0.3) { npc.target = null; npc.wait = 2 + Math.random() * 4; }
      else {
        to.normalize();
        npc.pos.addScaledVector(to, Math.min(d, dt * 1.6));
        npc.yaw = Math.atan2(to.x, to.z);
        npc.phase += dt * 7;
        moving = true;
      }
    }
    npc.avatar.position.copy(npc.pos);
    npc.avatar.rotation.y = npc.yaw;
    if (npc.built) animateAvatar(npc.avatar, npc.phase, moving, dt, t,
      npc.emote ? { id: npc.emote.id, elapsed: (Date.now() - npc.emote.startedAt) / 1000 } : null);
    // 近づいたらシステム説明を順番に話す (会話はできないので説明に徹する)
    const dist = npc.pos.distanceTo(player.pos);
    if (dist < 6 && t > npc.greetAt) {
      npc.greetAt = t + 16;
      const line = npc.def.lines[npc.lineIndex % npc.def.lines.length];
      npc.lineIndex += 1;
      npc.yaw = Math.atan2(player.pos.x - npc.pos.x, player.pos.z - npc.pos.z);
      showBubble(npc, line, 9000);
      chatLog(npc.def.name, line, 'npc');
    }
  }
}


/* ---------------- 街を歩くキャラクター ----------------
   おもちさんとマシュマロ3体。切り抜き貼りではなく3D造形で、
   正本デザイン (ずんぐり丸く高さ≒幅・点目・小さな口・ピンクほっぺ・
   両脇の小さな手・底の小さな足と水色グレーの陰・角やくびれなし) を守る。
   位置はサーバー時刻から決まる決定論的な巡回で、全員の画面で同じ場所。
   DBには書き込まない。生成は初期表示の後に順次ロードへ積む。 */
function omochiBodyGeometry() {
  // デザイン画どおり、高さと幅がほぼ同じ丸い体。体の底は足の付け根で
  // 終わり、左右の短い足が底の輪郭から下へ見える。足を一体形状の
  // 凹みだけで作ると裏面輪郭が谷間を埋めるため、足は別部品として
  // 体の底へ深く重ね、輪郭線まで含めて実際に見える形にする。
  const prof = [
    [0.001, 0.100], [0.12, 0.095], [0.22, 0.100], [0.32, 0.130],
    [0.40, 0.200], [0.45, 0.320], [0.465, 0.470], [0.455, 0.630],
    [0.42, 0.770], [0.35, 0.880], [0.23, 0.950], [0.001, 0.985],
  ];
  const spline = new THREE.SplineCurve(
    prof.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.LatheGeometry(spline.getPoints(64), 72);
  geo.computeVertexNormals();
  // 下部だけ青灰色へ寄せる。
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const white = new THREE.Color('#ffffff');
  const shade = new THREE.Color('#aebfca');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = THREE.MathUtils.clamp((0.29 - y) / 0.22, 0, 1);
    c.copy(white).lerp(shade, k * 0.78);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}
function omochiFacePart(mesh, side, x, y, bodyRadius) {
  // 目とほっぺは、体の表面の内側へ少し埋めて付ける。中心を表面より
  // 外へ置くと斜め・横から宙に浮いて見えるため、表面上の位置から
  // 法線方向へ寄せ、部品の向きも体の曲面へ合わせる。
  const z = Math.sqrt(Math.max(0, bodyRadius * bodyRadius - x * x)) - 0.008;
  mesh.position.set(side * x, y, z);
  mesh.rotation.y = side * Math.asin(x / bodyRadius);
  return mesh;
}
function omochiFootGeometry() {
  // 足は丸い球ではなく、デザイン画どおり側面がほぼ真っすぐで
  // 底が丸く平らな短い突起。原点は地面で、上部は体の底へ重なる。
  const prof = [
    [0.001, 0.000], [0.050, 0.000], [0.064, 0.006],
    [0.071, 0.022], [0.072, 0.045], [0.072, 0.105],
    [0.068, 0.135], [0.052, 0.158], [0.025, 0.170],
    [0.001, 0.172],
  ];
  const geo = new THREE.LatheGeometry(
    prof.map(([x, y]) => new THREE.Vector2(x, y)), 40);
  geo.computeVertexNormals();
  return geo;
}
function omochiMouthGeometry() {
  // 口は平面の弧を体へ押し込むのではなく、体の曲面に沿う小さな
  // 曲線にする。中心線を表面の少し外へ置き、埋まらず浮かない。
  const points = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16 * 2 - 1;
    const x = t * 0.052;
    const y = 0.552 + t * t * 0.026;
    const bodyRadius = 0.464 - Math.abs(t) * 0.002;
    const z = Math.sqrt(Math.max(0, bodyRadius * bodyRadius - x * x)) + 0.006;
    points.push(new THREE.Vector3(x, y, z));
  }
  return new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points), 32, 0.0105, 10, false);
}
function walkerBodyGeometry(kind) {
  if (kind === 'omochi') return omochiBodyGeometry();
  // マシュマロは底の閉じた円筒
  const prof = [
    [0.001, 0.02], [0.30, 0.02], [0.40, 0.06], [0.44, 0.16],
    [0.45, 0.42], [0.44, 0.66], [0.40, 0.80], [0.30, 0.90],
    [0.16, 0.96], [0.001, 0.98],
  ];
  return new THREE.LatheGeometry(
    prof.map(([x, y]) => new THREE.Vector2(x, y)), 48);
}
function buildWalker(kind, bodyColor) {
  const g = new THREE.Group();
  const bodyGeo = walkerBodyGeometry(kind);
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor, roughness: 0.85, metalness: 0,
    vertexColors: kind === 'omochi',
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  g.add(body);
  // 輪郭: 少し大きい裏面メッシュで正本の太い輪郭線を出す
  const outline = new THREE.Mesh(bodyGeo, new THREE.MeshBasicMaterial({
    color: '#303030', side: THREE.BackSide,
  }));
  outline.scale.set(1.035, 1.025, 1.035);
  outline.position.y = -0.006;
  g.add(outline);
  // おもちさんの下部の青灰色は一体形状の頂点色で出す。
  // マシュマロだけ底の陰を薄く重ねる。
  if (kind === 'marshmallow') {
    const shadeProf = [[0.001, 0.025], [0.31, 0.025], [0.41, 0.065],
      [0.45, 0.16], [0.455, 0.28]];
    const shadeGeo = new THREE.LatheGeometry(
      shadeProf.map(([x, y]) => new THREE.Vector2(x, y)), 28);
    const shade = new THREE.Mesh(shadeGeo, new THREE.MeshStandardMaterial({
      color: '#b9c9cf', roughness: 0.9, transparent: true, opacity: 0.55,
    }));
    shade.scale.set(1.012, 1, 1.012);
    g.add(shade);
  }
  const dark = new THREE.MeshStandardMaterial({ color: '#303030', roughness: 0.6 });
  // 点目。おもちさんは体の表面へ埋めて付け、浮かせない。
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 12, 10), dark);
    if (kind === 'omochi') {
      omochiFacePart(eye, side, 0.155, 0.63, 0.455);
      eye.scale.set(1, 1, 0.38);
    } else {
      eye.position.set(side * 0.155, 0.67, 0.44);
      eye.scale.z = 0.55;
    }
    g.add(eye);
    // ピンクほっぺ。表面へ沿わせ、横から離れて見えないようにする。
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10),
      new THREE.MeshStandardMaterial({
        color: '#f6c9d4', roughness: 1, transparent: true, opacity: 0.92,
      }));
    if (kind === 'omochi') {
      omochiFacePart(cheek, side, 0.27, 0.525, 0.464);
      cheek.scale.set(0.95, 0.55, 0.18);
    } else {
      cheek.position.set(side * 0.30, 0.57, 0.36);
      cheek.scale.set(0.9, 0.55, 0.28);
      cheek.rotation.y = side * 0.65;
    }
    g.add(cheek);
    // 両脇の小さな手
    const armMat = new THREE.MeshStandardMaterial({
      color: bodyColor, roughness: 0.85, metalness: 0,
    });
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(
      kind === 'omochi' ? 0.052 : 0.075,
      kind === 'omochi' ? 0.085 : 0.14, 4, 10), armMat);
    arm.position.set(side * (kind === 'omochi' ? 0.435 : 0.52),
      kind === 'omochi' ? 0.40 : 0.45, 0.01);
    arm.rotation.z = side * 0.28;
    arm.castShadow = true;
    arm.name = side < 0 ? 'armL' : 'armR';
    arm.userData.basePos = arm.position.clone();
    arm.userData.baseRotZ = arm.rotation.z;
    g.add(arm);
    const armOutline = new THREE.Mesh(arm.geometry, outline.material);
    armOutline.position.copy(arm.position);
    armOutline.rotation.copy(arm.rotation);
    armOutline.scale.setScalar(1.18);
    armOutline.name = arm.name + 'Outline';
    armOutline.userData.basePos = armOutline.position.clone();
    armOutline.userData.baseRotZ = armOutline.rotation.z;
    g.add(armOutline);
    // 足は腰の下、前後中心に置く短い突起。上部を体の底へ深く重ね、
    // 下部と輪郭が地面の上へ実際に見える。前に突き出さない。
    const footMat = kind === 'omochi'
      ? new THREE.MeshStandardMaterial({
        color: '#c3d3da', roughness: 0.9, metalness: 0,
      })
      : bodyMat;
    const foot = new THREE.Mesh(
      kind === 'omochi'
        ? omochiFootGeometry()
        : new THREE.SphereGeometry(0.105, 24, 16),
      footMat);
    const footY = kind === 'omochi' ? 0 : 0.07;
    foot.position.set(side * (kind === 'omochi' ? 0.195 : 0.235), footY, 0);
    foot.scale.set(kind === 'omochi' ? 1 : 0.72,
      kind === 'omochi' ? 1 : 0.72,
      kind === 'omochi' ? 1.12 : 0.84);
    foot.castShadow = true;
    foot.name = side < 0 ? 'footL' : 'footR';
    foot.userData.baseY = footY;
    foot.userData.basePos = foot.position.clone();
    g.add(foot);
    const footOutline = new THREE.Mesh(foot.geometry, outline.material);
    footOutline.position.copy(foot.position);
    footOutline.scale.set(kind === 'omochi' ? 1.18 : 0.84,
      kind === 'omochi' ? 1.04 : 0.82,
      kind === 'omochi' ? 1.32 : 0.96);
    footOutline.name = foot.name + 'Outline';
    footOutline.userData.baseY = footY;
    footOutline.userData.basePos = footOutline.position.clone();
    g.add(footOutline);
  }
  // 小さな口。おもちさんは体の曲面に沿う曲線で、正面・斜めで見える。
  const mouth = kind === 'omochi'
    ? new THREE.Mesh(omochiMouthGeometry(), dark)
    : new THREE.Mesh(
      new THREE.TorusGeometry(0.055, 0.013, 6, 14, Math.PI), dark);
  if (kind !== 'omochi') {
    mouth.position.set(0, 0.615, 0.46);
    mouth.rotation.z = Math.PI;
  }
  mouth.name = 'mouth';
  g.add(mouth);
  g.userData.walkerKind = kind;
  return g;
}
const WALKER_DEFS = [
  { id: 'omochi', name: 'おもちさん', kind: 'omochi', color: '#ffffff',
    route: WALKER_ROUTES.omochi,
    greet: 'こんにちは。おさんぽ中だよ。',
    reply: 'うんうん。街、気持ちいいね。' },
  { id: 'marshGreen', name: 'マシュマロ', kind: 'marshmallow', color: '#cfe8c9',
    route: WALKER_ROUTES.marshGreen,
    greet: 'やあ。中央通りをおさんぽ中。',
    reply: 'そうだね。' },
  { id: 'marshRed', name: 'マシュマロ', kind: 'marshmallow', color: '#f6cdd2',
    route: WALKER_ROUTES.marshRed,
    greet: 'こんにちは。',
    reply: 'うん。' },
  { id: 'marshYellow', name: 'マシュマロ', kind: 'marshmallow', color: '#f7e3ae',
    route: WALKER_ROUTES.marshYellow,
    greet: 'もみじ通り、いい景色だね。',
    reply: 'ね。' },
];
const walkers = WALKER_DEFS.map((def) => ({
  def, avatar: null, built: false, tapStop: null, resumeFrom: null,
  pos: new THREE.Vector3(0, 0, 0), yaw: 0, bubbleUntil: 0, greetAt: 0,
  bubbleHeight: 1.35,
}));
function queueWalkers() {
  if (loginLoadPaused() || townPlotInside(player.pos)) return;
  walkers.forEach((walker, i) => {
    if (walker.built || walker.queued) return;
    if (walker.retryAt && performance.now() < walker.retryAt) return;
    const dist = walker.pos.distanceTo(player.pos);
    if (dist > QUALITY.walkerRadius) return;
    walker.queued = true;
    queueAsset({
      id: 'avatar:walker:' + walker.def.id, manifestId: 'avatar:body',
      distance: dist, loadRadius: QUALITY.walkerRadius + 6,
      position: { x: walker.pos.x, z: walker.pos.z },
      priority: PRIORITY.visible + 4 + i, label: walker.def.name, cache: false,
      meta: { kind: 'avatar-walker' },
      onCancel: () => { walker.queued = false; },
      load: () => {
        walker.queued = false;
        if (walker.built) return true;
        try {
          walker.avatar = buildWalker(walker.def.kind, walker.def.color);
        } catch (e) {
          walker.retryAt = performance.now() + 3000;
          throw e;
        }
        walker.built = true;
        scene.add(walker.avatar);
        return true;
      },
    });
  });
}
let walkerFrozenSec = null;
function tapWalker(walker) {
  if (!walker || walker.def.id !== 'omochi' || !walker.avatar) return false;
  const nowMs = performance.now();
  walker.tapStop = {
    start: nowMs, until: nowMs + 2800,
    x: walker.pos.x, z: walker.pos.z,
    yaw: Math.atan2(player.pos.x - walker.pos.x,
      player.pos.z - walker.pos.z),
  };
  walker.resumeFrom = null;
  showBubble(walker, 'ありがとう！', 2400);
  return true;
}
function updateWalkers(dt, t) {
  const tSec = walkerFrozenSec ?? (nowServerMs() / 1000);
  for (const walker of walkers) {
    let at = walkerPositionAt(walker.def.route, tSec);
    const nowMs = performance.now();
    if (walker.tapStop && nowMs >= walker.tapStop.until) {
      walker.resumeFrom = { x: walker.tapStop.x, z: walker.tapStop.z,
        yaw: walker.tapStop.yaw, start: nowMs, until: nowMs + 1400 };
      walker.tapStop = null;
      if (walker.avatar) updateHearts(walker.avatar, false, 0);
    }
    if (walker.tapStop) {
      at = { x: walker.tapStop.x, z: walker.tapStop.z,
        yaw: walker.tapStop.yaw, moving: false, phase: 0 };
    } else if (walker.resumeFrom && nowMs < walker.resumeFrom.until) {
      const k = (nowMs - walker.resumeFrom.start) /
        (walker.resumeFrom.until - walker.resumeFrom.start);
      const ease = k * k * (3 - 2 * k);
      at = { ...at,
        x: walker.resumeFrom.x + (at.x - walker.resumeFrom.x) * ease,
        z: walker.resumeFrom.z + (at.z - walker.resumeFrom.z) * ease,
        moving: true, phase: k * 7 };
    } else if (walker.resumeFrom) walker.resumeFrom = null;
    walker.effectiveAt = at;
    walker.pos.set(at.x, 0, at.z);
    walker.yaw = at.yaw;
    if (!walker.avatar) { queueWalkers(); continue; }
    // 遠いキャラは非表示にしてスマホ性能を圧迫しない
    const dist = walker.pos.distanceTo(player.pos);
    const visible = dist < 70;
    walker.avatar.visible = visible;
    if (!visible) continue;
    const bob = at.moving ? Math.abs(Math.sin(at.phase)) * 0.045 : 0;
    const squash = at.moving ? Math.sin(at.phase * 2) * 0.02 : 0;
    walker.avatar.position.set(at.x, bob, at.z);
    if (walker.tapStop) {
      updateHearts(walker.avatar, true,
        (nowMs - walker.tapStop.start) / 1000, { baseY: 1.12 });
    }
    walker.avatar.rotation.y = at.yaw;
    walker.avatar.rotation.z = at.moving ? Math.sin(at.phase) * 0.045 : 0;
    walker.avatar.scale.set(1 + squash, 1 - squash, 1 + squash);
    // 手足を歩行に合わせてはっきり振る。付け根は体へ重ねたまま、
    // 前後の振りと小さな持ち上げだけを付け、止まると通常の姿へ戻す。
    const swing = at.moving ? Math.sin(at.phase) : 0;
    for (const [name, sign] of [['armL', 1], ['armR', -1],
        ['armLOutline', 1], ['armROutline', -1]]) {
      const arm = walker.avatar.getObjectByName(name);
      if (!arm) continue;
      const base = arm.userData.basePos;
      arm.rotation.x = swing * 0.58 * sign;
      arm.rotation.z = (arm.userData.baseRotZ || 0) +
        (at.moving ? Math.abs(Math.cos(at.phase)) * 0.06 * -sign : 0);
      if (base) {
        arm.position.set(base.x,
          base.y + (at.moving ? Math.abs(Math.cos(at.phase)) * 0.018 : 0),
          base.z + swing * 0.052 * sign);
      }
    }
    for (const [name, sign] of [['footL', 1], ['footR', -1],
        ['footLOutline', 1], ['footROutline', -1]]) {
      const foot = walker.avatar.getObjectByName(name);
      if (!foot) continue;
      const base = foot.userData.basePos;
      const lift = at.moving
        ? Math.max(0, Math.sin(at.phase * sign)) * 0.038 : 0;
      foot.rotation.x = -swing * 0.20 * sign;
      if (base) {
        foot.position.set(base.x, base.y + lift,
          base.z + swing * 0.058 * sign);
      } else {
        foot.position.z = swing * 0.058 * sign;
        foot.position.y = (foot.userData.baseY ?? 0.07) + lift;
      }
    }
    // 近づいたら挨拶 (会話前提の説明はしない)
    if (dist < 3.2 && t > walker.greetAt) {
      walker.greetAt = t + 45;
      showBubble(walker, walker.def.greet, 4200);
    }
  }
}

/* ---------------- 移動・衝突 ---------------- */
const keys = {};
// 左ジョイスティック周囲の WSAD 表示を、押しているキーに合わせて光らせる
function highlightJoyKeys() {
  document.querySelectorAll('.joy-key').forEach((el) => {
    el.classList.toggle('active', !!keys[el.dataset.key]);
  });
}
addEventListener('keydown', (e) => {
  if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
  keys[e.key.toLowerCase()] = true;
  highlightJoyKeys();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
  if (tour.active) stopTour('手動操作のため自動巡回を止めました');
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; highlightJoyKeys(); });

// キャラクターの見た目の半径。頭・髪は約0.46m、耳・腕・スカートは
// 約0.52mまで張り出し、身長倍率で最大1.08倍になる。壁・家具・
// 手すりには、この見た目が触れる手前で止まる。中心だけを壁面から
// 0.35m離す旧判定では、内壁面までの距離が0.23mしかなく、体が
// 半分めり込んで見えた。
const AVATAR_VISUAL_R = 0.57;
// ツインテール (横へ約0.78m)・ポニーテール (後ろへ約0.82m)・
// 麦わら帽子 (つば半径0.70m)・キャップのつば・着物の袖・バッグは
// 基本の見た目より張り出す。壁・家具・屋外の障害物では実際の
// 張り出しで止まる。ドア・階段・ベランダのように通路自体が
// 狭い場所では基本半径で判定し、通れなくならないようにする
// (髪・つばが枠へ軽く触れることは残る)。
function avatarVisualR() {
  const cfg = state.avatar || {};
  let extent = 0.52;
  if (cfg.hairStyle === 'twin') extent = Math.max(extent, 0.78);
  if (cfg.hairStyle === 'ponytail' || cfg.hairStyle === 'sidetail') {
    extent = Math.max(extent, 0.82);
  }
  if (cfg.headAccessory === 'strawHat') extent = Math.max(extent, 0.70);
  if (cfg.headAccessory === 'cap') extent = Math.max(extent, 0.91);
  if (cfg.topStyle === 'kimono') extent = Math.max(extent, 0.59);
  if (cfg.carryAccessory === 'bag') extent = Math.max(extent, 0.59);
  const scale = clamp(Number(cfg.heightScale) || 1, 0.92, 1.08);
  return Math.max(AVATAR_VISUAL_R, extent * scale);
}
// 内壁の表示面は構造上の壁面より室内側へ0.12m出ている。
const WALL_FACE_OFFSET = 0.12;
const PLAYER_R = AVATAR_VISUAL_R + WALL_FACE_OFFSET;
// 手すりの表示面は歩ける範囲の縁より少し内側にある。
const RAILING_INSET = AVATAR_VISUAL_R + 0.13;

// 家まわりの当たり判定形状 (家ローカル座標)。壁そのものは
// canMoveTown の壁帯で判定し、ここでは壁から張り出すものと
// 敷地・テラス・ベランダの物を、表示部品の位置・倍率から作る。
// 形は {x,z,hw,hd,ry} の矩形か {x,z,r} の円で、y0..y1 が
// 高さの範囲。outsideOnly は正面の外側だけに効くもの。
const collisionShapesCache = new WeakMap();
function buildingCollisionShapes(data, plot, resolved) {
  if (data && typeof data === 'object' && plot) {
    const hasContent = !!(data.occupied && data.exhibits &&
      data.exhibits.some(exhibitHasContent));
    const hit = collisionShapesCache.get(data);
    if (hit && hit.plotId === plot.id && hit.resolved === resolved &&
        hit.seasonalStage === seasonalStage &&
        hit.occupied === data.occupied && hit.hasContent === hasContent) {
      return hit.shapes;
    }
    const shapes = buildingCollisionShapesUncached(data, plot, resolved);
    collisionShapesCache.set(data, { plotId: plot.id, resolved,
      seasonalStage, occupied: data.occupied, hasContent, shapes });
    return shapes;
  }
  return buildingCollisionShapesUncached(data, plot, resolved);
}
function buildingCollisionShapesUncached(data, plot, resolved) {
  const shapes = [];
  const front = HOUSE_FRONT_Z;
  const lotCenterZ = (plot.lotBack - plot.lotFront) / 2;
  const opts = (resolved.ext && resolved.ext.options) || {};
  // 敷地境界の生垣 (両側・奥)。葉房は中心線から約0.55m張り出す。
  for (const sideSign of [-1, 1]) {
    shapes.push({
      x: sideSign * (plot.lotWidth / 2 - 0.17), z: lotCenterZ,
      hw: 0.55, hd: (plot.lotDepth - 0.3) / 2, y0: 0, y1: 1.0,
    });
  }
  shapes.push({
    x: 0, z: plot.lotBack - 0.17,
    hw: (plot.lotWidth - 0.3) / 2, hd: 0.55, y0: 0, y1: 1.0,
  });
  // 前面は柵が無い家では生垣が境界になる (門の幅2.2mを空ける)。
  if ((opts.fence || 'none') === 'none') {
    const segLen = plot.lotWidth / 2 - 1.1;
    for (const sideSign of [-1, 1]) {
      shapes.push({
        x: sideSign * (1.1 + segLen / 2), z: -plot.lotFront + 0.17,
        hw: segLen / 2, hd: 0.55, y0: 0, y1: 1.0, outsideOnly: true,
      });
    }
  }
  // 門柱
  for (const gx of [-1.18, 1.18]) {
    shapes.push({
      x: gx, z: -plot.lotFront + 0.12, hw: 0.15, hd: 0.15,
      y0: 0, y1: 1.22, outsideOnly: true,
    });
  }
  // ウィンドウ展示の額縁は外壁面より約0.24m出ている。
  if (data.occupied && data.exhibits.some(exhibitHasContent)) {
    shapes.push({
      x: BUILDING_ANCHORS.windowDisplay.x, z: front - 0.22,
      hw: 0.98, hd: 0.05, y0: 0.9, y1: 2.6, outsideOnly: true,
    });
  }
  // クリスマスのリースと玄関脇の電球列も壁面から出ている。
  if (seasonalStage === 'christmas') {
    shapes.push({
      x: 1.52, z: front - 0.18, hw: 0.34, hd: 0.08,
      y0: 1.3, y1: 2.3, outsideOnly: true,
    });
    for (const lx of [-1.08, 1.08]) {
      shapes.push({
        x: lx, z: front - 0.22, hw: 0.05, hd: 0.05,
        y0: 0.4, y1: 2.55, outsideOnly: true,
      });
    }
  }
  for (const part of resolved.parts) {
    const at = part.at || [0, 0, 0];
    const scale = part.scale || [1, 1, 1];
    if (part.part === 'fence') {
      shapes.push({
        x: at[0], z: at[2], hw: 1.2 * (scale[0] || 1),
        hd: part.variant === 'hedge' ? 0.35 : 0.05, ry: part.ry || 0,
        y0: 0, y1: 1.0, outsideOnly: true,
      });
    } else if (part.part === 'porch') {
      const wide = part.variant === 'wide';
      for (const sideSign of [-1, 1]) {
        shapes.push({
          x: at[0] + sideSign * (wide ? 1.95 : 1.22),
          z: at[2] - (wide ? 1.14 : 1.08), r: 0.09,
          y0: 0, y1: 2.5, outsideOnly: true,
        });
      }
    } else if (part.part === 'lamp') {
      shapes.push({
        x: at[0], z: at[2], r: 0.21, y0: 0, y1: 2.6, outsideOnly: true,
      });
    } else if (part.part === 'planter') {
      // 玄関脇とベランダのプランター。葉・花の張り出しまで入れる。
      shapes.push({
        x: at[0], z: at[2], hw: 0.48 * (scale[0] || 1),
        hd: 0.38 * (scale[2] || 1), ry: part.ry || 0,
        y0: at[1], y1: at[1] + 0.95 * (scale[1] || 1),
        outsideOnly: at[1] < 0.5,
        // ベランダのプランターは出入口の脇にあり、室内側から
        // 出る動きまで止めない (ベランダへ出てから効く)。
        skipInsideHouse: at[1] >= 0.5,
      });
    } else if (part.part === 'baywindow') {
      if (part.variant === 'round') {
        shapes.push({
          x: at[0], z: at[2] - 0.04, r: 0.85,
          y0: 0, y1: 2.7, outsideOnly: true,
        });
      } else {
        shapes.push({
          x: at[0], z: at[2] - 0.30, hw: 0.85, hd: 0.40,
          y0: 0, y1: 2.7, outsideOnly: true,
        });
      }
    } else if (part.part === 'tower' && part.variant === 'segment') {
      // 塔の円筒は室内の角にも張り出すので両側で判定する。
      const h = 3.4 * (scale[1] || 1);
      const cy = at[1] + 1.7 * (scale[1] || 1);
      shapes.push({
        x: at[0], z: at[2], r: 0.88, y0: cy - h / 2, y1: cy + h / 2,
      });
    } else if (part.part === 'chimney') {
      shapes.push({
        x: at[0], z: at[2], hw: 0.38, hd: 0.38,
        y0: at[1] - 0.55, y1: at[1] + 0.7,
      });
    } else if (part.part === 'roofterrace') {
      // テラスのベンチ・テーブル・プランター・パーゴラ柱。
      const sx = scale[0] || 1, sz = scale[2] || 1;
      const rect = (lx, lz, hw, hd, top) => shapes.push({
        x: at[0] + lx * sx, z: at[2] + lz * sz,
        hw: hw * sx, hd: hd * sz, y0: at[1], y1: at[1] + top,
      });
      const circle = (lx, lz, r, top) => shapes.push({
        x: at[0] + lx * sx, z: at[2] + lz * sz,
        r: r * Math.max(sx, sz), y0: at[1], y1: at[1] + top,
      });
      rect(-3.4, 3.86, 1.1, 0.36, 1.13);
      circle(0.8, 3.4, 0.58, 0.77);
      for (const px of [-5.2, 5.2]) {
        for (const pz of [-6.2, 6.2]) rect(px, pz, 0.72, 0.48, 1.2);
      }
      for (const px of [-5, 5]) {
        for (const pz of [2.4, 6.4]) circle(px, pz, 0.09, 2.5);
      }
    }
  }
  return shapes;
}
function canMoveTown(to) {
  if (to.x < TOWN_BOUNDS.minX || to.x > TOWN_BOUNDS.maxX ||
      to.z < TOWN_BOUNDS.minZ || to.z > TOWN_BOUNDS.maxZ) return false;
  const visualR = avatarVisualR();
  const wallR = visualR + WALL_FACE_OFFSET;
  // 当たり判定の帯へ入る動きだけを止める。既に帯の中・縁にいる
  // 場合は、帯に沿う動きと外へ出る動きを通す。移動先だけを見て
  // 帯の中を一律に拒否すると、壁際・手すり際で小さい一歩が
  // すべて帯の中に残り、前後左右とも止まったままになる。
  const circleDepth = (cx, cz, r, v) =>
    r + visualR - Math.hypot(v.x - cx, v.z - cz);
  const circleBlocked = (cx, cz, r) => {
    const toDepth = circleDepth(cx, cz, r, to);
    return toDepth > 1e-6 &&
      toDepth > circleDepth(cx, cz, r, player.pos) + 1e-6;
  };
  // 向きのある矩形。中心を原点にしたローカル座標で帯の深さを見る。
  const rectDepth = (cx, cz, hw, hd, ry, v) => {
    const dx = v.x - cx, dz = v.z - cz;
    const c = Math.cos(ry || 0), s = Math.sin(ry || 0);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    return Math.min(hw + visualR - Math.abs(lx),
      hd + visualR - Math.abs(lz));
  };
  const rectBlocked = (cx, cz, hw, hd, ry) => {
    if (Math.abs(to.x - cx) > hw + hd + visualR + 0.1 ||
        Math.abs(to.z - cz) > hw + hd + visualR + 0.1) return false;
    const toDepth = rectDepth(cx, cz, hw, hd, ry, to);
    return toDepth > 1e-6 &&
      toDepth > rectDepth(cx, cz, hw, hd, ry, player.pos) + 1e-6;
  };
  // 地上の障害物は地上にいる間だけ効く (テラス・ベランダの上では
  // 屋台の屋根や雪だるまより上にいる)。
  if (player.pos.y < 0.5) {
    // 噴水の水盤は半径3.35m。中心距離だけで止める旧判定では
    // 体が縁へ0.38m入っていた。中央ツリーの最下段もこの中にある。
    if (circleBlocked(TOWN_PLAZA.x, TOWN_PLAZA.z, 3.35)) return false;
    // 噴水まわりの花壇 (斜め4方向の弧)。東西南北の歩行線は空く。
    {
      const flowerDepth = (v) => {
        const dx = v.x - TOWN_PLAZA.x, dz = v.z - TOWN_PLAZA.z;
        const r = Math.hypot(dx, dz);
        if (r < 1e-6) return -1;
        let diff = Math.atan2(dx, dz) - Math.PI / 4;
        diff -= Math.round(diff / (Math.PI / 2)) * Math.PI / 2;
        return Math.min(r - (4.30 - visualR), (6.04 + visualR) - r,
          (0.65 - Math.abs(diff)) * r);
      };
      const toDepth = flowerDepth(to);
      if (toDepth > 1e-6 && toDepth > flowerDepth(player.pos) + 1e-6) {
        return false;
      }
    }
    // 屋台は幅2.2m×奥行き約1.28m (正面フレームまで) の矩形。
    // 円判定の旧方式では側面から体が0.39m入っていた。
    for (const stall of TOWN_STALLS) {
      if (rectBlocked(stall.x, stall.z, 1.1, 0.64, stall.rotY)) return false;
    }
    // 木・街灯・ベンチは配置計画の位置で判定する。
    for (const tree of townStreetObstacles.trees) {
      if (Math.abs(to.x - tree.x) > 2 || Math.abs(to.z - tree.z) > 2) {
        continue;
      }
      const variant = treeVariant(tree.x, tree.z, tree.streetId);
      if (circleBlocked(tree.x, tree.z, 0.58 * variant.scale)) return false;
    }
    for (const lamp of townStreetObstacles.lamps) {
      if (Math.abs(to.x - lamp.x) > 2 || Math.abs(to.z - lamp.z) > 2) {
        continue;
      }
      if (circleBlocked(lamp.x, lamp.z, 0.30)) return false;
    }
    for (const bench of townStreetObstacles.benches) {
      const c = Math.cos(bench.ry), s = Math.sin(bench.ry);
      if (rectBlocked(bench.x + 0.05 * s, bench.z + 0.05 * c,
          0.95, 0.36, bench.ry)) return false;
    }
    // 公園の旗の柱
    for (const fx of [-20.5, 20.5]) {
      for (const fz of [-15, 15]) {
        if (circleBlocked(fx, fz, 0.08)) return false;
      }
    }
    if (seasonalStage === 'christmas') {
      for (const c of seasonalCollisionCircles) {
        if (circleBlocked(c.x, c.z, c.r)) return false;
      }
    }
  }
  for (const plot of TOWN_PLOTS) {
    if (Math.abs(to.x - plot.x) > 12 || Math.abs(to.z - plot.z) > 13) continue;
    const l = plotLocal(plot, to);
    // 敷地境界 (生垣・柵): 出入りは前面の門 (幅2.2m) からだけ。
    // 上階にいる間は家の中の判定に任せる。
    if (player.pos.y < 0.5) {
      const from = plotLocal(plot, player.pos);
      const insideLot = (v) => Math.abs(v.x) < plot.lotWidth / 2 &&
        v.z > -plot.lotFront && v.z < plot.lotBack;
      if (insideLot(from) !== insideLot(l)) {
        const crossesFront = from.z <= -plot.lotFront + 0.05 ||
          l.z <= -plot.lotFront + 0.05;
        const gateX = (from.x + l.x) / 2;
        if (!crossesFront || Math.abs(gateX) > 0.95) return false;
      }
    }
    const data = state.rooms[plot.id];
    const shape = houseShapeOf(data);
    const half = shape.width / 2, back = HOUSE_FRONT_Z + shape.depth;
    const resolved = resolveBuildingParts(data, plot);
    {
      const curL = plotLocal(plot, player.pos);
      // 生垣・門柱・柵・玄関灯・プランター・ポーチ柱・出窓・塔・
      // テラスとベランダの家具など、壁から張り出す物へ体が入る
      // 動きだけを止める。沿う動き・離れる動きは通す。
      for (const s of buildingCollisionShapes(data, plot, resolved)) {
        if (player.pos.y + 1.7 <= s.y0 || player.pos.y >= s.y1) continue;
        if (s.outsideOnly && curL.z >= HOUSE_FRONT_Z &&
            l.z >= HOUSE_FRONT_Z) continue;
        if (s.skipInsideHouse &&
            Math.abs(curL.x) < half && Math.abs(l.x) < half &&
            curL.z > HOUSE_FRONT_Z && curL.z < back &&
            l.z > HOUSE_FRONT_Z && l.z < back) continue;
        const depthOf = (v) => (s.r !== undefined
          ? s.r + visualR - Math.hypot(v.x - s.x, v.z - s.z)
          : rectDepth(s.x, s.z, s.hw, s.hd, s.ry, v));
        const toDepth = depthOf(l);
        if (toDepth > 1e-6 && toDepth > depthOf(curL) + 1e-6) return false;
      }
      const areas = outdoorAreasOf(data, plot, resolved.parts);
      const curArea = areas.find((area) =>
        !(area.kind === 'terrace' && isTerraceStairOpening(data, curL)) &&
        Math.abs(curL.x - area.cx) <= area.hw &&
        Math.abs(curL.z - area.cz) <= area.hd &&
        Math.abs(player.pos.y - area.y) < 1.25) || null;
      const targetArea = areas.find((area) =>
        !(area.kind === 'terrace' && isTerraceStairOpening(data, l)) &&
        Math.abs(l.x - area.cx) <= area.hw - 0.3 &&
        Math.abs(l.z - area.cz) <= area.hd - 0.3 &&
        Math.abs(player.pos.y - area.y) < 1.6) || null;
      // ベランダの出入口でも、手すりへ見た目が入る位置までは
      // 進めない。横方向は側面手すりの手前、奥行き方向は正面
      // 手すりの手前までだけを通す。
      const balconyDoorway = areas.find((area) => {
        if (area.kind !== 'balcony' ||
            Math.abs(player.pos.y - area.y) >= 1.6) return false;
        const lateralLimit = Math.max(0.2,
          (area.out.z !== 0 ? area.hw : area.hd) - RAILING_INSET);
        const outwardLimit = Math.max(0.18,
          (area.out.z !== 0 ? area.hd : area.hw) * 2 - 0.24 -
            RAILING_INSET);
        const outward = area.out.z !== 0
          ? (l.z - (area.out.z < 0 ? HOUSE_FRONT_Z : back)) * area.out.z
          : (l.x - area.out.x * half) * area.out.x;
        const lateral = area.out.z !== 0
          ? Math.abs(l.x - area.cx) : Math.abs(l.z - area.cz);
        return lateral <= lateralLimit &&
          outward >= -0.75 && outward <= outwardLimit;
      });
      if (balconyDoorway) return true;
      if (curArea || targetArea) {
        const area = targetArea || curArea;
        const stair = stairGeom(shape);
        const inStairTop = (v) => v.x >= stair.xMin - 0.65 &&
          v.z > stair.zTop - 0.95 && v.z < stair.zTop + 1.25;
        let doorway = false;
        if (area.kind === 'terrace') {
          doorway = (inStairTop(curL) || curArea === area) &&
            (targetArea === area || inStairTop(l));
        } else if (area.out.z !== 0) {
          const wallZ = area.out.z < 0 ? HOUSE_FRONT_Z : back;
          doorway = Math.abs((curL.x + l.x) / 2) < 0.32 &&
            ((curL.z - wallZ) * (l.z - wallZ) <= 0 ||
              Math.abs(l.z - wallZ) < PLAYER_R);
        } else {
          const wallX = area.out.x * half;
          doorway = Math.abs((curL.z + l.z) / 2 - area.cz) < 0.32 &&
            ((curL.x - wallX) * (l.x - wallX) <= 0 ||
              Math.abs(l.x - wallX) < PLAYER_R);
        }
        // 手すり際では、見た目が手すりに触れる手前で止まる。
        // 既にその位置より外側・開口の縁にいる場合は、四辺の
        // どれへもこれ以上深く入らない動きだけを通す。これで
        // 手すりに沿う動きと内側へ戻る動きは止まらず、階段を
        // 登り切った直後にも引っかからない。
        const inFullArea = (v) => Math.abs(v.x - area.cx) <= area.hw &&
          Math.abs(v.z - area.cz) <= area.hd;
        const sideDepths = (v, inset) => {
          const depths = [
            (area.cx - area.hw + inset) - v.x,
            v.x - (area.cx + area.hw - inset),
            (area.cz - area.hd + inset) - v.z,
            v.z - (area.cz + area.hd - inset),
          ];
          // ベランダの壁側は手すりではなく出入口。壁側へ戻る
          // 動きを手すり判定で止めない。
          if (area.kind === 'balcony') {
            const wallSide = area.out.z !== 0
              ? (area.out.z < 0 ? 3 : 2)
              : (area.out.x < 0 ? 1 : 0);
            depths[wallSide] = -1e9;
          }
          return depths;
        };
        const notDeeper = (inset) => {
          const curDepths = sideDepths(curL, inset);
          return sideDepths(l, inset).every((depth, i) =>
            depth <= Math.max(curDepths[i], 0) + 1e-6);
        };
        if (curArea === area && inFullArea(l) &&
            notDeeper(RAILING_INSET)) return true;
        // 手すりの外側・開口の縁にいる場合も、内側へ戻る動きと
        // 縁に沿う動きは通す。外へ深く入る動きだけを止める。
        if (sideDepths(curL, 0).some((depth) => depth > 0) &&
            notDeeper(0) &&
            Math.abs(player.pos.y - area.y) < 1.9) return true;
        if (curArea && targetArea && curArea === targetArea &&
            notDeeper(RAILING_INSET)) return true;
        // 出入口判定で、手すりへ見た目が入る位置まで出して
        // しまわない。開口の中か、手すりの手前だけを通す。
        if (doorway && (targetArea || curArea) &&
            notDeeper(RAILING_INSET) &&
            (area.kind !== 'terrace' || inFullArea(l) ||
             isTerraceStairOpening(data, l))) return true;
        // 階段の途中・開口の縁では、テラス判定と階段判定の境目で
        // 止まらない。開口へ戻る／テラスへ出る動きは通す。
        if (area.kind === 'terrace' && player.stairBase !== null &&
            l.x >= stair.xMin - 0.75 &&
            l.x <= half - PLAYER_R + 0.04 &&
            l.z > stair.zTop - 1.0 && l.z < stair.zBottom + 0.75) return true;
        if (area.kind === 'terrace' && curArea === area &&
            isTerraceStairOpening(data, l) &&
            l.x <= half - PLAYER_R + 0.04 &&
            Math.abs(player.pos.y - area.y) < 1.9) return true;
        return false; // 手すりの外へは出られない
      }
    }
    if (l.z > HOUSE_FRONT_Z - wallR - 0.1 &&
        l.z < back + wallR + 0.1 &&
        Math.abs(l.x) < half + wallR + 0.1) {
      const floors = buildingFloors(data);
      const stair = stairGeom(shape);
      const curL = plotLocal(plot, player.pos);
      // 壁の判定帯では、帯へ深く入る動きと壁面を越える動きだけを
      // 止める。既に壁際・判定帯の中にいる場合は、壁に沿う動きと
      // 室内へ戻る動きを通す。階段は右壁沿いにあり、登り切った
      // 直後に壁際へ寄ると、従来は前後左右の小さい一歩まで
      // すべて判定帯の中に残って移動できなくなっていた。
      const bandBlocked = (curDepth, toDepth, curIn, toIn) =>
        toIn && toDepth > 1e-6 &&
        (!curIn || toDepth > curDepth + 1e-6);
      // 入口壁 (ドア開口のみ通れる)。両開きは枠の内側が中心から
      // ±0.78mで、見た目が枠に触れる手前までしか寄れない。
      // 単開きは固定袖壁があり、開口はx=-0.13..0.79なので、
      // 通れる中心範囲を開口側へ寄せる。上階・階段の途中では
      // ドア開口からも出られない。
      {
        const doorPart = resolved.parts.find((p) => p.part === 'door');
        const singleDoor = (doorPart && doorPart.variant) ===
          'single';
        const doorMinX = singleDoor ? 0.20 : -(0.78 - AVATAR_VISUAL_R);
        const doorMaxX = singleDoor ? 0.46 : 0.78 - AVATAR_VISUAL_R;
        const inDoorway = (v) => v.x >= doorMinX && v.x <= doorMaxX;
        const curDepth = wallR - Math.abs(curL.z - HOUSE_FRONT_Z);
        const toDepth = wallR - Math.abs(l.z - HOUSE_FRONT_Z);
        const curIn = curDepth > 0 &&
          (player.pos.y > 0.5 || !inDoorway(curL));
        const toIn = toDepth > 0 &&
          (player.pos.y > 0.5 || !inDoorway(l));
        if (bandBlocked(curDepth, toDepth, curIn, toIn)) return false;
        const crossesFront = (curL.z - HOUSE_FRONT_Z) *
          (l.z - HOUSE_FRONT_Z) < 0;
        if (crossesFront && (player.pos.y > 0.5 || !inDoorway(l))) {
          return false;
        }
      }
      // 側壁
      {
        const curDepth = wallR - Math.abs(Math.abs(curL.x) - half);
        const toDepth = wallR - Math.abs(Math.abs(l.x) - half);
        const curIn = curL.z > HOUSE_FRONT_Z && curL.z < back;
        const toIn = l.z > HOUSE_FRONT_Z && l.z < back;
        if (bandBlocked(curDepth, toDepth, curIn, toIn)) return false;
        const crossesSide = (Math.abs(curL.x) - half) *
          (Math.abs(l.x) - half) < 0;
        if (crossesSide && l.z > HOUSE_FRONT_Z && l.z < back) return false;
      }
      // 奥壁。室内側・外側とも、見た目が壁に触れる手前で止まる。
      // 壁に沿う／壁から離れる動きは通し、奥壁は越えられない。
      {
        const curDepth = wallR - Math.abs(curL.z - back);
        const toDepth = wallR - Math.abs(l.z - back);
        const curIn = curL.z > HOUSE_FRONT_Z &&
          Math.abs(curL.x) < half + 0.4;
        const toIn = l.z > HOUSE_FRONT_Z && Math.abs(l.x) < half + 0.4;
        if (bandBlocked(curDepth, toDepth, curIn, toIn)) return false;
        const crossesBack = (curL.z - back) * (l.z - back) < 0;
        if (crossesBack && Math.abs(l.x) < half + 0.4) return false;
      }
      // 家具 (いる階のものだけ。階段の途中では判定しない)
      const onFloor = clamp(player.buildingFloor || 1, 1, floors);
      const hasStair = floors > 1 ||
        outdoorAreasOf(data, plot, resolved.parts)
          .some((a) => a.kind === 'terrace');
      const inStairLane = (v) => hasStair && v.x >= stair.xMin - 0.3 &&
        v.x <= stair.xMax + 0.1 &&
        v.z > stair.zTop - 0.85 && v.z < stair.zBottom + 0.85;
      const onStair = player.stairBase !== null || inStairLane(curL);
      if (!onStair && !inStairLane(l) && l.z > HOUSE_FRONT_Z && l.z < back) {
        for (const fp of furnitureFootprints(
          floorDataOf(data, onFloor), data, shape, onFloor)) {
          const depthOf = (v) => Math.min(
            fp.w / 2 + visualR - Math.abs(v.x - fp.x),
            fp.d / 2 + visualR - Math.abs(v.z - fp.z));
          const curDepth = depthOf(curL);
          const toDepth = depthOf(l);
          // 家具の判定帯の中でも、沿う／外へ出る動きは通す。
          if (toDepth > 1e-6 &&
              (curDepth <= 0 || toDepth > curDepth + 1e-6)) return false;
        }
      }
      // 階段帯へは上端・下端の踊り場から入る。途中では手すりを
      // 越えないが、既に階段上にいる場合は横へ少しずれても
      // 戻れるよう、完全には塞がない (挟まって動けない状態を作らない)。
      if (hasStair && l.z > HOUSE_FRONT_Z && l.z < back) {
        const middle = (v) => v.z > stair.zTop + 1.15 &&
          v.z < stair.zBottom - 1.15;
        if (player.stairBase === null &&
            inStairLane(curL) !== inStairLane(l) && middle(curL) && middle(l)) {
          return false;
        }
        // 階段手すりにも、見た目が触れる手前で止まる。手すりに
        // 沿う動きと、階段中央へ戻る動きは止めない。
        if (middle(l)) {
          const railX = stair.xMin + 0.08; // 手すりの表示面
          const side = curL.x >= railX ? 1 : -1;
          const depthOf = (v) =>
            AVATAR_VISUAL_R - side * (v.x - railX);
          const curDepth = depthOf(curL);
          const toDepth = depthOf(l);
          if (toDepth > 1e-6 && toDepth > curDepth + 1e-6) return false;
        }
      }
    }
  }
  return true;
}
// 街での高さ: 建物内はいる階の床、階段では位置に応じて上下する
// 同じ位置への問い合わせが1フレームに何度もある (高さ・現在地・
// カメラ・空・座席)。位置が変わるまでは前回の結果を使い回す。
let townPlotInsideMemo = null;
function townPlotInside(pos) {
  if (townPlotInsideMemo && townPlotInsideMemo.x === pos.x &&
      townPlotInsideMemo.y === pos.y && townPlotInsideMemo.z === pos.z &&
      townPlotInsideMemo.rooms === state.rooms) {
    return townPlotInsideMemo.result;
  }
  const result = townPlotInsideUncached(pos);
  townPlotInsideMemo = { x: pos.x, y: pos.y, z: pos.z,
    rooms: state.rooms, result };
  return result;
}
function townPlotInsideUncached(pos) {
  for (const plot of TOWN_PLOTS) {
    if (Math.abs(pos.x - plot.x) > 11 || Math.abs(pos.z - plot.z) > 12) continue;
    const l = plotLocal(plot, pos);
    const data = state.rooms[plot.id];
    const shape = houseShapeOf(data);
    const area = outdoorAreaAt(data, plot, l, pos.y);
    if (area) return { plot, local: l, shape, area };
    if (Math.abs(l.x) < shape.width / 2 && l.z > HOUSE_FRONT_Z &&
        l.z < HOUSE_FRONT_Z + shape.depth) return { plot, local: l, shape };
  }
  return null;
}
// 玄関まわりの歩行高さ。敷石 (上面0.065)・玄関ステップ (上面0.14)・
// ポーチ床 (上面0.18) は地面より高い板なので、その上に立つときは
// 体もその高さへ上げる。上げないと靴が板に沈んで足元が隠れる。
// 範囲は部品カタログの寸法 (step / porch) と敷石の配置に合わせる。
function entranceGroundY(pos) {
  for (const plot of TOWN_PLOTS) {
    if (Math.abs(pos.x - plot.x) > 11 || Math.abs(pos.z - plot.z) > 12) {
      continue;
    }
    const l = plotLocal(plot, pos);
    if (l.z >= HOUSE_FRONT_Z || l.z < -plot.lotFront) continue;
    const shape = houseShapeOf(state.rooms[plot.id]);
    let y = 0;
    if (Math.abs(l.x) <= 0.55) y = Math.max(y, 0.065); // 敷石の道
    if (Math.abs(l.x) <= 1.1 && l.z >= HOUSE_FRONT_Z - 0.9) {
      y = Math.max(y, 0.14); // 玄関ステップ
    }
    if (shape.porch === 'wide' && Math.abs(l.x) <= 2.15 &&
        l.z >= HOUSE_FRONT_Z - 1.24) y = Math.max(y, 0.18);
    if (shape.porch === 'standard' && Math.abs(l.x) <= 1.35 &&
        l.z >= HOUSE_FRONT_Z - 1.16) y = Math.max(y, 0.18);
    if (y > 0) return y;
  }
  return 0;
}
function updatePlayerHeight() {
  // 座席に座っている／座席との間で遷移している間は、床の高さで
  // 座面の高さを上書きしない (ソファへめり込む原因だった)。
  if ((playerEmote.id === 'sit' || playerEmote.id === 'stand') &&
      playerEmote.seatId) return;
  const inside = townPlotInside(player.pos);
  if (!inside) {
    player.buildingFloor = 1;
    player.stairBase = null;
    player.outdoorArea = '';
    player.pos.y = entranceGroundY(player.pos);
    return;
  }
  if (inside.area) {
    player.outdoorArea = inside.area.kind;
    player.buildingFloor = inside.area.floor;
    player.stairBase = null;
    player.pos.y = inside.area.y;
    return;
  }
  const wasTerrace = player.outdoorArea === 'terrace';
  player.outdoorArea = '';
  const data = state.rooms[inside.plot.id];
  const floors = buildingFloors(data);
  const shape = inside.shape;
  const stair = stairGeom(shape);
  const l = inside.local;
  const terrace = outdoorAreasOf(data, inside.plot)
    .find((area) => area.kind === 'terrace') || null;
  // テラス端をわずかに越えた位置でも、開口へ戻るまではテラスの
  // 高さを保つ。判定範囲の外へ出た瞬間に2Fの高さへ落とさない。
  if (terrace && wasTerrace &&
      Math.abs(player.pos.y - terrace.y) < 0.5 &&
      !isTerraceStairOpening(data, l) &&
      Math.abs(l.x) <= shape.width / 2 &&
      l.z > HOUSE_FRONT_Z && l.z < HOUSE_FRONT_Z + shape.depth) {
    player.outdoorArea = 'terrace';
    player.buildingFloor = floors;
    player.stairBase = null;
    player.pos.y = terrace.y;
    return;
  }
  const flights = [];
  for (let f = 1; f < floors; f++) {
    flights.push({ base: f, baseY: floorBaseY(shape, f),
      topY: floorBaseY(shape, f + 1), topFloor: f + 1, terrace: false });
  }
  if (terrace) {
    flights.push({ base: floors, baseY: floorBaseY(shape, floors),
      topY: terrace.y, topFloor: floors, terrace: true });
  }
  const inStairLane = flights.length > 0 &&
    l.x >= stair.xMin - 0.3 && l.x <= stair.xMax + 0.1 &&
    l.z > stair.zTop - 0.85 && l.z < stair.zBottom + 0.85;
  // 一度階段へ入ったら、横へ少しずれても踊り場へ出るまでは
  // 階段の高さを保つ。床の高さへ落として天井・床スラブの下へ
  // 挟むことがない。
  const stairActive = flights.length > 0 && player.stairBase !== null &&
    l.z > stair.zTop - 0.9 && l.z < stair.zBottom + 0.9 &&
    l.x > stair.xMin - 1.35;
  if (inStairLane || stairActive) {
    const progress = stairProgressOf(shape, l.z);
    let flight = flights.find((fl) => fl.base === player.stairBase) || null;
    if (!flight) {
      if (l.z > stair.zBottom - 1.25) {
        flight = flights.find((fl) => fl.base ===
          clamp(player.buildingFloor, 1, floors)) || flights[flights.length - 1];
      } else if (l.z < stair.zTop + 1.25) {
        if (terrace && Math.abs(player.pos.y - terrace.y) < 1.6) {
          flight = flights.find((fl) => fl.terrace) || flights[flights.length - 1];
        } else {
          flight = flights.find((fl) => fl.base ===
            clamp(player.buildingFloor - 1, 1, floors)) || flights[0];
        }
      } else {
        flight = flights.reduce((best, fl) => {
          const expected = fl.baseY + progress * (fl.topY - fl.baseY);
          const d = Math.abs(expected - player.pos.y);
          return !best || d < best.d ? { fl, d } : best;
        }, null).fl;
      }
      player.stairBase = flight.base;
    }
    player.pos.y = flight.baseY + progress * (flight.topY - flight.baseY);
    player.buildingFloor = progress > 0.55 ? flight.topFloor : flight.base;
    player.outdoorArea = '';
    if (l.z <= stair.zTop - 0.55) {
      // 上の踊り場へ出た。
      player.pos.y = flight.topY;
      player.buildingFloor = flight.topFloor;
      player.outdoorArea = flight.terrace ? 'terrace' : '';
      player.stairBase = null;
    } else if (l.z >= stair.zBottom + 0.55) {
      // 下の踊り場へ出た。
      player.pos.y = flight.baseY;
      player.buildingFloor = flight.base;
      player.stairBase = null;
    }
    return;
  }
  player.stairBase = null;
  player.buildingFloor = clamp(player.buildingFloor, 1, floors);
  player.pos.y = floorBaseY(shape, player.buildingFloor);
}
function canMove(from, to) { return canMoveTown(to); }
function tryMove(delta) {
  // 大きな一歩で壁を飛び越えないよう細かく刻む
  const steps = Math.max(1, Math.ceil(delta.length() / 0.04));
  const step = delta.clone().divideScalar(steps);
  let moved = false;
  for (let i = 0; i < steps; i++) {
    const next = player.pos.clone().add(step);
    if (canMove(player.pos, next)) { player.pos.copy(next); moved = true; continue; }
    // 斜め移動が壁・手すりに当たったら、大きい方の成分を先に
    // 滑らせる。階段を斜めに登るときに小さい横成分だけが進むと、
    // 階段の横へ出て床の高さへ落ちてしまう。
    const axisSteps = Math.abs(step.z) >= Math.abs(step.x)
      ? [new THREE.Vector3(0, 0, step.z), new THREE.Vector3(step.x, 0, 0)]
      : [new THREE.Vector3(step.x, 0, 0), new THREE.Vector3(0, 0, step.z)];
    let slid = false;
    for (const axisStep of axisSteps) {
      if (axisStep.lengthSq() < 1e-12) continue;
      const candidate = player.pos.clone().add(axisStep);
      if (canMove(player.pos, candidate)) {
        player.pos.copy(candidate); moved = true; slid = true; break;
      }
    }
    if (slid) continue;
    // テラス／ベランダの端では、斜め移動を端に沿う動きへ変えて
    // 引っかかったまま止まらないようにする。
    const inside = townPlotInside(player.pos);
    if (inside && inside.area) {
      const a = inside.area;
      const nl = plotLocal(inside.plot, next);
      const clampedLocal = {
        x: clamp(nl.x, a.cx - a.hw + RAILING_INSET,
          a.cx + a.hw - RAILING_INSET),
        z: clamp(nl.z, a.cz - a.hd + RAILING_INSET,
          a.cz + a.hd - RAILING_INSET),
      };
      const clamped = plotWorld(inside.plot, clampedLocal.x, clampedLocal.z,
        player.pos.y);
      if (clamped.distanceTo(player.pos) > 0.001 &&
          canMove(player.pos, clamped)) {
        player.pos.copy(clamped); moved = true; continue;
      }
    }
    break;
  }
  return moved;
}

/* ---------------- 現在地判定 ---------------- */
let locationInfo = { kind: 'plaza', id: null, label: '中央公園' };
function detectLocation() {
  const p = player.pos;
  {
    // 家の中
    const inside = townPlotInside(p);
    if (inside) {
      const plot = inside.plot;
      const floors = buildingFloors(state.rooms[plot.id]);
      const floor = clamp(player.buildingFloor, 1, floors);
      return { kind: 'room', id: plot.id, buildingId: plot.buildingId, floor,
        area: inside.area ? inside.area.kind : '',
        label: plot.address + ' ' + houseNameOf(state.rooms[plot.id], plot.id) +
          (inside.area ? ' ' + inside.area.label
            : (floors > 1 ? ' ' + floor + 'F' : '')) };
    }
    // 屋台の前
    for (const stall of TOWN_STALLS) {
      if (Math.hypot(p.x - stall.x, p.z - stall.z) < 2.7) {
        return { kind: 'stall', id: stall.id,
          label: (state.booths[stall.id].name || stall.def.label) + '（屋台）' };
      }
    }
    // 建物の前
    let best = null, bestDist = 4.4;
    for (const plot of TOWN_PLOTS) {
      const door = plotFrontPos(plot, 8);
      const d = Math.hypot(p.x - door.x, p.z - door.z);
      if (d < bestDist) { bestDist = d; best = plot; }
    }
    if (best) {
      return { kind: 'building', id: best.id,
        label: best.address + ' ' + houseNameOf(state.rooms[best.id], best.id) };
    }
    if (Math.abs(p.x - TOWN_PLAZA.x) < TOWN_PLAZA.halfX &&
        Math.abs(p.z - TOWN_PLAZA.z) < TOWN_PLAZA.halfZ) {
      return { kind: 'plaza', id: null, label: '中央公園' };
    }
    let street = TOWN_STREETS[0], sd = 1e9;
    for (const st of TOWN_STREETS) {
      const d = Math.abs(p.z - st.z);
      if (d < sd) { sd = d; street = st; }
    }
    return { kind: 'street', id: null, label: street.name };
  }
}
function spaceData(kind, id) {
  if (kind === 'room' || kind === 'building') return state.rooms[id];
  if (kind === 'stall') return state.booths[id];
  return null;
}
// 現在地・移動先・開いている画面からロード文脈を同期する。
// 家の中では家の中のもの全部を先頭へ、屋外では近いものから。
let syncingLoadContext = false;
function queueLoadContextTargetAssets() {
  const target = loadContextTarget();
  if (!target || !target.kind || !target.id) return;
  // 家の中・移動先・開いた画面の対象は、室内・展示本体・
  // プレビュー・BGM本体取得を登録したうえで先頭へ置く。
  // ログイン切り替えでキュー停止中でも登録だけ先に行い、
  // 提示後にその順序で再開できるようにする。
  if (target.kind === 'room' && townGroup) {
    const plot = townPlotById(target.id);
    if (plot) {
      queueTownInterior(plot,
        Math.hypot(player.pos.x - plot.x, player.pos.z - plot.z));
    }
  }
  const data = spaceData(target.kind, target.id);
  if (data && spaceHasHeavyClient(data)) {
    ensureFullSpace(target.kind, target.id, PRIORITY.context);
  }
  refreshExhibitPreviewsForSpace(target.kind, target.id);
  // 登録した対象素材も含めて、もう一度全体を並べ替える。
  assetQueue.reorder((task) => contextScoreFor(task), loadContext.reason);
}
function syncLoadContextFromLocation(reason, patch = {}) {
  if (syncingLoadContext) return lastLoadContextStats;
  syncingLoadContext = true;
  try {
    const loc = detectLocation();
    const inside = loc.kind === 'room' || loc.kind === 'stall' ? loc : null;
    const tourPatch = tourLoadDestination &&
      !Object.prototype.hasOwnProperty.call(patch, 'destinationKind')
      ? tourLoadDestination : {};
    const stats = refreshLoadContext(reason, {
      focusX: player.pos.x, focusZ: player.pos.z,
      floor: loc.floor || player.buildingFloor || 1,
      insideKind: inside ? inside.kind : '',
      insideId: inside ? inside.id : '',
      destinationKind: '', destinationId: '', destinationFloor: 1,
      ...tourPatch,
      ...patch,
    });
    queueLoadContextTargetAssets();
    if (!loginLoadPaused() && townGroup) updateTownInteriors(true);
    // updateTownInteriors が近くの素材を積んだ後も、対象を先頭に保つ。
    queueLoadContextTargetAssets();
    if (lastLoadContextStats) {
      lastLoadContextStats.after = queueOrderSnapshot(8);
      lastLoadContextStats.reorders = assetQueue.stats.reorders;
      lastLoadContextStats.preemptions = assetQueue.stats.preemptions;
    }
    return stats;
  } finally {
    syncingLoadContext = false;
  }
}

function setModalLoadContext(kind, spaceKind = '', spaceId = '', floor) {
  const stats = refreshLoadContext('modal-open:' + kind, {
    modalKind: kind,
    modalSpaceKind: spaceKind || '',
    modalSpaceId: spaceId || '',
    floor: floor || loadContext.floor || 1,
  });
  queueLoadContextTargetAssets();
  if (lastLoadContextStats) {
    lastLoadContextStats.after = queueOrderSnapshot(8);
    lastLoadContextStats.reorders = assetQueue.stats.reorders;
    lastLoadContextStats.preemptions = assetQueue.stats.preemptions;
  }
  return stats;
}

/* ---------------- BGM ----------------
   部屋の中だけ、その部屋に設定されている曲をループ再生する。
   家の外 (中央公園・通り・屋台周辺) で入居した家の曲を
   順番に流す機能は、複数人が使うようになったら開放できるよう
   コードは残したまま OUTDOOR_BGM_ENABLED=false で隠している。
   true に戻せば屋外の順番再生が復活する。 */
const OUTDOOR_BGM_ENABLED = false;
// iOS Safari は audio.volume への代入を無視する (読み取り専用扱い) ため、
// ミュートは audio.muted、音量は Web Audio の GainNode で制御する。
// GainNode (MediaElementSource) 経由は CORS の無い外部URLだと無音になるので、
// 同一オリジン/data: は Gain 経由の要素、外部URLは素の要素、と2要素を使い分ける。
const audioGainEl = $('bgmAudio');
audioGainEl.crossOrigin = 'anonymous';
const audioPlainEl = new Audio();
audioPlainEl.preload = 'none';
audioGainEl.preload = 'none';
let audio = audioGainEl; // 現在再生に使う要素
let bgmMode = 'none'; // 'room' | 'outdoor' | 'none'
let bgmKey = '';
let bgmMeta = { kind: '', id: '', floor: 1 };
let outdoorPlaylist = [];
let outdoorIndex = 0;
let audioUnlocked = false;
let bgmManualPause = false; // 曲バーで止めたときだけ自動再開しない
let bgmFullRetryTimer = 0;
let audioCtx = null;
let gainNode = null;

function ensureAudioGraph() {
  // AudioContext の生成/resume はユーザー操作の中で行う (iOS の自動再生制限)
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = new AC();
      gainNode = audioCtx.createGain();
      audioCtx.createMediaElementSource(audioGainEl).connect(gainNode);
      gainNode.connect(audioCtx.destination);
      audioGainEl.volume = 1; // 以後は GainNode で制御 (二重減衰を避ける)
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch (e) { /* Gain が使えなくても muted/volume で最低限制御する */ }
  applyVolume();
}
function isGainSrc(src) {
  return src.startsWith('data:') || src.startsWith('blob:') ||
    src.startsWith('/') || src.startsWith(location.origin + '/');
}
function applyVolume() {
  const v = clamp(state.volume, 0, 1);
  const silent = state.muted || v === 0;
  // muted は iOS でも効く。両要素に常に反映する
  audioGainEl.muted = silent;
  audioPlainEl.muted = silent;
  if (gainNode) gainNode.gain.value = state.muted ? 0 : v;
  else { try { audioGainEl.volume = state.muted ? 0 : v; } catch (e) {} }
  try { audioPlainEl.volume = state.muted ? 0 : v; } catch (e) {}
  $('volume').value = Math.round(state.volume * 100);
  $('btnMute').innerHTML = silent ? ICONS.musicOff : ICONS.music;
  $('btnMute').classList.toggle('active', state.muted);
}
function buildOutdoorPlaylist() {
  outdoorPlaylist = [];
  for (const id of Object.keys(state.rooms).sort()) {
    const r = state.rooms[id];
    const src = r.bgm.dataUrl || r.bgm.url;
    if (r.occupied && (src || r.bgm.hasDataUrl)) {
      outdoorPlaylist.push({ roomId: id, kind: 'room', id,
        title: r.bgm.title || r.name, owner: r.owner || r.name, src });
    }
  }
  for (const def of STALL_DEFS) {
    const b = state.booths[def.id];
    const src = b.bgm.dataUrl || b.bgm.url;
    if (b.occupied && (src || b.bgm.hasDataUrl)) {
      outdoorPlaylist.push({ roomId: null, kind: 'stall', id: def.id,
        title: b.bgm.title || b.name, owner: b.owner || b.name, src });
    }
  }
}
function setNowPlaying(title, owner, roomId) {
  const bar = $('nowPlaying');
  if (!title) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  $('npTitle').textContent = '♪ ' + title;
  $('npOwner').textContent = owner ? owner : '';
  const jump = $('npJump');
  jump.textContent = 'この家へ';
  if (roomId) { jump.classList.remove('hidden'); jump.dataset.room = roomId; }
  else jump.classList.add('hidden');
  $('npPlay').innerHTML = audio.paused ? ICONS.play : ICONS.pause;
}
function playSrc(src, loop) {
  // BGM本体は初期ロードで読まない。操作できる状態になってから、
  // 現在の1曲だけを順次ロードの後ろで読み込む。
  if (!bootPlayable && !audioUnlocked) {
    const queuedMode = bgmMode, queuedKey = bgmKey;
    queueAsset({
      id: 'bgm:deferred:' + srcFingerprint(src), manifestId: 'bgm:track',
      priority: PRIORITY.background, label: 'BGM', cache: false,
      meta: { kind: 'bgm', spaceKind: bgmMeta.kind, spaceId: bgmMeta.id,
        floor: bgmMeta.floor },
      // 待っている間に部屋を出たり別の部屋へ移ったら鳴らさない
      load: () => {
        if (bgmMode === queuedMode && bgmKey === queuedKey && bgmMode !== 'none') {
          playSrc(src, loop);
        }
        return true;
      },
    });
    return;
  }
  const el = isGainSrc(src) ? audioGainEl : audioPlainEl;
  if (el !== audio) { audio.pause(); audio = el; }
  if (audio.dataset.src !== src) { audio.src = src; audio.dataset.src = src; }
  audio.loop = !!loop;
  applyVolume();
  tryPlayBgm();
}
// 自動再生が拒否されても「解除済み」にしない。次の操作 (pointerdown等)
// で必ず再試行する。曲バーで手動で止めた場合だけ自動再開しない。
function tryPlayBgm() {
  if (bgmMode === 'none' || bgmManualPause || !audio.src) return;
  ensureAudioGraph();
  const p = audio.play();
  if (p && p.then) {
    p.then(() => { audioUnlocked = true; setNowPlayingRefresh(); })
      .catch(() => { audioUnlocked = false; setNowPlayingRefresh(); });
  }
}
let npCurrent = { title: '', owner: '', roomId: null };
function setNowPlayingRefresh() { setNowPlaying(npCurrent.title, npCurrent.owner, npCurrent.roomId); }
function playOutdoorItem(item) {
  if (!item) return;
  npCurrent = { title: item.title, owner: item.owner, roomId: item.roomId };
  bgmMeta = { kind: item.kind || '', id: item.id || '', floor: 1 };
  if (item.src) {
    playSrc(item.src, false);
  } else if (item.kind && item.id) {
    // アップロードBGMの本体は、その曲の番になってから1件だけ取る
    ensureFullSpace(item.kind, item.id, PRIORITY.background).then((full) => {
      const src = full && full.bgm && (full.bgm.dataUrl || full.bgm.url);
      if (src && bgmMode === 'outdoor') playSrc(src, false);
    });
  }
  setNowPlayingRefresh();
}
function stopBgm() {
  // 移動処理が先に bgmMode を消してから呼ぶ経路があるため、
  // モードにかかわらず必ず止めて曲名バーも消す。
  audio.pause(); bgmMode = 'none'; bgmKey = ''; bgmManualPause = false;
  npCurrent = { title: '', owner: '', roomId: null };
  setNowPlayingRefresh();
}
function updateBgmForLocation() {
  const loc = locationInfo;
  // 曲が鳴るのは部屋の中だけ。屋外・屋台・ホールでは止める
  // (屋外順番再生を開放したときだけ屋台でも鳴る)。
  const inRoom = loc.kind === 'room';
  const inStall = loc.kind === 'stall' && OUTDOOR_BGM_ENABLED;
  const baseData = spaceData(loc.kind, loc.id);
  const data = baseData && loc.kind === 'room'
    ? floorDataOf(baseData, loc.floor || player.buildingFloor) : baseData;
  const src = data ? (data.bgm.dataUrl || data.bgm.url) : '';
  if ((inRoom || inStall) && !src && data && data.bgm.hasDataUrl) {
    // 本体取得に失敗しても無限に取り直さない。少し待って再試行する。
    ensureFullSpace(loc.kind, loc.id, PRIORITY.operation).then(() => {
      const now = spaceData(loc.kind, loc.id);
      const fd = now && loc.kind === 'room'
        ? floorDataOf(now, loc.floor || player.buildingFloor) : now;
      if (fd && (fd.bgm.dataUrl || fd.bgm.url)) { updateBgmForLocation(); return; }
      clearTimeout(bgmFullRetryTimer);
      bgmFullRetryTimer = setTimeout(updateBgmForLocation, 3000);
    });
    return;
  }
  if ((inRoom || inStall) && src) {
    const key = loc.kind + ':' + loc.id + ':' + (loc.floor || 1) + ':' + srcFingerprint(src);
    if (bgmMode !== 'room' || bgmKey !== key) {
      bgmMode = 'room'; bgmKey = key; bgmManualPause = false;
      bgmMeta = { kind: loc.kind, id: loc.id, floor: loc.floor || 1 };
      npCurrent = { title: data.bgm.title || data.name, owner: data.owner || data.name,
        roomId: loc.kind === 'room' ? loc.id : null };
      playSrc(src, true);
      setNowPlayingRefresh();
    } else if (audio.paused && !bgmManualPause) {
      // 同じ部屋・同じ曲でも、自動再生拒否等で止まっていたら再試行する。
      playSrc(src, true);
    }
    return;
  }
  // 部屋を出たら止める。BGMの無い部屋の中でも止める。
  // 屋外順番再生が隠れている間は、中央公園・通り・屋台周辺でも
  // 鳴らさず、曲名バーも出さない。
  if (!OUTDOOR_BGM_ENABLED || inRoom) { stopBgm(); return; }
  // 屋外: 全BGM順番再生 (OUTDOOR_BGM_ENABLED を true にしたときだけ)
  buildOutdoorPlaylist();
  if (outdoorPlaylist.length === 0) { stopBgm(); return; }
  if (bgmMode !== 'outdoor') {
    bgmMode = 'outdoor'; bgmKey = 'outdoor';
    outdoorIndex = outdoorIndex % outdoorPlaylist.length;
    playOutdoorItem(outdoorPlaylist[outdoorIndex]);
  }
}
for (const el of [audioGainEl, audioPlainEl]) {
  el.addEventListener('ended', () => {
    if (el !== audio) return;
    if (bgmMode !== 'outdoor' || outdoorPlaylist.length === 0) return;
    outdoorIndex = (outdoorIndex + 1) % outdoorPlaylist.length;
    playOutdoorItem(outdoorPlaylist[outdoorIndex]);
  });
  el.addEventListener('play', () => { if (el === audio) setNowPlayingRefresh(); });
  el.addEventListener('pause', () => { if (el === audio) setNowPlayingRefresh(); });
  // ファイル取得に失敗した要素は、同じ src のまま play() を繰り返しても
  // 戻らないことがある。次回の再生で読み直せるよう記録を外す。
  el.addEventListener('error', () => { el.dataset.src = ''; });
}
$('npPlay').addEventListener('click', () => {
  ensureAudioGraph();
  if (audio.paused) {
    bgmManualPause = false;
    audio.play().then(() => { audioUnlocked = true; })
      .catch(() => toast('再生できませんでした (ファイル未配置の可能性)'));
  } else {
    bgmManualPause = true;
    audio.pause();
  }
});
$('npJump').addEventListener('click', (e) => {
  const id = e.currentTarget.dataset.room;
  if (!id) return;
  teleportToBuilding(parseInt(id, 10));
});
$('btnMute').addEventListener('click', () => {
  state.muted = !state.muted;
  ensureAudioGraph();
  applyVolume(); saveState();
});
$('volume').addEventListener('input', (e) => {
  state.volume = clamp(Number(e.target.value) / 100, 0, 1);
  if (state.volume > 0) state.muted = false;
  ensureAudioGraph();
  applyVolume(); saveState();
});
const retryBgmOnGesture = () => {
  ensureAudioGraph();
  // 室内で曲が止まっていたら、操作のたびに再生を再試行する。
  // (自動再生拒否の取りこぼしで無音のまま固定しない)
  if (bgmMode !== 'none' && audio.paused && !bgmManualPause) {
    if (audio.src && !audio.error) tryPlayBgm();
    else updateBgmForLocation();
  }
};
addEventListener('pointerdown', retryBgmOnGesture, { once: false });
addEventListener('touchend', retryBgmOnGesture, { once: false });
addEventListener('keydown', retryBgmOnGesture, { once: false });

/* ---------------- 移動先 (直リンク/ジャンプ) ---------------- */
async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg || 'コピーしました'); }
  catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    toast(msg || 'コピーしました');
  }
}

/* ---------------- 自動巡回 ----------------
   街を歩き、展示のある家には入って一人称視点で展示を1点ずつ眺める。
   屋台の展示も眺める。手動操作で停止し、
   停止時は巡回前の視点に戻す。 */
const tour = {
  active: false, steps: [], index: 0, stuckFor: 0,
  lastPos: new THREE.Vector3(), dwellRemaining: 0,
  prevFirstPerson: false, speedFactor: 0.75,
};
function updateCameraView(dt = 1) {
  // 視点の向きを入力目標へ滑らかに追いつかせる。大きく跳んだ
  // とき (移動・直リンク・追従開始) はその場で合わせる。
  {
    let dy = camYaw - camYawView;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    if (dt >= 0.5 || Math.abs(dy) > 0.7 ||
        Math.abs(camPitch - camPitchView) > 0.5) {
      camYawView = camYaw;
      camPitchView = camPitch;
    } else {
      const k = 1 - Math.exp(-dt * 20);
      camYawView += dy * k;
      camPitchView += (camPitch - camPitchView) * k;
    }
  }
  const headPos = player.pos.clone().add(new THREE.Vector3(0, 1.55, 0));
  // 室内では視野を広げ、入った直後から室内と展示が見渡せるようにする。
  // 屋外は通常の視野へ戻す (通常／クリスマス両ステージ共通)。
  const inside = townPlotInside(player.pos);
  const targetFov = inside && !inside.area ? 72 : 58;
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) *
      (dt >= 0.5 ? 1 : 1 - Math.exp(-dt * 8));
    if (Math.abs(camera.fov - targetFov) <= 0.05) camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }
  if (player.firstPerson) {
    camera.position.copy(headPos);
    camera.lookAt(headPos.clone().add(new THREE.Vector3(
      Math.sin(camYawView) * Math.cos(camPitchView),
      -Math.sin(camPitchView) + 0.12,
      Math.cos(camYawView) * Math.cos(camPitchView))));
    player.yaw = camYawView;
    cameraSmoothOffset = null;
    cameraContextKey = 'first';
    return;
  }
  const back = new THREE.Vector3(
    Math.sin(camYawView) * Math.cos(camPitchView), Math.sin(camPitchView),
    Math.cos(camYawView) * Math.cos(camPitchView));
  const desired = headPos.clone().addScaledVector(back, -camDist);
  if (!inside) {
    camera.position.copy(desired);
    if (camera.position.y < 0.45) camera.position.y = 0.45;
    cameraSmoothOffset = camera.position.clone().sub(headPos);
    cameraContextKey = 'out';
    camera.lookAt(headPos.x, headPos.y + 0.15, headPos.z);
    return;
  }
  // 家・階段・テラス・ベランダでは、カメラだけ壁・天井・屋根・
  // 床スラブの外へ出さない。希望位置を室内の箱へ連続的に寄せ、
  // 距離が潰れる場合は壁に沿って横へ滑らせる。離散候補の探索と
  // 量子化キャッシュは、視点を回すとカメラが数フレーム止まって
  // から跳ぶ原因だったため使わない。
  const shape = inside.shape;
  const data = state.rooms[inside.plot.id];
  const floors = buildingFloors(data);
  const backZ = HOUSE_FRONT_Z + shape.depth;
  let box;
  if (inside.area && inside.area.kind === 'terrace') {
    const a = inside.area;
    box = { xMin: a.cx - a.hw + 0.3, xMax: a.cx + a.hw - 0.3,
      zMin: a.cz - a.hd + 0.3, zMax: a.cz + a.hd - 0.3,
      yMin: a.y + 0.32, yMax: a.y + 3.1 };
  } else if (inside.area && inside.area.kind === 'balcony') {
    const a = inside.area;
    box = { xMin: a.cx - a.hw - 2.4, xMax: a.cx + a.hw + 2.4,
      zMin: a.cz - a.hd - 2.4, zMax: a.cz + a.hd + 2.4,
      yMin: a.y + 0.32, yMax: a.y + 3.1 };
  } else {
    box = { xMin: -shape.width / 2 + 0.45, xMax: shape.width / 2 - 0.45,
      zMin: HOUSE_FRONT_Z + 0.45, zMax: backZ - 0.45,
      yMin: player.pos.y + 0.32, yMax: player.pos.y + 2.62 };
    // 階の境目の床・天井は越えない。ただし階段で頭が境目を
    // 横切る間は制限を少しずつ切り替え、カメラが天井下から
    // 上階側へ一瞬で跳ばないようにする。上階に立った状態では
    // 従来どおり境目の0.28m上より下へは置かない。
    const terrace = outdoorAreasOf(data, inside.plot)
      .find((area) => area.kind === 'terrace') || null;
    const boundaries = [];
    for (let f = 2; f <= floors; f++) boundaries.push(floorBaseY(shape, f));
    if (terrace) boundaries.push(terrace.y);
    for (const boundary of boundaries) {
      const above = clamp(0.5 + (headPos.y - boundary) / 1.2, 0, 1);
      box.yMin = Math.max(box.yMin, boundary + 0.28 - (1 - above) * 2.2);
      box.yMax = Math.min(box.yMax, boundary - 0.28 + above * 2.2);
    }
    if (!terrace) {
      const totalH = floorBaseY(shape, floors) +
        floorHeightOf(shape, floors);
      box.yMax = Math.min(box.yMax, totalH - 0.24);
    }
    if (box.yMax < box.yMin) box.yMax = box.yMin;
  }
  const clampLocal = (l) => ({
    x: clamp(l.x, box.xMin, box.xMax),
    z: clamp(l.z, box.zMin, box.zMax),
    y: clamp(l.y, box.yMin, box.yMax),
  });
  // ベランダでは手すりの外へ回してよいが、壁の向こうの室内へは
  // 入れない。室内側へ寄った分は壁面の外へ押し戻す。
  const pushOutOfHouse = (l) => {
    if (!inside.area || inside.area.kind !== 'balcony') return l;
    const a = inside.area;
    const inHouse = Math.abs(l.x) < shape.width / 2 - 0.1 &&
      l.z > HOUSE_FRONT_Z + 0.1 && l.z < backZ - 0.1;
    if (!inHouse) return l;
    const out = { ...l };
    if (a.out.z < 0) out.z = HOUSE_FRONT_Z - 0.05;
    else if (a.out.z > 0) out.z = backZ + 0.05;
    else if (a.out.x !== 0) out.x = a.out.x * (shape.width / 2 + 0.05);
    return out;
  };
  const headLocal = plotLocal(inside.plot, headPos);
  const anchor = clampLocal({ x: headLocal.x, z: headLocal.z, y: headPos.y });
  const desiredLocal = plotLocal(inside.plot, desired);
  let target = pushOutOfHouse(clampLocal(
    { x: desiredLocal.x, z: desiredLocal.z, y: desired.y }));
  // 壁へ寄せた分だけカメラが床近くへ張り付かないよう、寄せ量に
  // 応じて頭より少し上へ持ち上げる (寄せ量ゼロでは元の高さ)。
  {
    const excess = Math.hypot(
      desiredLocal.x - target.x, desiredLocal.z - target.z);
    const raise = clamp(excess / 1.5, 0, 1);
    const raisedY = Math.min(box.yMax, anchor.y + 0.5);
    if (raisedY > target.y) {
      target = { ...target, y: target.y + (raisedY - target.y) * raise };
    }
  }
  // 壁へ寄せた分だけ頭へ近づいて画面が頭で埋まる場合は、壁に沿って
  // 横へ滑らせて距離を保つ。滑る先は希望方向に近く、前フレームの
  // カメラ方向から大きく離れない角度を選ぶ。角で張り付いてから
  // 反対の壁へ跳ぶことがないよう、角度の連続性を優先する。
  const wantDist = Math.min(camDist, 2.6);
  const distToAnchor = (l) => Math.hypot(
    l.x - anchor.x, l.y - anchor.y, l.z - anchor.z);
  if (distToAnchor(target) < wantDist) {
    const desiredTheta = Math.atan2(desiredLocal.x - anchor.x,
      desiredLocal.z - anchor.z);
    let prevTheta = desiredTheta;
    if (cameraSmoothOffset) {
      const prevLocal = plotLocal(inside.plot,
        headPos.clone().add(cameraSmoothOffset));
      if (Math.hypot(prevLocal.x - anchor.x, prevLocal.z - anchor.z) > 0.05) {
        prevTheta = Math.atan2(prevLocal.x - anchor.x,
          prevLocal.z - anchor.z);
      }
    }
    const dy = target.y - anchor.y;
    const horizWant = Math.sqrt(Math.max(0.04, wantDist * wantDist - dy * dy));
    let best = null;
    for (let i = -24; i <= 24; i++) {
      const theta = desiredTheta + i * 0.05;
      const dirX = Math.sin(theta), dirZ = Math.cos(theta);
      let tBox = horizWant;
      if (dirX > 1e-6) tBox = Math.min(tBox, (box.xMax - anchor.x) / dirX);
      if (dirX < -1e-6) tBox = Math.min(tBox, (box.xMin - anchor.x) / dirX);
      if (dirZ > 1e-6) tBox = Math.min(tBox, (box.zMax - anchor.z) / dirZ);
      if (dirZ < -1e-6) tBox = Math.min(tBox, (box.zMin - anchor.z) / dirZ);
      const r = Math.max(0, Math.min(horizWant, tBox));
      let dPrev = theta - prevTheta;
      dPrev = Math.atan2(Math.sin(dPrev), Math.cos(dPrev));
      const score = Math.cos(i * 0.05) * 2 + r / horizWant -
        Math.abs(dPrev) * 1.6;
      if (!best || score > best.score) {
        best = { score, x: anchor.x + dirX * r, z: anchor.z + dirZ * r };
      }
    }
    if (best) {
      const cand = pushOutOfHouse(clampLocal(
        { x: best.x, z: best.z, y: target.y }));
      if (distToAnchor(cand) > distToAnchor(target)) target = cand;
    }
  }
  const targetPos = plotWorld(inside.plot, target.x, target.z, target.y);
  const targetOffset = targetPos.sub(headPos);
  const contextKey = inside.plot.id + '/' +
    (inside.area ? inside.area.kind : 'in');
  if (!cameraSmoothOffset || contextKey !== cameraContextKey ||
      dt >= 0.5) {
    cameraSmoothOffset = targetOffset.clone();
  } else {
    cameraSmoothOffset.lerp(targetOffset, 1 - Math.exp(-dt * 12));
  }
  cameraContextKey = contextKey;
  // 補間中も壁・天井の外へは出さない。制限自体が連続的に変わる
  // ため、ここで寄せても位置は跳ばない。
  const posLocal = plotLocal(inside.plot,
    headPos.clone().add(cameraSmoothOffset));
  const clamped = pushOutOfHouse(clampLocal(
    { x: posLocal.x, z: posLocal.z,
      y: headPos.y + cameraSmoothOffset.y }));
  camera.position.copy(
    plotWorld(inside.plot, clamped.x, clamped.z, clamped.y));
  camera.lookAt(headPos.x, headPos.y + 0.15, headPos.z);
}
function setFirstPerson(on) {
  player.firstPerson = !!on;
  if (player.avatar) syncPlayerAvatarVisibility();
  $('btnCamera').classList.toggle('active', player.firstPerson);
  // 次の描画フレームや裏側の読み込みを待たず、その場で視点を変える。
  updateCameraView();
}
function tourStep(pos, opts) {
  return Object.assign({
    pos, lookAt: null, dwell: 0, firstPerson: null,
    arriveDist: 0.7, speedFactor: 0.75, label: '',
    destinationKind: '', destinationId: '', destinationFloor: 1,
  }, opts || {});
}
function buildTownTourSteps() {
  const steps = [];
  const streetPoint = (plot) => new THREE.Vector3(plot.x, 0, plot.streetZ);
  const travelTo = (plot, prevPlot) => {
    if (prevPlot && prevPlot.streetZ !== plot.streetZ) {
      steps.push(tourStep(new THREE.Vector3(TOWN_MARKET_LANE_X, 0, prevPlot.streetZ), {
        firstPerson: tour.prevFirstPerson,
      }));
      steps.push(tourStep(new THREE.Vector3(TOWN_MARKET_LANE_X, 0, plot.streetZ), {
        firstPerson: tour.prevFirstPerson,
      }));
    }
    steps.push(tourStep(streetPoint(plot), {
      firstPerson: tour.prevFirstPerson,
      destinationKind: 'room', destinationId: plot.id, destinationFloor: 1,
    }));
    steps.push(tourStep(plotFrontPos(plot, plot.lotFront + 1.2), {
      lookAt: plotWorld(plot, 0, 0, 1.6),
      firstPerson: tour.prevFirstPerson,
      destinationKind: 'room', destinationId: plot.id, destinationFloor: 1,
    }));
  };
  steps.push(tourStep(new THREE.Vector3(0, 0, 12), {
    lookAt: new THREE.Vector3(0, 1.6, 0), firstPerson: tour.prevFirstPerson,
    label: '中央公園',
  }));
  let prevPlot = null;
  for (const plot of TOWN_PLOTS) {
    const data = state.rooms[plot.id];
    if (!buildingHasExhibits(data)) continue;
    travelTo(plot, prevPlot);
    prevPlot = plot;
    steps.push(tourStep(plotWorld(plot, 0, HOUSE_FRONT_Z - 0.7, 0), {
      firstPerson: tour.prevFirstPerson, arriveDist: 0.45, speedFactor: 0.5,
      destinationKind: 'room', destinationId: plot.id, destinationFloor: 1,
    }));
    steps.push(tourStep(plotWorld(plot, 0, HOUSE_FRONT_Z + 3.2, 0), {
      firstPerson: true, arriveDist: 0.45, speedFactor: 0.5,
      destinationKind: 'room', destinationId: plot.id, destinationFloor: 1,
      label: plot.address + ' ' + houseNameOf(data, plot.id) + ' に入りました',
    }));
    const floors = buildingFloors(data);
    const shape = houseShapeOf(data);
    const stair = stairGeom(shape);
    const spots = exhibitSpots(shape);
    const exhibitSteps = (f) => {
      const fd = floorDataOf(data, f);
      const baseY = floorBaseY(shape, f);
      for (const idx of [6, 2, 3, 0, 1, 5, 4, 7]) {
        const ex = fd.exhibits[idx];
        if (!exhibitHasContent(ex)) continue;
        const spot = spots[idx];
        const nx = Math.sin(spot.ry), nz = Math.cos(spot.ry);
        const vx = clamp(spot.x + nx * 2.3, -shape.width / 2 + 0.6,
          shape.width / 2 - 0.6);
        const vz = clamp(spot.z + nz * 2.3, HOUSE_FRONT_Z + 0.7,
          HOUSE_FRONT_Z + shape.depth - 0.7);
        steps.push(tourStep(plotWorld(plot, vx, vz, baseY), {
          lookAt: plotWorld(plot, spot.x, spot.z, baseY + 1.72),
          dwell: 2.8, firstPerson: true,
          destinationKind: 'room', destinationId: plot.id, destinationFloor: f,
          arriveDist: 0.35, speedFactor: 0.45,
          label: plot.address + (f > 1 ? ' ' + f + 'F' : '') +
            '「' + (ex.title || '展示') + '」',
        }));
      }
    };
    const stairUp = (fromFloor) => {
      const baseY = floorBaseY(shape, fromFloor);
      const topY = floorBaseY(shape, fromFloor + 1);
      const zB = stair.zBottom - 0.3, zT = stair.zTop + 0.1;
      steps.push(tourStep(plotWorld(plot, stair.xMin - 0.85, zB, baseY), {
        firstPerson: true, arriveDist: 0.4, speedFactor: 0.5, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1), destinationKind: 'room', destinationId: plot.id, destinationFloor: fromFloor + 1,
      }));
      steps.push(tourStep(plotWorld(plot, stair.centerX, zB, baseY), {
        firstPerson: true, arriveDist: 0.3, speedFactor: 0.45, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1), destinationKind: 'room', destinationId: plot.id, destinationFloor: fromFloor + 1, destinationKind: 'room', destinationId: plot.id, destinationFloor: fromFloor + 1,
        label: (fromFloor + 1) + 'Fへ上がります',
      }));
      steps.push(tourStep(plotWorld(plot, stair.centerX, zT, topY), {
        firstPerson: true, arriveDist: 0.3, speedFactor: 0.45, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1),
      }));
      steps.push(tourStep(plotWorld(plot, stair.xMin - 0.85, zT, topY), {
        firstPerson: true, arriveDist: 0.4, speedFactor: 0.5, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1), destinationKind: 'room', destinationId: plot.id, destinationFloor: fromFloor + 1,
      }));
    };
    const stairDown = (fromFloor) => {
      const baseY = floorBaseY(shape, fromFloor);
      const lowY = floorBaseY(shape, fromFloor - 1);
      const zB = stair.zBottom - 0.3, zT = stair.zTop + 0.1;
      steps.push(tourStep(plotWorld(plot, stair.xMin - 0.85, zT, baseY), {
        firstPerson: true, arriveDist: 0.4, speedFactor: 0.5, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1),
      }));
      steps.push(tourStep(plotWorld(plot, stair.centerX, zT, baseY), {
        firstPerson: true, arriveDist: 0.3, speedFactor: 0.45, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1), destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1),
        label: (fromFloor - 1) + 'Fへ下ります',
      }));
      steps.push(tourStep(plotWorld(plot, stair.centerX, zB, lowY), {
        firstPerson: true, arriveDist: 0.3, speedFactor: 0.45, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1),
      }));
      steps.push(tourStep(plotWorld(plot, stair.xMin - 0.85, zB, lowY), {
        firstPerson: true, arriveDist: 0.4, speedFactor: 0.5, destinationKind: 'room', destinationId: plot.id, destinationFloor: Math.max(1, fromFloor - 1),
      }));
    };
    let currentTourFloor = 1;
    for (let f = 1; f <= floors; f++) {
      if (!floorHasExhibits(data, f)) continue;
      while (currentTourFloor < f) { stairUp(currentTourFloor); currentTourFloor++; }
      exhibitSteps(f);
    }
    while (currentTourFloor > 1) { stairDown(currentTourFloor); currentTourFloor--; }
    steps.push(tourStep(plotWorld(plot, 0, HOUSE_FRONT_Z + 3.2, 0), {
      firstPerson: true, arriveDist: 0.45, speedFactor: 0.5,
      destinationKind: 'room', destinationId: plot.id, destinationFloor: 1,
    }));
    steps.push(tourStep(plotFrontPos(plot, plot.lotFront + 1.2), {
      firstPerson: tour.prevFirstPerson, arriveDist: 0.55, speedFactor: 0.55,
      destinationKind: 'room', destinationId: plot.id, destinationFloor: 1,
    }));
  }
  for (const stall of TOWN_STALLS) {
    const data = state.booths[stall.id];
    if (!hasExhibits(data)) continue;
    const fx = Math.sin(stall.rotY), fz = Math.cos(stall.rotY);
    steps.push(tourStep(
      new THREE.Vector3(stall.x + fx * 2.9, 0, stall.z + fz * 2.9), {
        lookAt: new THREE.Vector3(stall.x, 1.3, stall.z),
        dwell: 2.8, firstPerson: true, arriveDist: 0.4, speedFactor: 0.5,
        destinationKind: 'stall', destinationId: stall.id, destinationFloor: 1,
        label: (data.name || stall.def.label) + '（屋台）',
      }));
    steps.push(tourStep(
      new THREE.Vector3(stall.x + fx * 4.2, 0, stall.z + fz * 4.2), {
        firstPerson: tour.prevFirstPerson,
        destinationKind: 'stall', destinationId: stall.id, destinationFloor: 1,
      }));
  }
  if (steps.length === 1) {
    // 展示が無い間は中央通りを散歩する
    steps.push(tourStep(new THREE.Vector3(-24, 0, 0), { firstPerson: tour.prevFirstPerson }));
    steps.push(tourStep(new THREE.Vector3(24, 0, 0), { firstPerson: tour.prevFirstPerson }));
  }
  steps.push(tourStep(new THREE.Vector3(0, 0, 12), {
    lookAt: new THREE.Vector3(0, 1.6, 0), firstPerson: tour.prevFirstPerson,
    label: '中央公園に戻りました',
  }));
  return steps;
}

function buildTourSteps() { return buildTownTourSteps(); }
function syncTourLoadDestination(reason) {
  const step = tour.steps[tour.index];
  tourLoadDestination = step && step.destinationKind ? {
    destinationKind: step.destinationKind,
    destinationId: step.destinationId,
    destinationFloor: step.destinationFloor || 1,
  } : null;
  syncLoadContextFromLocation(reason);
}
function startTour() {
  tour.prevFirstPerson = player.firstPerson;
  tour.steps = buildTourSteps();
  // 現在地に最も近いステップから開始
  let best = 0, bd = 1e9;
  tour.steps.forEach((st, i) => { const d = st.pos.distanceTo(player.pos); if (d < bd) { bd = d; best = i; } });
  tour.index = best; tour.stuckFor = 0; tour.dwellRemaining = 0;
  tour.lastPos.copy(player.pos);
  tour.active = true;
  syncTourLoadDestination('tour-start');
  $('btnTour').classList.add('active');
  $('btnTour').innerHTML = ICONS.stop;
  toast('自動巡回を開始しました (街を歩き、展示のある家に入って一人称で眺めます。手動操作で停止)');
}
function stopTour(msg) {
  if (!tour.active) return;
  tour.active = false;
  tourLoadDestination = null;
  syncLoadContextFromLocation('tour-stop');
  tour.dwellRemaining = 0;
  setFirstPerson(tour.prevFirstPerson); // 巡回前の視点に戻す
  $('btnTour').classList.remove('active');
  $('btnTour').innerHTML = ICONS.play;
  if (msg) toast(msg);
}
// 視線を対象へなめらかに向ける (一人称で展示を眺めるため)
function tourLookToward(target, dt) {
  const dx = target.x - player.pos.x, dz = target.z - player.pos.z;
  if (Math.hypot(dx, dz) < 0.05) return;
  const targetYaw = Math.atan2(dx, dz);
  let dy = targetYaw - camYaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  camYaw += dy * Math.min(1, dt * 5);
  const eyeY = player.pos.y + 1.55;
  const dist = Math.hypot(dx, dz, (target.y || 1.6) - eyeY);
  const targetPitch = Math.asin(clamp(0.12 - ((target.y || 1.6) - eyeY) / Math.max(dist, 0.1), -1, 1));
  camPitch += (clamp(targetPitch, -0.15, 1.15) - camPitch) * Math.min(1, dt * 5);
}
function advanceTourStep() {
  tour.index = (tour.index + 1) % tour.steps.length;
  tour.stuckFor = 0;
  tour.dwellRemaining = 0;
  syncTourLoadDestination('tour-destination-change');
}
function updateTour(dt) {
  if (!tour.active || tour.steps.length === 0) return null;
  const step = tour.steps[tour.index];
  tour.speedFactor = step.speedFactor;
  if (step.firstPerson !== null && step.firstPerson !== player.firstPerson) {
    setFirstPerson(step.firstPerson);
  }
  // 眺めている間は止まって展示を見る
  if (tour.dwellRemaining > 0) {
    tour.dwellRemaining -= dt;
    if (step.lookAt) tourLookToward(step.lookAt, dt);
    if (tour.dwellRemaining <= 0) advanceTourStep();
    tour.lastPos.copy(player.pos);
    return null;
  }
  const to = step.pos.clone().sub(player.pos); to.y = 0;
  if (to.length() < step.arriveDist) {
    if (step.label) toast(step.label, 2600);
    if (step.dwell > 0) {
      tour.dwellRemaining = step.dwell;
      if (step.lookAt) tourLookToward(step.lookAt, dt);
    } else {
      advanceTourStep();
    }
    tour.lastPos.copy(player.pos);
    return null;
  }
  // 移動中も進行方向 (眺める対象があればそちら) を向く
  tourLookToward(step.lookAt || step.pos.clone().setY(1.55), dt);
  // 引っかかり保険: 2.5秒進めなければ次のステップへ
  if (player.pos.distanceTo(tour.lastPos) < 0.02) {
    tour.stuckFor += dt;
    if (tour.stuckFor > 2.5) {
      advanceTourStep();
      tour.lastPos.copy(player.pos);
      return null;
    }
  } else tour.stuckFor = 0;
  tour.lastPos.copy(player.pos);
  return to.normalize();
}
$('btnTour').addEventListener('click', () => { if (followMode.active) { toast('追従中は操作できません'); return; } tour.active ? stopTour('自動巡回を止めました') : startTour(); });

/* ---------------- 部屋コントロール (開閉式) ---------------- */
// 家一覧は読み取り専用モーダル。編集系モーダルの下書きを守るための
// 共有状態の保留は一覧には当てず、開いている間も取り直しを進めて、
// 取り直しが済んだら一覧を描き直す (古い入居状態が出続けないように)。
let buildingListRenderFn = null;
function buildingListIsOpen() {
  return loadContext.modalKind === 'building-list' &&
    !!document.getElementById('buildingList');
}
function rerenderBuildingListIfOpen() {
  if (!buildingListRenderFn || !buildingListIsOpen()) return;
  try { buildingListRenderFn(); } catch (e) { /* 閉じた直後などは無視 */ }
}
function openBuildingList() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  let html = '<p class="muted">家を選ぶと、その家の前へ移動します。' +
    '入居済みの家は中にも入れます。</p>' +
    '<form class="edit"><label>検索（住所・名前・所有者）' +
    '<input type="text" id="buildingSearch" placeholder="例: 中央通り、へろん、空き"></label></form>' +
    '<div id="buildingList" class="room-jump" style="margin-top:10px"></div>';
  openModal('家一覧', html);
  setModalLoadContext('building-list');
  const render = () => {
    const q = String($('buildingSearch').value || '').trim().toLowerCase();
    const list = $('buildingList');
    if (!list) return;
    const rows = TOWN_PLOTS.filter((plot) => {
      const data = state.rooms[plot.id];
      const hay = (plot.fullAddress + ' ' + plot.address + ' ' + data.name + ' ' +
        houseNameOf(data, plot.id) + ' ' +
        (data.owner || '') + ' ' + (data.occupied ? '入居中' : '空き')).toLowerCase();
      return !q || hay.includes(q);
    });
    list.innerHTML = rows.length ? rows.map((plot) => {
      const data = state.rooms[plot.id];
      return '<button data-building="' + plot.buildingId + '">' +
        escapeHtml(plot.fullAddress) +
        '　' + escapeHtml(data.occupied ? houseNameOf(data, plot.id) : '空き') +
        (buildingFloors(data) > 1
          ? ' <span class="muted">' + buildingFloors(data) + '階建て</span>' : '') +
        (data.owner ? ' <span class="muted">by ' + escapeHtml(data.owner) + '</span>' : '') +
        ' <span class="muted">家' + plot.id + '</span></button>';
    }).join('') : '<p class="muted">見つかりませんでした。</p>';
    list.querySelectorAll('[data-building]').forEach((b) =>
      b.addEventListener('click', () => {
        closeModal();
        teleportToBuilding(b.dataset.building);
      }));
  };
  buildingListRenderFn = render;
  $('buildingSearch').addEventListener('input', render);
  render();
}
let placeMenuOpen = false;
function placeSubLabel(loc, data, plot) {
  if (data) {
    const bits = [];
    if (plot) bits.push('家' + plot.id);
    if (data.owner) bits.push('オーナー: ' + data.owner);
    else if (!data.occupied) bits.push('空き');
    const floor = loc.kind === 'room'
      ? clamp(loc.floor || player.buildingFloor, 1, buildingFloors(data)) : 1;
    const fd = loc.kind === 'room' ? floorDataOf(data, floor) : data;
    if (fd.bgm && fd.bgm.title) bits.push('♪ ' + fd.bgm.title);
    return bits.join(' ／ ');
  }
  return loc.kind === 'plaza' ? '中央地区' : '中央地区の街並み';
}
// 常時表示は左上の半透明バッジと小さなボタンだけ。
// 家・屋台情報、編集、家一覧、移動はメニュー／設定ボタンで開く。
function renderRoomPanel() {
  const loc = locationInfo;
  const data = spaceData(loc.kind, loc.id);
  const plot = (loc.kind === 'room' || loc.kind === 'building')
    ? townPlotById(loc.id) : null;
  $('placeTitle').textContent = loc.label;
  $('placeSub').textContent = placeSubLabel(loc, data, plot);
  const editKind = loc.kind === 'building' ? 'room'
    : loc.kind;
  const settingsBtn = $('btnPlaceSettings');
  if (settingsBtn) {
    settingsBtn.classList.toggle('hidden',
      !(data && canEditSpace(editKind, loc.id)));
  }
  const furnitureBtn = $('btnPlaceFurniture');
  const furnitureHere = loc.kind === 'room' && !loc.area &&
    isFurnitureOwner(loc.id);
  if (furnitureBtn) {
    furnitureBtn.classList.toggle('hidden',
      !furnitureHere || !!furniturePlacement);
  }
  if (furniturePaletteContext &&
      (!furnitureHere || furniturePaletteContext.id !== loc.id ||
       furniturePaletteContext.floor !==
         clamp(loc.floor || player.buildingFloor || 1, 1,
           buildingFloors(data)))) {
    closeFurniturePalette();
  }
  if (furnitureActionContext &&
      (!furnitureHere || furnitureActionContext.id !== loc.id ||
       furnitureActionContext.floor !==
         clamp(loc.floor || player.buildingFloor || 1, 1,
           buildingFloors(data)))) {
    closeFurnitureActionBar();
  }
  if (placeMenuOpen) openPlaceMenu();
}
function openPlaceMenu() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  placeMenuOpen = true;
  openModal(locationInfo.label, '<div id="placeMenuBody"></div>');
  {
    const loc = locationInfo;
    const spaceKind = loc.kind === 'building' ? 'room' : loc.kind;
    setModalLoadContext('place-menu',
      spaceKind === 'room' || spaceKind === 'stall' ? spaceKind : '',
      spaceKind === 'room' || spaceKind === 'stall' ? loc.id : '',
      loc.floor || player.buildingFloor || 1);
  }
  const body = $('placeMenuBody');
  if (body) fillPlaceMenu(body);
}
function fillPlaceMenu(body) {
  const loc = locationInfo;
  const data = spaceData(loc.kind, loc.id);
  const plot = (loc.kind === 'room' || loc.kind === 'building')
    ? townPlotById(loc.id) : null;
  const myHomeRow = '<div class="btn-row my-home-row">' +
    myHomeButtonHtml('panelMyHome') + '</div>';
  if (!data) {
    const occupied = TOWN_PLOTS.filter((pl) => state.rooms[pl.id].occupied)
      .map((pl) => pl.num);
    body.innerHTML = myHomeRow +
      '<p class="muted">中央公園と通りに' + TOWN_PLOTS.length + '棟の家が並んでいます。' +
      '家に入ると展示室になります。南北の端は拡張予定地です。' +
      '家の中では、その家に設定されている曲が流れます。</p>' +
      (occupied.length ? '<p>入居中: ' + occupied.map((n) => {
        const pl = TOWN_PLOTS.find((x) => x.num === n);
        return '<button class="btn" data-jump-building="' + n + '">' +
          escapeHtml(pl.address) + ' ' + escapeHtml(houseNameOf(state.rooms[pad2(n)], pad2(n))) + '</button>';
      }).join(' ') + '</p>' : '') +
      '<div class="btn-row"><button class="btn" id="panelBuildings">家一覧</button></div>';
  } else {
    const panelFloor = loc.kind === 'room'
      ? clamp(loc.floor || player.buildingFloor, 1, buildingFloors(data)) : 1;
    const panelData = loc.kind === 'room' ? floorDataOf(data, panelFloor) : data;
    const items = panelData.exhibits.map((ex, i) => ({ ex, i }))
      .filter(({ ex }) => exhibitHasContent(ex));
    const editKind = loc.kind === 'building' ? 'room'
      : loc.kind;
    body.innerHTML = myHomeRow +
      (plot ? '<p class="muted">住所: ' + escapeHtml(plot.address) + '（家' + plot.id + '）</p>' : '') +
      (data.owner ? '<p class="muted">オーナー: ' + escapeHtml(data.owner) + (data.occupied ? '' : ' (空き)') + '</p>'
                  : '<p class="muted">' + (data.occupied ? '' : '空きです。') + '</p>') +
      (loc.kind === 'room' && panelData.bgm.title ? '<p>♪ ' + escapeHtml(panelData.bgm.title) + '</p>' : '') +
      (plot && buildingFloors(data) > 1
        ? '<p class="muted">' + buildingFloors(data) + '階建て。階段は家の中の右壁沿いです。</p>' +
          '<div class="btn-row">' +
          Array.from({ length: buildingFloors(data) }, (_, i) => i + 1).map((f) =>
            '<button class="btn' + (f === panelFloor && loc.kind === 'room' ? ' primary' : '') +
            '" data-goto-floor="' + f + '">' + f + 'Fへ</button>').join('') + '</div>'
        : '') +
      (items.length
        ? '<ul class="exhibit-list">' + items.map(({ ex, i }) =>
            '<li><button data-exhibit="' + i + '">' + (i + 1) + '. ' + escapeHtml(ex.title || '(無題)') +
            (ex.url ? ' ↗' : '') + '</button></li>').join('') + '</ul>'
        : '<p class="muted">展示はまだありません。</p>') +
      '<div class="btn-row">' +
      (loc.kind === 'building'
        ? '<button class="btn primary" id="panelEnterBuilding">家に入る</button>' : '') +
      (loc.kind === 'room'
        ? '<button class="btn" id="panelExitBuilding">家の前へ出る</button>' : '') +
      (loc.kind === 'stall'
        ? '<button class="btn primary" id="panelGoBooth">屋台へ行く</button>' : '') +
      (canEditSpace(editKind, loc.id)
        ? '<button class="btn primary" id="panelEdit">' +
          (editKind === 'room' ? '展示・BGM・看板・外観を編集'
            : OUTDOOR_BGM_ENABLED ? '展示・BGM・看板を編集' : '展示・看板を編集') + '</button>'
        : '<span class="muted">' + (authUser && authUser.accountId
            ? '自分の家（家' + escapeHtml(authUser.roomId || '') + '）だけ編集できます'
            : '家の編集はログインした入居者だけです') + '</span>') +
      (plot && data.occupied
        ? '<button class="btn" id="panelCopyBuildingLink">家直リンクをコピー</button>' : '') +
      '<button class="btn" id="panelBuildings">家一覧</button>' +
      '</div>';
  }
  body.querySelectorAll('[data-jump-building]').forEach((b) =>
    b.addEventListener('click', () => {
      closeModal();
      teleportToBuilding(Number(b.dataset.jumpBuilding));
    }));
  body.querySelectorAll('[data-exhibit]').forEach((b) =>
    b.addEventListener('click', () => { placeMenuOpen = false; openExhibit({
      kind: loc.kind === 'building' ? 'room' : loc.kind,
      id: loc.id, index: Number(b.dataset.exhibit),
      floor: loc.kind === 'room' ? (loc.floor || player.buildingFloor) : 1,
    }); }));
  bindMyHomeButton('panelMyHome');
  const pb = $('panelBuildings');
  if (pb) pb.addEventListener('click', () => { placeMenuOpen = false; openBuildingList(); });
  const ed = $('panelEdit');
  if (ed) ed.addEventListener('click', () => { placeMenuOpen = false; openEdit(
    loc.kind === 'building' ? 'room' : loc.kind, loc.id,
    loc.kind === 'room' ? (loc.floor || player.buildingFloor) : 1); });
  body.querySelectorAll('[data-goto-floor]').forEach((b) =>
    b.addEventListener('click', () => {
      closeModal();
      teleportToBuilding(loc.id, true, Number(b.dataset.gotoFloor));
    }));
  const enter = $('panelEnterBuilding');
  if (enter) enter.addEventListener('click', () => {
    closeModal();
    teleportToBuilding(Number(loc.id), true);
  });
  const exit = $('panelExitBuilding');
  if (exit) exit.addEventListener('click', () => {
    closeModal();
    teleportToBuilding(Number(loc.id), false);
  });
  const goBooth = $('panelGoBooth');
  if (goBooth) goBooth.addEventListener('click', () => {
    const def = STALL_DEFS.find((d) => d.id === loc.id);
    if (def) teleportToStall(def);
  });
  const cb = $('panelCopyBuildingLink');
  if (cb) cb.addEventListener('click', () => copyText(buildingDirectLink(loc.id), '家直リンクをコピーしました'));
}
$('btnPlaceMenu').addEventListener('click', openPlaceMenu);
$('btnPlaceFurniture').addEventListener('click', () => {
  if (furniturePaletteContext) closeFurniturePalette();
  else openFurniturePalette();
});
$('btnPlaceSettings').addEventListener('click', () => {
  const loc = locationInfo;
  const editKind = loc.kind === 'building' ? 'room'
    : loc.kind;
  if (!canEditSpace(editKind, loc.id)) { toast('この場所は編集できません'); return; }
  placeMenuOpen = false;
  openEdit(editKind, loc.id,
    loc.kind === 'room' ? (loc.floor || player.buildingFloor) : 1);
});

/* ---------------- モーダル基盤 ---------------- */
// 取得待ちの画面が、閉じられた後や別の画面に移った後に勝手に
// 出てこないよう、表示のたびに世代を進める。先に読み込み中の
// 画面を出し、取得後に差し替える入口は、差し替え前に世代が
// 同じで画面が開いたままか確かめる。
let modalGeneration = 0;
function openModal(title, html) {
  modalGeneration += 1;
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modalOverlay').classList.remove('hidden');
  return modalGeneration;
}
function modalStillCurrent(generation) {
  return generation === modalGeneration && modalIsOpen();
}
// ログイン用ダイアログの世代。ログインができた時点で、提示待ちや
// 呼び出し側の後処理を待たずにこのダイアログだけを閉じるために使う。
// キャラメイクやメニューが開いている場合はそちらを閉じない。
let loginModalGeneration = 0;
function closeLoginModalIfCurrent() {
  if (!loginModalGeneration || !modalStillCurrent(loginModalGeneration)) {
    return false;
  }
  loginModalGeneration = 0;
  closeModal();
  return true;
}
function showLoginProgress(text) {
  if (!loginModalGeneration || !modalStillCurrent(loginModalGeneration)) return;
  const el = $('loginProgress');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden');
}
function closeModal() {
  // キャラメイクを閉じる時は、変わった自キャラが街で見えるまで
  // 背景ロードを止める。保存・×・Esc・外側クリックの全経路が
  // ここを通る。既に別の切り替えゲートが止めている間はそちらが
  // 提示まで保つため、二重に始めない。起動状態の差し替えが
  // 残っていれば、提示後の再開時に回す (presentSwitchGate)。
  const gate = avatarSettingsOpen && !loginSwitchGate
    ? beginSwitchGate('avatar-settings-close') : null;
  modalGeneration += 1;
  placeMenuOpen = false;
  buildingListRenderFn = null;
  if (avatarSettingsOpen) setAvatarSettingsFocus(false);
  $('modalOverlay').classList.add('hidden');
  $('modalBody').innerHTML = '';
  stopAvatarPreview();
  assetQueue.cancelWhere((task) => task.id.startsWith('avatar-thumb:'));
  if (bootTownRefreshPending && bootStateLoadDone && !loginLoadPaused()) {
    bootTownRefreshPending = false;
    reconcileBootStateLoad();
  }
  if (gate) return presentSwitchGate(gate);
  // ダイアログ対象を後ろへ戻し、今いる場所・移動先の順序へ戻す。
  syncLoadContextFromLocation('modal-close', {
    modalKind: '', modalSpaceKind: '', modalSpaceId: '',
  });
  return undefined;
}
$('modalClose').addEventListener('click', closeModal);
$('modalOverlay').addEventListener('click', (e) => { if (e.target === $('modalOverlay')) closeModal(); });
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (furniturePlacement) {
    void endFurniturePlacement(false, { returnPalette: false });
  } else if (furnitureActionContext) closeFurnitureActionBar();
  else if (furniturePaletteContext) closeFurniturePalette();
  else closeModal();
});

// 移動メニュー。自分の家へはいつでもここからも行ける。
function openMoveMenu() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  let html = '<div class="btn-row my-home-row">' +
    myHomeButtonHtml('moveMyHome') + '</div>' +
    '<div class="btn-row">' +
    '<button class="btn" id="moveTown">街へ行く（中央公園）</button>' +
    '<button class="btn" id="moveBuildings">家一覧</button></div>' +
    '<p class="muted">入居中の家へ直接移動:</p><div class="room-jump">';
  let any = false;
  for (const plot of TOWN_PLOTS) {
    const r = state.rooms[plot.id];
    if (!r.occupied) continue;
    any = true;
    html += '<button data-building="' + plot.buildingId + '">' +
      escapeHtml(plot.address) + ' ' + escapeHtml(houseNameOf(r, plot.id)) +
      (r.owner ? ' <span class="muted">by ' + escapeHtml(r.owner) + '</span>' : '') +
      '</button>';
  }
  if (!any) html += '<p class="muted">入居中の家はまだありません。</p>';
  html += '</div>';
  openModal('移動', html);
  setModalLoadContext('move-menu');
  bindMyHomeButton('moveMyHome');
  $('moveTown').addEventListener('click', () => { closeModal(); spawnTown(); toast('街の中央公園に移動しました'); });
  $('moveBuildings').addEventListener('click', openBuildingList);
  $('modalBody').querySelectorAll('[data-building]').forEach((b) =>
    b.addEventListener('click', () => { closeModal(); teleportToBuilding(b.dataset.building); }));
}
$('btnMove').addEventListener('click', openMoveMenu);
$('btnMyHome').addEventListener('click', goMyHome);

function openExhibit(ref) {
  const baseData = spaceData(ref.kind, ref.id);
  if (!baseData) return;
  const data = ref.kind === 'room' ? floorDataOf(baseData, ref.floor || 1) : baseData;
  const ex = data.exhibits[ref.index];
  if (!ex || !exhibitHasContent(ex)) return;
  setModalLoadContext('exhibit', ref.kind, ref.id, ref.floor || 1);
  const img = exhibitPreviewUrl(ex);
  const yt = youtubeId(ex.url);
  const needsFull = !img && !yt && ex.hasDataUrl && !ref._fullTried;
  const generation = openModal(ex.title || '(無題)',
    (yt
      ? '<div class="exhibit-video"><iframe src="https://www.youtube-nocookie.com/embed/' + yt +
        '" title="' + escapeHtml(ex.title || '動画') + '" allowfullscreen loading="lazy"></iframe></div>'
      : img
        ? '<img class="exhibit-hero" id="exhibitHero" src="' + escapeHtml(img) + '" alt="' +
          escapeHtml(ex.title || '') + '" title="クリックでさらに拡大">'
        : needsFull
          ? '<p class="muted" id="exhibitPreviewLoading">展示プレビューを読み込んでいます…</p>'
          : '') +
    '<p class="muted">' + escapeHtml(ref.kind === 'room'
      ? houseNameOf(data, ref.id) : data.name) +
    (ref.floor && ref.floor > 1 ? ' ' + ref.floor + 'F' : '') +
    ' / 展示' + (ref.index + 1) +
    (img && !yt ? '（画像クリックで拡大／もう一度で戻る）' : '') + '</p>' +
    (ex.url ? '<div class="btn-row"><a class="btn primary" style="text-decoration:none" target="_blank" rel="noopener" href="' +
      escapeHtml(ex.url) + '">リンクを開く ↗</a></div>' +
      '<p class="muted" style="word-break:break-all">' + escapeHtml(ex.url) + '</p>'
      : '<p class="muted">リンクは設定されていません。</p>'));
  const hero = $('exhibitHero');
  if (hero) hero.addEventListener('click', () => hero.classList.toggle('zoomed'));
  if (needsFull) {
    ensureFullSpace(ref.kind, ref.id, PRIORITY.context).then(() => {
      if (!modalStillCurrent(generation)) return;
      const fresh = currentExhibitForRef(ref);
      if (fresh && exhibitPreviewUrl(fresh)) {
        openExhibit({ ...ref, _fullTried: true });
      } else {
        const loading = $('exhibitPreviewLoading');
        if (loading) {
          loading.textContent = '展示プレビューを読み込めませんでした。閉じて開き直すと再試行します。';
        }
      }
    });
  }
}

function openHelp() {
  setModalLoadContext('help');
  openModal('操作説明',
    '<p><b>移動</b>: WASD / 矢印キー。スマホは左スティック=移動、右スティック=視点。</p>' +
    '<p><b>視点</b>: ドラッグで回転、ホイール／ピンチで距離調整。目のボタンか V キーで一人称／三人称。</p>' +
    '<p><b>今の場所</b>: 左上に半透明で表示されます。メニューボタンで家の一覧・屋台へ行けます。</p>' +
    '<p><b>展示</b>: 家に入って額縁をクリックすると詳細とリンクが開きます。広場と市場レーンの屋台にも展示があります。</p>' +
    '<p><b>自動巡回</b>: 再生ボタンで開始。展示のある家を順に眺めます。手動操作で停止します。</p>' +
    '<p><b>街</b>: 中央公園と5つの通りに家が並んでいます。住所は家の看板とメニューに出ます。南北の端は拡張予定地です。</p>' +
    '<p><b>家を持つ</b>: Googleログインすると、地図から空き家を選んで自分の家を持てます (1アカウント1家)。</p>' +
    '<p><b>自分の家へ</b>: 上部の家のボタンか、メニューの「自分の家へ」で、屋外からでも別の家の中からでもすぐ移動できます。家がまだない場合は、同じボタンから空き家を選べます。</p>' +
    '<p><b>BGM</b>: 家の中では、その家に設定されている曲が流れます。外では鳴りません。音量は上部スライダー。</p>' +
    '<p><b>チャット</b>: 左下のチャットボタン。近くにいるユーザーに届きます。案内役は会話ではなく、近づくと使い方を説明します。</p>' +
    '<p><b>増築と家の形</b>: 自分の家は3階建てまで増築でき、間口・奥行き・階の高さ・屋根の形・ポーチ・出窓・バルコニーも変えられます。階段は家の中の右壁沿いで、各階に展示8枠があります。</p>' +
    '<p><b>時間と天候</b>: 実時間1時間でアプリ内1日が進みます。夜はガス灯と窓明かり、星空が見えます。天候も晴れ・曇り・雨・雪・霧と移り変わります。</p>' +
    '<p><b>エモーションと座る</b>: 右下の顔ボタンから手を振る・おじぎ・ダンス等ができます。ベンチや椅子に近づくと「座る」ボタンが出ます。家のドアは近づくと開きます。</p>' +
     '<p><b>家具</b>: 自分の家の中で「家具」ボタンを押すと、部屋の中で家具を選んで置く・動かす・外すことができます。</p>' +
    '<p><b>編集</b>: 展示8枠・BGM・看板・壁紙・外観・形と階数は設定ボタンから変えられます。素材と部品は選んで使えます。</p>' +
    '<p><a href="/privacy" target="_blank" rel="noopener">プライバシーポリシー</a> ／ ' +
    '<a href="/terms" target="_blank" rel="noopener">利用条件</a></p>');
}
$('btnHelp').addEventListener('click', openHelp);
$('btnCamera').addEventListener('click', toggleCamera);
addEventListener('keydown', (e) => { if (e.key.toLowerCase() === 'v') toggleCamera(); });
function toggleCamera() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  setFirstPerson(!player.firstPerson);
  toast(player.firstPerson ? '一人称視点' : '三人称視点');
}

/* ---------------- 編集 (家/屋台) ---------------- */
function readFileAsDataUrl(file, maxBytes, label) {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      reject(new Error(label + 'は' + Math.round(maxBytes / 1024 / 1024) + 'MBまでです (' +
        (file.size / 1024 / 1024).toFixed(1) + 'MB)'));
      return;
    }
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('ファイルを読み込めませんでした'));
    r.readAsDataURL(file);
  });
}

async function openEdit(kind, id, editFloor) {
  const floor = kind === 'room'
    ? clamp(Math.trunc(editFloor) || 1, 1, MAX_BUILDING_FLOORS) : 1;
  if (!canEditSpace(kind, id)) {
    toast(kind === 'room' ? 'この家を編集する権限がありません' : 'この屋台を編集する権限がありません');
    if (!authUser) openLogin();
    return;
  }
  const editTitle = (kind === 'room'
    ? '家' + id + (floor > 1 ? ' ' + floor + 'F' : '') : '屋台') + ' の編集';
  // 押したらまず画面を出す。取得が終わるまで無反応にしない。
  // 読み込み中は保存できる欄自体を出さないので、本体なしのまま
  // 保存して素材を消すこともない。
  placeMenuOpen = false;
  closeFurniturePalette();
  const generation = openModal(editTitle,
    '<p class="muted">展示や曲の内容を読み込んでいます…</p>');
  setModalLoadContext('edit', kind, id, floor);
  // 編集前にアップロード素材の本体を取得する (本体なしで保存して消さない)
  const spaceKey = kind + ':' + id;
  const heavyBefore = spaceHasHeavyClient(spaceData(kind, id));
  const loadedBefore = fullSpaceLoaded.has(spaceKey);
  try {
    await ensureFullSpace(kind, id, PRIORITY.operation);
  } catch (e) { /* 下の取得可否の判定で失敗として出す */ }
  // 読み込み中に閉じられた・別の画面へ移った場合は、後から
  // 編集画面を勝手に出さない。
  if (!modalStillCurrent(generation)) return;
  if (!canEditSpace(kind, id)) {
    closeModal();
    toast(kind === 'room' ? 'この家を編集する権限がありません' : 'この屋台を編集する権限がありません');
    if (!authUser) openLogin();
    return;
  }
  const data = spaceData(kind, id);
  // 本体が要るのに取得できていない場合は、保存欄を出さずに
  // 失敗を伝える (本体なしで保存して素材を消さない)。
  // 取得済みの家は保存後の再表示でも本体を取り直さないため、
  // その場合は従来どおり編集欄を出す。
  if (!data || (heavyBefore && !loadedBefore &&
      !fullSpaceLoaded.has(spaceKey))) {
    openModal(editTitle,
      '<p>内容を読み込めませんでした。通信の状態を確かめて、' +
      'もう一度開いてください。</p>' +
      '<div class="btn-row"><button class="btn primary" ' +
      'id="editLoadClose">閉じる</button></div>');
    $('editLoadClose').addEventListener('click', closeModal);
    return;
  }
  const fd = kind === 'room' ? floorDataOf(data, floor) : data;
  // アップロード結果を保持する作業コピー
  const draft = JSON.parse(JSON.stringify(data));
  draft.building = normalizeBuilding(draft.building);
  // 編集対象の階データ (1階は本体、2階以上は upper。減築しても保持される)
  if (floor > 1 && !draft.building.upper[String(floor)]) {
    draft.building.upper[String(floor)] = emptyFloorData();
  }
  const target = floor > 1 ? draft.building.upper[String(floor)] : draft;
  const isRoom = kind === 'room';
  const shownUrl = (u) => (/^\/api\//.test(u || '') ? '' : (u || ''));
  const urlPlaceholder = (u) => (/^\/api\//.test(u || '') ? '設定済み（変更する場合のみ入力）' : 'https://...');
  let html = '<form class="edit" id="editForm">' +
     '<p class="free-note">素材・部品は選んで使えます。家具は部屋の中の「家具」ボタンから置き直します。</p>' +
    '<div class="grid2">' +
    '<label>' + (kind === 'room' ? '家の名前' : '屋台名') +
    '<input type="text" name="name" value="' +
    escapeHtml(kind === 'room' ? houseNameOf(data, id) : data.name) + '"></label>' +
    '<label>オーナー名<input type="text" name="owner" value="' + escapeHtml(data.owner) + '"' +
    (authUser && authUser.superuser ? '' : ' disabled') + '></label>' +
    '</div>' +
    '<label style="display:flex;gap:8px;align-items:center;font-weight:700">' +
    '<input type="checkbox" name="occupied"' + (data.occupied ? ' checked' : '') +
    (authUser && authUser.superuser ? '' : ' disabled') + '> 入居中にする' +
    '<span class="muted">(看板表示・直リンク発行の対象になります)</span></label>' +
    '<div class="grid2">' +
    '<label>看板テキスト<input type="text" name="sign" value="' +
    escapeHtml(kind === 'room' && data.sign ? houseDisplayName(data.sign, id) : data.sign) +
    '" placeholder="空なら名前を表示"></label>' +
    '<label>壁紙色（室内' + (floor > 1 ? '・' + floor + 'F' : '') +
    '）<input type="color" name="wallColor" value="' + escapeHtml(fd.wallColor || '#efe6d8') + '"></label>' +
    '</div>' +
    (() => {
      const interior = normalizeInterior(fd.interior, isRoom ? Number(id) : 1);
      const sel = (name, label, ids, current, labels) =>
        '<label>' + label + '<select name="' + name + '">' +
        ids.map((v) => '<option value="' + v + '"' +
          (current === v ? ' selected' : '') + '>' +
          (labels && labels[v] ? labels[v] : MATERIAL_LABELS[v]) +
          '</option>').join('') + '</select></label>';
      let out = '<div class="grid2">' +
        sel('floorMaterial', '床材' + (isRoom && floor > 1 ? '（' + floor + 'F）' : ''),
          FLOOR_MATERIALS, interior.floorMaterial) +
        sel('interiorWallMaterial',
          '壁材' + (isRoom && floor > 1 ? '（' + floor + 'F）' : ''),
          INTERIOR_WALL_MATERIALS, interior.wallMaterial, {
            plaster: '漆喰', cloth: 'クロス',
            brick: 'レンガ（アクセント壁）', wood: '木板（アクセント壁）',
          }) +
        '</div>';
      return out;
    })() +
    (isRoom
      ? '<fieldset class="ex"><legend>家の外観（街モード）</legend><div class="grid2">' +
        '<label>外壁色<input type="color" name="extWallColor" value="' +
          escapeHtml(normalizeExterior(data.exterior, Number(id)).wallColor) + '"></label>' +
        '<label>屋根色<input type="color" name="extRoofColor" value="' +
          escapeHtml(normalizeExterior(data.exterior, Number(id)).roofColor) + '"></label>' +
        '</div><label>屋根の形<select name="extRoofStyle">' +
        [['gable', '切妻（三角屋根）'], ['hip', '寄棟（四角い屋根）'], ['flat', '平面型（陸屋根・屋上テラス可）']]
          .map(([v, t]) => '<option value="' + v + '"' +
            (normalizeExterior(data.exterior, Number(id)).roofStyle === v ? ' selected' : '') +
            '>' + t + '</option>').join('') +
        '</select></label>' +
        (() => {
          const ext = normalizeExterior(data.exterior, Number(id));
          const ui = exteriorUiOptions(ext);
          const sel = (name, label, options, current) =>
            '<label>' + label + '<select name="' + name + '">' +
            options.map(([v, t]) => '<option value="' + v + '"' +
              (current === v ? ' selected' : '') + '>' + t + '</option>').join('') +
            '</select></label>';
          return '<div class="grid2">' +
            sel('extWallMaterial', '外壁材',
              WALL_MATERIALS.map((v) => [v, MATERIAL_LABELS[v]]), ext.wallMaterial) +
            sel('extRoofMaterial', '屋根材',
              ROOF_MATERIALS.map((v) => [v, MATERIAL_LABELS[v]]), ext.roofMaterial) +
            sel('extPreset', '家のタイプ', [['gallery', 'ギャラリー'],
              ['cafe', 'カフェ'], ['house', '家'], ['shop', '店']], ui.preset) +
            sel('extAwning', 'ひさし', [['standard', '標準'], ['wide', 'ワイド'],
              ['striped', 'ストライプ'], ['none', 'なし']], ui.awning) +
            sel('extWindow', '窓', [['standard', '標準'], ['large', '大きい'],
              ['round', '丸窓'], ['small', '小窓']], ui.window) +
            sel('extDoor', 'ドア', [['double', '両開き'], ['single', '片開き']],
              ui.door) +
            sel('extFence', '柵', [['none', 'なし'], ['wood', '木の柵'],
              ['hedge', '生垣']], ui.fence) +
            sel('extChimney', '煙突', [['none', 'なし'],
              ['standard', 'あり']], ui.chimney) +
            sel('extLamp', '玄関ガス灯', [['none', 'なし'],
              ['gas', 'あり']], ui.lamp) +
            sel('extPlanter', 'プランター', [['none', 'なし'],
              ['standard', 'あり']], ui.planter) +
            sel('extRoofTerrace', '屋上テラス（平面型屋根のみ）',
              [['standard', 'あり（デッキ・ベンチ・プランター）'],
                ['none', 'なし']], ui.roofTerrace) +
            '</div>' +
            '<p class="muted" id="roofTerraceNote"></p>' +
            '<fieldset class="ex" id="balconyFieldset">' +
            '<legend>バルコニー（2階以上の家）</legend>' +
            '<div id="balconyControls"><div class="grid2">' +
            sel('extBalcony', '手すり', [['none', 'なし'],
              ['wood', '木の手すり'], ['iron', '鉄の手すり'],
              ['glass', 'ガラスの手すり']], ui.balcony) +
            sel('extBalconyPosition', '付ける位置', [['front', '正面'],
              ['side', '側面'], ['back', '背面']], ui.balconyPosition) +
            sel('extBalconySize', '大きさ', [['small', '小さめ'],
              ['standard', '標準'], ['wide', 'ワイド']], ui.balconySize) +
            sel('extBalconyPlanter', 'バルコニーのプランター',
              [['none', 'なし'], ['standard', 'あり']], ui.balconyPlanter) +
            '</div></div>' +
            '<p class="muted" id="balconyNote"></p></fieldset>' +
            (() => {
              const shape = ext.shape;
              const range = (name, label, min, max, step, value, unit) =>
                '<label>' + label + ' <output data-range-out="' + name + '">' +
                Number(value).toFixed(1) + unit + '</output>' +
                '<input type="range" name="' + name + '" min="' + min +
                '" max="' + max + '" step="' + step + '" value="' + value +
                '"></label>';
              return '<fieldset class="ex"><legend>家の形</legend>' +
                '<div class="grid2">' +
                range('shapeWidth', '間口の幅', 12.8, 18, 0.2, shape.width, 'm') +
                range('shapeDepth', '奥行き', 12.8, 16.8, 0.2, shape.depth, 'm') +
                range('shapeHeight1', '1Fの高さ', 2.8, 4.2, 0.1,
                  shape.floorHeights[0], 'm') +
                range('shapeHeight2', '2Fの高さ', 2.8, 4.2, 0.1,
                  shape.floorHeights[1], 'm') +
                range('shapeHeight3', '3Fの高さ', 2.8, 4.2, 0.1,
                  shape.floorHeights[2], 'm') +
                range('shapeRoofHeight', '屋根の高さ・傾斜', 0.7, 3.4, 0.1,
                  shape.roofHeight, 'm') +
                sel('shapePorch', '玄関ポーチ', [['none', 'なし'],
                  ['standard', '標準'], ['wide', 'ワイド']], shape.porch) +
                sel('shapeBayWindow', '出窓', [['none', 'なし'],
                  ['square', '四角い出窓'], ['round', '丸い出窓']],
                  shape.bayWindow) +
                sel('shapeTower', '塔のような張り出し', [['none', 'なし'],
                  ['left', '左側'], ['right', '右側']], shape.tower) +
                '</div>' +
                '<p class="muted">区画の範囲内だけ変わります。入口・看板・' +
                'ウィンドウ展示の位置は固定で、内装の広さも外形に合わせて変わります。</p>' +
                '</fieldset>';
            })() +
            sel('buildingFloors', '階数（増築）', [['1', '1階建て'],
              ['2', '2階建て'], ['3', '3階建て']],
              String(buildingFloors(data))) +
            '<p class="muted">タイプと部品の組み合わせで外観が決まります。' +
            '外壁色・屋根色はレンガや瓦などの質感の上にかかります。' +
            '入口とウィンドウ展示の位置は変わりません。' +
            '平面型（陸屋根）では屋上テラスを置けます（1階建てでも可）。' +
            'バルコニーは2階以上の家に付けられ、1階建てに戻しても' +
            '選択は消えず、再び増築すると戻ります。' +
            '階数を減らしても上の階の展示は消えず、再び増やすと戻ります。' +
            'この画面の展示・BGM・壁紙は' + floor + 'Fの分です' +
            '（上の階は家の中のその階で編集画面を開いてください）。</p>';
        })() +
        '</fieldset>'
      : '') +
    // 屋外再生が隠れている間、屋台の曲設定は出さない
    // (設定済みの曲は保存時に消さず、開放したときに戻る)。
    ((isRoom || OUTDOOR_BGM_ENABLED)
      ? '<fieldset class="ex"><legend>BGM (部屋の中で再生・出たら停止)</legend>' +
    '<label>曲名<input type="text" name="bgmTitle" value="' + escapeHtml(fd.bgm.title) + '"></label>' +
    '<label>BGM URL<input type="url" name="bgmUrl" value="' + escapeHtml(shownUrl(fd.bgm.url)) + '" placeholder="' + urlPlaceholder(fd.bgm.url) + '"></label>' +
    '<label>または音声ファイル (6MBまで)<input type="file" id="bgmFile" accept="audio/*"></label>' +
    (fd.bgm.dataUrl ? '<p class="muted">アップロード済み音声あり <button type="button" class="btn danger" id="bgmClear">削除</button></p>' : '') +
    '</fieldset>' : '');
  fd.exhibits.forEach((ex, i) => {
    html += '<fieldset class="ex"><legend>展示 ' + (i + 1) + ' / 8</legend>' +
      '<label>タイトル<input type="text" name="exTitle' + i + '" value="' + escapeHtml(ex.title) + '"></label>' +
      '<label>リンクURL<input type="url" name="exUrl' + i + '" value="' + escapeHtml(ex.url) + '"></label>' +
      '<div class="grid2">' +
      '<label>画像URL<input type="url" name="exImage' + i + '" value="' + escapeHtml(shownUrl(ex.imageUrl)) + '" placeholder="' + urlPlaceholder(ex.imageUrl) + '"></label>' +
      '<label>背景色<input type="color" name="exColor' + i + '" value="' + escapeHtml(ex.color || '#c9d6e8') + '"></label>' +
      '</div>' +
      '<label>または画像アップロード (2MBまで)<input type="file" data-ex-file="' + i + '" accept="image/*"></label>' +
      '<div class="btn-row">' +
      (ex.dataUrl ? '<span class="muted">アップロード済み画像あり</span>' : '') +
      '<button type="button" class="btn danger" data-ex-delete="' + i + '">この展示を削除</button></div>' +
      '</fieldset>';
  });
  html += '<div class="btn-row"><button type="submit" class="btn primary">保存する</button>' +
    (isRoom && data.occupied ? '<button type="button" class="btn" id="editCopyLink">家直リンクをコピー</button>' : '') +
    '</div></form>';
  openModal(editTitle, html);

  const form = $('editForm');
  // バルコニーは2階以上、屋上テラスは平面型屋根のときだけ選べる。
  // 選べない間も値は保持し、条件を満たすとそのまま戻る。
  const syncExteriorControls = () => {
    const floorsSel = form.elements.buildingFloors;
    const roofSel = form.elements.extRoofStyle;
    if (!floorsSel || !roofSel) return;
    const floorsNow = Number(floorsSel.value) || 1;
    const balconyBox = $('balconyControls');
    const balconyNote = $('balconyNote');
    if (balconyBox) balconyBox.style.display = floorsNow >= 2 ? '' : 'none';
    if (balconyNote) {
      balconyNote.textContent = floorsNow >= 2
        ? '2階以上の窓に合わせて付きます。正面・側面・背面から選べます。'
        : 'バルコニーは2階以上の家に付けられます。下の「階数（増築）」で2階建て以上にすると選べます（今の選択は保持されます）。';
    }
    const terraceSel = form.elements.extRoofTerrace;
    const terraceNote = $('roofTerraceNote');
    const flatNow = roofSel.value === 'flat';
    if (terraceSel) terraceSel.disabled = !flatNow;
    if (terraceNote) {
      terraceNote.textContent = flatNow
        ? '平面型（陸屋根）なので、屋上テラスを置けます。'
        : '屋上テラスは「屋根の形」で平面型（陸屋根）を選ぶと置けます。';
    }
  };
  if (form.elements.buildingFloors) {
    form.elements.buildingFloors.addEventListener('change', syncExteriorControls);
  }
  if (form.elements.extRoofStyle) {
    form.elements.extRoofStyle.addEventListener('change', syncExteriorControls);
  }
  if (form.elements.extPreset) {
    form.elements.extPreset.addEventListener('change', () => {
      // タイプ変更は外観部品だけを切り替える。展示・BGM・家具は
      // そのまま残し、タイプらしいひさし・窓・柵などを合わせる。
      const preset = form.elements.extPreset.value;
      const defaults = {
        gallery: { extAwning: 'standard', extWindow: 'standard',
          extDoor: 'double', extFence: 'none', extChimney: 'none',
          extLamp: 'gas' },
        cafe: { extAwning: 'striped', extWindow: 'standard',
          extDoor: 'double', extFence: 'wood', extChimney: 'standard',
          extLamp: 'gas' },
        house: { extAwning: 'standard', extWindow: 'standard',
          extDoor: 'single', extFence: 'wood', extChimney: 'standard',
          extLamp: 'none' },
        shop: { extAwning: 'wide', extWindow: 'large',
          extDoor: 'double', extFence: 'none', extChimney: 'none',
          extLamp: 'gas' },
      }[preset] || {};
      for (const [name, value] of Object.entries(defaults)) {
        if (form.elements[name]) form.elements[name].value = value;
      }
      toast('家のタイプを変えます。展示・BGM・家具はそのまま残ります');
    });
  }
  syncExteriorControls();
  form.querySelectorAll('input[type=range]').forEach((input) => {
    input.addEventListener('input', () => {
      const out = form.querySelector('[data-range-out="' + input.name + '"]');
      if (out) out.textContent = Number(input.value).toFixed(1) + 'm';
    });
  });
  const bgmFileEl = $('bgmFile');
  if (bgmFileEl) bgmFileEl.addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { target.bgm.dataUrl = await readFileAsDataUrl(f, BGM_MAX_BYTES, 'BGM'); toast('BGMを取り込みました。保存で確定します'); }
    catch (err) { toast(err.message); e.target.value = ''; }
  });
  const bc = $('bgmClear');
  if (bc) bc.addEventListener('click', () => { target.bgm.dataUrl = ''; target.bgm.hasDataUrl = false; toast('アップロードBGMを削除します (保存で確定)'); });
  form.querySelectorAll('[data-ex-file]').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      try {
        target.exhibits[Number(input.dataset.exFile)].dataUrl =
          await readFileAsDataUrl(f, IMAGE_MAX_BYTES, '画像');
        toast('画像を取り込みました。保存で確定します');
      } catch (err) { toast(err.message); e.target.value = ''; }
    });
  });
  form.querySelectorAll('[data-ex-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const i = Number(btn.dataset.exDelete);
      target.exhibits[i] = emptyExhibit(target.exhibits[i].color);
      form.elements['exTitle' + i].value = '';
      form.elements['exUrl' + i].value = '';
      form.elements['exImage' + i].value = '';
      toast('展示' + (i + 1) + 'を削除します (保存で確定)');
    });
  });
  const cl = $('editCopyLink');
  if (cl) cl.addEventListener('click', () => copyText(buildingDirectLink(id), '家直リンクをコピーしました'));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(form);
    draft.name = String(formData.get('name') || '').trim() || data.name;
    // オーナー名・入居中は一般入居者では無効欄。無効欄は送信されず
    // 空になるため、保存で家が空き家になったり展示が消えたりしない
    // よう、スーパーユーザー以外は元の値をそのまま残す。
    if (authUser && authUser.superuser) {
      draft.owner = String(formData.get('owner') || '').trim();
      draft.occupied = formData.get('occupied') === 'on';
    } else {
      draft.owner = data.owner;
      draft.occupied = data.occupied;
    }
    draft.sign = String(formData.get('sign') || '').trim();
    target.wallColor = String(formData.get('wallColor') || '#efe6d8');
    target.interior = normalizeInterior({
      floorMaterial: String(formData.get('floorMaterial') || ''),
      wallMaterial: String(formData.get('interiorWallMaterial') || ''),
      // 家具は部屋の中で直接置き直す。設定保存では今の配置を保持する。
      furniture: fd.interior ? fd.interior.furniture : null,
    }, isRoom ? Number(id) : 1);
    if (isRoom) {
      const preset = String(formData.get('extPreset') || 'gallery');
      const roofStyle = String(formData.get('extRoofStyle') || 'gable');
      const floors = clamp(Math.trunc(Number(formData.get('buildingFloors'))) || 1,
        1, MAX_BUILDING_FLOORS);
      draft.building.floors = floors;
      const options = {
        awning: String(formData.get('extAwning') || 'standard'),
        window: String(formData.get('extWindow') || 'standard'),
        fence: String(formData.get('extFence') || 'none'),
        door: String(formData.get('extDoor') || 'double'),
        balcony: String(formData.get('extBalcony') || 'none'),
        balconyPosition: String(formData.get('extBalconyPosition') || 'front'),
        balconySize: String(formData.get('extBalconySize') || 'standard'),
        balconyPlanter: String(formData.get('extBalconyPlanter') || 'none'),
        roofTerrace: String(formData.get('extRoofTerrace') || 'standard'),
        chimney: String(formData.get('extChimney') || 'none'),
        lamp: String(formData.get('extLamp') || 'none'),
        planter: String(formData.get('extPlanter') || 'none'),
      };
      const shape = normalizeHouseShape({
        v: 2,
        width: Number(formData.get('shapeWidth')),
        depth: Number(formData.get('shapeDepth')),
        floorHeights: [Number(formData.get('shapeHeight1')),
          Number(formData.get('shapeHeight2')),
          Number(formData.get('shapeHeight3'))],
        roofHeight: Number(formData.get('shapeRoofHeight')),
        porch: String(formData.get('shapePorch') || 'none'),
        bayWindow: String(formData.get('shapeBayWindow') || 'none'),
        tower: String(formData.get('shapeTower') || 'none'),
        tier: 'free',
      });
      // 家の形やタイプが変わっても家具を消さない。置けなくなった
      // 家具だけ、展示・階段・入口を塞がない空き場所へ移す。
      if (target.interior && Array.isArray(target.interior.furniture)) {
        const kept = [];
        for (const it of furnitureOf(
            { interior: target.interior }, data, shape)) {
          if (furniturePlacementOk(it, kept, shape, floor)) {
            kept.push(it);
          } else {
            const spot = findFurnitureSpot(it.id, kept, shape, floor);
            kept.push(spot ? { ...it, x: spot.x, z: spot.z, ry: spot.ry } : it);
          }
        }
        target.interior.furniture = kept;
      }
      draft.exterior = normalizeExterior({
        v: 3,
        preset,
        wallMaterial: String(formData.get('extWallMaterial') || ''),
        roofMaterial: String(formData.get('extRoofMaterial') || ''),
        wallColor: String(formData.get('extWallColor') || ''),
        roofColor: String(formData.get('extRoofColor') || ''),
        roofStyle,
        options,
        shape,
        // 部品選択と形を部品列として保存する (階数分を積み重ねる)
        parts: buildPresetParts(preset, roofStyle, options, floors, shape,
          townPlotById(id)),
      }, Number(id));
    }
    // 曲設定欄が出ていないとき (屋台) は設定済みの曲を消さない
    if (formData.get('bgmTitle') !== null) {
      target.bgm.title = String(formData.get('bgmTitle') || '').trim();
      target.bgm.url = String(formData.get('bgmUrl') || '').trim() ||
        (/^\/api\//.test(fd.bgm.url || '') && target.bgm.title ? fd.bgm.url : '');
    }
    target.exhibits.forEach((ex, i) => {
      ex.title = String(formData.get('exTitle' + i) || '').trim();
      ex.url = String(formData.get('exUrl' + i) || '').trim();
      ex.imageUrl = String(formData.get('exImage' + i) || '').trim() ||
        (/^\/api\//.test(fd.exhibits[i].imageUrl || '') && ex.title ? fd.exhibits[i].imageUrl : '');
      ex.color = String(formData.get('exColor' + i) || '#c9d6e8');
    });
    const saved = await saveSharedSpace(kind, id, draft);
    if (!saved) return;
    refreshScene();
    locationInfo = detectLocation();
    renderRoomPanel();
    bgmMode = 'none'; bgmKey = '';
    updateBgmForLocation();
    closeModal();
    toast('保存しました');
  });
}

/* ---------------- アバター設定 + プレビュー ---------------- */
let preview = null; // {renderer, scene, camera, avatar, raf}
function stopAvatarPreview() {
  if (!preview) return;
  cancelAnimationFrame(preview.raf);
  if (preview.avatar && preview.avatar.traverse) disposeGroup(preview.avatar);
  if (preview.renderer) preview.renderer.dispose();
  preview = null;
}
// プレビューをその場で1枚描く。次のフレーム待ちにすると、裏側の
// 読み込みや描画に押されて枠だけ・空白のまま見えることがある。
function renderPreviewNow() {
  if (!preview || !preview.avatar) return;
  if (preview.fallback) { drawPreviewFallback(preview.cfg); return; }
  preview.avatar.rotation.y = preview.yaw || 0;
  preview.camera.position.set(0, 1.25, preview.dist || 4.4);
  preview.camera.lookAt(0, 0.95, 0);
  preview.renderer.render(preview.scene, preview.camera);
}
// WebGL が使えない・コンテキストを失った場合でも、サンプル画像で
// キャラを見せる (空白にしない)。
function drawPreviewFallback(cfg) {
  if (!preview || !preview.canvas) return;
  const url = avatarThumb(Object.assign({}, cfg || {}, { name: '' }), 'full');
  const ctx = preview.canvas.getContext('2d');
  if (!ctx) return;
  const grad = ctx.createLinearGradient(0, 0, 0, preview.canvas.height);
  grad.addColorStop(0, '#cfe4f5'); grad.addColorStop(1, '#f7ead2');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, preview.canvas.width, preview.canvas.height);
  if (!url) return;
  const img = new Image();
  img.onload = () => {
    if (!preview || !preview.fallback) return;
    ctx.drawImage(img, 25, 30, 170, 198);
  };
  img.src = url;
}
function startAvatarPreview(canvas, cfg) {
  stopAvatarPreview();
  let r;
  try {
    r = new THREE.WebGLRenderer({ canvas, antialias: !IS_MOBILE, alpha: true });
  } catch (e) {
    preview = { fallback: true, canvas, cfg, avatar: {}, raf: 0, yaw: 0 };
    drawPreviewFallback(cfg);
    return;
  }
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (!preview) return;
    preview.fallback = true;
    preview.canvas = canvas;
    drawPreviewFallback(preview.cfg || cfg);
  }, { once: true });
  r.setPixelRatio(Math.min(devicePixelRatio, IS_MOBILE ? 1 : 2));
  r.setSize(220, 260, false);
  const s = new THREE.Scene();
  s.add(new THREE.HemisphereLight(0xffffff, 0x8a7a9e, 1.3));
  const d = new THREE.DirectionalLight(0xffffff, 1.8); d.position.set(2, 4, 3); s.add(d);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(0.85, 28), mat('#e8d5b5'));
  ground.rotation.x = -Math.PI / 2; s.add(ground);
  const cam = new THREE.PerspectiveCamera(38, 220 / 260, 0.1, 50);
  cam.position.set(0, 1.25, 4.4); cam.lookAt(0, 0.95, 0);
  preview = { renderer: r, scene: s, camera: cam, avatar: null, raf: 0,
    yaw: 0, dist: 4.4, lastDrag: 0, cfg, canvas };
  setPreviewAvatar(cfg);
  renderPreviewNow(); // 開いた直後にキャラを出す
  // ドラッグで回転、ホイール/ピンチで拡大。操作中は自動回転を止める。
  let dragging = null;
  const pointers = new Map();
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointerdown', (e) => {
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    dragging = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !preview) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    preview.lastDrag = performance.now();
    if (pointers.size === 2) {
      const pts = [...pointers.values()];
      const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
      if (preview.pinchD) {
        preview.dist = clamp(preview.dist * preview.pinchD / Math.max(d, 1), 2.4, 5.6);
      }
      preview.pinchD = d;
    } else if (dragging) {
      preview.yaw += (e.clientX - prev[0]) * 0.012;
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) { dragging = null; preview.pinchD = 0; }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (preview) {
      preview.dist = clamp(preview.dist + e.deltaY * 0.004, 2.4, 5.6);
      preview.lastDrag = performance.now();
    }
  }, { passive: false });
  const tick = (t) => {
    if (!preview) return;
    const sway = performance.now() - preview.lastDrag > 2500
      ? Math.sin(t / 1600) * 0.35 : 0;
    preview.avatar.rotation.y = preview.yaw + sway;
    preview.camera.position.set(0, 1.25, preview.dist);
    preview.camera.lookAt(0, 0.95, 0);
    // プレビューはその場で静かに立つ (歩行の上下動で位置をずらさない)
    preview.avatar.position.set(0, 0, 0);
    animateAvatar(preview.avatar, 0, false, 0.016, t / 1000);
    preview.renderer.render(preview.scene, preview.camera);
    preview.raf = requestAnimationFrame(tick);
  };
  preview.raf = requestAnimationFrame(tick);
}
function setPreviewAvatar(cfg) {
  if (!preview) return;
  preview.cfg = cfg;
  if (preview.fallback) { preview.avatar = {}; drawPreviewFallback(cfg); return; }
  if (preview.avatar) { preview.scene.remove(preview.avatar); disposeGroup(preview.avatar); }
  preview.avatar = buildSelfAvatar(Object.assign({}, cfg, { name: '' }));
  preview.scene.add(preview.avatar);
  renderPreviewNow(); // 選んだ髪・服などをすぐ反映する
}

const AVATAR_OPTIONS = AVATAR_CATALOG;
// サンプル画像ボタン: 実際のモデルを小さく描画したサムネイルで選ぶ。
// カテゴリごとに寄る場所 (顔/全身/足元) を変える。結果はキャッシュ。
const thumbCache = new Map();
let thumbRenderer = null;
function avatarThumb(cfg, focus) {
  const key = focus + '|' + JSON.stringify(cfg);
  if (thumbCache.has(key)) return thumbCache.get(key);
  try {
    if (!thumbRenderer) {
      const canvas = document.createElement('canvas');
      canvas.width = 120; canvas.height = 140;
      thumbRenderer = {
        canvas,
        renderer: new THREE.WebGLRenderer({ canvas, antialias: !IS_MOBILE, alpha: true, preserveDrawingBuffer: true }),
        scene: new THREE.Scene(),
        camera: new THREE.PerspectiveCamera(36, 120 / 140, 0.1, 50),
      };
      thumbRenderer.renderer.setSize(120, 140, false);
      thumbRenderer.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a9e, 1.35));
      const d = new THREE.DirectionalLight(0xffffff, 1.7);
      d.position.set(2, 4, 3);
      thumbRenderer.scene.add(d);
      const ground = new THREE.Mesh(new THREE.CircleGeometry(0.9, 24), mat('#e8d5b5'));
      ground.rotation.x = -Math.PI / 2;
      thumbRenderer.scene.add(ground);
    }
    const avatar = buildAvatar(Object.assign({}, cfg, { name: '' }));
    avatar.rotation.y = 0.35;
    thumbRenderer.scene.add(avatar);
    const cam = thumbRenderer.camera;
    if (focus === 'face') { cam.position.set(0, 1.5, 1.85); cam.lookAt(0, 1.42, 0); }
    else if (focus === 'feet') { cam.position.set(0.4, 0.55, 1.9); cam.lookAt(0, 0.28, 0); }
    else if (focus === 'torso') { cam.position.set(0, 1.05, 2.6); cam.lookAt(0, 0.85, 0); }
    else { cam.position.set(0, 1.15, 4.1); cam.lookAt(0, 0.92, 0); }
    thumbRenderer.renderer.render(thumbRenderer.scene, cam);
    const url = thumbRenderer.canvas.toDataURL('image/png');
    thumbRenderer.scene.remove(avatar);
    disposeGroup(avatar);
    thumbCache.set(key, url);
    while (thumbCache.size > (IS_MOBILE ? 90 : 160)) {
      thumbCache.delete(thumbCache.keys().next().value);
    }
    return url;
  } catch (e) {
    return '';
  }
}
// 部位ごとの専用ボタン。ボタン自体に現在のアイテム (サンプル画像+名前、
// 未装備は「なし」) を出し、押すとその部位の一覧画面に切り替わる。
const PICKER_CATEGORIES = [
  ['gender', '性別', 'full'], ['facePattern', '顔', 'face'],
  ['hairStyle', '髪', 'face'], ['headAccessory', '頭', 'face'],
  ['eyewear', '眼鏡', 'face'], ['earAccessory', '耳', 'face'],
  ['neckAccessory', '首', 'torso'], ['topStyle', '上衣', 'torso'],
  ['bottomType', '下衣', 'full'], ['shoeType', '靴', 'feet'],
  ['carryAccessory', '持ち物', 'full'], ['bodyType', '体型', 'full'],
  ['colors', '色', 'full'],
];
function openAvatarSettings() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  // 裏側の読み込みを止めてから開く。表示すべきものを先に出す。
  setAvatarSettingsFocus(true);
  const cfg = Object.assign({}, state.avatar, normalizeAvatarCatalog(state.avatar));
  let activePart = null; // null=部位ボタン一覧
  openModal('アバター設定',
    '<div class="avatar-layout"><div class="avatar-preview-wrap">' +
    '<canvas id="avatarPreview" width="220" height="260"></canvas>' +
    '<p class="muted">ドラッグで回転・ホイール/ピンチで拡大</p></div>' +
    '<form class="avatar-controls" id="avatarForm">' +
    '<label>プレイヤー名 (頭上に表示・空欄でゲスト名)<input type="text" name="name" maxlength="16" placeholder="' +
    escapeHtml(guestName()) + '" value="' + escapeHtml(cfg.name || '') + '"></label>' +
    '<div class="model-select-row">' +
    '<label>モデル<select id="avatarModelSelect">' +
    '<option value="round"' + (cfg.model !== 'chara' ? ' selected' : '') + '>まん丸モデル</option>' +
    '<option value="chara"' + (cfg.model === 'chara' ? ' selected' : '') + '>新しいモデル (テスト)</option>' +
    '</select></label>' +
    '<label id="charaPresetWrap"' + (cfg.model === 'chara' ? '' : ' class="hidden"') + '>キャラ<select id="charaPresetSelect">' +
    CHARA_PRESETS.map((p) => '<option value="' + p.id + '"' +
      (cfg.charaPreset === p.id ? ' selected' : '') + '>' + escapeHtml(p.name) + '</option>').join('') +
    '</select></label>' +
    '</div>' +
    '<div id="pickerArea"></div>' +
    '<div class="btn-row"><button type="submit" class="btn primary">保存する</button></div>' +
    '</form></div>');
  const form = $('avatarForm');
  const area = $('pickerArea');
  let pickerGeneration = 0;
  const optionsOf = (field) => field === 'facePattern'
    ? FACE_PATTERNS[cfg.gender === 'male' ? 'male' : 'female']
        .map((f, i) => [String(i + 1), f.label])
    : AVATAR_OPTIONS[field];
  const labelOf = (field) => {
    if (field === 'colors') return '髪・目・服・靴・肌';
    const found = optionsOf(field).find(([v]) => v === String(cfg[field]));
    return found ? found[1] : 'なし';
  };
  const queueThumb = (btn, sample, focus, generation) => {
    const key = focus + '|' + JSON.stringify(sample);
    const applyThumb = (url) => {
      if (!url || generation !== pickerGeneration || !btn.isConnected) return;
      const img = btn.querySelector('img');
      const placeholder = btn.querySelector('.picker-thumb');
      if (img) { img.src = url; img.classList.remove('hidden'); }
      if (placeholder) placeholder.remove();
    };
    if (thumbCache.has(key)) applyThumb(thumbCache.get(key));
    else {
      queueAsset({
        id: 'avatar-thumb:' + key, manifestId: 'avatar:thumbnail',
        priority: PRIORITY.bootstrap, label: 'アバターのサンプル', cache: false,
        meta: { kind: 'avatar-thumb' },
        load: () => avatarThumb(sample, focus),
      }).promise.then(applyThumb);
    }
  };
  const applyCfg = () => {
    // 下書きはプレビューだけに出す。保存するまで本人の自キャラ
    // (state.avatar)・頭上表示・在室情報へ適用しない。
    Object.assign(cfg, normalizeAvatarCatalog(cfg));
    setPreviewAvatar(cfg);
  };
  const renderPickers = () => {
    const generation = ++pickerGeneration;
    assetQueue.cancelWhere((task) => task.id.startsWith('avatar-thumb:'));
    if (!activePart) {
      // 部位ボタン一覧: 現在のアイテムを表示
      area.innerHTML = '<div class="part-grid">' + PICKER_CATEGORIES.map(
        ([field, label, focus]) =>
          '<button type="button" class="part-btn" data-part="' + field + '">' +
          '<span class="part-name">' + label + '</span>' +
          '<span class="picker-thumb" aria-hidden="true">' +
          escapeHtml(labelOf(field).slice(0, 1)) + '</span>' +
          '<img alt="" class="hidden">' +
          '<span class="part-current">' + escapeHtml(labelOf(field)) + '</span>' +
          '</button>').join('') + '</div>';
      area.querySelectorAll('.part-btn').forEach((btn) => {
        const [field, , focus] = PICKER_CATEGORIES.find(([f]) => f === btn.dataset.part);
        if (field !== 'colors') queueThumb(btn, Object.assign({}, cfg), focus, generation);
        btn.addEventListener('click', () => { activePart = field; renderPickers(); });
      });
      return;
    }
    const [field, label, focus] = PICKER_CATEGORIES.find(([f]) => f === activePart);
    let body = '';
    if (field === 'colors') {
      const col = (name, text) =>
        '<label class="color-field">' + text +
        '<input type="color" name="' + name + '" value="' +
        escapeHtml(cfg[name] || '#888888') + '"></label>';
      const skinSwatches = ['#fff1e0', '#ffe0bd', '#f2c9a0', '#e0ac82', '#c98a5e', '#a86a42']
        .map((c) => '<button type="button" class="swatch" data-skin="' + c +
          '" style="background:' + c + '" aria-label="肌色 ' + c + '"></button>').join('');
      body = '<div class="grid2">' + col('hairColor', '髪色') + col('eyeColor', '目の色') +
        col('topColor', '上衣の色') + col('bottomColor', '下衣の色') +
        col('shoeColor', '靴の色') + col('skin', '肌色') + '</div>' +
        '<div class="swatch-row">' + skinSwatches + '</div>';
    } else {
      const current = String(cfg[field]);
      body = '<div class="picker-grid">' + optionsOf(field).map(([v, t]) =>
        '<button type="button" class="picker-btn' + (current === v ? ' selected' : '') +
        '" data-value="' + v + '" aria-pressed="' + (current === v) + '">' +
        '<span class="picker-thumb" aria-hidden="true">' + escapeHtml(t.slice(0, 1)) +
        '</span><img alt="" class="hidden"><span>' + t + '</span></button>').join('') +
        '</div>';
      if (field === 'bodyType') {
        body += '<label>身長<input type="range" name="heightScale" min="0.92" max="1.08" step="0.01" value="' +
          (cfg.heightScale || 1) + '"></label>';
      }
    }
    area.innerHTML = '<div class="picker-cat"><div class="part-head">' +
      '<button type="button" class="btn" id="partBack">← 部位一覧</button>' +
      '<h4>' + label + '</h4></div>' + body + '</div>';
    $('partBack').addEventListener('click', () => { activePart = null; renderPickers(); });
    area.querySelectorAll('.picker-btn').forEach((btn) => {
      const sample = Object.assign({}, cfg);
      sample[field] = field === 'facePattern' ? Number(btn.dataset.value) : btn.dataset.value;
      queueThumb(btn, sample, focus, generation);
      btn.addEventListener('click', () => {
        cfg[field] = field === 'facePattern' ? Number(btn.dataset.value) : btn.dataset.value;
        if (field === 'gender') cfg.facePattern = 1;
        applyCfg();
        renderPickers();
      });
    });
    area.querySelectorAll('.swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        cfg.skin = btn.dataset.skin;
        const input = area.querySelector('input[name="skin"]');
        if (input) input.value = cfg.skin;
        applyCfg();
      });
    });
  };
  // モデル種別の切替 (Phase 1: プリセットから選ぶ形)
  const modelSelect = $('avatarModelSelect');
  const presetWrap = $('charaPresetWrap');
  const presetSelect = $('charaPresetSelect');
  modelSelect.addEventListener('change', () => {
    cfg.model = modelSelect.value === 'chara' ? 'chara' : 'round';
    presetWrap.classList.toggle('hidden', cfg.model !== 'chara');
    if (cfg.model === 'chara') {
      if (!cfg.charaPreset) {
        cfg.charaPreset = presetSelect.value || CHARA_PRESETS[0].id;
        presetSelect.value = cfg.charaPreset;
      }
      if (!cfg.chara) cfg.chara = charaPresetParams(cfg.charaPreset);
    }
    applyCfg();
  });
  presetSelect.addEventListener('change', () => {
    cfg.charaPreset = presetSelect.value;
    cfg.chara = charaPresetParams(cfg.charaPreset);
    if (cfg.model === 'chara') applyCfg();
  });
  // まず設定画面自体を描画させる。プレビュー生成とサンプル画像で
  // 画面が開く前に止めない。開いた後は裏側を止め、プレビューと
  // サンプルだけを優先する。
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!avatarSettingsOpen) return;
    const canvas = $('avatarPreview');
    if (!canvas || !canvas.isConnected) return;
    startAvatarPreview(canvas, cfg);
    renderPickers();
    renderPreviewNow();
  }));
  form.addEventListener('input', (e) => {
    if (e.target && e.target.name === 'name') cfg.nameCustom = true;
    const fd = new FormData(form);
    for (const k of ['name', 'hairColor', 'eyeColor', 'topColor', 'bottomColor', 'shoeColor', 'skin']) {
      const v = fd.get(k);
      if (v !== null) cfg[k] = String(v);
    }
    const hs = fd.get('heightScale');
    if (hs !== null) cfg.heightScale = clamp(Number(hs) || 1, 0.92, 1.08);
    applyCfg();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    cfg.name = String(cfg.name || '').trim().slice(0, 16);
    if (!cfg.name) { cfg.name = guestName(); cfg.nameCustom = false; }
    Object.assign(cfg, normalizeAvatarCatalog(cfg));
    // 保存した時点で初めて自キャラへ適用し、保存内容として残す。
    // ゲストは端末保存、ログイン中はアカウント用キャッシュとDB保存。
    state.avatar = Object.assign({}, cfg);
    refreshPlayerAvatar();
    saveState(true);
    closeModal();
    toast('アバターを保存しました');
  });
}
$('btnAvatar').addEventListener('click', openAvatarSettings);
setupEmoteUi();

// 名前が未設定 (ゲスト名のまま) の訪問者には、開いたときに入力画面を
// 出して設定を促す。ゲスト名のまま使うこともできるが、その場合は
// 次に開いたときにもまた促す (設定済みにはしない)。
function openNamePrompt() {
  setModalLoadContext('name-prompt');
  openModal('プレイヤー名を設定してください',
    '<p class="muted">頭上とチャットに表示されるプレイヤー名です。実名は表示されません。' +
    '設定していない間は「' + escapeHtml(guestName()) + '」と表示されます。</p>' +
    '<form class="edit" id="namePromptForm">' +
    '<label>プレイヤー名<input type="text" name="name" maxlength="16" autocomplete="nickname" ' +
    'placeholder="' + escapeHtml(guestName()) + '"></label>' +
    '<div class="btn-row">' +
    '<button type="submit" class="btn primary">この名前で始める</button>' +
    '<button type="button" class="btn" id="namePromptGuest">ゲスト名のまま使う</button>' +
    '</div></form>');
  const form = $('namePromptForm');
  const input = form.querySelector('input[name="name"]');
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = String(input.value || '').trim().slice(0, 16);
    if (!name) { toast('名前を入力してください'); input.focus(); return; }
    // 名前の切り替えが頭上に出るまで背景ロードを止める。
    const gate = beginSwitchGate('name-prompt');
    state.avatar.name = name;
    state.avatar.nameCustom = true;
    refreshPlayerAvatar();
    saveState(true);
    closeModal();
    toast('プレイヤー名を設定しました');
    presentSwitchGate(gate);
  });
  $('namePromptGuest').addEventListener('click', closeModal);
  setTimeout(() => input.focus(), 60);
}

/* ---------------- マルチユーザー (Neon + ポーリング) ----------------
   約1.5秒間隔で自分の位置・アバターを /api/multi へ送り、同じフロアの
   他ユーザーと半径8m以内のチャットを受け取る。外部サービスは使わない。 */
const multiSessionId = (() => {
  try {
    let id = sessionStorage.getItem('gallery-session-id');
    if (!id) {
      id = (crypto.randomUUID ? crypto.randomUUID()
        : 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
      sessionStorage.setItem('gallery-session-id', id);
    }
    return id;
  } catch (e) {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
})();
const remoteUsers = new Map(); // sessionId -> {avatar,pos,targetPos,yaw,targetYaw,...}
let multiLastChatId = -1;
let multiInFlight = false;
let multiTimer = null;
let multiFailures = 0;
let multiOnline = 0;
const multiChatQueue = [];

const presenceFloor = () => TOWN_FLOOR;
// 在室区画: 街の屋外は 'town'、家の中は '建物ID:階'。
// 家・階が違う相手とは在室・近距離チャットを混ぜない。
function presenceZone() {
  const inside = townPlotInside(player.pos);
  return inside ? inside.plot.buildingId + ':' + player.buildingFloor : 'town';
}
function multiPayload(extra) {
  const name = String(state.avatar.name || '').trim() || guestName();
  return Object.assign({
    sessionId: multiSessionId,
    name,
    avatar: Object.assign({}, state.avatar, { name }),
    floor: presenceFloor(), zone: presenceZone(),
    x: player.pos.x, y: player.pos.y, z: player.pos.z, yaw: player.yaw,
    moving: player.moving,
    pitch: camPitch, camYaw, camDist,
    firstPerson: player.firstPerson,
    touring: tour.active,
    emote: playerEmote.id
      ? { id: playerEmote.id, startedAt: playerEmote.startedAt, seatId: playerEmote.seatId }
      : null,
    lastChatId: multiLastChatId,
  }, extra || {});
}
function upsertRemoteUser(peer) {
  const cfgJson = JSON.stringify(peer.avatar || {});
  let u = remoteUsers.get(peer.sessionId);
  if (!u) {
    u = {
      sessionId: peer.sessionId, name: peer.name || 'ゲスト',
      avatar: null, cfgJson: '',
      pos: new THREE.Vector3(peer.x, peer.y || 0, peer.z),
      targetPos: new THREE.Vector3(peer.x, peer.y || 0, peer.z),
      yaw: peer.yaw || 0, targetYaw: peer.yaw || 0,
      phase: Math.random() * 6, moving: false, floor: peer.floor,
      bubbleUntil: 0, lastSeenAt: performance.now(),
    };
    remoteUsers.set(peer.sessionId, u);
  }
  u.name = peer.name || u.name;
  u.floor = peer.floor;
  u.zone = peer.zone || '';
  u.targetPos.set(peer.x, peer.y || 0, peer.z);
  u.targetYaw = peer.yaw || 0;
  u.moving = peer.moving === true;
  u.emote = peer.emote && emoteById(peer.emote.id) ? peer.emote : null;
  u.lastSeenAt = performance.now();
  if (u.cfgJson !== cfgJson) {
    u.cfgJson = cfgJson;
    if (u.avatar) { scene.remove(u.avatar); disposeGroup(u.avatar); }
    u.avatar = buildAvatar(Object.assign({}, peer.avatar, { name: u.name }));
    u.avatar.position.copy(u.pos);
    u.avatar.rotation.y = u.yaw;
    scene.add(u.avatar);
  }
  return u;
}
function removeRemoteUser(u) {
  if (u.avatar) { scene.remove(u.avatar); disposeGroup(u.avatar); }
  const el = bubbleEls.get(u);
  if (el) { el.remove(); bubbleEls.delete(u); }
  remoteUsers.delete(u.sessionId);
}
function updateRemoteUsers(dt, t) {
  const now = performance.now();
  for (const u of [...remoteUsers.values()]) {
    // ポーリングの一時的な欠落で消さないよう、7秒見えなくなったら消す
    if (now - u.lastSeenAt > 7000) { removeRemoteUser(u); continue; }
    if (!u.avatar) continue;
    const isFollowTarget = followMode.active && followMode.target &&
      u.sessionId === followMode.target.sessionId;
    u.avatar.visible = u.floor === presenceFloor() &&
      (u.zone || '') === presenceZone() &&
      !(isFollowTarget && player.firstPerson);
    if (isFollowTarget) {
      // 操作側の1体だけを、追従カメラの中心位置へ正確に合わせる。
      u.pos.copy(player.pos);
      u.targetPos.copy(player.pos);
      u.yaw = player.yaw;
      u.targetYaw = player.yaw;
      u.phase = player.phase;
      u.moving = player.moving;
      u.emote = playerEmote.id ? {
        id: playerEmote.id, startedAt: playerEmote.startedAt,
        seatId: playerEmote.seatId || null,
      } : null;
    }
    const dist = u.pos.distanceTo(u.targetPos);
    if (dist > 6) u.pos.copy(u.targetPos); // 階移動・ジャンプは補間しない
    else u.pos.lerp(u.targetPos, Math.min(1, dt * 7));
    let dy = u.targetYaw - u.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    u.yaw += dy * Math.min(1, dt * 10);
    const moving = u.moving || dist > 0.06;
    if (moving && !isFollowTarget) u.phase += dt * 7.5;
    u.avatar.position.copy(u.pos);
    u.avatar.rotation.y = u.yaw;
    animateAvatar(u.avatar, u.phase, moving, dt, t,
      u.emote ? { id: u.emote.id, elapsed: (Date.now() - u.emote.startedAt) / 1000, seatId: u.emote.seatId } : null);
  }
}
let multiFollowers = 0;
let sharedStateRev = null;
let sharedStateRefreshInFlight = false;
let sharedStateRefreshPendingRev = null;
async function refreshSharedState(rev) {
  if (sharedStateRefreshInFlight) { sharedStateRefreshPendingRev = rev; return; }
  // 編集・キャラメイク・ログイン切り替え中は壊さず、閉じた後の
  // 次のポーリングで反映する。読み取り専用の家一覧だけは例外で、
  // 開いている間も取り直して一覧を描き直す。
  if ((modalIsOpen() && !buildingListIsOpen()) ||
      avatarSettingsOpen || loginLoadPaused()) {
    sharedStateRefreshPendingRev = rev;
    return;
  }
  sharedStateRefreshInFlight = true;
  const startedAt = performance.now();
  try {
    const res = await fetch('/api/state?view=bootstrap', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (!data.ok || !data.state || !data.database) return;
    const personal = personalFromState();
    const normalized = normalizeState(data.state);
    state.rooms = normalized.rooms;
    state.booths = normalized.booths;
    state.rev = normalized.rev;
    applyPersonal(personal);
    fullSpaceLoaded.clear();
    fullSpaceRetryAt.clear();
    sharedStateRev = Number(data.state.rev) || rev;
    bootStateServerLoaded = true;
    storageMode = 'neon';
    refreshScene();
    rerenderBuildingListIfOpen();
    syncLoadContextFromLocation('shared-state-refresh');
    // MCP等で自分の家の配置が変わっていたら、自動撮影の確認を
    // ここでも回す (ハッシュ不一致なら室内にいる間に撮り直す)。
    ogpAutoTick();
    window.__galleryPerfLastSharedRefreshMs =
      Math.round(performance.now() - startedAt);
  } catch (e) { /* 下の再試行予約で取り直す */ }
  finally {
    sharedStateRefreshInFlight = false;
    if (sharedStateRefreshPendingRev != null &&
        sharedStateRefreshPendingRev !== sharedStateRev) {
      const pending = sharedStateRefreshPendingRev;
      sharedStateRefreshPendingRev = null;
      refreshSharedState(pending);
    } else {
      sharedStateRefreshPendingRev = null;
      // 初期取得がまだ成功していない間は、版数が変わらなくても
      // 取り直し続ける。代替状態のまま固定しない。
      scheduleBootStateRetry();
    }
  }
}
function pollMultiSoon() {
  if (multiTimer) { clearTimeout(multiTimer); multiTimer = null; }
  setTimeout(() => { pollMulti(); }, 30);
}
async function pollMulti() {
  if (loginLoadPaused() || (pendingFollowToken && !followMode.active)) {
    // 追従へ入る直前にゲストとして在室すると、同じ人が2体になる。
    clearTimeout(multiTimer);
    multiTimer = setTimeout(pollMulti, 220);
    return;
  }
  if (multiInFlight) return;
  multiInFlight = true;
  const requestAuthToken = followMode.active ? '' : currentAuthToken();
  const requestFollowToken = followMode.active ? followMode.token : '';
  const requestAuthGeneration = authGeneration;
  let staleResponse = false;
  const chatText = followMode.active ? '' : (multiChatQueue.length ? multiChatQueue.shift() : '');
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (requestAuthToken) {
      headers.Authorization = 'Bearer ' + requestAuthToken;
    }
    const reqStart = Date.now();
    const resp = await fetch('/api/multi', {
      method: 'POST',
      headers,
      body: JSON.stringify(multiPayload(Object.assign(
        chatText ? { chatText } : {},
        requestFollowToken ? { followToken: requestFollowToken } : {}))),
    });
    const data = await resp.json().catch(() => null);
    if (loginLoadPaused()) {
      // ログイン切り替え中は他ユーザーの生成等を割り込ませない。
      staleResponse = true;
      if (chatText && !followMode.active) multiChatQueue.unshift(chatText);
      return;
    }
    // ログイン／追従が切り替わっていたら、旧セッションの応答は捨てる。
    // 特に session-replaced で新しいログインを追従へ落とさない。
    if (requestAuthGeneration !== authGeneration ||
        requestFollowToken !== (followMode.active ? followMode.token : '') ||
        !isCurrentAuthToken(requestAuthToken)) {
      staleResponse = true;
      if (chatText && !followMode.active) multiChatQueue.unshift(chatText);
      return;
    }
    if (data) updateServerClock(data.serverNow, reqStart);
    if (!resp.ok || !data || !data.ok) throw new Error((data && data.reason) || ('http-' + resp.status));
    multiFailures = 0;
    if (data.auth && data.auth.status) {
      // 後勝ちで置き換えられた等。追従トークンがあれば追従へ移る。
      handleAuthInvalid(data.auth.status, data.followToken || null, requestAuthToken);
      return;
    }
    if (followMode.active && data.follow) {
      if (data.follow.status === 'ended' || data.follow.status === 'invalid') {
        exitFollowMode(data.follow.status === 'ended'
          ? '操作側がログアウトしたため追従を終了しました' : '追従を終了しました');
        return;
      }
      followMode.waiting = data.follow.status === 'waiting';
      if (data.follow.target) applyFollowTarget(data.follow.target);
      else if (followMode.waiting) clearFollowTargetAvatar();
      updateFollowBar();
    }
    if (typeof data.stateRev === 'number') {
      if (!bootStateServerLoaded) refreshSharedState(data.stateRev);
      else if (sharedStateRev === null) sharedStateRev = Number(state.rev) || data.stateRev;
      else if (data.stateRev !== sharedStateRev) refreshSharedState(data.stateRev);
      else if (sharedStateRefreshPendingRev != null) {
        refreshSharedState(sharedStateRefreshPendingRev);
      }
    }
    multiFollowers = data.followers || 0;
    multiOnline = data.online || 0;
    const title = $('chatPanelTitle');
    if (title) title.textContent = '近距離チャット（8m）・オンライン ' + multiOnline + '人';
    for (const peer of data.peers || []) upsertRemoteUser(peer);
    if (typeof data.latestChatId === 'number') {
      multiLastChatId = Math.max(multiLastChatId, data.latestChatId);
    }
    for (const chat of data.chats || []) {
      chatLog(chat.name || 'ゲスト', chat.text, 'peer');
      const sender = remoteUsers.get(chat.sessionId);
      if (sender && sender.floor === presenceFloor()) showBubble(sender, chat.text, 5200);
    }
    if (chatText && data.chatRejected === 'rate-limit') {
      chatLog('', '連投制限のため送信できませんでした。少し待ってから送ってください。');
    }
  } catch (e) {
    if (requestAuthGeneration !== authGeneration) {
      staleResponse = true;
      if (chatText && !followMode.active) multiChatQueue.unshift(chatText);
    } else {
    multiFailures++;
    if (chatText) multiChatQueue.unshift(chatText);
    if (multiFailures === 3) {
      chatLog('', 'マルチユーザー接続が不安定です。再接続を試みています。');
    }
    }
  } finally {
    multiInFlight = false;
    // 追従中・追従者がいる間だけ約250msへ上げる。通常時は約1秒。
    const fast = followMode.active || multiFollowers > 0;
    const base = document.hidden && !fast ? 5000 : fast ? 250 : 1000;
    const delay = loginLoadPaused() ? 220
      : staleResponse ? 30
      : multiChatQueue.length && !followMode.active ? 300
      : Math.min(base * Math.pow(1.6, multiFailures), 10000);
    clearTimeout(multiTimer);
    multiTimer = setTimeout(pollMulti, delay);
  }
}
function queueMultiChat(text) {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  multiChatQueue.push(text);
  clearTimeout(multiTimer);
  pollMulti();
}
let multiStarted = false;
function startMulti() {
  if (multiStarted) return;
  multiStarted = true;
  pollMulti();
  addEventListener('pagehide', () => {
    try {
      const body = JSON.stringify(multiPayload(followMode.active
        ? { followToken: followMode.token, followLeave: true }
        : Object.assign({ leave: true },
            authUser && authUser.sessionToken ? { authToken: authUser.sessionToken } : {})));
      if (navigator.sendBeacon) {
        navigator.sendBeacon('/api/multi', new Blob([body], { type: 'application/json' }));
      }
    } catch (e) { /* presence は期限切れでも消える */ }
  });
}


/* ---------------- 追従・録画モード ----------------
   後勝ちで置き換えられた旧端末は操作できず、操作側の視点と動きを追う。
   追従側は在室せずローカルキャラも出さないため、表示されるのは
   操作側の1体だけになる。 */
function clearFollowTargetAvatar() {
  const targetId = followMode.target && followMode.target.sessionId;
  const targetUser = targetId && remoteUsers.get(targetId);
  if (targetUser) removeRemoteUser(targetUser);
  followMode.target = null;
  followMode.touring = false;
}
function updateFollowBar() {
  const bar = $('followBar');
  if (!bar) return;
  bar.classList.toggle('hidden', !followMode.active);
  document.body.classList.toggle('follow-mode', followMode.active);
  document.body.classList.toggle('recording-hide', followMode.active && followMode.hideUi);
  const label = $('followLabel');
  if (label) {
    label.textContent = followMode.waiting ? '追従中（操作側を待っています）'
      : '追従中' + (followMode.touring ? '・自動巡回' : '');
  }
  const toggle = $('btnFollowUi');
  if (toggle) toggle.textContent = followMode.hideUi ? 'UI表示' : 'UIを隠す';
}
async function enterFollowMode(token, requestAuthToken) {
  if (!token) return;
  if (requestAuthToken !== undefined && !isCurrentAuthToken(requestAuthToken)) return;
  // 操作できない状態への切り替えと追従バーの提示を最優先し、
  // 背景ロードと在室確認は提示後まで回す。位置・向き・視点は
  // 今のまま追従開始点にする。
  const gate = beginSwitchGate('follow-enter');
  followMode.active = true;
  followMode.token = token;
  followMode.hideUi = false;
  followMode.waiting = true;
  followMode.target = null;
  followMode.targetPos = player.pos.clone();
  followMode.targetYaw = player.yaw;
  followMode.targetCamYaw = camYaw;
  followMode.targetPitch = camPitch;
  followMode.targetCamDist = camDist;
  syncPlayerAvatarVisibility();
  playerBubble.bubbleUntil = 0;
  const ownBubble = bubbleEls.get(playerBubble);
  if (ownBubble) ownBubble.classList.add('hidden');
  if (tour.active) stopTour('');
  Object.keys(keys).forEach((k) => { keys[k] = false; });
  multiChatQueue.length = 0;
  setAuthUser(null);
  authSessionExpired = false;
  closeModal();
  updateFollowBar();
  renderRoomPanel();
  toast('別の端末でログインしたためログアウトしました。追従・録画モードに入ります', 5200);
  await presentSwitchGate(gate);
  // 提示の間に追従を終了していたら、旧トークンで在室確認しない。
  if (followMode.active && followMode.token === token) {
    clearTimeout(multiTimer);
    pollMulti();
  }
}
async function exitFollowMode(message) {
  const token = followMode.token;
  const exitAuthGeneration = authGeneration;
  // 操作可能へ戻る切り替えとゲストの名前・姿を最優先する。
  // 追従終了の通知はトークン単位の後始末なので、提示後に回し、
  // 通信待ちでゲスト表示や操作再開を遅らせない。位置・向き・
  // 視点は applyLocalGuestProfile の再生成でも保たれる。
  const gate = beginSwitchGate('follow-exit');
  clearFollowTargetAvatar();
  followMode.active = false;
  followMode.token = '';
  followMode.hideUi = false;
  updateFollowBar();
  // 既にログインしていたら、その姿をゲストへ戻さない。
  if (exitAuthGeneration === authGeneration && !currentAuthToken()) {
    applyLocalGuestProfile();
  }
  syncPlayerAvatarVisibility();
  renderRoomPanel();
  if (message) toast(message, 5200);
  await presentSwitchGate(gate);
  const restartPoll = () => {
    // 提示の間にログインしていたら、その在室確認を邪魔しない。
    if (exitAuthGeneration !== authGeneration) return;
    clearTimeout(multiTimer);
    pollMulti();
  };
  if (!token) { restartPoll(); return; }
  // 終了通知が在室表示を消すため、在室確認の再開は通知の完了
  // 後にする。通知が返らなくても在室確認を止め続けない。
  const leave = fetch('/api/multi', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(multiPayload({ followToken: token, followLeave: true })),
  }).catch(() => { /* 期限切れでも失効する */ });
  Promise.race([
    leave,
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]).then(restartPoll);
}
function applyFollowTarget(target) {
  // 操作側の姿・一人称・大きな位置ジャンプは切り替えとして扱い、
  // 画面へ出るまで背景ロードを止める。通常の補間移動では止めない。
  const avatarJson = JSON.stringify(target.avatar || {});
  const avatarChanged = followMode.avatarJson !== avatarJson && !!target.avatar;
  const viewChanged = player.firstPerson !== (target.firstPerson === true) ||
    target.floor !== presenceFloor() ||
    Math.hypot(player.pos.x - target.x, player.pos.z - target.z) > 8;
  const gate = (avatarChanged || viewChanged) && !loginSwitchGate
    ? beginSwitchGate('follow-target') : null;
  if (followMode.target && followMode.target.sessionId !== target.sessionId) {
    clearFollowTargetAvatar();
  }
  followMode.target = target;
  followMode.touring = target.touring === true;
  if (target.floor !== presenceFloor()) {
    // 旧版の在室位置でも街として追従する。
    player.pos.set(target.x, target.y || 0, target.z);
    bgmMode = 'none'; bgmKey = '';
  }
  // 増築階の追従: 高さと建物内の階も追う
  const zoneFloor = /:(\d+)$/.exec(target.zone || '');
  if (zoneFloor) player.buildingFloor = clamp(Number(zoneFloor[1]), 1, MAX_BUILDING_FLOORS);
  if (!followMode.targetPos) {
    followMode.targetPos = new THREE.Vector3(target.x, target.y || 0, target.z);
  } else followMode.targetPos.set(target.x, target.y || 0, target.z);
  if (player.pos.distanceTo(followMode.targetPos) > 8) player.pos.copy(followMode.targetPos);
  followMode.targetYaw = target.yaw || 0;
  followMode.targetCamYaw = typeof target.camYaw === 'number' ? target.camYaw : target.yaw || 0;
  followMode.targetPitch = typeof target.pitch === 'number' ? target.pitch : 0.32;
  followMode.targetCamDist = typeof target.camDist === 'number' ? target.camDist : 6.2;
  player.moving = target.moving === true;
  seatTransition = null;
  pendingEmoteAfterStand = null;
  if (target.emote && emoteById(target.emote.id)) {
    playerEmote.id = target.emote.id;
    playerEmote.startedAt = target.emote.startedAt;
    playerEmote.seatId = target.emote.seatId || null;
  } else {
    playerEmote.id = null; playerEmote.seatId = null;
  }
  if (player.firstPerson !== (target.firstPerson === true)) {
    setFirstPerson(target.firstPerson === true);
  }
  if (avatarChanged) {
    followMode.avatarJson = avatarJson;
    state.avatar = Object.assign({}, state.avatar, target.avatar);
    refreshPlayerAvatar();
  }
  // ローカルキャラは隠したまま、操作側本人だけを1体表示する。
  syncPlayerAvatarVisibility();
  upsertRemoteUser({
    sessionId: target.sessionId, name: target.name, avatar: target.avatar,
    floor: target.floor, x: target.x, y: target.y || 0, z: target.z,
    zone: target.zone || '', yaw: target.yaw, moving: target.moving,
    emote: target.emote || null,
  });
  locationInfo = detectLocation();
  renderRoomPanel();
  updateBgmForLocation();
  if (gate) presentSwitchGate(gate);
}
function angleLerp(current, target, t) {
  let d = target - current;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return current + d * t;
}
function updateFollowInterpolation(dt) {
  if (!followMode.active || !followMode.targetPos) return;
  const t = Math.min(1, dt * 10);
  player.pos.lerp(followMode.targetPos, t);
  player.yaw = angleLerp(player.yaw, followMode.targetYaw, t);
  camYaw = angleLerp(camYaw, followMode.targetCamYaw, t);
  camPitch += (followMode.targetPitch - camPitch) * t;
  camDist += (followMode.targetCamDist - camDist) * t;
  if (player.moving) player.phase += dt * 9;
}
function handleAuthInvalid(reason, followToken, requestAuthToken) {
  if (requestAuthToken !== undefined && !isCurrentAuthToken(requestAuthToken)) return;
  if (reason === 'session-replaced' && followToken) {
    enterFollowMode(followToken, requestAuthToken);
    return;
  }
  if (reason === 'session-replaced' || reason === 'credentials-changed' ||
      reason === 'account-suspended') {
    // ゲストの名前・姿への切り替えとお知らせの提示を最優先し、
    // 背景ロードは提示後まで止める。位置・向き・視点は保つ。
    const gate = beginSwitchGate('auth-invalid-' + reason);
    const view = snapshotPlayerView();
    setAuthUser(null);
    authSessionExpired = false;
    applyLocalGuestProfile();
    renderRoomPanel();
    restorePlayerView(view);
    const message = reason === 'session-replaced'
      ? '別の端末でログインしたためログアウトしました'
      : reason === 'credentials-changed'
        ? 'パスワードが変更されたためログアウトしました'
        : 'アカウントが停止されたためログアウトしました';
    openModal('ログアウトしました',
      '<p>' + message + '。</p>' +
      '<div class="btn-row"><button class="btn primary" id="btnAuthRelogin">再ログイン</button></div>');
    $('btnAuthRelogin').addEventListener('click', openLogin);
    presentSwitchGate(gate);
    return;
  }
  authSessionExpired = true;
}

/* ---------------- 近距離チャット (半径8m) + 吹き出し ---------------- */
function chatLog(name, text, cls) {
  const log = $('chatLog');
  const div = document.createElement('div');
  div.className = 'chat-msg' + (cls ? ' ' + cls : '');
  div.innerHTML = name ? '<b>' + escapeHtml(name) + '</b> ' + escapeHtml(text) : escapeHtml(text);
  if (!name) div.classList.add('sys');
  log.appendChild(div);
  while (log.children.length > 60) log.firstChild.remove();
  log.scrollTop = log.scrollHeight;
}
const bubbleEls = new Map();
function showBubble(who, text, ms) {
  let el = bubbleEls.get(who);
  if (!el) {
    el = document.createElement('div');
    el.className = 'bubble';
    $('bubbles').appendChild(el);
    bubbleEls.set(who, el);
  }
  el.textContent = text;
  el.classList.remove('hidden');
  who.bubbleUntil = performance.now() + (ms || 4200);
}
const playerBubble = { pos: player.pos, bubbleUntil: 0, isPlayer: true };
function updateBubbles() {
  const now = performance.now();
  const all = followMode.active
    ? [...npcs, ...walkers, ...remoteUsers.values()]
    : [playerBubble, ...npcs, ...walkers, ...remoteUsers.values()];
  for (const who of all) {
    const el = bubbleEls.get(who);
    if (!el) continue;
    if (now > who.bubbleUntil) { el.classList.add('hidden'); continue; }
      const v = new THREE.Vector3(who.pos.x, (who.pos.y || 0) + (who.bubbleHeight || 2.25), who.pos.z).project(camera);
    if (v.z > 1) { el.classList.add('hidden'); continue; }
    el.classList.remove('hidden');
    el.style.left = ((v.x * 0.5 + 0.5) * innerWidth) + 'px';
    el.style.top = ((-v.y * 0.5 + 0.5) * innerHeight) + 'px';
  }
}
function npcReply(text) {
  const t = text.toLowerCase();
  if (/こんにちは|こんばんは|やあ|hello|hi/.test(t))
    return 'こんにちは！案内役は会話ではなく、展示室の使い方を説明します。移動・巡回・チャット・保存などの言葉で説明しますね。';
  if (/移動|歩|wasd|ジョイスティック|スティック|キー/.test(t))
    return '移動はWASDキーか左のジョイスティックです。左の周りのW・A・S・Dが前・左・後・右です。視点はドラッグか右のジョイスティックです。';
  if (/巡回|自動|眺め|一人称|視点|カメラ/.test(t))
    return '再生ボタンの自動巡回では、展示のある家に入って1点ずつ眺めます。手動操作で止まります。一人称と三人称は目のボタンかVキーでも切り替えられます。';
  if (/チャット|話|届|半径/.test(t))
    return 'チャットは左下のボタンから送れます。近くにいるユーザーに届きます。案内役は説明専用です。';
  if (/保存|ログイン|アカウント|名前|色|ランダム/.test(t))
    return '名前・髪や服の色・表示情報は、未ログインならこの端末に保存されます。ログインするとアカウントに保存され、そちらが優先されます。保存が無ければ髪や服の色はランダムに決まります。';
  if (/アバター|着せ替え|顔|うさみみ|猫耳|王冠|髪型/.test(t))
    return '上部のアバターボタンで名前・顔・髪型・服を設定できます。頭・眼鏡・耳・首・持ち物は部位ごとに付け替えられます。';
  if (/街|家|建物|住所|広場|通り|屋台|外観|屋根|増築/.test(t))
    return '街は中央公園と通りに家が並んでいます。家に入ると展示室になり、看板クリックやメニューの家一覧から住所と入居情報が見られます。南北の端は拡張予定地です。広場と市場レーンには屋台の展示もあります。';
  if (/部屋|room|へろん|直リンク|リンク/.test(t))
    return '中央通り8番地が「へろんの家」です。家一覧から直接行けます。入居した家の直リンクを開くと、その家の中に直接入ります。';
  if (/bgm|音楽|曲|うきうき|音量|ミュート|止め/.test(t))
    return '家の中では、その家に設定されている曲が流れます。外では鳴りません。音量とミュートは上部で調整できます。';
  if (/展示|作品|額縁|クリック/.test(t))
    return '額縁をクリックすると展示の詳細とリンクが開きます。';
  if (/イベント|ステージ|ブース|階|エレベーター|何階/.test(t))
    return '今は街だけです。中央公園と5つの通りに家が並び、屋台の展示もあります。増築した家は中の階段で上の階へ行けます。';
  if (/ありがとう|thanks/.test(t))
    return 'どういたしまして。近づくと案内役が使い方を順番に説明します。';
  return '案内役は会話ではなくシステム説明専用です。「移動」「巡回」「チャット」「保存」「アバター」「BGM」「家」のような言葉で説明します。';
}
let lastChatSentAt = 0;
function sendChat() {
  if (followMode.active) { toast('追従中は操作できません'); return; }
  const input = $('chatInput');
  const text = input.value.trim().slice(0, 120);
  if (!text) return;
  // 連投制限 (サーバー側でも同じ制限をかける)
  if (performance.now() - lastChatSentAt < 1500) {
    chatLog('', '連投制限中です。少し待ってから送ってください。');
    return;
  }
  lastChatSentAt = performance.now();
  input.value = '';
  chatLog(String(state.avatar.name || '').trim() || guestName(), text, 'me');
  playerBubble.pos = player.pos;
  showBubble(playerBubble, text, 4200);
  // 周りのユーザーへ配送する (同じ区画・半径8m以内だけに届く)
  queueMultiChat(text);
  const nearUsers = [...remoteUsers.values()].filter((u) =>
    u.floor === presenceFloor() && (u.zone || '') === presenceZone() &&
    u.pos.distanceTo(player.pos) <= CHAT_RADIUS);
  const near = npcs.filter((n) => n.pos.distanceTo(player.pos) <= CHAT_RADIUS);
  const nearWalker = walkers.find(
    (w) => w.pos.distanceTo(player.pos) <= CHAT_RADIUS);
  if (nearWalker) {
    setTimeout(() => {
      showBubble(nearWalker, nearWalker.def.reply, 4200);
      chatLog(nearWalker.def.name, nearWalker.def.reply, 'npc');
    }, 650);
  }
  if (nearUsers.length === 0 && near.length === 0) {
    chatLog('', '半径8m以内にユーザーも案内役もいないため、届きませんでした。近づいてから話しかけてください。');
    return;
  }
  if (near.length === 0) return;
  const npc = near.sort((a, b) => a.pos.distanceTo(player.pos) - b.pos.distanceTo(player.pos))[0];
  setTimeout(() => {
    const reply = npcReply(text);
    showBubble(npc, reply, 5200);
    chatLog(npc.def.name, reply, 'npc');
    npc.yaw = Math.atan2(player.pos.x - npc.pos.x, player.pos.z - npc.pos.z);
  }, 650);
}
$('chatSend').addEventListener('click', sendChat);
$('chatInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') sendChat(); });
$('btnChatFab').addEventListener('click', () => {
  const p = $('chatPanel');
  p.classList.toggle('hidden');
  $('btnChatFab').classList.toggle('active', !p.classList.contains('hidden'));
  if (!p.classList.contains('hidden')) {
    if (!$('chatLog').children.length) chatLog('',
      '街で半径8m以内にいるユーザーと案内役に届きます。');
  }
});
$('chatPanelHead').addEventListener('click', () => $('chatPanel').classList.toggle('collapsed'));
// 音声入力チャット。対応ブラウザでは話した内容を入力欄へ入れ、
// 送信は通常どおり送信ボタン／Enterで行う。非対応環境では理由を
// 表示し、文字入力はそのまま使える。
let chatVoiceRecognition = null;
let chatVoiceListening = false;
let chatVoiceBaseText = '';
const chatVoiceState = { supported: false, listening: false, error: '' };
function setupChatVoice() {
  const btn = $('chatVoice');
  const status = $('chatVoiceStatus');
  const input = $('chatInput');
  if (!btn || !status || !input) return;
  const Recognition = window.SpeechRecognition ||
    window.webkitSpeechRecognition;
  chatVoiceState.supported = !!Recognition;
  if (!Recognition) {
    btn.disabled = true;
    btn.title = 'このブラウザでは音声入力を使えません';
    btn.setAttribute('aria-label', '音声入力は使えません');
    status.textContent =
      'このブラウザでは音声入力を使えません。文字入力はそのまま使えます。';
    return;
  }
  status.textContent = 'マイクボタンで音声入力できます。';
  const recognition = new Recognition();
  chatVoiceRecognition = recognition;
  recognition.lang = 'ja-JP';
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 1;
  recognition.onstart = () => {
    chatVoiceListening = true;
    chatVoiceState.listening = true;
    chatVoiceState.error = '';
    btn.classList.add('listening');
    btn.setAttribute('aria-pressed', 'true');
    status.textContent = '聞き取り中… 話してください。';
  };
  recognition.onresult = (event) => {
    let transcript = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      transcript += event.results[i][0].transcript;
    }
    input.value = (chatVoiceBaseText + transcript).slice(0, 120);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    status.textContent = '音声を入力欄へ入れました。送信ボタンで送れます。';
  };
  recognition.onerror = (event) => {
    chatVoiceState.error = event.error || 'error';
    status.textContent = event.error === 'not-allowed' ||
        event.error === 'service-not-allowed'
      ? 'マイクの許可が必要です。文字入力はそのまま使えます。'
      : event.error === 'no-speech'
        ? '音声が聞き取れませんでした。もう一度お試しください。'
        : '音声入力でエラーになりました。文字入力はそのまま使えます。';
  };
  recognition.onend = () => {
    chatVoiceListening = false;
    chatVoiceState.listening = false;
    btn.classList.remove('listening');
    btn.setAttribute('aria-pressed', 'false');
    if (!chatVoiceState.error && input.value.trim()) {
      status.textContent = '音声を入力欄へ入れました。送信ボタンで送れます。';
    }
  };
  btn.addEventListener('click', () => {
    if (followMode.active) { toast('追従中は操作できません'); return; }
    if (chatVoiceListening) {
      recognition.stop();
      return;
    }
    chatVoiceBaseText = input.value ? input.value.replace(/\s+$/, '') + ' ' : '';
    chatVoiceState.error = '';
    try {
      recognition.start();
    } catch (e) {
      status.textContent =
        '音声入力を開始できませんでした。文字入力はそのまま使えます。';
    }
  });
}
setupChatVoice();


/* ---------------- ポインタ操作 (視点ドラッグ/クリック/ジョイスティック) ---------------- */
const raycaster = new THREE.Raycaster();
let drag = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  // 家具配置中は、家具そのものを掴んだらドラッグで動かす。
  if (furniturePlacement) {
    updateCameraView(1);
    camera.updateMatrixWorld(true);
    const ndc = new THREE.Vector2(
      (e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(furniturePlacement.ghost, true);
    if (hits.length) {
      furniturePlacement.dragging = true;
      renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }
  }
  drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener('pointermove', (e) => {
  if (furniturePlacement && furniturePlacement.dragging) {
    const ndc = new THREE.Vector2(
      (e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = new THREE.Vector3();
    const plane = new THREE.Plane(
      new THREE.Vector3(0, 1, 0), -furniturePlacement.baseY);
    if (raycaster.ray.intersectPlane(plane, hit)) {
      const local = plotLocal(furniturePlacement.plot, hit);
      furniturePlacement.item.x = Math.round(local.x * 20) / 20;
      furniturePlacement.item.z = Math.round(local.z * 20) / 20;
      syncFurniturePlacement();
    }
    return;
  }
  if (followMode.active || !drag || e.pointerId !== drag.id) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  camYaw -= dx * 0.0052;
  camPitch = clamp(camPitch + dy * 0.004, -0.15, 1.15);
  drag.x = e.clientX; drag.y = e.clientY;
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (furniturePlacement && furniturePlacement.dragging) {
    furniturePlacement.dragging = false;
    return;
  }
  if (!drag) return;
  const wasClick = drag.moved < 7;
  drag = null;
  if (followMode.active || !wasClick) return;
  updateCameraView(1);
  camera.updateMatrixWorld(true);
  if (townGroup) townGroup.updateMatrixWorld(true);
  const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const omochi = walkers.find((w) => w.def.id === 'omochi');
  if (omochi && omochi.avatar && omochi.avatar.visible) {
    const walkerHits = raycaster.intersectObject(omochi.avatar, true)
      .filter((hit) => !(hit.object.parent &&
        hit.object.parent === omochi.avatar.userData.hearts));
    if (walkerHits.length && walkerHits[0].distance < 16) {
      tapWalker(omochi);
      return;
    }
  }
  // 設置済み家具のタップ操作はオーナーだけに出す。家具メニューを
  // 開いている間や配置中は、背後の家具を誤って選ばない。
  if (!furniturePlacement && !furniturePaletteContext && townGroup) {
    const context = currentFurnitureContext();
    if (context) {
      const items = furnitureItemsForContext(context);
      const byUid = new Map(items.map((item) => [item.uid, item]));
      const plot = townPlotById(context.id);
      const shape = houseShapeOf(state.rooms[context.id]);
      const baseY = floorBaseY(shape, context.floor);
      const furnitureHits = raycaster.intersectObject(townGroup, true)
        .filter((hit) => {
          if (hit.distance >= 18) return false;
          // 非表示の当たり判定・仮置き・透明なクリック面を、
          // 見えている家具より手前にある物として扱わない。
          let node = hit.object;
          while (node) {
            if (!node.visible) return false;
            node = node.parent;
          }
          const materials = Array.isArray(hit.object.material)
            ? hit.object.material : [hit.object.material];
          return materials.some((material) => material && material.visible &&
            (material.opacity == null || material.opacity > 0.03));
        });
      // 一番手前に見えている物だけを対象にする。壁・展示・別の家具の
      // 向こう側にある家具をタップしたことにしない。
      const hit = furnitureHits[0];
      if (hit) {
        let node = hit.object;
        while (node && !(node.userData && node.userData.furnitureUid)) {
          node = node.parent;
        }
        const item = node ? byUid.get(node.userData.furnitureUid) : null;
        if (item) {
          const world = new THREE.Vector3();
          node.getWorldPosition(world);
          const expected = plotWorld(plot, item.x, item.z, baseY);
          if (world.distanceTo(expected) <= 0.12) {
            openFurnitureActionBar(context, item.uid);
            return;
          }
        }
      }
    }
  }
  // 見えない物は操作できない。簡略表示・詳細表示の切り替えで
  // 非表示になった看板や、壁の向こう側の室内展示・家の裏側から
  // 見えない看板を、タップで開けてしまう形にしない。
  const clickableHit = raycaster.intersectObjects(clickables, false)
    .find((hit) => {
      if (hit.distance >= 16) return false;
      let node = hit.object;
      while (node) {
        if (!node.visible) return false;
        node = node.parent;
      }
      const ud = hit.object.userData;
      if (ud.exhibitRef && ud.exhibitRef.kind === 'room' &&
          !ud.exhibitRef.window && ud.townWindow !== true) {
        const inside = townPlotInside(player.pos);
        if (!inside || inside.plot.id !== ud.exhibitRef.id) return false;
      }
      if (ud.townBuildingId || ud.townStallId) {
        // 看板は表側からだけ。裏側 (家の中・建物の向こう) からは開かない。
        const normal = new THREE.Vector3(0, 0, 1)
          .applyQuaternion(hit.object.getWorldQuaternion(
            new THREE.Quaternion()));
        const toPlayer = player.pos.clone().sub(hit.point);
        if (normal.dot(toPlayer) <= 0) return false;
      }
      return true;
    });
  if (clickableHit) {
    const ud = clickableHit.object.userData;
    if (ud.townBuildingId) {
      const plot = townPlotByBuildingId(ud.townBuildingId) || townPlotById(ud.townBuildingId);
      if (plot) {
        locationInfo = { kind: 'building', id: plot.id,
          label: plot.address + ' ' + houseNameOf(state.rooms[plot.id], plot.id) };
        renderRoomPanel();
        openPlaceMenu();
      }
    } else if (ud.townStallId) {
      const stall = townStallById(ud.townStallId);
      if (stall) {
        locationInfo = { kind: 'stall', id: stall.id,
          label: (state.booths[stall.id].name || stall.def.label) + '（屋台）' };
        renderRoomPanel();
        openPlaceMenu();
      }
    } else if (ud.exhibitRef) openExhibit(ud.exhibitRef);
  }
});
renderer.domElement.addEventListener('wheel', (e) => {
  if (followMode.active) return;
  camDist = clamp(camDist + Math.sign(e.deltaY) * 0.7, 2.6, 11);
}, { passive: true });

const joy = { active: false, x: 0, y: 0, id: null };       // 左: 移動
const viewJoy = { active: false, x: 0, y: 0, id: null };   // 右: 視点
// フレーム時間の計測 (カクつき切り分け用。__galleryPerf.frames で読める)
const frameStats = {
  samples: [], longFrames: 0, worstMs: 0,
  push(ms) {
    if (!(ms > 0) || ms > 1000) return;
    this.samples.push(ms);
    if (this.samples.length > 240) this.samples.shift();
    if (ms > 34) this.longFrames++;
    if (ms > this.worstMs) this.worstMs = ms;
  },
  summary() {
    const sorted = [...this.samples].sort((a, b) => a - b);
    const at = (q) => sorted.length
      ? Math.round(sorted[Math.min(sorted.length - 1,
          Math.floor(sorted.length * q))] * 10) / 10 : 0;
    return {
      frames: this.samples.length, medianMs: at(0.5), p95Ms: at(0.95),
      worstMs: Math.round(this.worstMs * 10) / 10,
      longFrames: this.longFrames,
      queueMaxTurnMs: Math.round(assetQueue.stats.maxTurnMs * 10) / 10,
      queueMaxChunkMs: Math.round(assetQueue.stats.maxChunkMs * 10) / 10,
      queueLastTurnMs: Math.round(assetQueue.stats.lastTurnMs * 10) / 10,
      queuePending: assetQueue.pending.size,
      queuePaused: assetQueue.paused,
      queueDeferredFinishes: assetQueue.summary().deferredFinishes,
    };
  },
};
function bindJoystick(elId, stickId, state, onStart) {
  const el = $(elId), stick = $(stickId);
  const update = (e) => {
    const rect = el.getBoundingClientRect();
    let dx = e.clientX - (rect.left + rect.width / 2);
    let dy = e.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy), max = rect.width / 2 - 8;
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    state.x = dx / max; state.y = dy / max;
    stick.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
  };
  el.addEventListener('pointerdown', (e) => {
    if (followMode.active) return;
    state.active = true; state.id = e.pointerId;
    el.setPointerCapture(e.pointerId); update(e);
    if (onStart) onStart();
  });
  el.addEventListener('pointermove', (e) => { if (state.active && e.pointerId === state.id) update(e); });
  const end = () => {
    state.active = false; state.x = 0; state.y = 0;
    stick.style.transform = 'translate(-50%,-50%)';
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
bindJoystick('joystick', 'stick', joy, () => {
  if (tour.active) stopTour('手動操作のため自動巡回を止めました');
});
bindJoystick('viewJoystick', 'viewStick', viewJoy, null);

// boot.js が本体の到着前に受け付けた操作を引き継ぐ。押された
// ボタンは順に実行し、倒したままのスティックとキーはそのまま
// 現在の入力状態にする。
function applyEarlyInput() {
  const early = window.__earlyInput;
  if (!early || early.ready) return;
  early.ready = true;
  if (pendingFollowToken || followMode.active) {
    early.actions.length = 0;
    return;
  }
  for (const [key, down] of Object.entries(early.keys || {})) {
    keys[key] = !!down;
  }
  const applyStick = (saved, state, elId, stickId) => {
    if (!saved || !saved.active) return;
    state.active = true;
    state.id = saved.id;
    state.x = saved.x || 0;
    state.y = saved.y || 0;
    const el = $(elId);
    const stick = $(stickId);
    if (el && stick) {
      const max = Math.max(1, el.getBoundingClientRect().width / 2 - 8);
      stick.style.transform = 'translate(calc(-50% + ' +
        (state.x * max) + 'px), calc(-50% + ' + (state.y * max) + 'px))';
    }
  };
  applyStick(early.joysticks && early.joysticks.joystick,
    joy, 'joystick', 'stick');
  applyStick(early.joysticks && early.joysticks.viewJoystick,
    viewJoy, 'viewJoystick', 'viewStick');
  if ((joy.active || viewJoy.active) && tour.active) {
    stopTour('手動操作のため自動巡回を止めました');
  }
  const actions = early.actions.splice(0, early.actions.length);
  for (const id of actions) {
    if (modalIsOpen()) break;
    if (id === 'btnCamera') toggleCamera();
    else if (id === 'btnAvatar') openAvatarSettings();
    else if (id === 'btnPlaceMenu') openPlaceMenu();
    else if (id === 'btnMove') openMoveMenu();
    else if (id === 'btnMyHome') goMyHome();
    else if (id === 'btnHelp') openHelp();
    else if (id === 'btnLogin') openLogin();
  }
}

/* ---------------- ミニマップ ---------------- */
const mm = $('minimap').getContext('2d');
let mmAt = 0;
// 街並みは静止画として一度だけ描き、毎回はプレイヤー等の点だけを
// 重ねる。全敷地の再描画が180ms周期の引っかかりにならないように。
let mmStatic = null;
let mmStaticKey = '';
function drawMinimap(t) {
  if (t - mmAt < 180) return;
  mmAt = t;
  const S = 132, c = S / 2;
  const sx = (S - 14) / (TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX);
  const sz = (S - 14) / (TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ);
  const mx = (x) => c + (x - (TOWN_BOUNDS.minX + TOWN_BOUNDS.maxX) / 2) * sx;
  const mz = (z) => c + (z - (TOWN_BOUNDS.minZ + TOWN_BOUNDS.maxZ) / 2) * sz;
  const occupiedKey = TOWN_PLOTS
    .map((plot) => state.rooms[plot.id].occupied ? '1' : '0').join('');
  if (!mmStatic || mmStaticKey !== occupiedKey) {
    mmStaticKey = occupiedKey;
    mmStatic = document.createElement('canvas');
    mmStatic.width = S; mmStatic.height = S;
    const g = mmStatic.getContext('2d');
    g.fillStyle = 'rgba(255,251,243,.92)';
    g.beginPath(); g.arc(c, c, S / 2 - 2, 0, 7); g.fill();
    g.save();
    g.beginPath(); g.arc(c, c, S / 2 - 2, 0, 7); g.clip();
    g.fillStyle = '#b7dc9d'; g.fillRect(0, 0, S, S);
    for (const area of TOWN_EXPANSION_AREAS) {
      g.fillStyle = '#cfe8c0';
      g.fillRect(mx(area.x - area.w / 2), mz(area.z - area.d / 2),
        area.w * sx, area.d * sz);
    }
    for (const st of TOWN_STREETS) {
      const rw = st.roadWidth || 6.4;
      g.fillStyle = st.name === '中央通り' ? '#f3dfae' : '#d8d2c6';
      g.fillRect(mx(TOWN_BOUNDS.minX), mz(st.z - rw / 2),
        (TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX) * sx, rw * sz);
    }
    g.fillStyle = '#9fce82';
    g.fillRect(mx(TOWN_PLAZA.x - TOWN_PLAZA.halfX),
      mz(TOWN_PLAZA.z - TOWN_PLAZA.halfZ),
      TOWN_PLAZA.halfX * 2 * sx, TOWN_PLAZA.halfZ * 2 * sz);
    g.fillStyle = '#8ec9e8';
    g.beginPath(); g.arc(mx(TOWN_PLAZA.x), mz(TOWN_PLAZA.z),
      3.15 * sx, 0, 7); g.fill();
    for (const plot of TOWN_PLOTS) {
      const lotTopZ = plot.z - plot.front.z * plot.lotBack;
      g.fillStyle = '#cfe8b8';
      g.fillRect(mx(plot.x - plot.lotWidth / 2),
        mz(Math.min(lotTopZ, plot.z + plot.front.z * plot.lotFront)),
        plot.lotWidth * sx, plot.lotDepth * sz);
      g.fillStyle = state.rooms[plot.id].occupied ? '#e07856' : '#ffffff';
      const mmShape = houseShapeOf(state.rooms[plot.id]);
      const houseCenterZ = plot.z + plot.front.z * (4 - mmShape.depth / 2);
      g.fillRect(mx(plot.x - mmShape.width / 2),
        mz(houseCenterZ - mmShape.depth / 2),
        mmShape.width * sx, mmShape.depth * sz);
    }
    g.fillStyle = '#d97b9b';
    for (const stall of TOWN_STALLS) {
      g.beginPath(); g.arc(mx(stall.x), mz(stall.z), 1.8, 0, 7); g.fill();
    }
    g.restore();
    g.fillStyle = '#2b2438'; g.font = 'bold 11px sans-serif';
    g.textAlign = 'center';
    g.fillText('街', c, 15);
  }
  mm.clearRect(0, 0, S, S);
  mm.drawImage(mmStatic, 0, 0);
  mm.save();
  mm.beginPath(); mm.arc(c, c, S / 2 - 2, 0, 7); mm.clip();
  mm.fillStyle = '#7a5ac8';
  for (const u of remoteUsers.values()) {
    if (u.floor !== TOWN_FLOOR || (u.zone || '') !== presenceZone()) continue;
    // 追従先は赤い現在地マーカーと重なるため、紫の点では二重に出さない。
    if (followMode.active && followMode.target &&
        u.sessionId === followMode.target.sessionId) continue;
    mm.beginPath(); mm.arc(mx(u.pos.x), mz(u.pos.z), 3.4, 0, 7); mm.fill();
  }
  mm.fillStyle = '#5a9e7a';
  for (const npc of npcs) {
    mm.beginPath(); mm.arc(mx(npc.pos.x), mz(npc.pos.z), 3, 0, 7); mm.fill();
  }
  mm.translate(mx(player.pos.x), mz(player.pos.z));
  mm.rotate(Math.atan2(Math.sin(player.yaw), Math.cos(player.yaw)) + Math.PI);
  mm.fillStyle = '#c0392b';
  mm.beginPath(); mm.moveTo(0, -7); mm.lineTo(4.5, 5);
  mm.lineTo(-4.5, 5); mm.closePath(); mm.fill();
  mm.restore();
}

/* ---------------- メインループ ---------------- */
const clock = new THREE.Clock();
let lastShadowUpdateAt = 0;
let healthyFrameCount = 0;
let slowFrameCount = 0;
let lastPixelRatioChangeAt = 0;
// 歩行速度は目標へ滑らかに追いつかせる。入力の入り切りや方向転換で
// 移動量がフレームごとに跳ばないようにする。
const playerVel = new THREE.Vector3();
let lastPlayerPosForVel = null;
let lastLocationCheck = { x: 1e9, z: 1e9, floor: 0, area: '', at: 0 };
function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  const dt = Math.min(rawDt, 0.066);
  frameStats.push(rawDt * 1000);
  // 個別OGP撮影の非同期読み出しの完了確認 (fence のポーリング)。
  // 完了までは通常描画を止めない。
  pollOgpCapture();
  // 移動・視点操作中は解像度を上げない (再確保の瞬間に引っかかる)。
  // 逆にフレーム落ちが続く端末では解像度を下げて歩行を滑らかにする。
  const interactingNow = player.moving || joy.active || viewJoy.active ||
    !!drag || Object.values(keys).some(Boolean);
  if (IS_MOBILE && bootPlayable) {
    healthyFrameCount = rawDt > 0 && rawDt <= 0.02
      ? healthyFrameCount + 1 : 0;
    slowFrameCount = rawDt > 0.034 ? slowFrameCount + 1
      : Math.max(0, slowFrameCount - 2);
    const nowForQuality = performance.now();
    const applyPixelRatio = (next) => {
      adaptivePixelRatio = next;
      renderer.setPixelRatio(Math.min(devicePixelRatio, adaptivePixelRatio));
      renderer.setSize(innerWidth, innerHeight);
      healthyFrameCount = 0;
      slowFrameCount = 0;
      lastPixelRatioChangeAt = nowForQuality;
    };
    if (slowFrameCount >= 60 && adaptivePixelRatio > 1 &&
        nowForQuality - lastPixelRatioChangeAt >= 3000) {
      applyPixelRatio(Math.max(1, adaptivePixelRatio - 0.125));
    } else if (!interactingNow &&
        adaptivePixelRatio < QUALITY.pixelRatioCap &&
        healthyFrameCount >= 90 &&
        nowForQuality - bootPlayableAt >= 3000 &&
        nowForQuality - lastPixelRatioChangeAt >= 2000) {
      applyPixelRatio(Math.min(
        QUALITY.pixelRatioCap, adaptivePixelRatio + 0.125));
    }
  }
  // 順次ロードは毎フレーム少しだけ進める。移動中・操作中は予算を
  // 絞り、重い生成でフレームを落とさない (遠景の先読みは後回し)。
  const interacting = player.moving || joy.active || viewJoy.active ||
    !!drag || Object.values(keys).some(Boolean);
  // アプリ内時間・空・天候・あかり (自動巡回・追従でも追随する)
  updateSky(dt, clock.elapsedTime);
  if (followMode.active) updateFollowInterpolation(dt);
  if (!followMode.active && viewJoy.active) {
    camYaw -= viewJoy.x * dt * 2.4;
    camPitch = clamp(camPitch + viewJoy.y * dt * 1.6, -0.15, 1.15);
  }
  const t = clock.elapsedTime;

  // 入力ベクトル (カメラ基準)
  let ix = 0, iz = 0;
  if (!followMode.active && (keys.w || keys.arrowup)) iz += 1;
  if (!followMode.active && (keys.s || keys.arrowdown)) iz -= 1;
  if (!followMode.active && (keys.a || keys.arrowleft)) ix -= 1;
  if (!followMode.active && (keys.d || keys.arrowright)) ix += 1;
  if (!followMode.active && joy.active) { ix += joy.x; iz += -joy.y; }
  const fwd = new THREE.Vector3(Math.sin(camYawView), 0, Math.cos(camYawView));
  const right = new THREE.Vector3(fwd.z, 0, -fwd.x).multiplyScalar(-1);
  let moveDir = null;
  // スティックの倒し量を速度へ反映する。従来は正規化で常に全速に
  // なり、少し倒しただけで急に歩き出してガクガクしていた。
  let moveMag = 1;
  if (joy.active && !keys.w && !keys.a && !keys.s && !keys.d &&
      !keys.arrowup && !keys.arrowleft && !keys.arrowdown &&
      !keys.arrowright) {
    const len = Math.hypot(joy.x, joy.y);
    moveMag = len < 0.12 ? 0 : Math.min(1, (len - 0.12) / 0.88);
  }
  if ((ix !== 0 || iz !== 0) && moveMag > 0) {
    moveDir = fwd.clone().multiplyScalar(iz).addScaledVector(right, ix);
    if (moveDir.lengthSq() > 0) moveDir.normalize(); else moveDir = null;
  } else if (!followMode.active && tour.active) {
    moveDir = updateTour(dt);
  }
  if (!followMode.active) player.moving = false;
  if (!followMode.active && seatTransition) {
    updateSeatTransition();
    moveDir = null;
  } else if (moveDir && playerEmote.id === 'sit' && !followMode.active) {
    standUp();
    moveDir = null;
  } else if (moveDir && playerEmote.id === 'stand' && !followMode.active) {
    moveDir = null;
  }
  {
    // 移動先へ跳んだ直後は速度を持ち越さない。
    if (lastPlayerPosForVel &&
        player.pos.distanceTo(lastPlayerPosForVel) > 2) {
      playerVel.set(0, 0, 0);
    }
    const targetVel = new THREE.Vector3();
    if (moveDir && !followMode.active) {
      const speed = (keys.shift ? 8 : 4.6) *
        (tour.active && ix === 0 && iz === 0 ? tour.speedFactor : 1) *
        moveMag;
      targetVel.copy(moveDir).multiplyScalar(speed);
    }
    playerVel.lerp(targetVel,
      1 - Math.exp(-dt * (moveDir ? 9 : 12)));
    if (playerVel.lengthSq() > 0.0004 && !followMode.active &&
        !seatTransition) {
      const before = player.pos.clone();
      tryMove(playerVel.clone().multiplyScalar(dt));
      const movedDist = player.pos.distanceTo(before);
      if (movedDist > 0.0001) {
        player.moving = true;
        player.phase += movedDist * 2.1;
        const targetYaw = Math.atan2(playerVel.x, playerVel.z);
        let dy = targetYaw - player.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        player.yaw += dy * (1 - Math.exp(-dt * 12));
      } else {
        // 壁に当たっている間は速度を溜め込まない。
        playerVel.multiplyScalar(Math.exp(-dt * 8));
      }
    }
    lastPlayerPosForVel = player.pos.clone();
  }
  updatePlayerHeight();
  if (player.avatar) {
    player.avatar.position.copy(player.pos);
    player.avatar.rotation.y = player.yaw;
    animateAvatar(player.avatar, player.phase, player.moving, dt, t, currentEmoteForAnim());
  }
  updateNpcs(dt, t);
  updateWalkers(dt, t);
  {
    updateTownInteriors();
    refreshExhibitTextureTiers(performance.now());
    if (townWater) {
      townWater.position.y = 0.64 + Math.sin(performance.now() / 420) * 0.012;
      townWater.rotation.z += dt * 0.12;
    }
    if (townFountain) {
      const fu = townFountain.userData;
      const ft = performance.now() / 1000;
      if (fu.jets) fu.jets.rotation.y = Math.sin(ft * 0.35) * 0.018;
      if (fu.jetMat) fu.jetMat.opacity = 0.66 + Math.sin(ft * 5.2) * 0.08;
      if (fu.upperWater) {
        fu.upperWater.position.y = 2.16 + Math.sin(ft * 2.4) * 0.008;
      }
      (fu.ripples || []).forEach((ripple, i) => {
        const k = ((ft * 0.32 + i / 3) % 1 + 1) % 1;
        const scale = 1 + k * 4.6;
        ripple.scale.set(scale, scale, 1);
        ripple.material.opacity = 0.42 * (1 - k);
      });
    }
  }
  updateRemoteUsers(dt, t);
  updateTownDoors(dt);
  updateSeatButton();

  // 現在地の変化を検知。全屋台・全敷地の走査は、少し動いたときか
  // 階・エリアが変わったときだけ行う。
  const nowForLocation = performance.now();
  const loc = (Math.hypot(player.pos.x - lastLocationCheck.x,
        player.pos.z - lastLocationCheck.z) > 0.35 ||
      player.buildingFloor !== lastLocationCheck.floor ||
      (player.outdoorArea || '') !== lastLocationCheck.area ||
      nowForLocation - lastLocationCheck.at > 600)
    ? detectLocation() : locationInfo;
  if (loc !== locationInfo) {
    lastLocationCheck = { x: player.pos.x, z: player.pos.z,
      floor: player.buildingFloor, area: player.outdoorArea || '',
      at: nowForLocation };
  }
  if (loc.kind !== locationInfo.kind || loc.id !== locationInfo.id || loc.label !== locationInfo.label) {
    locationInfo = loc;
    // 家に入った・出た・階が変わった時点で、その場のものを先頭へ。
    syncLoadContextFromLocation('location-change');
    renderRoomPanel();
    updateBgmForLocation();
  }

  // カメラ
  updateCameraView(dt);
  updateBubbles();
  drawMinimap(performance.now());
  const nowMs = performance.now();
  // 影の再描画は周期的な引っかかりになるため、歩行・視点操作中は
  // 間隔を空ける。静止時は従来どおり細かく更新する。
  if (!avatarSettingsOpen &&
      nowMs - lastShadowUpdateAt >= (interacting ? 450 : 150)) {
    renderer.shadowMap.needsUpdate = true;
    lastShadowUpdateAt = nowMs;
  }
  if (!avatarSettingsOpen) renderer.render(scene, camera);

  if (seasonalLightMat && seasonalStage === 'christmas') {
    seasonalLightMat.opacity = 0.84 + Math.sin(nowMs / 420) * 0.14;
  }
  if (nowMs - seasonalStageCheckedAt >= 20000) {
    seasonalStageCheckedAt = nowMs;
    maybeRefreshSeasonalStage('date-boundary');
  }
  // ロードのために動かない機能があっては本末転倒。入力・カメラ・
  // 描画を終えてから少しだけ進める。背景素材は移動・視点・ボタン・
  // メニュー操作中とモーダル表示中に止めるが、今の文脈で先頭へ
  // 繰り上げたもの（入った家の中、開いた編集画面の本体など）は
  // 移動中・モーダル中でも1単位だけ進める。
  if (avatarSettingsOpen && nowMs >= operationPriorityUntil) {
    // 設定画面のサンプルだけを1つずつ進める (裏側は集中モードで停止中)。
    // 部位ボタン等の操作直後はサンプル生成より入力を優先する。
    assetQueue.pump(IS_MOBILE ? 5 : 7, { maxSteps: 1, maxStarts: 1 });
  } else if (bootPlayable &&
      (assetQueue.hasContextWork() ||
       (nowMs - bootPlayableAt >= 700 && !interacting && !modalIsOpen() &&
        nowMs >= operationPriorityUntil))) {
    const backgroundOnly = !interacting && !modalIsOpen() &&
      nowMs >= operationPriorityUntil;
    // 静止時は同じ時間予算の中で小さい生成単位をまとめて進める。
    // 予算を超えたら pump 側で止まるため、操作中・モーダル中の
    // 1単位制限とは分けて、必要な読み込みだけを早く終わらせる。
    // 既にフレームが落ちている最中は背景生成を重ねない。
    if (!interacting || rawDt <= 0.025) {
      assetQueue.pump(IS_MOBILE ? (interacting ? 0.8 : 1.2) : 2, {
        maxSteps: backgroundOnly ? 24 : 1,
        maxStarts: backgroundOnly ? 4 : 1,
      });
    }
  }
}

// 読み込みをフレームレートに連動させないための実時間ドライバ。
// animate 内の pump は描画フレームごとにしか回らないため、低fpsの
// 端末では読み込み自体も遅くなる悪循環があった。rAF とは別の
// 周期 (120ms) でも pump し、1回分の予算は前回からの経過時間に
// 比例させる (上限 10ms)。メインスレッドの占有は周期あたり
// 予算分までに限られ、描画や操作を長時間塞がない。
// 操作中・モーダル中は文脈先頭のものだけを少し進める (animate 側と
// 同じ方針)。ログイン切り替え中・裏側タブでは進めない。
let queueRealtimeLastAt = 0;
function pumpQueueRealtime() {
  if (!bootPlayable || loginLoadPaused() || assetQueue.paused) return;
  if (typeof document !== 'undefined' && document.hidden) return;
  const now = performance.now();
  const elapsed = queueRealtimeLastAt > 0
    ? now - queueRealtimeLastAt : 120;
  queueRealtimeLastAt = now;
  if (avatarSettingsOpen) {
    assetQueue.pump(IS_MOBILE ? 5 : 7, { maxSteps: 1, maxStarts: 1 });
    return;
  }
  if (!assetQueue.busy) return;
  const interacting = player.moving || joy.active || viewJoy.active ||
    !!drag || Object.values(keys).some(Boolean);
  const contextOnly = interacting || modalIsOpen() ||
    now < operationPriorityUntil;
  if (contextOnly && !assetQueue.hasContextWork()) return;
  const budget = Math.min(10, Math.max(2, elapsed / 12));
  assetQueue.pump(budget, {
    maxSteps: contextOnly ? 4 : 32,
    maxStarts: contextOnly ? 2 : 8,
  });
}
setInterval(pumpQueueRealtime, 120);


/* ---------------- ログイン (任意。未ログインでも閲覧可) ----------------
   未ログイン: 名前・色・表示情報はローカル保存。
   ログイン中: DB (/api/profile) の個人設定が優先される。 */
let authUser = readJsonKey(AUTH_KEY);
// ユーザー情報として表示する名前はプレイヤー名だけ。旧版で保存された
// 実名らしき name/displayName は端末保存からも消す。
if (authUser && (authUser.email || authUser.playerName == null)) {
  delete authUser.email;
  if (authUser.playerName == null) { delete authUser.name; delete authUser.displayName; }
  writeJsonKey(AUTH_KEY, authUser);
}
function playerName() {
  return state.avatar && state.avatar.nameCustom
    ? String(state.avatar.name || '').trim() : '';
}
function updateLoginButtonTitle() {
  const btn = $('btnLogin');
  if (!btn) return;
  btn.title = authUser
    ? ('ログイン中' + (playerName() ? ': ' + playerName() : '（プレイヤー名未設定）') +
      (authUser.superuser ? '（スーパーユーザー）' : ''))
    : 'ログイン（任意）';
}
let authSessionExpired = false;
if (authUser) setAuthUser(authUser);
let pendingAppleCredential = '';
function setAuthUser(u) {
  const previousToken = authUser && authUser.sessionToken ? authUser.sessionToken : '';
  const nextToken = u && u.sessionToken ? u.sessionToken : '';
  if (previousToken !== nextToken) {
    authGeneration += 1;
    pendingFollowToken = '';
    pendingFollowAuthToken = '';
  }
  if (u && u.playerName == null) { delete u.name; delete u.displayName; }
  authUser = u;
  writeJsonKey(AUTH_KEY, u);
  $('btnLogin').innerHTML = u ? ICONS.personCheck : ICONS.person;
  updateLoginButtonTitle();
  const homeBtn = $('btnMyHome');
  if (homeBtn) {
    const roomId = myHouseRoomId();
    homeBtn.title = roomId ? '自分の家へ'
      : (u && u.needsHouse ? '地図から空き家を選んで家を持つ' : 'ログインして家を持つ');
    homeBtn.setAttribute('aria-label', homeBtn.title);
  }
  // ログイン状態が変わったら、家具ボタンの表示もその場で合わせる。
  try { renderRoomPanel(); } catch (e) { /* 初期化前は次回表示で合わせる */ }
}
function decodeJwtPayload(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(part))));
  } catch (e) { return null; }
}
// ログイン完了: IDトークンをサーバーで検証してセッションを受け取り、
// DB の個人設定があればそれを優先、無ければ今の姿を DB へ移す。
function applyLocalGuestProfile() {
  const localPersonal = readLocalPersonal(readJsonKey(LS_KEY));
  const guest = normalizePersonal(localPersonal.raw);
  if (!localPersonal.exists || guest.filled) saveLocalPersonal(guest.profile);
  applyPersonal(guest.profile);
  applyVolume();
  refreshPlayerAvatar();
}
async function handleAuthSuccess(data, gate) {
  const switchGate = gate || beginLoginSwitch('auth-success');
  ensureLoginSwitchPaused(switchGate);
  const view = snapshotPlayerView();
  const user = Object.assign({}, data.user, { sessionToken: data.sessionToken });
  setAuthUser(user);
  authSessionExpired = false;
  let profileToSave = null;
  // DBの保存済みプロフィールが正本。応答に無い場合は、同じ端末の
  // アカウント用キャッシュがあればゲストの姿よりそちらを使う。
  const savedProfile = data.profile || readAccountCache(user);
  if (savedProfile) {
    const fromDb = normalizePersonal(savedProfile);
    applyPersonal(fromDb.profile);
    saveAccountCache(user, fromDb.profile);
    if (!data.profile || fromDb.filled) profileToSave = fromDb.profile;
  } else {
    const current = personalFromState();
    // アカウントの表示名 (旧版では実名の可能性) をプレイヤー名にしない。
    // 未設定ならゲスト名のまま、名前設定へ誘導する。
    saveAccountCache(user, current);
    profileToSave = current;
  }
  if (authUser && authUser.sessionToken === data.sessionToken) {
    authUser.playerName = playerName();
    authUser.name = authUser.playerName;
    authUser.displayName = authUser.playerName || null;
    writeJsonKey(AUTH_KEY, authUser);
    updateLoginButtonTitle();
  }
  switchGate.appliedAt = performance.now();
  // 保存済みの名前・姿を最優先で画面へ出す。背景ロードは止めたまま、
  // 自キャラの再生成と提示が終わるまで在室確認・補完保存・
  // 空き家地図を割り込ませない。ただしログイン用ダイアログの終了は
  // 提示待ちにぶら下げない。ログインできた時点で閉じる。
  applyVolume();
  try {
    refreshPlayerAvatar();
  } catch (e) {
    // 再生成で失敗しても名前・姿の切り替えとダイアログ終了を
    // 止めない。次のフレームでもう一度作り直す。
    console.error('avatar refresh after login failed', e);
    switchGate.avatarError = String(e && e.message || e);
    setTimeout(() => { try { refreshPlayerAvatar(); } catch (err) { /* 次の操作で再生成される */ } }, 0);
  }
  switchGate.avatarBuiltAt = performance.now();
  const loginModalCurrent = !!loginModalGeneration &&
    modalStillCurrent(loginModalGeneration);
  if (avatarSettingsOpen && !loginModalCurrent) {
    // キャラメイク中にログインが終わった場合は、開いたまま
    // 保存済みの名前・姿へ切り替える。
    try { openAvatarSettings(); } catch (e) { console.error('avatar settings refresh failed', e); }
  }
  try { renderRoomPanel(); } catch (e) { console.error('room panel refresh failed', e); }
  restorePlayerView(view);
  if (loginModalCurrent) {
    // ログイン用ダイアログがキャラメイク等を置き換えていた場合、
    // 古い開閉フラグで閉じ方を誤らない。
    if (avatarSettingsOpen) setAvatarSettingsFocus(false);
    placeMenuOpen = false;
    closeLoginModalIfCurrent();
    switchGate.dialogClosedAt = performance.now();
  }
  await presentLoginSwitch(switchGate);
  if (isCurrentAuthToken(data.sessionToken)) {
    clearTimeout(multiTimer);
    pollMulti();
    if (profileToSave) putDbProfile(profileToSave, data.sessionToken);
    if (user.needsHouse) {
      const token = data.sessionToken;
      setTimeout(() => {
        if (isCurrentAuthToken(token) && authUser && authUser.needsHouse &&
            !modalIsOpen() && !followMode.active) openHouseMap();
      }, 0);
    }
  }
  return user;
}
let loginInFlight = null;
function completeLogin(provider, credential) {
  if (loginInFlight) return loginInFlight;
  loginInFlight = completeLoginOnce(provider, credential)
    .finally(() => { loginInFlight = null; });
  return loginInFlight;
}
// ログイン応答を無期限に待たない。返らない場合はダイアログに
// 理由を出して再試行できる形にし、姿もログイン前へ戻す。
async function fetchLogin(body) {
  const controller = typeof AbortController !== 'undefined'
    ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), 15000) : 0;
  try {
    const res = await fetch('/api/profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      ...(controller ? { signal: controller.signal } : {}),
    });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch (e) {
    return { status: 0, data: { ok: false,
      reason: e && e.name === 'AbortError' ? 'timeout' : 'network' } };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
async function completeLoginOnce(provider, credential) {
  const claims = decodeJwtPayload(credential);
  if (!claims) {
    showLoginProgress(provider + 'ログインに失敗しました。もう一度お試しください。');
    toast(provider + 'ログインに失敗しました');
    return false;
  }
  const gate = beginLoginSwitch(provider + '-login');
  showLoginProgress(provider + 'でログインしています…');
  // 同じ端末で前にログインした姿がキャッシュにあれば、サーバー応答を
  // 待たずに自キャラへ切り替える。認証自体はサーバー応答で確定し、
  // 失敗したらログイン前の姿へ戻す。
  const profileBefore = personalFromState();
  const viewBefore = snapshotPlayerView();
  const cached = claims.sub
    ? readAccountCacheByKey(provider + ':' + claims.sub) : null;
  let optimistic = false;
  if (cached) {
    try {
      applyPersonal(normalizePersonal(cached).profile);
      applyVolume();
      refreshPlayerAvatar();
      restorePlayerView(viewBefore);
      optimistic = true;
      gate.optimisticAt = performance.now();
    } catch (e) { console.error('cached avatar apply failed', e); }
  }
  const revertOptimistic = () => {
    if (!optimistic) return;
    try {
      applyPersonal(profileBefore);
      applyVolume();
      refreshPlayerAvatar();
      restorePlayerView(viewBefore);
    } catch (e) { console.error('avatar revert failed', e); }
    optimistic = false;
  };
  const { data } = await fetchLogin({ action: 'login', provider, credential });
  if (data.ok && data.sessionToken) {
    try {
      await handleAuthSuccess(data, gate);
    } catch (e) {
      // セッションが発行できているのに画面側の後処理で失敗しても、
      // ダイアログを残さない。
      console.error('login success handling failed', e);
      if (authUser && authUser.sessionToken) {
        closeLoginModalIfCurrent();
        cancelLoginSwitch(gate, 'presented');
        return true;
      }
      revertOptimistic();
      cancelLoginSwitch(gate, 'failed');
      showLoginProgress(provider + 'ログインに失敗しました。もう一度お試しください。');
      toast(provider + 'ログインに失敗しました');
      return false;
    }
  } else if (data.reason === 'no-database') {
    ensureLoginSwitchPaused(gate);
    const view = snapshotPlayerView();
    setAuthUser({ provider, name: '', playerName: '', displayName: null, sub: claims.sub });
    authSessionExpired = true;
    gate.appliedAt = performance.now();
    applyVolume();
    try { refreshPlayerAvatar(); } catch (e) { console.error('avatar refresh failed', e); }
    gate.avatarBuiltAt = performance.now();
    restorePlayerView(view);
    closeLoginModalIfCurrent();
    gate.dialogClosedAt = performance.now();
    await presentLoginSwitch(gate);
  } else {
    revertOptimistic();
    cancelLoginSwitch(gate, 'failed');
    const message = data.reason === 'account-banned'
      ? 'このアカウントはBANされています'
      : data.reason === 'timeout'
        ? provider + 'ログインの応答が返りませんでした。もう一度お試しください。'
        : provider + 'ログインに失敗しました。もう一度お試しください。';
    showLoginProgress(message);
    toast(message);
    return false;
  }
  return true;
}
function completePasswordLogin(loginId, password) {
  if (loginInFlight) return loginInFlight;
  loginInFlight = completePasswordLoginOnce(loginId, password)
    .finally(() => { loginInFlight = null; });
  return loginInFlight;
}
async function completePasswordLoginOnce(loginId, password) {
  const gate = beginLoginSwitch('password-login');
  showLoginProgress('ログインしています…');
  const { status, data } = await fetchLogin(
    { action: 'login-password', loginId, password });
  if (data.ok && data.sessionToken) {
    try {
      await handleAuthSuccess(data, gate);
      return true;
    } catch (e) {
      console.error('login success handling failed', e);
      if (authUser && authUser.sessionToken) {
        closeLoginModalIfCurrent();
        cancelLoginSwitch(gate, 'presented');
        return true;
      }
    }
  }
  cancelLoginSwitch(gate, 'failed');
  const message = status === 429
    ? 'ログイン試行が多すぎます。しばらく待ってください'
    : data.reason === 'timeout'
      ? 'ログインの応答が返りませんでした。もう一度お試しください。'
      : 'IDまたはパスワードが違います';
  showLoginProgress(message);
  toast(message);
  return false;
}
function disableGoogleAutoSelect() {
  const disable = () => {
    try { window.google.accounts.id.disableAutoSelect(); } catch (e) { /* 未初期化時は無視 */ }
  };
  if (window.google && window.google.accounts) { disable(); return; }
  const sc = document.createElement('script');
  sc.src = 'https://accounts.google.com/gsi/client';
  sc.async = true; sc.onload = disable;
  document.head.appendChild(sc);
}
async function logout() {
  const provider = authUser && authUser.provider;
  const token = authUser && authUser.sessionToken;
  const logoutAuthGeneration = authGeneration;
  // ゲストの名前・姿への切り替えを最優先する。サーバー側の
  // セッション失効は全端末へ効くため順序は変えず、応答待ちの
  // 間も背景ロードを止め、応答後に切り替えを提示してから
  // 在室確認を再開する。位置・向き・視点は保つ。
  const gate = beginSwitchGate('logout');
  if (token) {
    try {
      await fetch('/api/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ action: 'logout' }),
      });
    } catch (e) { /* 届かなくても端末側はログアウトする */ }
  }
  // 応答待ちの間にログイン等で世代が変わっていたら、ゲートは
  // その切り替え側が提示まで保つため、ここでは触らない。
  if (logoutAuthGeneration !== authGeneration) return;
  ensureLoginSwitchPaused(gate);
  const view = snapshotPlayerView();
  setAuthUser(null);
  const afterLogoutGeneration = authGeneration;
  if (provider === 'Google') disableGoogleAutoSelect();
  authSessionExpired = false;
  applyLocalGuestProfile();
  gate.appliedAt = performance.now();
  renderRoomPanel();
  restorePlayerView(view);
  await presentSwitchGate(gate);
  if (afterLogoutGeneration === authGeneration) {
    clearTimeout(multiTimer);
    pollMulti();
  }
}
function renderGoogleButton(el, callback) {
  const load = async () => {
    let cfg = {};
    try { cfg = await (await fetch('/api/config')).json(); } catch (e) { cfg = {}; }
    if (!cfg.googleClientId || !el.isConnected) return;
    window.google.accounts.id.initialize({ client_id: cfg.googleClientId, callback });
    window.google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', text: 'signin_with' });
  };
  if (window.google && window.google.accounts) load();
  else {
    const sc = document.createElement('script');
    sc.src = 'https://accounts.google.com/gsi/client';
    sc.async = true; sc.onload = load;
    // 読み込みに失敗したら空白のままにしない。画面を開き直すと
    // 再度読み込みを試みる。
    sc.onerror = () => {
      sc.remove();
      if (el.isConnected) {
        el.textContent = 'Googleログインを読み込めませんでした。' +
          '通信を確認して、この画面を開き直してください。';
      }
    };
    document.head.appendChild(sc);
  }
}
async function authApi(path, body) {
  const requestToken = currentAuthToken();
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: Object.assign(
      { Authorization: 'Bearer ' + requestToken },
      body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!isCurrentAuthToken(requestToken)) {
    return { status: 0, data: { ok: false, reason: 'stale-auth', stale: true } };
  }
  if (res.status === 401) {
    handleAuthInvalid(data.reason || 'login-required', data.followToken || null, requestToken);
  }
  return { status: res.status, data };
}

/* ---- スーパーユーザー: ユーザー管理 ---- */
const accountAdminState = {
  q: '', status: '', google: '', sort: 'created-desc', page: 1, pageSize: 20,
  accounts: [], total: 0, pages: 1, vacantCount: null,
};
const ACCOUNT_STATUS_LABEL = {
  active: '有効', suspended: '停止中', released: '解放済み', banned: 'BAN中',
};
const AUDIT_ACTION_LABEL = {
  issue: 'ID・パスワード発行', reissue: 'パスワード再発行',
  suspend: '権限停止', resume: '再開', release: '家の解放',
  reassign: '家の再割り当て',
  'mcp-issue': 'MCPトークン発行', 'mcp-revoke': 'MCPトークン失効',
  'mcp-set-exhibit': 'MCP展示変更', 'mcp-set-bgm': 'MCP BGM変更',
  'mcp-set-exterior': 'MCP外観変更', 'mcp-set-interior': 'MCP内装変更',
  'mcp-set-furniture': 'MCP家具変更',
  'mcp-set-house-name-sign': 'MCP名前・看板変更',
  'mcp-set-floors': 'MCP階数変更',
  'mcp-apply-note-exhibits': 'MCP note展示差し替え',
  ban: 'BAN（家取り上げ・設定クリア）', unban: 'BAN解除',
  'google-account': 'Googleアカウント作成',
  'google-house-claim': 'Googleログインで家を取得',
};
function formatAdminDate(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v).slice(0, 16).replace('T', ' ');
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
function accountHouseLabel(a) {
  if (a.status === 'released') {
    return '解放済み' + (a.releasedRoomId
      ? '（元・家' + a.releasedRoomId +
        (a.releasedAddress ? ' ' + a.releasedAddress : '') + '）' : '');
  }
  return a.roomId
    ? '家' + a.roomId + (a.address ? ' ' + a.address : '') : '家なし';
}

function mcpConnectionUrl() {
  return location.origin + '/api/mcp';
}
function mcpSetupText(token) {
  return '接続URL: ' + mcpConnectionUrl() + '\n' +
    'Authorization: Bearer ' + token + '\n' +
    JSON.stringify({ mcpServers: { gallery: {
      url: mcpConnectionUrl(),
      headers: { Authorization: 'Bearer ' + token },
    } } }, null, 2);
}
function mcpSetupHtml(token) {
  return '接続URL: ' + escapeHtml(mcpConnectionUrl()) + '<br>' +
    'AI側へは、接続URLとトークンの両方を設定してください。' +
    '<pre class="mcp-setup">' + escapeHtml(mcpSetupText(token)) + '</pre>';
}
async function openAccountAdmin() {
  if (!authUser || !authUser.superuser) { toast('スーパーユーザーだけが使えます'); return; }
  setModalLoadContext('account-admin');
  openModal('ユーザー管理',
    '<form class="edit" id="issueForm">' +
    '<label>プレイヤー名（表示される名前）<input type="text" name="displayName" required maxlength="40"></label>' +
    '<label>メモ（任意。note URLなど）<textarea name="memo" rows="2" maxlength="500"></textarea></label>' +
    '<p class="muted">新規の人へ発行すると、新しいアカウントと空いている家を1つ割り当てます。' +
    'Google・Facebook連携済みなど既にアカウントや家がある人には使わないでください（家が2つになります）。' +
    '既存の人へは、一覧の「ID・パスワード発行（同じ家）」を使ってください。</p>' +
    '<label><input type="checkbox" name="confirmNewPerson" required> 既存アカウントではない、新規の人です</label>' +
    '<div class="btn-row"><button type="submit" class="btn primary">新規の人へID・パスワードを発行して家を割り当てる</button></div>' +
    '<p class="muted" id="issueStatus" role="status"></p></form><div id="issueResult"></div>' +
    '<h3>ユーザー一覧</h3>' +
    '<div class="account-toolbar">' +
    '<label>検索<input type="search" id="acctSearch" placeholder="プレイヤー名・ID・メモ・家・住所" value="' +
      escapeHtml(accountAdminState.q) + '"></label>' +
    '<label>状態<select id="acctStatus">' +
      '<option value="">すべて</option><option value="active">有効</option>' +
      '<option value="suspended">停止中</option><option value="released">解放済み</option><option value="banned">BAN中</option></select></label>' +
    '<label>Google連携<select id="acctGoogle">' +
      '<option value="">すべて</option><option value="linked">連携あり</option>' +
      '<option value="unlinked">連携なし</option></select></label>' +
    '<label>並び替え<select id="acctSort">' +
      '<option value="created-desc">発行日の新しい順</option>' +
      '<option value="created-asc">発行日の古い順</option>' +
      '<option value="login-desc">最終ログイン順</option>' +
      '<option value="name">プレイヤー名順</option><option value="room">家番号順</option></select></label>' +
    '</div>' +
    '<div id="accountSummary" class="muted"></div>' +
    '<div id="accountList">読み込み中…</div>' +
    '<div id="accountPager" class="btn-row"></div>' +
    '<div id="accountDetail"></div>' +
    '<h3>部屋設定MCPトークン</h3>' +
    '<p class="muted">AIから家の設定を操作する専用トークンです。接続URLは ' +
    escapeHtml(mcpConnectionUrl()) + ' です。AI側へ接続URLとトークンの両方を設定します。' +
    '有効なトークンは対象ごとに常に1つだけで、再発行すると古いトークンは使えなくなります。' +
    '全家対象はへろん（スーパーユーザー）だけです。' +
    '一般の入居者は自分の家だけを対象にできます。パスワードやメールは渡しません。' +
    'トークンは発行時に1回だけ表示され、平文は保存されません。</p>' +
    '<form class="edit" id="mcpIssueForm">' +
    '<label>対象<select name="target" id="mcpTarget">' +
    '<option value="superuser">へろん（スーパーユーザー・全家）</option></select></label>' +
    '<p class="muted">みんな自分の家を変更できます。全家を変更できるのはへろんだけです。</p>' +
    '<label>ラベル（任意）<input type="text" name="label" maxlength="80" placeholder="例: note展示更新用"></label>' +
    '<div class="btn-row"><button type="submit" class="btn primary">MCPトークンを発行</button></div>' +
    '</form><div id="mcpIssueResult"></div><div id="mcpTokenList">読み込み中…</div>' +
    '<h3>操作記録</h3>' +
    '<div class="btn-row"><button class="btn" id="btnAuditLog">操作記録を見る</button></div>' +
    '<div id="auditLog"></div>');
  $('acctStatus').value = accountAdminState.status;
  $('acctGoogle').value = accountAdminState.google;
  $('acctSort').value = accountAdminState.sort;
  let searchTimer = 0;
  $('acctSearch').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      accountAdminState.q = e.target.value.trim();
      accountAdminState.page = 1;
      loadAccountList();
    }, 300);
  });
  for (const [id, key] of [['acctStatus', 'status'], ['acctGoogle', 'google'],
      ['acctSort', 'sort']]) {
    $(id).addEventListener('change', (e) => {
      accountAdminState[key] = e.target.value;
      accountAdminState.page = 1;
      loadAccountList();
    });
  }
  $('issueForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const { data } = await authApi('/api/accounts', {
      action: 'issue', confirmNewPerson: fd.get('confirmNewPerson') === 'on',
      displayName: String(fd.get('displayName') || '').trim(),
      memo: String(fd.get('memo') || '').trim(),
    });
    if (!data.ok) {
      const msg = data.reason === 'no-vacancy' ? '空き家がありません。発行できませんでした'
        : data.reason === 'confirm-new-person-required'
          ? '既存アカウントではない新規の人か確認してください。プレイヤー名とメモは残っています'
          : data.reason === 'display-name-required' ? 'プレイヤー名を入力してください'
          : '発行に失敗しました。プレイヤー名とメモは残っています';
      const status = $('issueStatus');
      if (status) status.textContent = msg;
      toast(msg);
      return;
    }
    showIssuedCredential(data);
    e.target.reset();
    accountAdminState.page = 1;
    loadAccountList();
  });
  $('btnAuditLog').addEventListener('click', () => loadAuditLog(1));
  $('mcpIssueForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const target = String(fd.get('target') || 'superuser');
    const { data } = await authApi('/api/accounts', {
      action: 'mcp-issue',
      superuser: target === 'superuser',
      accountId: target === 'superuser' ? undefined : target,
      scope: 'write',
      label: String(fd.get('label') || '').trim(),
    });
    if (!data.ok) { toast('MCPトークンの発行に失敗しました'); return; }
    const el = $('mcpIssueResult');
    el.innerHTML = '<div class="credential-box"><b>この表示は1回だけです。控えてください。</b><br>' +
      'トークン: ' + escapeHtml(data.token) + '<br>' + mcpSetupHtml(data.token) +
      '権限: ' + (data.scope === 'write' ? '設定変更可' : '読むだけ') +
      '／有効期限: なし（失効させるまで使えます）' +
      '<div class="btn-row"><button class="btn primary" id="btnCopyMcpToken">トークンをコピー</button></div></div>';
    $('btnCopyMcpToken').textContent = '接続URLとトークンをコピー';
    $('btnCopyMcpToken').addEventListener('click',
      () => copyText(mcpSetupText(data.token), 'コピーしました'));
    loadMcpTokens();
  });
  loadAccountList();
  loadMcpTokens();
}
async function loadMcpTokens() {
  const el = $('mcpTokenList');
  if (!el) return;
  const { data } = await authApi('/api/accounts?mcpTokens=1', null);
  if (!data.ok) { el.textContent = 'トークン一覧を取得できませんでした'; return; }
  const target = $('mcpTarget');
  if (target && accountAdminState.accounts) {
    const current = target.value;
    target.innerHTML = '<option value="superuser">へろん（スーパーユーザー・全家）</option>' +
      accountAdminState.accounts.filter((a) => a.status === 'active').map((a) =>
        '<option value="' + escapeHtml(a.accountId) + '">' +
        escapeHtml(a.displayName) + '（' + escapeHtml(accountHouseLabel(a)) +
        '）</option>').join('');
    target.value = current;
  }
  if (!data.tokens.length) {
    el.innerHTML = '<p class="muted">発行済みトークンはありません。</p>';
    return;
  }
  el.innerHTML = '<div class="account-list">' + data.tokens.map((t) => {
    const expired = false;
    const state = t.revokedAt ? '失効済み' : expired ? '期限切れ' : '有効';
    return '<div class="account-card"><div class="account-head"><b>' +
      escapeHtml(t.superuser ? 'へろん（スーパーユーザー・全家）'
        : (t.displayName || '不明') + (t.loginId ? ' (' + t.loginId + ')' : '')) +
      '</b><span class="account-badge">' + state + '</span></div>' +
      '<div class="account-meta">' +
      '<span>' + (t.scope === 'write' ? '設定変更可' : '読むだけ') + '</span>' +
      (t.label ? '<span>' + escapeHtml(t.label) + '</span>' : '') +
      '<span>期限: なし</span>' +
      '<span>最終使用: ' + escapeHtml(t.lastUsedAt ? formatAdminDate(t.lastUsedAt) : '未使用') + '</span>' +
      '</div>' +
      (!t.revokedAt && !expired
        ? '<div class="btn-row"><button class="btn danger" data-mcp-revoke="' +
          escapeHtml(t.tokenId) + '">失効させる</button></div>' : '') +
      '</div>';
  }).join('') + '</div>';
  el.querySelectorAll('[data-mcp-revoke]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm('このMCPトークンを失効させますか。')) return;
      const { data: result } = await authApi('/api/accounts', {
        action: 'mcp-revoke', tokenId: btn.dataset.mcpRevoke });
      if (!result.ok) { toast('失効に失敗しました'); return; }
      toast('失効させました');
      loadMcpTokens();
    });
  });
}
function showIssuedCredential(data) {
  const el = $('issueResult');
  if (!el) return;
  const house = accountHouseLabel(data.account);
  const text = 'ID: ' + data.loginId + '\nパスワード: ' + data.password +
    '\n家: ' + house;
  el.innerHTML = '<div class="credential-box"><b>この表示は1回だけです。控えてください。</b><br>' +
    'プレイヤー名: ' + escapeHtml(data.account.displayName) + '<br>' +
    'ID: ' + escapeHtml(data.loginId) + '<br>パスワード: ' + escapeHtml(data.password) + '<br>' +
    '割り当て家: ' + escapeHtml(house) +
    '<div class="btn-row"><button class="btn primary" id="btnCopyCredential">ID・パスワード・家をコピー</button></div></div>';
  $('btnCopyCredential').addEventListener('click', () => copyText(text, 'コピーしました'));
  el.scrollIntoView({ block: 'nearest' });
}
function accountActionButtons(a) {
  let html = '<button class="btn" data-acct="detail" data-id="' +
    escapeHtml(a.accountId) + '">詳細</button>';
  if (a.status !== 'released') {
    html += '<button class="btn" data-acct="reissue" data-id="' +
      escapeHtml(a.accountId) + '">ID・パスワード発行（同じ家）</button>';
    html += a.status === 'active'
      ? '<button class="btn danger" data-acct="suspend" data-id="' +
        escapeHtml(a.accountId) + '">権限停止</button>'
      : '<button class="btn" data-acct="resume" data-id="' +
        escapeHtml(a.accountId) + '">再開</button>';
    html += '<button class="btn danger" data-acct="release" data-id="' +
      escapeHtml(a.accountId) + '">家を解放</button>';
    html += a.status === 'banned'
      ? '<button class="btn" data-acct="unban" data-id="' +
        escapeHtml(a.accountId) + '">BAN解除</button>'
      : '<button class="btn danger" data-acct="ban" data-id="' +
        escapeHtml(a.accountId) + '">BAN</button>';
  }
  html += '<button class="btn" data-acct="reassign" data-id="' +
    escapeHtml(a.accountId) + '">家を再割り当て</button>';
  return html;
}
async function loadAccountList() {
  const el = $('accountList');
  if (!el) return;
  const st = accountAdminState;
  const qs = new URLSearchParams({
    q: st.q, status: st.status, google: st.google, sort: st.sort,
    page: String(st.page), pageSize: String(st.pageSize),
  });
  const { data } = await authApi('/api/accounts?' + qs.toString(), null);
  if (!data.ok) { el.textContent = '一覧を取得できませんでした'; return; }
  st.accounts = data.accounts;
  st.total = data.total;
  st.pages = data.pages;
  st.page = data.page;
  st.vacantCount = data.vacantCount;
  const summary = $('accountSummary');
  if (summary) {
    summary.textContent = '全' + data.total + '件' +
      (data.vacantCount != null ? '／空き家 ' + data.vacantCount + '棟' : '') +
      '（' + data.page + ' / ' + data.pages + 'ページ）';
  }
  if (!data.accounts.length) {
    el.innerHTML = '<p class="muted">条件に合うユーザーがいません。</p>';
  } else {
    el.innerHTML = '<div class="account-list">' + data.accounts.map((a) =>
      '<div class="account-card">' +
      '<div class="account-head"><b>' + escapeHtml(a.displayName) + '</b>' +
      '<span class="account-badge status-' + escapeHtml(a.status) + '">' +
        escapeHtml(ACCOUNT_STATUS_LABEL[a.status] || a.status) + '</span></div>' +
      '<div class="account-meta">' +
      '<span>ID: ' + escapeHtml(a.loginId) + '</span>' +
      '<span>' + escapeHtml(accountHouseLabel(a)) + '</span>' +
      '<span>Google連携: ' + (a.googleLinked ? 'あり' : 'なし') + '</span>' +
      '<span>Facebook連携: ' + (a.facebookLinked ? 'あり' : 'なし') + '</span>' +
      '<span>発行日: ' + escapeHtml(formatAdminDate(a.createdAt)) + '</span>' +
      '<span>最終ログイン: ' +
        escapeHtml(a.lastLoginAt ? formatAdminDate(a.lastLoginAt) : '未ログイン') + '</span>' +
      '</div>' +
      (a.memo ? '<div class="muted account-memo">' + escapeHtml(a.memo) + '</div>' : '') +
      '<div class="btn-row account-actions">' + accountActionButtons(a) + '</div>' +
      '</div>').join('') + '</div>';
  }
  const pager = $('accountPager');
  if (pager) {
    pager.innerHTML =
      '<button class="btn" id="acctPrev"' + (data.page <= 1 ? ' disabled' : '') + '>前へ</button>' +
      '<span class="muted">' + data.page + ' / ' + data.pages + '</span>' +
      '<button class="btn" id="acctNext"' +
        (data.page >= data.pages ? ' disabled' : '') + '>次へ</button>';
    const prev = $('acctPrev');
    const next = $('acctNext');
    if (prev) prev.addEventListener('click', () => {
      accountAdminState.page -= 1; loadAccountList();
    });
    if (next) next.addEventListener('click', () => {
      accountAdminState.page += 1; loadAccountList();
    });
  }
  el.querySelectorAll('[data-acct]').forEach((btn) => {
    btn.addEventListener('click', () => handleAccountAction(btn.dataset.acct, btn.dataset.id));
  });
}
async function handleAccountAction(action, accountId) {
  const account = accountAdminState.accounts.find((a) => a.accountId === accountId);
  const label = account ? account.displayName : '';
  if (action === 'detail' || action === 'reassign') {
    openAccountDetail(accountId, action === 'reassign');
    return;
  }
  if (action === 'suspend' && !window.confirm(label + ' の権限を停止しますか。ログインできなくなります。')) return;
  if (action === 'release' && !window.confirm(
    label + ' の家を解放しますか。展示・BGM・看板は消え、ID/passとGoogle連携も使えなくなります。')) return;
  if (action === 'reissue' && !window.confirm(
    label + ' へID・パスワードを発行しますか。同じアカウント・同じ家のままです。' +
    '旧パスワードと現在のログインは無効になります。')) return;
  if (action === 'resume' && !window.confirm(label + ' の権限を再開しますか。')) return;
  let reason = '';
  if (action === 'ban') {
    if (!window.confirm(label + ' をBANしますか。家を取り上げて空き家に戻し、' +
      '展示・BGM・外観・内装・家具・看板・階数等の設定をクリアします。' +
      '解除しても家と設定は戻りません。')) return;
    reason = window.prompt('BAN理由（記録されます）', '') || '';
  }
  if (action === 'unban' && !window.confirm(
    label + ' のBANを解除しますか。取り上げた家と設定は戻りません。')) return;
  const result = await authApi('/api/accounts', { action, accountId, reason });
  if (!result.data.ok) { toast('処理に失敗しました'); return; }
  if (action === 'reissue') showIssuedCredential(result.data);
  else toast('処理しました');
  loadAccountList();
}
function avatarSummaryText(avatar) {
  if (!avatar) return '未保存';
  const labelOf = (field) => {
    const found = (AVATAR_CATALOG[field] || []).find(([id]) => id === avatar[field]);
    return found ? found[1] : (avatar[field] || '—');
  };
  return [
    labelOf('gender'), '髪: ' + labelOf('hairStyle'),
    '上: ' + labelOf('topStyle'), '下: ' + labelOf('bottomType'),
    '頭: ' + labelOf('headAccessory'), '眼鏡: ' + labelOf('eyewear'),
    '耳: ' + labelOf('earAccessory'), '首: ' + labelOf('neckAccessory'),
    '持ち物: ' + labelOf('carryAccessory'), '靴: ' + labelOf('shoeType'),
    '体型: ' + labelOf('bodyType'),
  ].join('／');
}
function auditEntryHtml(e) {
  const detail = e.detail || {};
  const bits = [];
  if (detail.fromRoomId || detail.toRoomId) {
    bits.push('家' + (detail.fromRoomId || 'なし') + ' → 家' + (detail.toRoomId || 'なし'));
  } else if (detail.roomId) bits.push('家' + detail.roomId);
  if (detail.address) bits.push(detail.address);
  if (detail.toAddress) bits.push(detail.toAddress);
  if (detail.reason) bits.push('理由: ' + detail.reason);
  if (detail.roomId && detail.tool) bits.push('家' + detail.roomId);
  if (detail.noteUrl) bits.push(detail.noteUrl + ' から' + (detail.applied || 0) + '件');
  return '<div class="audit-entry">' +
    '<span class="muted">' + escapeHtml(formatAdminDate(e.createdAt)) + '</span> ' +
    '<b>' + escapeHtml(AUDIT_ACTION_LABEL[e.action] || e.action) + '</b> ' +
    escapeHtml(e.targetDisplayName || '') +
    (e.targetLoginId ? '（' + escapeHtml(e.targetLoginId) + '）' : '') +
    (bits.length ? ' ' + escapeHtml(bits.join(' ')) : '') +
    '<div class="muted">操作者: ' + escapeHtml(e.actor || 'スーパーユーザー') + '</div></div>';
}
async function openAccountDetail(accountId, focusReassign) {
  const el = $('accountDetail');
  if (!el) return;
  el.innerHTML = '<p class="muted">詳細を読み込み中…</p>';
  const { data } = await authApi(
    '/api/accounts?detail=' + encodeURIComponent(accountId), null);
  if (!data.ok) { el.textContent = '詳細を取得できませんでした'; return; }
  const a = data.account;
  const house = data.house;
  const profile = data.profile;
  const vacantOptions = (data.vacantRooms || []).map((r) =>
    '<option value="' + escapeHtml(r.roomId) + '">家' + escapeHtml(r.roomId) +
    ' ' + escapeHtml(r.address) + '</option>').join('');
  el.innerHTML =
    '<div class="account-detail"><h4>' + escapeHtml(a.displayName) + ' の詳細</h4>' +
    '<div class="account-meta">' +
    '<span>ID: ' + escapeHtml(a.loginId) + '</span>' +
    '<span>状態: ' + escapeHtml(ACCOUNT_STATUS_LABEL[a.status] || a.status) + '</span>' +
    '<span>発行日: ' + escapeHtml(formatAdminDate(a.createdAt)) + '</span>' +
    '<span>最終ログイン: ' +
      escapeHtml(a.lastLoginAt ? formatAdminDate(a.lastLoginAt) : '未ログイン') + '</span>' +
    '<span>パスワード変更: ' + escapeHtml(formatAdminDate(a.passwordChangedAt)) + '</span>' +
    '</div>' +
    '<form class="edit" id="accountProfileForm">' +
    '<label>プレイヤー名<input type="text" name="displayName" maxlength="40" ' +
      'placeholder="未設定" value="' +
      escapeHtml(a.playerName || '') + '"></label>' +
    '<label>メモ<textarea name="memo" rows="2" maxlength="500">' +
      escapeHtml(a.memo || '') + '</textarea></label>' +
    '<p class="muted" id="accountProfileStatus" role="status"></p>' +
    '<div class="btn-row"><button type="submit" class="btn primary">' +
    'プレイヤー名とメモを保存</button></div></form>' +
    '<h5>プロフィール</h5><p>' +
    (profile
      ? 'プレイヤー名: ' + escapeHtml(profile.name || '未設定') + '<br>見た目: ' +
        escapeHtml(avatarSummaryText(profile.avatar))
      : 'まだ保存されていません（未ログインの可能性があります）') + '</p>' +
    '<h5>家</h5><p>' +
    (house
      ? escapeHtml('家' + house.roomId + ' ' + house.address) + '<br>' +
        (house.occupied ? '入居中' : '空き扱い') +
        '／名前: ' + escapeHtml(house.name || '—') +
        '／階数: ' + house.floors + '／展示: ' + house.exhibitCount + '点' +
        '／BGM: ' + escapeHtml(house.hasBgm ? (house.bgmTitle || '設定あり') : 'なし')
      : escapeHtml(accountHouseLabel(a))) + '</p>' +
    '<h5>ログイン方法</h5><p>ID・パスワード: ' +
    (a.status === 'released' ? '使用不可（解放済み）' : '使用可') +
    '<br>Google連携: ' + (a.googleLinked ? '連携済み' : '未連携') + '</p>' +
    '<h5>家を再割り当て</h5>' +
    '<p class="muted">入居中の家は展示・BGMごと新しい家へ移ります。解放済みの場合は有効に戻って新しい家が割り当てられます。</p>' +
    '<div class="account-reassign">' +
    '<select id="reassignRoom"><option value="">空き家を自動で選ぶ</option>' +
      vacantOptions + '</select>' +
    '<button class="btn primary" id="btnReassign">再割り当てする</button></div>' +
    '<h5>このユーザーの操作記録</h5>' +
    (data.audit && data.audit.length
      ? data.audit.map(auditEntryHtml).join('')
      : '<p class="muted">記録はまだありません。</p>') +
    '</div>';
  el.scrollIntoView({ block: 'nearest' });
  const profileForm = $('accountProfileForm');
  if (profileForm) profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(profileForm);
    const status = $('accountProfileStatus');
    if (status) status.textContent = '保存しています…';
    const result = await authApi('/api/accounts', {
      action: 'update-profile', accountId,
      displayName: String(fd.get('displayName') || '').trim(),
      memo: String(fd.get('memo') || '').trim(),
    });
    if (!result.data.ok) {
      const msg = result.data.reason === 'display-name-required'
        ? 'プレイヤー名を入力してください' : '保存に失敗しました。入力内容は残っています';
      if (status) status.textContent = msg;
      toast(msg);
      return;
    }
    if (status) status.textContent = '保存しました';
    toast('プレイヤー名とメモを保存しました');
    loadAccountList();
    openAccountDetail(accountId, false);
  });
  const btn = $('btnReassign');
  if (btn) {
    if (focusReassign) btn.focus();
    btn.addEventListener('click', async () => {
      const roomId = $('reassignRoom').value;
      const target = roomId ? '家' + roomId : '空いている家（自動）';
      if (!window.confirm(a.displayName + ' を' + target +
          'へ再割り当てしますか。')) return;
      const result = await authApi('/api/accounts', {
        action: 'reassign', accountId, roomId,
      });
      if (!result.data.ok) {
        toast(result.data.reason === 'no-vacancy' ? '空き家がありません'
          : result.data.reason === 'room-not-vacant' ? 'その家は空いていません'
          : '再割り当てに失敗しました');
        return;
      }
      toast('再割り当てしました: ' + accountHouseLabel(result.data.account));
      loadAccountList();
      openAccountDetail(accountId, false);
    });
  }
}
async function loadAuditLog(page) {
  const el = $('auditLog');
  if (!el) return;
  el.innerHTML = '<p class="muted">読み込み中…</p>';
  const { data } = await authApi(
    '/api/accounts?audit=1&page=' + page + '&pageSize=50', null);
  if (!data.ok) { el.textContent = '操作記録を取得できませんでした'; return; }
  el.innerHTML =
    (data.entries.length
      ? data.entries.map(auditEntryHtml).join('')
      : '<p class="muted">記録はまだありません。</p>') +
    '<div class="btn-row">' +
    '<button class="btn" id="auditPrev"' + (data.page <= 1 ? ' disabled' : '') + '>新しい記録</button>' +
    '<span class="muted">全' + data.total + '件（' + data.page + ' / ' + data.pages + '）</span>' +
    '<button class="btn" id="auditNext"' +
      (data.page >= data.pages ? ' disabled' : '') + '>古い記録</button></div>';
  const prev = $('auditPrev');
  const next = $('auditNext');
  if (prev) prev.addEventListener('click', () => loadAuditLog(page - 1));
  if (next) next.addEventListener('click', () => loadAuditLog(page + 1));
}

/* ---- ログイン画面 ---- */
async function openLogin() {
  placeMenuOpen = false;
  // ログイン画面がキャラメイク等を置き換える場合は、古い開閉フラグを
  // 残さない。ログイン完了時に閉じる対象を取り違えないため。
  if (avatarSettingsOpen) setAvatarSettingsFocus(false);
  setModalLoadContext('login');
  loginModalGeneration = 0;
  if (followMode.active) {
    openModal('追従中',
      '<p>別の端末でログインしたため、この端末は追従・録画モードです。</p>' +
      '<div class="btn-row"><button class="btn primary" id="btnFollowRelogin">追従を終了してログイン</button></div>');
    $('btnFollowRelogin').addEventListener('click', async () => {
      await exitFollowMode('');
      openLogin();
    });
    return;
  }
  if (authUser) {
    const isAccount = !!authUser.accountId;
    let html = '<p>プレイヤー名: ' +
      escapeHtml(playerName() || '未設定') +
      (authUser.superuser ? '（スーパーユーザー）' : '') + '</p>' +
      (playerName() ? '' :
        '<p class="muted">実名は表示されません。プレイヤー名を設定してください。</p>') +
      '<p class="muted">' + escapeHtml(authUser.provider || '') + 'でログイン中' +
      (authUser.superuser ? '。全ての家と屋台を編集できます。' : '') + '</p>';
    if (isAccount) {
      html += '<p>割り当て家: <b>家' + escapeHtml(authUser.roomId || '') + '</b>' +
        '（ID: ' + escapeHtml(authUser.loginId || '') + '）</p>' +
        '<p class="muted">Google連携: ' + (authUser.googleLinked ? '連携済み' : '未連携') + '</p>';
    } else if (!authUser.superuser) {
      html += '<p class="muted">Googleログインでアカウントが作られます。' +
        '家がまだない場合は地図から空き家を選べます。</p>';
    }
    if (authSessionExpired) {
      html += '<p class="muted">名前やアバターを保存するため、もう一度ログインしてください。</p>';
    }
    html += '<div class="btn-row">';
    html += '<button class="btn" id="btnSetPlayerName">プレイヤー名を設定</button>';
    if (authUser.superuser) {
      html += '<button class="btn primary" id="btnAccountAdmin">ユーザー管理</button>';
    }
    if (authUser.needsHouse) {
      html += '<button class="btn primary" id="btnPickHouse">地図から空き家を選ぶ</button>';
    }
    if (isAccount) {
      html += '<button class="btn" id="btnChangePassword">パスワード変更</button>';
      html += authUser.googleLinked
        ? '<button class="btn" id="btnUnlinkGoogle">Google連携を解除</button>'
        : '<span id="linkGoogleBtn"></span>';
      html += authUser.facebookLinked
        ? '<button class="btn" id="btnUnlinkFacebook">Facebook連携を解除</button>'
        : '<button class="btn hidden" id="btnLinkFacebook">Facebookを連携</button>';
    }
    if (authSessionExpired) html += '<button class="btn primary" id="btnRelogin">再ログイン</button>';
    if (isAccount || authUser.superuser) {
      html += '<button class="btn" id="btnMcpReissue">MCPトークンを再発行</button>';
    }
    html += '<button class="btn" id="btnLogout">ログアウト</button></div>' +
      '<div id="mcpOwnResult"></div>' +
      '<p class="muted">MCP接続URL: ' + escapeHtml(mcpConnectionUrl()) +
      '。AI側へ接続URLとトークンの両方を設定してください。' +
      '有効なトークンは常に1つだけで、再発行すると古いトークンは使えなくなります。</p>';
    if (!isAccount && !authUser.superuser && authUser.sessionToken) {
      html += '<h3>ID・パスワードを連携</h3>' +
        '<form class="edit" id="linkPasswordForm">' +
        '<label>ID<input type="text" name="loginId" required autocomplete="username"></label>' +
        '<label>パスワード<input type="password" name="password" required autocomplete="current-password"></label>' +
        '<div class="btn-row"><button type="submit" class="btn primary">連携して家の権限を使う</button></div></form>';
    }
    html += '<p class="muted hidden" id="loginProgress" role="status"></p>';
    const generation = openModal('ログイン中', html);
    loginModalGeneration = generation;
    const setName = $('btnSetPlayerName');
    if (setName) setName.addEventListener('click', openNamePrompt);
    const admin = $('btnAccountAdmin');
    if (admin) admin.addEventListener('click', openAccountAdmin);
    const pick = $('btnPickHouse');
    if (pick) pick.addEventListener('click', openHouseMap);
    const change = $('btnChangePassword');
    if (change) change.addEventListener('click', openChangePassword);
    const unlink = $('btnUnlinkGoogle');
    if (unlink) unlink.addEventListener('click', async () => {
      if (!window.confirm('Google連携を解除しますか。ID・パスワードでは入り続けられます。')) return;
      const { data } = await authApi('/api/profile', { action: 'unlink-google' });
      if (data.ok) {
        setAuthUser(Object.assign({}, authUser, data.user));
        toast('Google連携を解除しました');
        openLogin();
      } else toast('解除に失敗しました');
    });
    const unlinkFb = $('btnUnlinkFacebook');
    if (unlinkFb) unlinkFb.addEventListener('click', async () => {
      if (!window.confirm('Facebook連携を解除しますか。')) return;
      const { data } = await authApi('/api/profile', { action: 'unlink-facebook' });
      if (data.ok) {
        setAuthUser(Object.assign({}, authUser, data.user,
          { sessionToken: authUser.sessionToken }));
        toast('Facebook連携を解除しました');
        openLogin();
      } else toast('解除に失敗しました');
    });
    const linkFb = $('btnLinkFacebook');
    if (linkFb) {
      fetch('/api/config').then((r) => r.json()).then((cfg) => {
        if (cfg.facebookConfigured) linkFb.classList.remove('hidden');
      }).catch(() => {});
      linkFb.addEventListener('click', () => {
        location.href = '/api/facebook?action=start&mode=link&session=' +
          encodeURIComponent(authUser.sessionToken || '');
      });
    }
    const linkBtn = $('linkGoogleBtn');
    if (linkBtn) {
      renderGoogleButton(linkBtn, async (resp) => {
        const { data } = await authApi('/api/profile', {
          action: 'link-google', credential: resp.credential,
        });
        if (data.ok) {
          setAuthUser(Object.assign({}, authUser, data.user));
          toast('Googleアカウントを連携しました');
          openLogin();
        } else {
          toast(data.reason === 'identity-already-linked'
            ? 'そのGoogleアカウントは別のアカウントに連携済みです' : '連携に失敗しました');
        }
      });
    }
    const linkForm = $('linkPasswordForm');
    if (linkForm) linkForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(linkForm);
      const gate = beginLoginSwitch('link-password');
      const { data } = await authApi('/api/profile', {
        action: 'link-password',
        loginId: String(fd.get('loginId') || '').trim(),
        password: String(fd.get('password') || ''),
      });
      if (data.ok && data.sessionToken) {
        showLoginProgress('連携しています…');
        await handleAuthSuccess(data, gate);
        closeLoginModalIfCurrent();
        toast('ID・パスワードを連携しました');
      } else {
        cancelLoginSwitch(gate, 'failed');
        toast(data.reason === 'identity-already-linked'
          ? 'そのGoogleアカウントは別のアカウントに連携済みです' : 'IDまたはパスワードが違います');
      }
    });
    const mcpReissue = $('btnMcpReissue');
    if (mcpReissue) mcpReissue.addEventListener('click', async () => {
      if (!window.confirm('MCPトークンを再発行しますか。古いトークンは使えなくなります。')) return;
      const { data } = await authApi('/api/profile', { action: 'mcp-reissue' });
      const el = $('mcpOwnResult');
      if (!data.ok || !el) { toast('再発行に失敗しました'); return; }
      el.innerHTML = '<div class="credential-box"><b>この表示は1回だけです。</b><br>' +
        'トークン: ' + escapeHtml(data.token) + '<br>' + mcpSetupHtml(data.token) +
        '<div class="btn-row"><button class="btn primary" id="btnCopyOwnMcp">' +
        '接続URLとトークンをコピー</button></div></div>';
      $('btnCopyOwnMcp').addEventListener('click',
        () => copyText(mcpSetupText(data.token), 'コピーしました'));
    });
    $('btnLogout').addEventListener('click', async () => {
      await logout(); closeModal(); toast('ログアウトしました');
    });
    const relogin = $('btnRelogin');
    if (relogin) relogin.addEventListener('click', async () => {
      await logout(); openLogin();
    });
    return;
  }
  // 押したらまず画面を出す。ほかのログイン方法の有無を確かめる
  // 取得が終わるまで、画面自体を待たせない。ID・パスワード欄は
  // 先に出し、取得後は下の欄だけを差し替える (入力中でも消えない)。
  const generation = openModal('ログイン',
    '<p class="muted">ログインしなくても展示室は閲覧できます。' +
    'Googleログインすると地図から空き家を選んで持てます。</p>' +
    '<h3>ID・パスワードでログイン</h3>' +
    '<form class="edit" id="passwordLoginForm">' +
    '<label>ID<input type="text" name="loginId" required autocomplete="username"></label>' +
    '<label>パスワード<input type="password" name="password" required autocomplete="current-password"></label>' +
    '<div class="btn-row"><button type="submit" class="btn primary">ログイン</button></div></form>' +
    '<p class="muted">ID・パスワードをお持ちでない方は、' +
    '<a href="https://note.com/nifty_sheep7386" target="_blank" rel="noopener">へろんのnote</a>' +
    'のDMで、希望するプレイヤー名を添えて申し込んでください。' +
    'こちらでアカウントを作成し、ID・パスワードをお渡しします。</p>' +
    '<div id="loginOtherMethods">' +
    '<p class="muted">ほかのログイン方法を読み込んでいます…</p></div>' +
    '<p class="muted hidden" id="loginProgress" role="status"></p>' +
    '<p class="muted"><a href="/privacy" target="_blank" rel="noopener">プライバシーポリシー</a> ／ ' +
    '<a href="/terms" target="_blank" rel="noopener">利用条件</a></p>');
  loginModalGeneration = generation;
  $('passwordLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (await completePasswordLogin(
      String(fd.get('loginId') || '').trim(), String(fd.get('password') || ''))) {
      closeLoginModalIfCurrent();
      toast('ログインしました');
      if (!modalIsOpen() && !state.avatar.nameCustom &&
          !(authUser && authUser.needsHouse)) openNamePrompt();
    }
  });
  let cfg = {};
  try { cfg = await (await fetch('/api/config')).json(); } catch (e) { cfg = {}; }
  // 読み込み中に閉じられた・別の画面へ移った場合は触らない。
  if (!modalStillCurrent(generation)) return;
  const other = $('loginOtherMethods');
  if (!other) return;
  other.innerHTML =
    (cfg.googleClientId ? '<h3>Googleでログイン</h3><div id="googleBtn" style="margin:10px 0"></div>' +
      '<p class="muted">Googleログインするとアカウントが作られ、空き家を選んで持てます。' +
      '実名やメールアドレスは保存も表示もされません。</p>' : '') +
    (cfg.facebookConfigured
      ? '<h3>Facebookでログイン</h3><div class="btn-row">' +
        '<button class="btn" id="facebookBtn">Facebookでログイン</button></div>' +
        '<p class="muted">Facebookログインでも空き家を選んで持てます。' +
        'メールアドレスや実名は取得も保存もされません。</p>' : '') +
    (cfg.appleClientId ? '<div class="btn-row"><button class="btn" id="appleBtn">Appleでログイン</button></div>' : '');
  if (cfg.googleClientId) {
    renderGoogleButton($('googleBtn'), async (resp) => {
      if (await completeLogin('Google', resp.credential)) {
        closeLoginModalIfCurrent();
        toast('Googleでログインしました');
        if (!modalIsOpen() && !state.avatar.nameCustom &&
            !(authUser && authUser.needsHouse)) openNamePrompt();
      }
    });
  }
  const fbBtn = $('facebookBtn');
  if (fbBtn) fbBtn.addEventListener('click', () => {
    location.href = '/api/facebook?action=start';
  });
  if (cfg.appleClientId) $('appleBtn').addEventListener('click', () => {
    const redirect = cfg.appleRedirectUri || (location.origin + location.pathname);
    const url = 'https://appleid.apple.com/auth/authorize?response_type=code%20id_token' +
      '&response_mode=fragment&scope=name%20email&client_id=' + encodeURIComponent(cfg.appleClientId) +
      '&redirect_uri=' + encodeURIComponent(redirect);
    location.href = url;
  });
}
/* ---- 地図から空き家を選ぶ (Googleログイン後) ---- */
async function openHouseMap() {
  if (!authUser || !authUser.sessionToken) { openLogin(); return; }
  // 押したらまず画面を出す。取得が終わるまで無反応にしない。
  placeMenuOpen = false;
  const generation = openModal('地図から空き家を選ぶ',
    '<p class="muted">空き家の情報を読み込んでいます…</p>');
  setModalLoadContext('house-map');
  let data = { ok: false };
  try {
    data = (await authApi('/api/profile', { action: 'house-map' })).data;
  } catch (e) { data = { ok: false }; }
  if (data.stale) return;
  if (data.ok && data.myRoomId) {
    setAuthUser(Object.assign({}, authUser,
      { roomId: data.myRoomId, needsHouse: false }));
    // 読み込み中に閉じられていたら、画面もお知らせも後から出さない。
    if (!modalStillCurrent(generation)) return;
    closeModal();
    toast('あなたの家は家' + data.myRoomId + 'です');
    return;
  }
  // 読み込み中に閉じられた・別の画面へ移った場合は、後から
  // 地図を勝手に出さない。
  if (!modalStillCurrent(generation)) return;
  if (!data.ok) {
    openModal('地図から空き家を選ぶ',
      '<p>空き家情報を取得できませんでした。通信の状態を確かめて、' +
      'もう一度開いてください。</p>' +
      '<div class="btn-row"><button class="btn primary" ' +
      'id="houseMapClose">閉じる</button></div>');
    $('houseMapClose').addEventListener('click', closeModal);
    return;
  }
  if (!data.vacantCount) {
    openModal('空き家を選ぶ',
      '<p>現在、空き家がありません。地区が増えるか家が空いたら、' +
      'ログイン画面の「地図から空き家を選ぶ」から選べます。</p>');
    return;
  }
  const plots = data.plots;
  const xs = plots.map((x) => x.x), zs = plots.map((x) => x.z);
  const minX = Math.min(...xs) - 8, maxX = Math.max(...xs) + 8;
  const minZ = Math.min(...zs) - 8, maxZ = Math.max(...zs) + 8;
  const W = 640, H = 440;
  const px = (x) => ((x - minX) / (maxX - minX)) * W;
  const pz = (z) => ((z - minZ) / (maxZ - minZ)) * H;
  const streets = [...new Map(plots.map((x) => [x.street, x.z])).entries()];
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" ' +
    'style="width:100%;height:auto;background:#e8f0e2;border-radius:10px" ' +
    'role="img" aria-label="空き家マップ">';
  for (const [name, z] of streets) {
    svg += '<line x1="0" y1="' + pz(z) + '" x2="' + W + '" y2="' + pz(z) +
      '" stroke="#c9c2b4" stroke-width="10"/>' +
      '<text x="6" y="' + (pz(z) - 8) + '" font-size="13" fill="#5a5142">' +
      escapeHtml(name) + '</text>';
  }
  for (const pl of plots) {
    svg += '<g ' + (pl.vacant
      ? 'data-house="' + pl.roomId + '" style="cursor:pointer"' : '') + '>' +
      '<rect x="' + (px(pl.x) - 11) + '" y="' + (pz(pl.z) - 9) +
      '" width="22" height="18" rx="3" fill="' +
      (pl.vacant ? '#7fc97f' : '#b9b3a6') + '" stroke="#5a5142"/>' +
      '<text x="' + px(pl.x) + '" y="' + (pz(pl.z) + 4) +
      '" font-size="10" text-anchor="middle" fill="#26303a">' +
      escapeHtml(pl.roomId) + '</text>' +
      '<title>' + escapeHtml(pl.address) +
      (pl.vacant ? '（空き家）' : '（入居中）') + '</title></g>';
  }
  svg += '</svg>';
  openModal('地図から空き家を選ぶ',
    '<p class="muted">緑が空き家です。選んで確定すると、あなたの家になります（1アカウント1家）。</p>' +
    svg + '<p id="housePickInfo">空き家をタップしてください。</p>' +
    '<div class="btn-row"><button class="btn primary" id="btnClaimHouse" disabled>この家に決める</button></div>');
  let selected = null;
  document.querySelectorAll('[data-house]').forEach((el) => {
    el.addEventListener('click', () => {
      selected = plots.find((x) => x.roomId === el.dataset.house);
      document.querySelectorAll('[data-house] rect').forEach((r) =>
        r.setAttribute('stroke-width', '1'));
      el.querySelector('rect').setAttribute('stroke-width', '3');
      $('housePickInfo').textContent =
        selected.address + '（家' + selected.roomId + '）を選びました。';
      $('btnClaimHouse').disabled = false;
    });
  });
  $('btnClaimHouse').addEventListener('click', async () => {
    if (!selected) return;
    const result = await authApi('/api/profile', {
      action: 'claim-house', roomId: selected.roomId,
    });
    if (result.data.stale) return;
    if (result.data.ok) {
      setAuthUser(Object.assign({}, authUser, result.data.user,
        { sessionToken: authUser.sessionToken }));
      closeModal();
      toast(selected.address + 'があなたの家になりました');
      renderRoomPanel();
    } else if (result.data.reason === 'room-taken') {
      toast('先に決まりました。別の空き家を選んでください。');
      openHouseMap();
    } else if (result.data.reason === 'already-has-room') {
      toast('すでに家を持っています');
      closeModal();
    } else toast('取得に失敗しました');
  });
}
function openChangePassword() {
  setModalLoadContext('change-password');
  openModal('パスワード変更',
    '<form class="edit" id="changePasswordForm">' +
    '<label>現在のパスワード<input type="password" name="current" required autocomplete="current-password"></label>' +
    '<label>新しいパスワード（10文字以上）<input type="password" name="next" required minlength="10" autocomplete="new-password"></label>' +
    '<label>新しいパスワード（確認）<input type="password" name="confirm" required minlength="10" autocomplete="new-password"></label>' +
    '<div class="btn-row"><button type="submit" class="btn primary">変更する</button></div></form>');
  $('changePasswordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (String(fd.get('next')) !== String(fd.get('confirm'))) {
      toast('新しいパスワードが一致しません');
      return;
    }
    const { data } = await authApi('/api/profile', {
      action: 'change-password',
      currentPassword: String(fd.get('current') || ''),
      newPassword: String(fd.get('next') || ''),
    });
    if (data.ok) { closeModal(); toast('パスワードを変更しました'); }
    else toast(data.reason === 'weak-password' ? 'パスワードは10文字以上にしてください'
      : '現在のパスワードが違います');
  });
}
$('btnLogin').addEventListener('click', openLogin);
$('btnFollowUi').addEventListener('click', () => {
  followMode.hideUi = !followMode.hideUi;
  updateFollowBar();
});
$('btnFollowExit').addEventListener('click', () => exitFollowMode('追従を終了しました'));
$('btnFollowLogin').addEventListener('click', async () => {
  await exitFollowMode('');
  openLogin();
});
// Appleログイン戻り (fragment の id_token)。初期化後にサーバー検証する。
// Facebookログイン戻り (fragment)。セッションを受け取り履歴から消す。
let pendingFacebookLogin = null;
(function handleFacebookReturn() {
  if (location.hash.startsWith('#fb=')) {
    try {
      pendingFacebookLogin = JSON.parse(decodeURIComponent(escape(
        atob(location.hash.slice(4).replace(/-/g, '+').replace(/_/g, '/')))));
    } catch (e) { pendingFacebookLogin = null; }
    history.replaceState(null, '', location.pathname + location.search);
  } else if (location.hash.startsWith('#fb_linked=')) {
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => toast('Facebookアカウントを連携しました'), 800);
  } else if (location.hash.startsWith('#fb_error=')) {
    const reason = location.hash.slice(10);
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => toast(reason === 'account-banned'
      ? 'このアカウントはBANされています'
      : reason === 'identity-already-linked'
        ? 'そのFacebookアカウントは別のアカウントに連携済みです'
        : 'Facebookログインに失敗しました'), 800);
  }
})();
(function handleAppleReturn() {
  if (!location.hash.includes('id_token=')) return;
  const params = new URLSearchParams(location.hash.slice(1));
  pendingAppleCredential = params.get('id_token') || '';
  history.replaceState(null, '', location.pathname + location.search);
})();
setAuthUser(authUser);
if (pendingFacebookLogin && pendingFacebookLogin.sessionToken) {
  const fbData = pendingFacebookLogin;
  pendingFacebookLogin = null;
  setTimeout(async () => {
    await handleAuthSuccess({
      sessionToken: fbData.sessionToken, user: fbData.user,
      profile: fbData.profile,
    });
    toast('Facebookでログインしました');
  }, 600);
}

/* ---------------- 計測用 ---------------- */
window.__galleryPerf = {
  quality: QUALITY,
  walkers,
  focusWalker(id) {
    const w = walkers.find((x) => x.def.id === id) || walkers[0];
    if (!w) return null;
    player.pos.set(w.pos.x + Math.sin(w.yaw) * 2.6, 0,
      w.pos.z + Math.cos(w.yaw) * 2.6);
    camYaw = w.yaw + Math.PI;
    camPitch = 0.18;
    camDist = 3.2;
    return { x: w.pos.x, z: w.pos.z, yaw: w.yaw, built: w.built };
  },
  queue: assetQueue,
  loadContext: () => ({ ...loadContext, stats: lastLoadContextStats }),
  queueOrder: (limit) => queueOrderSnapshot(limit || 12),
  weather: () => weatherVisualStats,
  chatVoice: () => ({ ...chatVoiceState }),
  setView: ({ yaw, pitch, dist } = {}) => {
    if (Number.isFinite(yaw)) camYaw = yaw;
    if (Number.isFinite(pitch)) camPitch = pitch;
    if (Number.isFinite(dist)) camDist = dist;
    return { camYaw, camPitch, camDist };
  },
  tapWalker: (id) => tapWalker(walkers.find((x) => x.def.id === id)),
  freezeWalkers: (on) => {
    walkerFrozenSec = on ? nowServerMs() / 1000 : null;
    return walkerFrozenSec;
  },
  setPlayer: ({ x, z, yaw, firstPerson } = {}) => {
    if (Number.isFinite(x) && Number.isFinite(z)) player.pos.set(x, 0, z);
    if (Number.isFinite(yaw)) { player.yaw = yaw; camYaw = yaw; }
    if (typeof firstPerson === 'boolean') setFirstPerson(firstPerson);
    return { pos: player.pos.toArray(), yaw: player.yaw, firstPerson: player.firstPerson };
  },
  walkerState: (id) => {
    const w = walkers.find((x) => x.def.id === id) || walkers[0];
    const part = (name) => {
      const o = w.avatar && w.avatar.getObjectByName(name);
      return o ? { pos: o.position.toArray(), rot: [o.rotation.x, o.rotation.y, o.rotation.z] } : null;
    };
    const at = walkerPositionAt(w.def.route, walkerFrozenSec ?? (nowServerMs() / 1000));
    const eff = w.effectiveAt || at;
    return { id: w.def.id, built: w.built, pos: w.pos.toArray(), yaw: w.yaw,
      moving: eff.moving, phase: eff.phase,
      swing: eff.moving ? Math.sin(eff.phase) : 0,
      tapStopped: !!w.tapStop,
      heartsVisible: w.avatar && w.avatar.userData.hearts
        ? w.avatar.userData.hearts.children.filter((m) => m.visible).length : 0,
      armL: part('armL'), armR: part('armR'),
      footL: part('footL'), footR: part('footR') };
  },
  stage: () => seasonalStageSnapshot(),
  exhibits: (kind, id) => exhibitPreviewStats(kind, id),
  ogpAuto: () => ogpAutoSnapshot(),
  outdoorAreas: (id) => {
    const plot = townPlotById(id);
    return plot ? outdoorAreasOf(state.rooms[id], plot) : [];
  },
  setLocal: (id, x, z, floor, areaKind) => {
    const plot = townPlotById(id);
    const data = state.rooms[id];
    const shape = houseShapeOf(data);
    const f = clamp(Math.trunc(floor) || 1, 1, buildingFloors(data));
    player.buildingFloor = f;
    player.stairBase = null;
    player.outdoorArea = areaKind || '';
    const area = areaKind
      ? outdoorAreasOf(data, plot).find((a) => a.kind === areaKind)
      : null;
    player.pos.copy(plotWorld(plot, x, z,
      area ? area.y : floorBaseY(shape, f)));
    updatePlayerHeight();
    return { pos: player.pos.toArray(), local: plotLocal(plot, player.pos),
      area: player.outdoorArea, floor: player.buildingFloor,
      location: detectLocation() };
  },
  moveWorld: (dx, dz) => {
    const moved = tryMove(new THREE.Vector3(dx, 0, dz));
    updatePlayerHeight();
    return { moved, pos: player.pos.toArray(), area: player.outdoorArea,
      floor: player.buildingFloor, location: detectLocation() };
  },
  clearance: () => ({ visualR: avatarVisualR(), baseR: AVATAR_VISUAL_R }),
  setRoomData: (id, patch) => {
    const data = state.rooms[id];
    if (!data) return null;
    Object.assign(data, patch || {});
    return { id, floors: buildingFloors(data),
      areas: outdoorAreasOf(data, townPlotById(id)) };
  },
  setAvatarCfg: (patch) => {
    state.avatar = Object.assign({}, state.avatar, patch || {});
    refreshPlayerAvatar();
    return { ...state.avatar };
  },
  avatarBounds: () => {
    if (!player.avatar) return null;
    player.avatar.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(player.avatar);
    const c = player.avatar.position;
    return {
      min: box.min.toArray(), max: box.max.toArray(),
      width: box.max.x - box.min.x, depth: box.max.z - box.min.z,
      extentX: Math.max(Math.abs(box.min.x - c.x), Math.abs(box.max.x - c.x)),
      extentZ: Math.max(Math.abs(box.min.z - c.z), Math.abs(box.max.z - c.z)),
    };
  },
  moveLocal: (dx, dz) => {
    const inside = townPlotInside(player.pos);
    const plot = inside ? inside.plot : TOWN_PLOTS[0];
    const a = plotWorld(plot, 0, 0, 0);
    const b = plotWorld(plot, dx, dz, 0);
    const moved = tryMove(new THREE.Vector3(b.x - a.x, 0, b.z - a.z));
    updatePlayerHeight();
    return { moved, pos: player.pos.toArray(),
      local: plotLocal(plot, player.pos), area: player.outdoorArea,
      floor: player.buildingFloor, location: detectLocation() };
  },
  seatState: () => ({
    emote: { ...playerEmote },
    transition: seatTransition ? { ...seatTransition,
      seat: { ...seatTransition.seat } } : null,
    seats: availableSeats().map((seat) => ({ ...seat,
      occupied: seatOccupied(seat.id) })),
    pos: player.pos.toArray(), yaw: player.yaw,
    peers: [...remoteUsers.values()].map((peer) => ({
      name: peer.name, pos: peer.pos.toArray(), emote: peer.emote || null,
    })),
  }),
  sitNearest: () => { sitOnNearestSeat(); return window.__galleryPerf.seatState(); },
  stand: () => { standUp(); return window.__galleryPerf.seatState(); },
  holdSeatTransition: (progress) => {
    if (seatTransition) {
      const held = seatTransition.holdProgress;
      seatTransition.holdProgress = progress == null ? null : clamp(progress, 0, 1);
      const p = progress == null ? (held || 0) : seatTransition.holdProgress;
      seatTransition.startedAt = Date.now() - p * SEAT_TRANSITION_SEC * 1000;
      playerEmote.startedAt = seatTransition.startedAt;
      updateSeatTransition();
    }
    return window.__galleryPerf.seatState();
  },
  cameraState: () => {
    const inside = townPlotInside(player.pos);
    return { pos: camera.position.toArray(), player: player.pos.toArray(),
      dist: camera.position.distanceTo(player.pos.clone().add(new THREE.Vector3(0, 1.55, 0))),
      local: inside ? plotLocal(inside.plot, camera.position) : null,
      area: inside && inside.area ? inside.area.kind : '',
      floor: player.buildingFloor, stairBase: player.stairBase };
  },
  stairState: (id) => {
    const plot = townPlotById(id || (townPlotInside(player.pos) || {}).plot?.id);
    if (!plot) return null;
    const shape = houseShapeOf(state.rooms[plot.id]);
    return { stair: stairGeom(shape), local: plotLocal(plot, player.pos),
      pos: player.pos.toArray(), floor: player.buildingFloor,
      stairBase: player.stairBase, area: player.outdoorArea,
      location: detectLocation() };
  },
  roomState: (id) => {
    const data = state.rooms[id];
    if (!data) return null;
    const shape = houseShapeOf(data);
    return {
      preset: data.exterior && data.exterior.preset,
      floors: buildingFloors(data),
      exhibits: (data.exhibits || []).map((ex) => ({
        title: ex.title, url: ex.url, imageUrl: ex.imageUrl,
        hasDataUrl: !!ex.hasDataUrl, dataUrl: !!ex.dataUrl,
      })),
      furniture: furnitureOf(floorDataOf(data, 1), data, shape),
      interiorFurnitureRaw: data.interior && data.interior.furniture,
    };
  },
  loadScope: () => {
    const tasks = [...assetQueue.pending.values(), ...assetQueue.active.values()];
    const byKind = {};
    let maxDistance = 0;
    for (const task of tasks) {
      const kind = (task.meta && task.meta.kind) || task.kind || '';
      byKind[kind] = (byKind[kind] || 0) + 1;
      if (task.position) {
        maxDistance = Math.max(maxDistance,
          Math.hypot(player.pos.x - task.position.x,
            player.pos.z - task.position.z));
      }
    }
    return {
      pending: assetQueue.pending.size, active: assetQueue.active.size,
      deferred: assetQueue.deferredCount, busy: assetQueue.busy,
      byKind, maxTaskDistance: Math.round(maxDistance * 10) / 10,
      interiorsBuilt: [...townInteriors.keys()],
      interiorsQueued: [...townInteriorQueued],
      cellsBuilt: townCells.filter((c) => c.built).length,
      furnitureBuilt: townCells.filter((c) => c.furnitureBuilt).length,
      seasonalBuilt: seasonalStats ? seasonalStats.builtCells.length : 0,
      pendingTownDetails: pendingTownDetails.length,
      quality: { detailRadius: QUALITY.detailRadius,
        furnitureRadius: QUALITY.furnitureRadius,
        signRadius: QUALITY.signRadius, walkerRadius: QUALITY.walkerRadius },
    };
  },
  avatar: () => ({ ...state.avatar }),
  auth: () => authUser ? {
    accountId: authUser.accountId || '', roomId: authUser.roomId || '',
    needsHouse: !!authUser.needsHouse, superuser: !!authUser.superuser,
    provider: authUser.provider || '',
  } : null,
  location: () => ({ ...locationInfo }),
  followState: () => {
    const targetId = followMode.target && followMode.target.sessionId;
    const targetUser = targetId ? remoteUsers.get(targetId) : null;
    return {
      active: followMode.active, waiting: followMode.waiting,
      localAvatarVisible: !!(player.avatar && player.avatar.visible),
      targetSessionId: targetId || '',
      targetName: targetUser ? targetUser.name : '',
      targetAvatarVisible: !!(targetUser && targetUser.avatar &&
        targetUser.avatar.visible),
      targetAvatarCount: targetId
        ? [...remoteUsers.values()].filter((u) => u.sessionId === targetId).length
        : 0,
      firstPerson: player.firstPerson,
      pos: player.pos.toArray(),
      targetPos: targetUser ? targetUser.pos.toArray() : null,
    };
  },
  loginSwitch: () => lastLoginSwitchStats,
  switchGate: () => lastLoginSwitchStats,
  playerView: () => ({
    pos: [player.pos.x, player.pos.y, player.pos.z],
    yaw: player.yaw,
    buildingFloor: player.buildingFloor,
    firstPerson: player.firstPerson,
    camYaw,
    camPitch,
    camDist,
    avatarName: state.avatar.name,
  }),
  frames: () => frameStats.summary(),
  placementState: () => furniturePlacement ? {
    mode: furniturePlacement.mode,
    item: { ...furniturePlacement.item },
    reason: furniturePlacement.reason,
    floor: furniturePlacement.floor,
    local: plotLocal(furniturePlacement.plot, player.pos),
  } : null,
  openEditForTest: (id, floor) => {
    authUser = { accountId: 'test', roomId: id, superuser: true, sessionToken: 'test' };
    renderRoomPanel();
    return openEdit('room', id, floor || 1);
  },
  updateCamera: (dt) => { updateCameraView(dt == null ? 1 / 60 : dt); return camera.position.toArray(); },
  manifest: ASSET_MANIFEST,
  counts() {
    let objects = 0, meshes = 0, instancedMeshes = 0, instances = 0;
    let triangles = 0;
    scene.traverse((o) => {
      objects++;
      if (o.isMesh) {
        meshes++;
        const geo = o.geometry;
        const tri = geo && geo.index ? geo.index.count / 3
          : geo && geo.attributes.position ? geo.attributes.position.count / 3 : 0;
        if (o.isInstancedMesh) {
          instancedMeshes++;
          instances += o.count;
          triangles += tri * o.count;
        } else triangles += tri;
      }
    });
    return {
      objects, meshes, instancedMeshes, instances,
      triangles: Math.round(triangles),
      drawCalls: renderer.info.render.calls,
      rendererTriangles: renderer.info.render.triangles,
      textures: renderer.info.memory.textures,
      geometries: renderer.info.memory.geometries,
      pixelRatio: renderer.getPixelRatio(),
      canvas: [renderer.domElement.width, renderer.domElement.height],
      interiors: townInteriors.size,
      cellsBuilt: townCells.filter((c) => c.built).length,
      cellsTotal: townCells.length,
      housesBuilt: townCells.filter((c) => c.built)
        .reduce((sum, c) => sum + c.plots.length, 0),
      pendingTownDetails: pendingTownDetails.length,
      furnitureBuilt: townCells.filter((c) => c.furnitureBuilt).length,
      doors: townDoors.length,
      clickables: clickables.length,
      surface: surfaceCacheStats(),
      textTextures: textTextureCache.size,
      queue: assetQueue.summary(),
    };
  },
};

/* ---------------- 個別OGPの自動撮影・登録 ----------------
   撮影ステージの手作業ボタンを通常運用では不要にするための
   自動化。サーバー側では描画できない (描画はクライアントの
   Three.js だけ) ため、オーナーが自分の家を開いている間に、
   そのクライアントが裏で撮影して登録する。
   - 自分の家に入っていて未登録なら、自動で撮影・登録する。
   - 配置 (展示・内装・家具・階構成) を保存したら撮り直す。
   - MCP等でクライアント不在の間に変わった配置は、サーバーが
     保持する撮影時ハッシュ (ogpHash) と現在の配置ハッシュの
     不一致で検知し、次に家を開いたときに撮り直す。
   撮影は固定の標準視点 (1階・入口側から展示壁を見渡す位置) を
   オフスクリーンへ描く。本人の画面・視点には触らない。処理は
   展示プレビューの読み込みが落ち着いてから、操作の合間に
   1回だけ行い、失敗しても間隔を空けて上限回数までしか
   再試行しない (重さ対策と矛盾させない)。
   短い入室でも登録まで届くよう、未登録の家はプレビューの
   落ち着きを長く待たずに仮撮影で先に登録し、落ち着いた後に
   本撮影で差し替える。再試行の上限は「家に入り直すたび」に
   数え直す (セッション通算で諦めない)。どの条件で止まったかは
   ogpAuto.lastGate に残し、スナップショットで追えるようにする。
   画素の読み出しは WebGL2 の非同期方式 (PIXEL_PACK_BUFFER +
   fenceSync) で数フレームに分けて行い、撮影の瞬間も移動・
   視点操作を止めない。非同期が使えない環境では同期読み出しに
   落ちるが、その場合はプレイヤーが静止しているときだけ
   撮影する。撮影パイプラインの版は配置ハッシュの接頭辞
   (現在 v2-) で表し、旧版の登録はサーバー側で未登録扱いに
   なる (デプロイと同時に旧画像は出なくなり、撮り直される)。
   個別OGPは家ごとに1枚だけを保持し、撮り直しは常に上書き
   (履歴は残さない)。 */
const OGP_AUTO_W = 1200;
const OGP_AUTO_H = 630;
const OGP_AUTO_INTERVAL_MS = 4000;
const OGP_AUTO_SETTLE_LIMIT_MS = 30000;
// 未登録の家の仮撮影までの待ち。内装が組み上がっていれば、
// プレビューが仮画像でも先に登録してしまう (後で差し替える)。
const OGP_AUTO_PROVISIONAL_WAIT_MS = 8000;
const OGP_AUTO_MAX_ATTEMPTS = 3;
const ogpAuto = {
  inFlight: false,
  forceRoom: '',
  targetKey: '',
  attempts: 0,
  nextTryAt: 0,
  waitKey: '',
  waitSince: 0,
  lastRegisteredHash: '',
  lastError: '',
  // 仮撮影で登録した配置ハッシュ。プレビューが落ち着いたら
  // 本撮影で差し替える対象であることを覚えておく。
  provisionalHash: '',
  // 最後に止まった条件 (どの門で戻ったか)。'captured' は撮影実行。
  lastGate: '',
  lastAttemptAt: 0,
  lastSuccessAt: 0,
  entries: 0,
  insideOwn: false,
  // 直近の撮影の読み出し実績 (方式・待ちフレーム数・待ち時間・
  // 待ちの間の最長フレーム間隔)。撮影が操作を止めていないかの
  // 切り分けに使う (__galleryPerf.ogpAuto() で読める)。
  capture: null,
};
function ogpAutoSnapshot() {
  return { ...ogpAuto, nowMs: Math.round(performance.now()) };
}
// 配置の同一性を比べるための安定ハッシュ (cyrb53)。
// 展示の画像本体やBGM本体のような重い文字列は含めず、有無と
// 長さだけを見る (毎回本体まで読むと重くなるため)。自分の保存
// 経由の差し替えは、ハッシュが同じでも保存フック側で撮り直し
// を予約するので、本体差分を取りこぼさない。
function ogpHash53(str, seed = 0) {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0, ch; i < str.length; i++) {
    ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') +
    (h1 >>> 0).toString(16).padStart(8, '0');
}
function ogpFloorSignature(fd, room) {
  if (!fd || typeof fd !== 'object') return null;
  const interior = fd.interior && typeof fd.interior === 'object'
    ? fd.interior : {};
  let furniture = [];
  try {
    furniture = furnitureOf(fd, room, houseShapeOf(room)).map((it) => [
      it.id, it.variant || '',
      Math.round((it.x || 0) * 100) / 100,
      Math.round((it.z || 0) * 100) / 100,
      Math.round((it.ry || 0) * 1000) / 1000,
    ]);
  } catch (e) { furniture = []; }
  return {
    floorMaterial: interior.floorMaterial || '',
    wallMaterial: interior.wallMaterial || '',
    furniture,
    exhibits: (Array.isArray(fd.exhibits) ? fd.exhibits : []).map((ex) => [
      (ex && ex.title) || '', (ex && ex.url) || '',
      (ex && ex.imageUrl) || '', (ex && ex.color) || '',
      ex && ex.dataUrl ? ex.dataUrl.length : 0,
      ex && ex.hasDataUrl ? 1 : 0,
    ]),
  };
}
function ogpLayoutHash(room) {
  if (!room) return '';
  const building = normalizeBuilding(room.building);
  const floors = {};
  for (let f = 1; f <= building.floors; f++) {
    floors[f] = ogpFloorSignature(floorDataOf(room, f), room);
  }
  const signature = {
    occupied: room.occupied === true,
    wallColor: room.wallColor || '',
    floorsCount: building.floors,
    floors,
  };
  return 'v2-' + ogpHash53(JSON.stringify(signature));
}
// 1階の展示プレビューが実物まで読み終わっているか。枠が1つも
// 無い (内装がまだ組み上がっていない) 間は未完了として待つ。
// 取得失敗の枠は仮画像のまま撮影対象に含める (永久に待たない)。
function ogpExhibitsSettled(roomId) {
  let seen = 0;
  for (const fs of exhibitPreviewFrames) {
    const ref = (fs && fs.ref) || {};
    if (ref.kind !== 'room' || String(ref.id) !== String(roomId)) continue;
    if ((ref.floor || 1) !== 1) continue;
    if (!exhibitFrameInScene(fs)) continue;
    const ex = currentExhibitForRef(ref) || fs.exhibit;
    if (!ex || !exhibitHasContent(ex)) continue;
    seen++;
    if (!fs.loaded && !fs.failed) return false;
  }
  return seen > 0;
}
// 固定の標準視点で1階の内観をオフスクリーン (レンダー
// ターゲット) へ描く。本人のカメラは一切動かさない。人物は
// 撮影の間だけ隠す (自分の家の中に写り込まないように)。
// 描いた画素の読み出しは ogpCapturePixels が担当する。
function ogpCaptureRender(roomId, samples) {
  const plot = townPlotById(roomId);
  const data = state.rooms[roomId];
  if (!plot || !data) return null;
  const shape = houseShapeOf(data);
  const baseY = floorBaseY(shape, 1);
  const camPos = plotWorld(plot, 0, HOUSE_FRONT_Z + 3.4, baseY + 1.55);
  const camTarget = plotWorld(plot, 0,
    HOUSE_FRONT_Z + shape.depth - 0.5, baseY + 1.3);
  const cam = new THREE.PerspectiveCamera(
    55, OGP_AUTO_W / OGP_AUTO_H, 0.1, 300);
  cam.position.copy(camPos);
  cam.lookAt(camTarget);
  const hidden = [];
  const hideAvatar = (obj) => {
    if (obj && obj.visible) { obj.visible = false; hidden.push(obj); }
  };
  hideAvatar(player.avatar);
  for (const npc of npcs) hideAvatar(npc.avatar);
  for (const walker of walkers) hideAvatar(walker.avatar);
  for (const user of remoteUsers.values()) hideAvatar(user.avatar);
  const rt = new THREE.WebGLRenderTarget(OGP_AUTO_W, OGP_AUTO_H);
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  if (samples) rt.samples = samples;
  try {
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
  } catch (e) {
    try { renderer.setRenderTarget(null); } catch (err) { /* 復帰済み */ }
    try { rt.dispose(); } catch (err) { /* 無視 */ }
    throw e;
  } finally {
    for (const obj of hidden) obj.visible = true;
  }
  return rt;
}
// WebGL2 の非同期読み出し (PIXEL_PACK_BUFFER + fenceSync) が
// 使えるか。同期読み出しは描画完了待ちでメインスレッドを止める
// ため、使える環境では必ずこちらを使う。
let ogpAsyncSupport = null;
function ogpAsyncReadbackAvailable() {
  if (ogpAsyncSupport !== null) return ogpAsyncSupport;
  ogpAsyncSupport = false;
  try {
    const gl = renderer && renderer.getContext
      ? renderer.getContext() : null;
    ogpAsyncSupport = !!gl &&
      typeof WebGL2RenderingContext !== 'undefined' &&
      gl instanceof WebGL2RenderingContext &&
      typeof gl.fenceSync === 'function' &&
      typeof gl.clientWaitSync === 'function' &&
      typeof gl.getBufferSubData === 'function';
  } catch (e) { ogpAsyncSupport = false; }
  return ogpAsyncSupport;
}
// 非同期読み出しの発行。レンダーターゲットから PIXEL_PACK_BUFFER
// へ readPixels を発行し、fence を立てる。完了確認は
// pollOgpCapture が毎フレーム少しずつ行い、その間も通常描画と
// 操作は止まらない。発行に失敗したら null (呼び出し側が同期
// 読み出しへフォールバックする)。
function ogpIssueAsyncReadback(rt) {
  const gl = renderer.getContext();
  const props = renderer.properties.get(rt);
  const fb = props && props.__webglFramebuffer;
  if (!fb) return null;
  const byteSize = OGP_AUTO_W * OGP_AUTO_H * 4;
  const pbo = gl.createBuffer();
  if (!pbo) return null;
  let fence = null;
  try {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, byteSize, gl.STREAM_READ);
    gl.readPixels(0, 0, OGP_AUTO_W, OGP_AUTO_H,
      gl.RGBA, gl.UNSIGNED_BYTE, 0);
    fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) throw new Error('fenceSync failed');
    gl.flush();
  } catch (e) {
    try { if (fence) gl.deleteSync(fence); } catch (err) { /* 無視 */ }
    try { gl.deleteBuffer(pbo); } catch (err) { /* 無視 */ }
    return null;
  } finally {
    try { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); } catch (e) { /* 無視 */ }
    try { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); } catch (e) { /* 無視 */ }
  }
  return {
    gl, rt, pbo, fence,
    pixels: new Uint8Array(byteSize),
    startedAt: performance.now(), lastPollAt: performance.now(),
    frames: 0, maxFrameMs: 0, longFrames: 0, resolve: null,
  };
}
// 読み出し待ちの撮影ジョブは同時に1つだけ (自動撮影の inFlight
// ゲートと合わせて二重に走らない)。
let ogpCaptureJob = null;
const OGP_CAPTURE_TIMEOUT_MS = 20000;
function finishOgpCaptureJob(pixels) {
  const job = ogpCaptureJob;
  if (!job) return;
  ogpCaptureJob = null;
  try { job.gl.deleteBuffer(job.pbo); } catch (e) { /* 無視 */ }
  try { job.gl.deleteSync(job.fence); } catch (e) { /* 無視 */ }
  try { job.rt.dispose(); } catch (e) { /* 無視 */ }
  ogpAuto.capture = {
    method: 'async-gl2',
    waitFrames: job.frames,
    waitMs: Math.round(performance.now() - job.startedAt),
    maxFrameMs: Math.round(job.maxFrameMs * 10) / 10,
    longFrames: job.longFrames,
    at: Date.now(),
  };
  const resolve = job.resolve;
  job.resolve = null;
  if (resolve) resolve(pixels);
}
// 毎フレーム animate から呼ぶ。fence の完了をタイムアウト0で
// 確認するだけなので、完了までは通常描画を止めない。完了したら
// バッファから画素を取り出してジョブを終える。
function pollOgpCapture() {
  const job = ogpCaptureJob;
  if (!job) return;
  const now = performance.now();
  const frameMs = now - job.lastPollAt;
  job.lastPollAt = now;
  job.frames++;
  if (frameMs > job.maxFrameMs) job.maxFrameMs = frameMs;
  if (frameMs > 50) job.longFrames++;
  const gl = job.gl;
  let status = gl.TIMEOUT_EXPIRED;
  try {
    status = gl.clientWaitSync(job.fence, 0, 0);
  } catch (e) {
    finishOgpCaptureJob(null);
    return;
  }
  if (status === gl.ALREADY_SIGNALED ||
      status === gl.CONDITION_SATISFIED) {
    let pixels = null;
    try {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, job.pbo);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, job.pixels);
      pixels = job.pixels;
    } catch (e) { pixels = null; }
    try { gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); } catch (e) { /* 無視 */ }
    finishOgpCaptureJob(pixels);
    return;
  }
  if (status === gl.WAIT_FAILED ||
      now - job.startedAt > OGP_CAPTURE_TIMEOUT_MS) {
    finishOgpCaptureJob(null);
  }
}
// 同期読み出し (フォールバック)。描画完了までメインスレッドが
// 止まるため、非同期が使えない環境でだけ使う。その場合、自動
// 撮影はプレイヤーが操作していないときに限る (ogpAutoTick)。
function ogpReadPixelsSync(rt) {
  const pixels = new Uint8Array(OGP_AUTO_W * OGP_AUTO_H * 4);
  renderer.readRenderTargetPixels(
    rt, 0, 0, OGP_AUTO_W, OGP_AUTO_H, pixels);
  return pixels;
}
// 標準視点で描いて画素を返す。WebGL2 では非同期読み出し、
// それ以外は同期読み出し。
function ogpCapturePixels(roomId, samples) {
  return new Promise((resolve) => {
    let rt = null;
    try {
      rt = ogpCaptureRender(roomId, samples);
    } catch (e) {
      console.warn('ogp auto capture failed', e);
      resolve(null);
      return;
    }
    if (!rt) { resolve(null); return; }
    if (ogpAsyncReadbackAvailable() && !ogpCaptureJob) {
      const job = ogpIssueAsyncReadback(rt);
      if (job) {
        job.resolve = resolve;
        ogpCaptureJob = job;
        return;
      }
      // 発行に失敗したら、その場で同期読み出しへ落とす。
    }
    const startedAt = performance.now();
    try {
      const pixels = ogpReadPixelsSync(rt);
      ogpAuto.capture = {
        method: 'sync-fallback', waitFrames: 0,
        waitMs: Math.round(performance.now() - startedAt),
        maxFrameMs: 0, longFrames: 0, at: Date.now(),
      };
      resolve(pixels);
    } catch (e) {
      console.warn('ogp auto capture failed', e);
      resolve(null);
    } finally {
      try { rt.dispose(); } catch (e) { /* 無視 */ }
    }
  });
}
// 画素 (上下反転した RGBA) を 1200x630 の JPEG (dataURL) へ。
// エンコードは toBlob の非同期経路を優先し、長いブロッキングを
// 作らない (無い環境では toDataURL)。
function ogpPixelsToJpeg(pixels) {
  return new Promise((resolve) => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OGP_AUTO_W; canvas.height = OGP_AUTO_H;
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(OGP_AUTO_W, OGP_AUTO_H);
      const rowBytes = OGP_AUTO_W * 4;
      for (let y = 0; y < OGP_AUTO_H; y++) {
        img.data.set(
          pixels.subarray((OGP_AUTO_H - 1 - y) * rowBytes,
            (OGP_AUTO_H - y) * rowBytes),
          y * rowBytes);
      }
      ctx.putImageData(img, 0, 0);
      if (typeof canvas.toBlob === 'function') {
        canvas.toBlob((blob) => {
          if (!blob) {
            try { resolve(canvas.toDataURL('image/jpeg', 0.82)); }
            catch (e) { resolve(null); }
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            const url = String(reader.result || '');
            resolve(url || null);
          };
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        }, 'image/jpeg', 0.82);
      } else {
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      }
    } catch (e) {
      resolve(null);
    }
  });
}
// 固定の標準視点で1階の内観を撮影し、1200x630 の JPEG
// (dataURL) を返す。本人のカメラは一切動かさない。
async function renderOgpInteriorImage(roomId) {
  const samples = IS_MOBILE ? 0 : 4;
  let pixels = await ogpCapturePixels(roomId, samples);
  if (!pixels) return null;
  // MSAA付きターゲットから読み出せない環境では真っ黒になる。
  // その場合はアンチエイリアス無しで描き直す。
  let brightest = 0;
  for (let i = 0; i < pixels.length; i += 4096) {
    if (pixels[i] > brightest) brightest = pixels[i];
  }
  if (!brightest && samples) {
    pixels = await ogpCapturePixels(roomId, 0);
    if (!pixels) return null;
  }
  return ogpPixelsToJpeg(pixels);
}
// プレイヤーが移動・視点操作の最中かどうか。同期読み出ししか
// できない環境では、操作中は撮影を始めない判定に使う。
function ogpPlayerBusy() {
  try {
    return !!(player.moving || joy.active || viewJoy.active || drag ||
      Object.values(keys).some(Boolean));
  } catch (e) { return false; }
}
async function ogpAutoRegister(roomId, hash, provisional) {
  ogpAuto.lastAttemptAt = performance.now();
  const token = currentAuthToken();
  if (!token) { ogpAuto.lastError = 'login-required'; return false; }
  const image = await renderOgpInteriorImage(roomId);
  if (!image) { ogpAuto.lastError = 'capture-failed'; return false; }
  try {
    const res = await fetch('/api/ogp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token,
      },
      body: JSON.stringify({ building: roomId, image, hash }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      ogpAuto.lastError = data.reason || ('http-' + res.status);
      return false;
    }
    const room = state.rooms[roomId];
    if (room) {
      room.hasOgpImage = true;
      room.ogpHash = hash;
    }
    ogpAuto.lastRegisteredHash = hash;
    ogpAuto.lastSuccessAt = performance.now();
    ogpAuto.lastError = '';
    // 仮撮影で登録した場合は、その配置を差し替え対象として覚える。
    // 本撮影 (プレビューが落ち着いた状態) で登録できたら解除する。
    ogpAuto.provisionalHash = provisional ? hash : '';
    if (ogpAuto.forceRoom === roomId) ogpAuto.forceRoom = '';
    return true;
  } catch (e) {
    ogpAuto.lastError = String((e && e.message) || e);
    return false;
  }
}
// 条件が揃っていれば1回だけ自動撮影する。呼び出しは一定間隔の
// 確認・共有状態の更新・自分の保存直後から行う。
function ogpAutoTick() {
  const gate = (name) => { ogpAuto.lastGate = name; };
  if (PHOTO_STAGE || ogpAuto.inFlight || !townGroup) {
    gate('not-ready'); return;
  }
  if (followMode.active || loginLoadPaused()) { gate('paused'); return; }
  if (modalIsOpen() || furniturePlacement) { gate('modal'); return; }
  let loc = null;
  try { loc = detectLocation(); } catch (e) { gate('no-location'); return; }
  if (!loc || loc.kind !== 'room' || loc.area) {
    ogpAuto.insideOwn = false;
    gate('not-inside'); return;
  }
  const roomId = loc.id;
  // 自分の家だけ (管理者でも他人の家では自動登録しない)。
  if (myHouseRoomId() !== roomId || !canEditSpace('room', roomId)) {
    ogpAuto.insideOwn = false;
    gate('not-own-house'); return;
  }
  // 家に入り直したら、再試行の上限を数え直す。短い入室や失敗が
  // 続いたセッションでも、次に入ったときは再び試せるようにする。
  if (!ogpAuto.insideOwn) {
    ogpAuto.insideOwn = true;
    ogpAuto.entries++;
    ogpAuto.attempts = 0;
    ogpAuto.nextTryAt = 0;
  }
  const room = state.rooms[roomId];
  if (!room || !room.occupied) { gate('not-occupied'); return; }
  // アップロード本体がまだ手元に無い間は、配置ハッシュが
  // 取得前後で変わって安定しない。本体の取得を促し、揃って
  // から次の確認で判定する。
  if (spaceHasHeavyClient(room)) {
    gate('heavy-loading');
    ensureFullSpace('room', roomId, PRIORITY.context).catch(() => {});
    return;
  }
  const hash = ogpLayoutHash(room);
  if (!hash) { gate('no-hash'); return; }
  const registered = room.hasOgpImage === true || !!room.ogpImage;
  const settled = ogpExhibitsSettled(roomId);
  // 仮撮影のまま登録されている配置は、プレビューが落ち着いたら
  // 本撮影で差し替える。
  const provisionalPending = registered && room.ogpHash === hash &&
    ogpAuto.provisionalHash === hash;
  const stale = !registered || !room.ogpHash || room.ogpHash !== hash ||
    (provisionalPending && settled);
  if (!stale && ogpAuto.forceRoom !== roomId) { gate('up-to-date'); return; }
  const key = roomId + ':' + hash +
    (ogpAuto.forceRoom === roomId ? ':force' : '');
  if (ogpAuto.targetKey !== key) {
    ogpAuto.targetKey = key;
    ogpAuto.attempts = 0;
    ogpAuto.waitKey = key;
    ogpAuto.waitSince = performance.now();
  }
  if (ogpAuto.attempts >= OGP_AUTO_MAX_ATTEMPTS) {
    gate('attempts-exhausted'); return;
  }
  if (performance.now() < ogpAuto.nextTryAt) { gate('backoff'); return; }
  // 展示が仮画像のまま写らないよう、読み込みの落ち着きを待つ。
  // ただし未登録の家は長く待たない: 内装が組み上がっていれば
  // 仮撮影で先に登録し、落ち着いた後に本撮影で差し替える。
  // 内装そのものがまだ無い間は、空の家を撮らないよう待ち続ける。
  const waited = performance.now() - ogpAuto.waitSince;
  const interior = townInteriors.get(roomId);
  const interiorReady = !!(interior && interior.userData.interiorComplete);
  if (!settled) {
    const waitLimit = !interiorReady ? OGP_AUTO_SETTLE_LIMIT_MS
      : !registered ? OGP_AUTO_PROVISIONAL_WAIT_MS
      : OGP_AUTO_SETTLE_LIMIT_MS;
    if (waited < waitLimit) { gate('waiting-settle'); return; }
  }
  // 同期読み出ししかできない環境では、読み出しの間だけ操作が
  // 止まる。プレイヤーが操作している間は撮影を始めず、次の
  // 確認 (静止したとき) へ回す。WebGL2 の非同期読み出しが
  // 使える環境では操作中でも止まらないので、この門は通す。
  if (!ogpAsyncReadbackAvailable() && ogpPlayerBusy()) {
    gate('waiting-idle'); return;
  }
  const provisional = !settled;
  gate('capturing');
  ogpAuto.inFlight = true;
  ogpAutoRegister(roomId, hash, provisional).then((ok) => {
    ogpAuto.inFlight = false;
    if (ok) {
      ogpAuto.attempts = 0;
      ogpAuto.targetKey = '';
    } else {
      ogpAuto.attempts++;
      ogpAuto.nextTryAt = performance.now() + 30000 * ogpAuto.attempts;
    }
  });
}
// 自分の家の保存が成功したら、ハッシュが同じでも撮り直しを
// 予約する (アップロード画像の差し替え等、本体差分はハッシュに
// 出ないため)。実際の撮影は室内にいる間の確認に任せる。
function ogpAutoNoteSaved(roomId) {
  ogpAuto.forceRoom = roomId;
  ogpAuto.nextTryAt = 0;
  ogpAuto.attempts = 0;
  ogpAuto.targetKey = '';
  setTimeout(ogpAutoTick, 1200);
}
function startOgpAuto() {
  setInterval(ogpAutoTick, OGP_AUTO_INTERVAL_MS);
  // バックグラウンドではタイマーが絞られて確認が遅れるため、
  // タブに戻った時点で1回すぐ確認する。
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) ogpAutoTick();
  });
}

/* ---------------- 初期化 ---------------- */
/* ---------------- 撮影専用ステージ (?stage=photo) ----------------
   街のUIには導線を置かない。ステージ内だけに最小限の操作
   (階移動・視点切替・OGP撮影登録) を出す。 */
function setupPhotoStageUi() {
  if (document.getElementById('stageUi')) return;
  const roomId = stageRoomId();
  const data = state.rooms[roomId] || {};
  const plot = townPlotById(roomId);
  const floors = buildingFloors(data);
  const ui = document.createElement('div');
  ui.id = 'stageUi';
  ui.innerHTML =
    '<div class="stage-title">撮影ステージ: ' +
      escapeHtml(plot ? plot.address + ' ' : '') +
      escapeHtml(houseNameOf(data, roomId)) + '</div>' +
    '<div class="stage-row">' +
      (floors > 1
        ? '<button type="button" id="stageFloorDown">下の階</button>' +
          '<span id="stageFloorLabel"></span>' +
          '<button type="button" id="stageFloorUp">上の階</button>'
        : '') +
      '<button type="button" id="stageCamera">視点切替</button>' +
    '</div>' +
    '<div class="stage-row">' +
      '<button type="button" id="stageOgp">この内観をOGP画像に登録</button>' +
    '</div>' +
    '<div class="stage-status" id="stageStatus">' +
      '展示が実物画像になるまで待ってから撮影してください。</div>';
  document.body.appendChild(ui);
  const syncFloor = () => {
    const label = $('stageFloorLabel');
    if (label) label.textContent = player.buildingFloor + 'F / ' + floors + 'F';
  };
  syncFloor();
  const moveFloor = (delta) => {
    const next = clamp(player.buildingFloor + delta, 1, floors);
    if (next === player.buildingFloor) return;
    teleportToBuilding(roomId, true, next);
    refreshExhibitPreviewsForSpace('room', roomId);
    syncFloor();
  };
  const down = $('stageFloorDown');
  const up = $('stageFloorUp');
  if (down) down.addEventListener('click', () => moveFloor(-1));
  if (up) up.addEventListener('click', () => moveFloor(1));
  $('stageCamera').addEventListener('click', () => {
    const btn = $('btnCamera');
    if (btn) btn.click();
  });
  $('stageOgp').addEventListener('click', () => {
    captureAndRegisterOgp().catch((e) => {
      const st = $('stageStatus');
      if (st) st.textContent = '登録に失敗しました: ' + (e && e.message || e);
    });
  });
}

// 今見えている内観を 1200x630 (OGP標準比率) で切り取り、
// その家の個別OGP画像として登録する。書き込みはこの専用API
// だけで、家の展示・設定データには触らない。
async function captureAndRegisterOgp() {
  const status = $('stageStatus');
  const roomId = stageRoomId();
  const token = currentAuthToken();
  if (!token) {
    if (status) status.textContent =
      '登録にはログインが必要です。通常画面でログインしてから開き直してください。';
    return;
  }
  if (status) status.textContent = '撮影しています…';
  // 描画バッファは保持していないため、撮影直前に1フレーム描いて即読む。
  renderer.render(scene, camera);
  const src = renderer.domElement;
  const canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 630;
  const ctx = canvas.getContext('2d');
  const target = 1200 / 630;
  let sw = src.width;
  let sh = sw / target;
  if (sh > src.height) { sh = src.height; sw = sh * target; }
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 1200, 630);
  ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh,
    0, 0, 1200, 630);
  const image = canvas.toDataURL('image/jpeg', 0.82);
  const ogpHeaders = { 'Content-Type': 'application/json' };
  ogpHeaders.Authorization = 'Bearer ' + token;
  // 撮影時点の配置ハッシュも一緒に残す。配置が変わるまでは
  // 自動撮影がこの手作業の1枚を上書きしない。
  const res = await fetch('/api/ogp', {
    method: 'POST',
    headers: ogpHeaders,
    body: JSON.stringify({
      building: roomId, image,
      hash: ogpLayoutHash(state.rooms[roomId]),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.ok) {
    if (status) status.textContent = '登録に失敗しました (' +
      (data.reason || res.status) + ')。権限のあるアカウントでログインしてください。';
    return;
  }
  if (status) status.textContent =
    'OGP画像を登録しました。SNSで家のリンクを共有するとこの内観がカード画像になります。';
}

(async function init() {
  setBootProgress(30, '街の情報を読み込んでいます…');
  // 初期取得が遅い場合でも、端末側の姿と街の骨組みで先に操作可能に
  // する。取得できた内容は位置・向き・視点を保って後から差し替える。
  const stateLoad = startBootStateLoad();
  await Promise.race([
    stateLoad,
    new Promise((resolve) => setTimeout(resolve, 800)),
  ]);
  setBootProgress(45, '空の状態と自分の姿を用意しています…');
  applyVolume();
  refreshPlayerAvatar();
  setBootProgress(58, '近くの家と街灯を用意しています…');
  if (PHOTO_STAGE) {
    // 撮影ステージ: 状態取得の完了を待ってから対象の家へ入る。
    // 仮状態で組み立てると展示が仮画像のまま固まるため、800msの
    // 先行表示は使わない。本体 (アップロード素材) まで取り切り、
    // 展示は refreshExhibitPreviewsForSpace で全枠を即時登録する。
    document.body.classList.add('photo-stage');
    await stateLoad;
    const roomId = stageRoomId();
    await ensureFullSpace('room', roomId, PRIORITY.operation);
    teleportToBuilding(roomId, true);
    refreshExhibitPreviewsForSpace('room', roomId);
    setupPhotoStageUi();
    renderRoomPanel();
    setBootProgress(92, '撮影ステージを表示しています…');
    animate();
    finishBoot();
    updateBgmForLocation();
    // プレゼンス接続 (startMulti) はしない。他の利用者は出ない。
    return;
  }
  const params = new URLSearchParams(location.search);
  const roomParam = params.get('room');
  const buildingParam = params.get('building');
  const buildingPlot = buildingParam
    ? (townPlotByBuildingId(buildingParam) ||
       (/^\d{1,3}$/.test(buildingParam)
         ? TOWN_PLOTS.find((pl) => pl.num === Number(buildingParam)) : null))
    : null;
  if (buildingPlot) {
    teleportToBuilding(buildingPlot.buildingId);
    if (bootStateLoadDone && !state.rooms[buildingPlot.id].occupied) {
      toast(buildingPlot.address + ' は空きです (直リンクは入居した家のみ発行)');
    }
  } else if (roomParam && /^\d{1,2}$/.test(roomParam)) {
    // 旧リンクは街の家として開く。
    const num = clamp(parseInt(roomParam, 10), 1, 75);
    teleportToBuilding(num);
    if (bootStateLoadDone && !state.rooms[pad2(num)].occupied) {
      toast('家' + pad2(num) + ' は空きです (直リンクは入居した家のみ発行)');
    }
  } else {
    spawnTown();
  }
  renderRoomPanel();
  setBootProgress(92, '街を表示しています…');
  animate();
  // キャラと街の最初の画面が出た時点でロード完了として操作可能に
  // する。重い描画フレームを2回待ってから覆いを外すと、その間
  // 全ての操作が塞がれるため、ここでは待たない。
  finishBoot();
  updateBgmForLocation();
  startMulti();
  // 個別OGPの自動撮影 (自分の家を開いている間の裏処理)。
  startOgpAuto();
  if (pendingAppleCredential) {
    const credential = pendingAppleCredential;
    pendingAppleCredential = '';
    completeLogin('Apple', credential).then((ok) => {
      if (ok) toast('Appleでログインしました');
    });
  }
  if (pendingFollowToken) {
    const token = pendingFollowToken;
    const requestToken = pendingFollowAuthToken;
    pendingFollowToken = '';
    pendingFollowAuthToken = '';
    if (isCurrentAuthToken(requestToken)) enterFollowMode(token, requestToken);
  } else if (!bootStateLoadDone && authUser && authUser.sessionToken) {
    // DB側の名前がまだ分からない間は、名前入力で操作を塞がない。
    // 取得後に未設定なら reconcileBootStateLoad が促す。
  } else if (!state.avatar.nameCustom && !modalIsOpen()) {
    // 名前未設定なら、開いたときに入力画面を出して設定を促す。
    // ただし起動前に押されたキャラメイク・メニューを上書きしない。
    openNamePrompt();
  } else if (authSessionExpired && !modalIsOpen()) {
    setTimeout(() => toast('名前やアバターを保存するため、もう一度ログインしてください', 4600), 600);
  } else if (!modalIsOpen()) {
    setTimeout(() => toast('ドラッグで視点、WASD／スティックで移動。額縁クリックで展示を開きます', 4600), 600);
  }
})().catch((err) => {
  // 初期化の途中で失敗してもロード画面に固定しない。街と操作を
  // 先に開き、状態取得は後追いの再試行で差し替える。
  console.error('init failed; opening town with fallback state', err);
  if (PHOTO_STAGE) {
    // 撮影ステージの失敗時もプレゼンス接続はしない。対象の家へ
    // 入るだけを試し、それも無理なら空のまま表示する。
    document.body.classList.add('photo-stage');
    try { teleportToBuilding(stageRoomId(), true); } catch (e) { console.error('stage teleport fallback failed', e); }
    try { setupPhotoStageUi(); } catch (e) { /* UIが無くても撮影対象は出す */ }
    try { animate(); } catch (e) { console.error('animate fallback failed', e); }
    finishBoot();
    scheduleBootStateRetry();
    return;
  }
  try { spawnTown(); } catch (e) { console.error('spawnTown fallback failed', e); }
  try { animate(); } catch (e) { console.error('animate fallback failed', e); }
  finishBoot();
  startMulti();
  scheduleBootStateRetry();
});
