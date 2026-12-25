// Googleログイン1回で保存済みの名前・姿へ変わり、旧セッションの
// 遅れた応答で新しいログインが追従・録画モードへ落とされない。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const profileApi = readFileSync(new URL('../api/_profile.js', import.meta.url), 'utf8');

function segment(start, end) {
  const from = app.indexOf(start);
  assert.ok(from >= 0, start + ' がある');
  const to = app.indexOf(end, from);
  assert.ok(to > from, end + ' がある');
  return app.slice(from, to);
}

// ログイン切り替えで世代が進み、旧セッション向け追従予約は消える
{
  const setAuth = segment('function setAuthUser(u) {', 'function decodeJwtPayload');
  assert.ok(setAuth.includes('previousToken !== nextToken'));
  assert.ok(setAuth.includes('authGeneration += 1;'));
  assert.ok(setAuth.includes("pendingFollowToken = '';"));
}

// 起動取得中にログインしたら、古い取得は名前・姿を上書きしない。
// 既にログイン中ならアカウント用キャッシュを通信前に出す。
{
  const boot = segment('function applyLocalPersonalForBoot(local) {',
    '// ログイン中の個人設定を DB から読む');
  assert.ok(boot.includes('readAccountCache(authUser)'),
    'ログイン中は保存済みキャッシュを先に出す');

  const load = segment('async function loadState() {',
    'function reconcileBootStateLoad()');
  assert.ok(load.includes('const bootAuthGeneration = authGeneration;'));
  assert.ok(load.includes('if (bootAuthGeneration !== authGeneration) return;'));
  assert.ok(load.includes("db.status === 'stale'"));
  assert.ok(!load.includes('await putDbProfile('),
    'プロフィール補完・移行の保存で起動完了を待たせない');
  assert.ok(load.indexOf('setAuthUser(null);') <
    load.indexOf('pendingFollowToken = db.followToken;'),
    '起動時の追従予約を認証クリアで消さない');
  const poll = segment('async function pollMulti() {', 'function queueMultiChat');
  assert.ok(poll.includes('pendingFollowToken && !followMode.active'),
    '追従突入直前にゲスト在室しない');
}

// プロフィール取得・保存、家保存、認証APIは開始時のセッションで判定する
{
  for (const [start, end] of [
    ['async function fetchDbProfile() {', 'async function putDbProfile'],
    ['async function putDbProfile(profile, requestToken) {',
      '// 個人設定の保存'],
    ['async function saveSharedSpace(kind, id, draft) {',
      'let toastTimer = null;'],
    ['async function authApi(path, body) {',
      '/* ---- スーパーユーザー'],
  ]) {
    const part = segment(start, end);
    assert.ok(part.includes('requestToken') || part.includes('const token ='),
      start + ' は開始時のセッションを保持する');
    assert.ok(part.includes('isCurrentAuthToken') ||
      part.includes('handleAuthInvalid') && part.includes('requestToken'),
      start + ' は古い応答を現在のログインへ適用しない');
  }
  const authApi = segment('async function authApi(path, body) {',
    '/* ---- スーパーユーザー');
  assert.ok(authApi.includes("reason: 'stale-auth'"));
}

// 在室ポーリングの旧応答は捨て、新セッションで即座に取り直す。
// 現在セッションが本当に置き換えられた場合は追従へ入れる。
{
  const poll = segment('async function pollMulti() {', 'function queueMultiChat');
  assert.ok(poll.includes('const requestAuthToken ='));
  assert.ok(poll.includes('const requestAuthGeneration = authGeneration;'));
  assert.ok(poll.includes('staleResponse = true;'));
  assert.ok(poll.includes('const delay = loginLoadPaused() ? 220'));
  assert.ok(poll.includes(': staleResponse ? 30'));
  assert.ok(poll.includes(
    'handleAuthInvalid(data.auth.status, data.followToken || null, requestAuthToken);'));

  const invalid = segment('function handleAuthInvalid(reason, followToken, requestAuthToken) {',
    '/* ---------------- 近距離チャット');
  assert.ok(invalid.includes('!isCurrentAuthToken(requestAuthToken)'));
  assert.ok(invalid.includes('enterFollowMode(followToken, requestAuthToken);'));
}

