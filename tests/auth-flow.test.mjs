// ローカル検証: 発行→ID/passログイン→部屋権限→同時ログイン後勝ち→
// 追従→パスワード変更/再発行→停止/解放、Google連携ロジック。
// 実アカウント・実DBは使わない (メモリストア + ローカルサーバー)。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../api/_store.js';
import { hashPassword, linkIdentity, resolveIdentityAccount, verifyPassword } from '../api/_auth.js';

const PORT = 3217;
const BASE = 'http://127.0.0.1:' + PORT;
const SUPER = 'local-super-token-for-test';

async function api(path, { method, token, body } = {}) {
  const res = await fetch(BASE + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: Object.assign(
      { 'Content-Type': 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
const multi = (body, token) => api('/api/multi', { token, body });
function presence(sessionId, extra = {}) {
  return Object.assign({
    sessionId, name: 'テスト', avatar: { name: 'テスト' },
    floor: 1, x: 0, z: 12, yaw: 0, moving: false,
    pitch: 0.32, camYaw: 0, camDist: 6.2, firstPerson: false, touring: false,
    lastChatId: -1,
  }, extra);
}

async function unitChecks() {
  const hash = await hashPassword('correct horse battery');
  assert.equal(await verifyPassword('correct horse battery', hash), true);
  assert.equal(await verifyPassword('wrong', hash), false);
  assert.ok(hash.startsWith('scrypt$'));

  const store = createMemoryStore();
  const a = await store.issueAccount({
    displayName: 'A', memo: '', loginId: 'gaaaaaaa', passwordHash: hash,
  });
  const b = await store.issueAccount({
    displayName: 'B', memo: '', loginId: 'gbbbbbbb', passwordHash: hash,
  });
  assert.notEqual(a.account.roomId, b.account.roomId);
  // 同時発行でも部屋が重ならない
  const issued = await Promise.all([0, 1, 2, 3, 4].map((i) => store.issueAccount({
    displayName: 'C' + i, memo: '', loginId: 'gcccccc' + i, passwordHash: hash,
  })));
  assert.equal(new Set(issued.map((x) => x.account.roomId)).size, 5);

  // Google連携: 連携後は同じアカウント、別アカウントへの横取り不可
  assert.equal((await linkIdentity(store, a.account.accountId, 'Google', 'sub-1')).ok, true);
  const resolved = await resolveIdentityAccount(store, 'Google', 'sub-1');
  assert.equal(resolved.accountId, a.account.accountId);
  assert.equal(resolved.roomId, a.account.roomId);
  assert.equal((await linkIdentity(store, b.account.accountId, 'Google', 'sub-1')).ok, false);
  await store.unlinkIdentity(a.account.accountId, 'Google');
  assert.equal(await resolveIdentityAccount(store, 'Google', 'sub-1'), null);

  // セッション後勝ち (単体)
  await store.createSession({ userKey: 'account:x', superuser: false, accountId: null, token: 'tok1' });
  await store.createSession({ userKey: 'account:x', superuser: false, accountId: null, token: 'tok2' });
  assert.equal((await store.getSession('tok1')).status, 'replaced');
  assert.equal((await store.getSession('tok2')).status, 'valid');
  console.log('unit checks ok');
}

async function httpChecks() {
  let r = await api('/api/profile');
  assert.equal(r.status, 401);
  r = await api('/api/state');
  assert.equal(r.data.state.rooms['01'].occupied, true);

  // 発行はスーパーユーザーだけ
  r = await api('/api/accounts', { body: { action: 'issue', confirmNewPerson: true, displayName: 'Alice' } });
  assert.equal(r.status, 401);
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'issue', confirmNewPerson: true, displayName: 'Alice', memo: 'note URL memo' },
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  const alice = r.data;
  assert.equal(alice.account.roomId, '02');
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'issue', confirmNewPerson: true, displayName: 'Bob', memo: '' },
  });
  const bob = r.data;
  assert.equal(bob.account.roomId, '03');

  // ID存在有無が分かる応答にしない
  const wrong = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: 'wrong-password' },
  });
  const missing = await api('/api/profile', {
    body: { action: 'login-password', loginId: 'gzzzzzzzz', password: 'wrong-password' },
  });
  assert.equal(wrong.status, missing.status);
  assert.equal(wrong.data.reason, missing.data.reason);

  // ID/passログイン (端末1)
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: alice.password },
  });
  assert.equal(r.data.ok, true);
  assert.equal(r.data.user.roomId, '02');
  const token1 = r.data.sessionToken;
  r = await api('/api/profile', {
    method: 'PUT', token: token1,
    body: { profile: { avatar: { name: 'Alice', nameCustom: true }, volume: 0.5, muted: false } },
  });
  assert.equal(r.data.ok, true);

  // 自分の部屋だけ編集可、他人の部屋は拒否、ゲストは不可
  const state = (await api('/api/state')).data.state;
  const own = JSON.parse(JSON.stringify(state.rooms['02']));
  own.name = 'Aliceの展示室';
  own.exhibits[0].title = '作品1';
  r = await api('/api/state', {
    method: 'PUT', token: token1, body: { edit: { kind: 'room', id: '02', space: own } },
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(r.data.state.rooms['02'].name, 'Aliceの展示室');
  const other = JSON.parse(JSON.stringify(state.rooms['03']));
  other.name = '乗っ取り';
  r = await api('/api/state', {
    method: 'PUT', token: token1, body: { edit: { kind: 'room', id: '03', space: other } },
  });
  assert.equal(r.status, 403);
  r = await api('/api/state', {
    method: 'PUT', body: { edit: { kind: 'room', id: '02', space: own } },
  });
  assert.equal(r.status, 401);
  assert.notEqual((await api('/api/state')).data.state.rooms['03'].name, '乗っ取り');

  // 端末1が在室 -> 端末2でログイン (後勝ち) -> 端末2が在室
  await multi(presence('device-one'), token1);
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: alice.password },
  });
  const token2 = r.data.sessionToken;
  assert.equal(r.data.profile.avatar.name, 'Alice');
  let m = await multi(presence('device-two', {
    floor: 2, x: 3, z: 10, yaw: 1, pitch: 0.5, camYaw: 1.2, firstPerson: true, touring: true,
  }), token2);
  assert.equal(m.data.ok, true);

  // 旧端末: プロフィール401 (置き換え) + 追従トークン
  r = await api('/api/profile', { token: token1 });
  assert.equal(r.status, 401);
  assert.equal(r.data.reason, 'session-replaced');
  assert.ok(r.data.followToken);
  const followToken = r.data.followToken;

  // 旧端末のmultiは在室せず追従へ。ゲストから見てAliceは1体だけ。
  m = await multi(presence('device-one'), token1);
  assert.equal(m.data.auth.status, 'session-replaced');
  assert.ok(m.data.followToken);
  m = await multi(presence('guest-one', { floor: 2, x: 3, z: 11 }));
  assert.equal(m.data.peers.filter((p) => p.sessionId.startsWith('device-')).length, 1);

  // 追従: 操作側の位置・フロア・視点・一人称・巡回を受け取る。送信はできない。
  m = await multi(presence('device-one', { chatText: 'hello' , lastChatId: 0}), null);
  // 上はゲスト送信になるため、追従はfollowToken付きで確認する
  m = await api('/api/multi', {
    body: presence('device-one', { chatText: 'hello', followToken, lastChatId: 0 }),
  });
  assert.equal(m.data.follow.status, 'active');
  assert.equal(m.data.follow.target.floor, 2);
  assert.equal(m.data.follow.target.x, 3);
  assert.equal(m.data.follow.target.pitch, 0.5);
  assert.equal(m.data.follow.target.firstPerson, true);
  assert.equal(m.data.follow.target.touring, true);
  assert.equal(m.data.follow.target.sessionId, 'device-two');
  assert.equal(m.data.peers.some((p) => p.sessionId === 'device-two'), false,
    '操作側は追従先としてだけ渡し、通常の他ユーザー表示と二重にしない');
  assert.equal(m.data.chatRejected, 'follow-readonly');
  // 追従トークンは操作権限に転用できない
  r = await api('/api/profile', { token: followToken });
  assert.equal(r.status, 401);
  r = await api('/api/state', {
    method: 'PUT', token: followToken, body: { edit: { kind: 'room', id: '02', space: own } },
  });
  assert.equal(r.status, 401);

  // 操作側は追従者がいることを知る (高速ポーリング切替用)
  m = await multi(presence('device-two', { floor: 2, x: 4, z: 10 }), token2);
  assert.ok(m.data.followers >= 1, 'followers=' + m.data.followers);
  // 操作側の移動へ追従する
  m = await api('/api/multi', { body: presence('device-one', { followToken }) });
  assert.equal(m.data.follow.target.x, 4);

  // パスワード変更: 現在の確認必須、旧パスワード不可
  r = await api('/api/profile', {
    token: token2,
    body: { action: 'change-password', currentPassword: 'wrong', newPassword: 'new-password-123' },
  });
  assert.equal(r.status, 401);
  r = await api('/api/profile', {
    token: token2,
    body: { action: 'change-password', currentPassword: alice.password, newPassword: 'new-password-123' },
  });
  assert.equal(r.data.ok, true);
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: alice.password },
  });
  assert.equal(r.status, 401);

  // 操作側ログアウトで追従終了
  await api('/api/profile', { token: token2, body: { action: 'logout' } });
  m = await api('/api/multi', { body: presence('device-one', { followToken }) });
  assert.equal(m.data.follow.status, 'ended');

  // 新パスワードで入り直し、再発行で旧パスワードとセッションが無効になる
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: 'new-password-123' },
  });
  assert.equal(r.data.ok, true);
  const token3 = r.data.sessionToken;
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'reissue', accountId: alice.account.accountId },
  });
  assert.equal(r.data.ok, true);
  const reissued = r.data.password;
  r = await api('/api/profile', { token: token3 });
  assert.equal(r.status, 401);
  assert.equal(r.data.reason, 'credentials-changed');
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: 'new-password-123' },
  });
  assert.equal(r.status, 401);
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: alice.loginId, password: reissued },
  });
  assert.equal(r.data.ok, true);

  // 停止 -> ログイン不可、再開 -> 可
  await api('/api/accounts', {
    token: SUPER, body: { action: 'suspend', accountId: bob.account.accountId },
  });
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: bob.loginId, password: bob.password },
  });
  assert.equal(r.status, 401);
  await api('/api/accounts', {
    token: SUPER, body: { action: 'resume', accountId: bob.account.accountId },
  });
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: bob.loginId, password: bob.password },
  });
  assert.equal(r.data.ok, true);

  // 解放 -> 部屋が空き、次発行で再割り当てされる
  await api('/api/accounts', {
    token: SUPER, body: { action: 'release', accountId: bob.account.accountId },
  });
  let st = (await api('/api/state')).data.state;
  assert.equal(st.rooms['03'].occupied, false);
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'issue', confirmNewPerson: true, displayName: 'Carol', memo: '' },
  });
  assert.equal(r.data.account.roomId, '03');
  // 一覧に表示名・メモ・部屋・連携有無が出る
  r = await api('/api/accounts', { token: SUPER });
  const listed = r.data.accounts.find((a) => a.loginId === alice.loginId);
  assert.equal(listed.displayName, 'Alice');
  assert.equal(listed.memo, 'note URL memo');
  assert.equal(listed.googleLinked, false);
  console.log('http checks ok');
}

const server = spawn(process.execPath, ['server.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: {
    ...process.env, PORT: String(PORT), DATABASE_URL: '',
    GALLERY_LOCAL_SUPERUSER_TOKEN: SUPER, GOOGLE_CLIENT_ID: 'test-client',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
try {
  await unitChecks();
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
  server.kill('SIGTERM');
}
