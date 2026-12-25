import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createMemoryStore } from '../api/_store.js';
import {
  verifyFacebookToken, verifySignedRequest,
} from '../api/_facebook.js';

const cfg = { appId: '123', appSecret: 'secret' };
const fakeFetch = (debug, me) => async (url) => ({
  json: async () => (url.includes('debug_token') ? debug : me),
});

test('トークン検証: 自アプリ向け有効トークンのみ通る', async () => {
  const ok = await verifyFacebookToken('tok', cfg, fakeFetch(
    { data: { is_valid: true, app_id: '123', user_id: 'u1' } },
    { id: 'u1' }));
  assert.equal(ok.userId, 'u1');
  // 別アプリ向けトークンの流用は拒否
  await assert.rejects(verifyFacebookToken('tok', cfg, fakeFetch(
    { data: { is_valid: true, app_id: '999', user_id: 'u1' } },
    { id: 'u1' })));
  await assert.rejects(verifyFacebookToken('tok', cfg, fakeFetch(
    { data: { is_valid: false, app_id: '123', user_id: 'u1' } },
    { id: 'u1' })));
  await assert.rejects(verifyFacebookToken('tok', cfg, fakeFetch(
    { data: { is_valid: true, app_id: '123', user_id: 'u1' } },
    { id: 'other' })));
});

test('連携と二重家防止・BAN共通', async () => {
  const store = createMemoryStore();
  const issued = await store.issueAccount({
    displayName: '入居者', memo: '', loginId: 'resident2', passwordHash: 'x',
  });
  const roomId = issued.account.roomId;
  const linked = await store.linkIdentity(
    issued.account.accountId, 'Facebook', 'fb1');
  assert.equal(linked.ok, true);
  const identity = await store.getIdentity('Facebook', 'fb1');
  const resolved = await store.getAccountById(identity.accountId);
  assert.equal(resolved.roomId, roomId);
  assert.equal(resolved.facebookLinked, true);
  assert.equal((await store.claimRoom(resolved.accountId, '30')).error,
    'already-has-room');
  // 別アカウントへの横取り不可
  const other = await store.createAccountWithoutRoom({
    displayName: '別人', loginId: 'fother',
  });
  assert.equal((await store.linkIdentity(
    other.account.accountId, 'Facebook', 'fb1')).ok, false);
  // BAN共通: 家取り上げ・設定クリア
  const banned = await store.setBan(
    issued.account.accountId, true, '荒らし', '管理者');
  assert.equal(banned.takenRoomId, roomId);
  assert.equal(store.state.rooms[roomId].occupied, false);
});

test('データ削除要求: 署名検証と削除処理', async () => {
  const payload = Buffer.from(JSON.stringify(
    { algorithm: 'HMAC-SHA256', user_id: 'fb9' })).toString('base64url');
  const sig = createHmac('sha256', 'secret').update(payload)
    .digest('base64url');
  assert.equal(verifySignedRequest(sig + '.' + payload, 'secret').user_id, 'fb9');
  assert.equal(verifySignedRequest(sig + '.' + payload, 'wrong'), null);
  assert.equal(verifySignedRequest('garbage', 'secret'), null);

  const store = createMemoryStore();
  const { account } = await store.createAccountWithoutRoom({
    displayName: '削除対象', loginId: 'fdel',
  });
  await store.linkIdentity(account.accountId, 'Facebook', 'fb9');
  await store.claimRoom(account.accountId, '31');
  store.state.rooms['31'].exhibits[0].title = '展示';
  await store.putProfile('account:' + account.accountId, { avatar: {} });
  const result = await store.deleteAccountData(account.accountId);
  assert.equal(result.deleted, true);
  assert.equal(result.roomId, '31');
  assert.equal(store.state.rooms['31'].occupied, false);
  assert.equal(store.state.rooms['31'].exhibits[0].title, '');
  assert.equal(await store.getAccountById(account.accountId), null);
  assert.equal(await store.getIdentity('Facebook', 'fb9'), null);
  assert.equal(await store.getProfile('account:' + account.accountId), null);
  await store.recordDeletionRequest('code123');
  assert.equal((await store.getDeletionRequest('code123')).status, 'completed');
  assert.equal(await store.getDeletionRequest('nope'), null);
});