// ログイン完了時は保存済みプロフィールをその場で表示し、
// 補完・初回移行の保存完了を待たない。空き家地図はログイン画面を
// 閉じた後に開く。
{
  const success = segment('async function handleAuthSuccess(data, gate) {',
    'let loginInFlight = null;');
  const apply = success.indexOf('applyPersonal(fromDb.profile);');
  const refresh = success.indexOf('refreshPlayerAvatar();');
  const save = success.indexOf('putDbProfile(profileToSave, data.sessionToken);');
  assert.ok(apply >= 0 && refresh > apply && save > refresh,
    '保存済みの姿を表示してから裏側で保存する');
  assert.ok(!success.includes('await putDbProfile'),
    'ログイン完了を保存取得で待たせない');
  assert.ok(success.includes('avatarSettingsOpen && !loginModalCurrent'),
    'キャラメイク中でも保存済みの姿へ切り替える');
  assert.ok(success.includes('setTimeout(() => {') &&
    success.includes('!modalIsOpen()') && success.includes('openHouseMap();'),
    '空き家地図はログイン画面を閉じた後に開く');
  // ログインできた時点でログイン用ダイアログを閉じる。提示待ち
  // (2フレーム) に終了をぶら下げない。
  const closeDialog = success.indexOf('closeLoginModalIfCurrent();');
  const present = success.indexOf('await presentLoginSwitch(switchGate);');
  assert.ok(closeDialog >= 0 && present > closeDialog,
    'ダイアログ終了は提示待ちより前');
  assert.ok(success.includes('readAccountCache(user)'),
    '応答にプロフィールが無ければアカウント用キャッシュを使う');
  assert.ok(success.includes('avatarSettingsOpen && !loginModalCurrent'),
    'キャラメイク中は閉じずに切り替え、ログイン画面は閉じる');
}

// 同じログイン操作の重複コールバックでセッションを二重発行しない。
// ログアウト・追従終了の遅れた完了も新しいログインを消さない。
{
  assert.ok(app.includes('if (loginInFlight) return loginInFlight;'));
  const logout = segment('async function logout() {', 'function renderGoogleButton');
  assert.ok(logout.includes('logoutAuthGeneration !== authGeneration'));
  const exit = segment('async function exitFollowMode(message) {',
    'function applyFollowTarget');
  assert.ok(exit.includes('exitAuthGeneration === authGeneration'));
  assert.ok(exit.includes('!currentAuthToken()'));
}

