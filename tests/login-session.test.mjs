// Googleログイン1回で保存済みの名前・姿へ変わり、旧セッションの
// 遅れた応答で新しいログインが追従・録画モードへ落とされない。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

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
  assert.ok(poll.includes('const delay = staleResponse ? 30'));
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
  const success = segment('function handleAuthSuccess(data) {',
    'let loginInFlight = null;');
  const apply = success.indexOf('applyPersonal(fromDb.profile);');
  const refresh = success.indexOf('refreshPlayerAvatar();');
  const save = success.indexOf('putDbProfile(profileToSave, data.sessionToken);');
  assert.ok(apply >= 0 && refresh > apply && save > refresh,
    '保存済みの姿を表示してから裏側で保存する');
  assert.ok(!success.includes('await putDbProfile'),
    'ログイン完了を保存取得で待たせない');
  assert.ok(success.includes('if (avatarSettingsOpen) openAvatarSettings();'),
    'キャラメイク中でも保存済みの姿へ切り替える');
  assert.ok(success.includes('setTimeout(() => {') &&
    success.includes('!modalIsOpen()') && success.includes('openHouseMap();'),
    '空き家地図はログイン画面を閉じた後に開く');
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

console.log('login-session tests passed');