// ログイン時は背景ロードを止め、保存済みの姿が画面へ出るまで
// 再開しない。在室確認・補完保存・空き家地図も提示後に回す。
{
  const gate = segment('let loginSwitchGate = null;',
    "setBootProgress(18, '空と街の骨組みを用意しています…');");
  assert.ok(gate.includes('assetQueue.pause();'));
  assert.ok(gate.includes('assetQueue.resume();'));
  assert.ok(gate.includes('nextFrame().then(nextFrame)'),
    '自キャラ提示まで2フレーム待つ');
  assert.ok(gate.includes("syncLoadContextFromLocation('switch-presented:' + gate.reason)"),
    '再開時は現在文脈で必要なものを先にする');
  assert.ok(gate.includes('operationPriorityUntil = Math.max('),
    '再開直後も操作を優先する');
  assert.ok(gate.includes('responseToPresentedMs'),
    'ログイン応答から提示までを計測できる');

  const success = segment('async function handleAuthSuccess(data, gate) {',
    'let loginInFlight = null;');
  const pause = success.indexOf('ensureLoginSwitchPaused(switchGate);');
  const snapshot = success.indexOf('const view = snapshotPlayerView();');
  const apply = success.indexOf('applyPersonal(fromDb.profile);');
  const refresh = success.indexOf('refreshPlayerAvatar();');
  const restore = success.indexOf('restorePlayerView(view);');
  const present = success.indexOf('await presentLoginSwitch(switchGate);');
  const poll = success.indexOf('pollMulti();');
  const save = success.indexOf('putDbProfile(profileToSave, data.sessionToken);');
  const house = success.indexOf('openHouseMap();');
  assert.ok(pause >= 0 && snapshot > pause && apply > snapshot &&
    refresh > apply && restore > refresh && present > restore,
    '停止→位置・視点保持→保存済み姿→提示の順序');
  assert.ok(poll > present && save > present && house > present,
    '在室確認・補完保存・空き家地図は提示後');

  const google = segment('async function completeLoginOnce(provider, credential) {',
    'function completePasswordLogin');
  assert.ok(google.indexOf("beginLoginSwitch(provider + '-login')") <
    google.indexOf('await fetchLogin('),
    'Googleログイン応答前から背景ロードを止める');
  assert.ok(google.includes('await handleAuthSuccess(data, gate);'));
  assert.ok(google.includes("cancelLoginSwitch(gate, 'failed');"),
    'ログイン失敗時は背景ロードを再開する');
  // 応答待ちの間、ダイアログに進捗を出し、同じ端末のキャッシュが
  // あれば自キャラへ先に切り替える。失敗したら戻す。
  assert.ok(google.includes("showLoginProgress(provider + 'でログインしています…')"));
  assert.ok(google.includes("readAccountCacheByKey(provider + ':' + claims.sub)"),
    'キャッシュは provider:sub でも引ける');
  assert.ok(google.includes('revertOptimistic();'),
    'ログイン失敗時は先行切り替えを戻す');
  assert.ok(app.includes("setTimeout(() => controller.abort(), 15000)"),
    'ログイン応答を無期限に待たない');
  assert.ok(app.includes('loginModalGeneration = generation;'),
    'ログイン用ダイアログの世代を記録する');
  assert.ok(profileApi.includes('await Promise.all([') &&
    profileApi.includes('store.getProfile(userKey)'),
    'サーバー側もセッション発行とプロフィール取得を直列に待たない');

  const password = segment(
    'async function completePasswordLoginOnce(loginId, password) {',
    'function disableGoogleAutoSelect');
  assert.ok(password.indexOf("beginLoginSwitch('password-login')") <
    password.indexOf('await fetchLogin('));
  assert.ok(password.includes('await handleAuthSuccess(data, gate);'));
  assert.ok(password.includes("cancelLoginSwitch(gate, 'failed');"));

  for (const [start, end] of [
    ['function reconcileBootStateLoad() {', 'function startBootStateLoad()'],
    ['function queueSkyDetail(priority) {', '// ガス灯'],
    ['function queueNearTownDetails() {', 'function updateTownInteriors'],
    ['function updateTownInteriors(force) {', '// 街の順次ロード'],
    ['function queueNpcs() {', 'function placeNpcs()'],
    ['function queueWalkers() {', 'function updateWalkers'],
    ['async function pollMulti() {', 'function queueMultiChat'],
  ]) {
    assert.ok(segment(start, end).includes('loginLoadPaused()'),
      start + ' はログイン切り替え中に割り込まない');
  }
  assert.ok(app.includes('loginSwitch: () => lastLoginSwitchStats'));
}

// ログイン以外の自キャラ・操作可否の切り替えも同じゲートで、
// 背景ロードを止めて提示してから再開する。
{
  // ログアウト: 応答待ちの前から止め、ゲスト表示の提示後に在室確認
  const logout = segment('async function logout() {', 'function renderGoogleButton');
  const lGate = logout.indexOf("beginSwitchGate('logout')");
  const lFetch = logout.indexOf("fetch('/api/profile'");
  const lGuest = logout.indexOf('applyLocalGuestProfile();');
  const lPresent = logout.indexOf('await presentSwitchGate(gate);');
  const lPoll = logout.indexOf('pollMulti();');
  assert.ok(lGate >= 0 && lFetch > lGate && lGuest > lFetch &&
    lPresent > lGuest && lPoll > lPresent,
    'ログアウトは停止→失効→ゲスト表示→提示→在室確認の順序');
  assert.ok(logout.includes('snapshotPlayerView()') &&
    logout.includes('restorePlayerView(view);'),
    'ログアウトで位置・向き・視点を保つ');

  // 追従突入: バー提示まで止め、在室確認は提示後
  const enter = segment('async function enterFollowMode(token, requestAuthToken) {',
    'async function exitFollowMode');
  const eGate = enter.indexOf("beginSwitchGate('follow-enter')");
  const eBar = enter.indexOf('updateFollowBar();');
  const ePresent = enter.indexOf('await presentSwitchGate(gate);');
  const ePoll = enter.indexOf('pollMulti();');
  assert.ok(eGate >= 0 && eBar > eGate && ePresent > eBar && ePoll > ePresent,
    '追従突入は停止→バー表示→提示→在室確認の順序');
  assert.ok(enter.includes('followMode.token === token'),
    '提示の間に終了していたら旧トークンで在室確認しない');

  // 追従終了: ゲスト表示と操作再開を先に提示し、終了通知は後
  const exit = segment('async function exitFollowMode(message) {',
    'function applyFollowTarget');
  const xGate = exit.indexOf("beginSwitchGate('follow-exit')");
  const xGuest = exit.indexOf('applyLocalGuestProfile();');
  const xPresent = exit.indexOf('await presentSwitchGate(gate);');
  const xLeave = exit.indexOf('followLeave: true');
  assert.ok(xGate >= 0 && xGuest > xGate && xPresent > xGuest &&
    xLeave > xPresent,
    '追従終了は停止→ゲスト表示→提示→終了通知の順序');
  assert.ok(!exit.includes('await fetch'),
    '追従終了の通知待ちでゲスト表示を遅らせない');

  // 追従中の姿・一人称・ジャンプ変化だけ止め、通常補間では止めない
  const target = segment('function applyFollowTarget(target) {',
    'function angleLerp');
  assert.ok(target.includes("beginSwitchGate('follow-target')"));
  assert.ok(target.includes('avatarChanged || viewChanged'));
  assert.ok(target.indexOf('refreshPlayerAvatar();') <
    target.indexOf('presentSwitchGate(gate);'),
    '追従中の姿は作り直してから提示する');

  // 追従側のローカルキャラは出さず、操作側本人だけを1体表示する。
  assert.ok(app.includes('return !followMode.active && !player.firstPerson;'),
    '追従中はローカルキャラを表示しない');
  assert.ok(enter.includes('syncPlayerAvatarVisibility();'),
    '追従突入と同時にローカルキャラを消す');
  assert.ok(target.includes('syncPlayerAvatarVisibility();') &&
    target.includes('upsertRemoteUser({') &&
    target.includes('sessionId: target.sessionId'),
    '操作側本人だけを1体表示する');
  assert.ok(exit.includes('clearFollowTargetAvatar();') &&
    exit.includes('syncPlayerAvatarVisibility();'),
    '追従終了で操作側表示を消し通常キャラへ戻す');
  const remote = segment('function updateRemoteUsers(dt, t) {',
    'let multiFollowers');
  assert.ok(remote.includes('isFollowTarget && player.firstPerson'),
    '操作側が一人称ならその1体も出さない');

  // 認証失効でゲストへ戻る場合も提示まで止める
  const invalid = segment(
    'function handleAuthInvalid(reason, followToken, requestAuthToken) {',
    '/* ---------------- 近距離チャット');
  assert.ok(invalid.includes("beginSwitchGate('auth-invalid-' + reason)"));
  assert.ok(invalid.indexOf('applyLocalGuestProfile();') <
    invalid.indexOf('presentSwitchGate(gate);'));

  // キャラメイクを閉じる全経路 (保存・×・Esc・外側) は closeModal
  // 経由で止め、起動状態の差し替えは提示後へ回る
  const close = segment('function closeModal() {',
    "$('modalClose').addEventListener");
  assert.ok(close.includes("beginSwitchGate('avatar-settings-close')"));
  assert.ok(close.includes('avatarSettingsOpen && !loginSwitchGate'),
    '別の切り替えが停止中なら二重に始めない');
  assert.ok(close.indexOf('setAvatarSettingsFocus(false)') >
    close.indexOf("beginSwitchGate('avatar-settings-close')"),
    '集中モードを解く前に背景ロードを止める');
  assert.ok(close.includes('return presentSwitchGate(gate);'));

  // 起動取得の差し替えと名前設定も同じ順序
  const reconcile = segment('function reconcileBootStateLoad() {',
    'function startBootStateLoad()');
  assert.ok(reconcile.indexOf("beginSwitchGate('boot-state-present')") <
    reconcile.indexOf('refreshPlayerAvatar();'));
  assert.ok(reconcile.indexOf('showTown(pos);') <
    reconcile.indexOf('presentSwitchGate(gate);'));
  const namePrompt = segment('function openNamePrompt() {',
    '/* ---------------- マルチユーザー');
  assert.ok(namePrompt.indexOf("beginSwitchGate('name-prompt')") <
    namePrompt.indexOf('refreshPlayerAvatar();'));
  assert.ok(namePrompt.indexOf('closeModal();') <
    namePrompt.indexOf('presentSwitchGate(gate);'));
  assert.ok(app.includes('switchGate: () => lastLoginSwitchStats'));
}

console.log('login-session tests passed');
