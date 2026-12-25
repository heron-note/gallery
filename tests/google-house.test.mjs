import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryStore } from '../api/_store.js';
import { filterAccounts } from '../api/_accounts.js';
import { readFileSync } from 'node:fs';

async function googleAccount(store, name, sub) {
  const { account } = await store.createAccountWithoutRoom({
    displayName: name, loginId: 'g' + sub,
  });
  await store.linkIdentity(account.accountId, 'Google', sub);
  return store.getAccountById(account.accountId);
}

test('Googleアカウントが空き家を選んで取得できる・二重取得不可', async () => {
  const store = createMemoryStore();
  const a = await googleAccount(store, 'テスト', 'sub1');
  assert.equal(a.roomId, null);
  const claimed = await store.claimRoom(a.accountId, '10');
  assert.equal(claimed.roomId, '10');
  assert.equal(store.state.rooms['10'].occupied, true);
  // Google由来の名前は実名の可能性があるためオーナー・看板に出さない。
  // プレイヤー名未設定ならオーナーは空、看板は「新しい家」。
  assert.equal(store.state.rooms['10'].owner, '');
  assert.equal(store.state.rooms['10'].sign, '新しい家');
  const again = await store.claimRoom(a.accountId, '11');
  assert.equal(again.error, 'already-has-room');
});

test('プレイヤー名設定済みなら家のオーナー・看板はプレイヤー名', async () => {
  const store = createMemoryStore();
  const a = await googleAccount(store, '実名らしき名前', 'subP');
  await store.putProfile('account:' + a.accountId, {
    avatar: { name: 'ぷれいやー', nameCustom: true }, volume: 0.5, muted: false,
  });
  await store.claimRoom(a.accountId, '16');
  assert.equal(store.state.rooms['16'].owner, 'ぷれいやー');
  assert.equal(store.state.rooms['16'].sign, 'ぷれいやーの家');
});

test('同じ家の競合は後から確定した側が room-taken', async () => {
  const store = createMemoryStore();
  const a = await googleAccount(store, 'A', 'subA');
  const b = await googleAccount(store, 'B', 'subB');
  assert.equal((await store.claimRoom(a.accountId, '12')).roomId, '12');
  assert.equal((await store.claimRoom(b.accountId, '12')).error, 'room-taken');
  assert.equal((await store.claimRoom(b.accountId, '13')).roomId, '13');
});

test('BANで家は空き家に戻り設定クリア、解除しても戻らない', async () => {
  const store = createMemoryStore();
  const a = await googleAccount(store, '荒らし', 'subX');
  await store.claimRoom(a.accountId, '14');
  store.state.rooms['14'].exhibits[0].title = '展示';
  store.state.rooms['14'].bgm.title = '曲';
  store.state.rooms['14'].sign = '看板';
  const banned = await store.setBan(a.accountId, true, '荒らし', 'スーパーユーザー');
  assert.equal(banned.status, 'banned');
  assert.equal(banned.takenRoomId, '14');
  assert.equal(banned.roomId, null);
  assert.equal(banned.banReason, '荒らし');
  const cleared = store.state.rooms['14'];
  assert.equal(cleared.occupied, false);
  assert.equal(cleared.exhibits[0].title, '');
  assert.equal(cleared.bgm.title, '');
  assert.equal(cleared.sign, '');
  // BAN中は取得できない
  assert.equal((await store.claimRoom(a.accountId, '15')).error,
    'account-not-active');
  const unbanned = await store.setBan(a.accountId, false, '', 'スーパーユーザー');
  assert.equal(unbanned.status, 'active');
  assert.equal(unbanned.roomId, null); // 家は戻らない
  assert.equal(store.state.rooms['14'].occupied, false);
  // 取り直しは空き家選択から
  assert.equal((await store.claimRoom(a.accountId, '14')).roomId, '14');
});

test('既存入居者はGoogle連携しても二重に家を持たない', async () => {
  const store = createMemoryStore();
  const issued = await store.issueAccount({
    displayName: '入居者', memo: '', loginId: 'resident1',
    passwordHash: 'x',
  });
  const roomId = issued.account.roomId;
  await store.linkIdentity(issued.account.accountId, 'Google', 'subR');
  const identity = await store.getIdentity('Google', 'subR');
  const resolved = await store.getAccountById(identity.accountId);
  assert.equal(resolved.roomId, roomId);
  assert.equal((await store.claimRoom(resolved.accountId, '20')).error,
    'already-has-room');
});

test('BAN状態の絞り込みとプライバシー文面', async () => {
  const store = createMemoryStore();
  const a = await googleAccount(store, 'B', 'subB2');
  await store.setBan(a.accountId, true, '理由', '管理者');
  const rows = filterAccounts(await store.listAccounts(), { status: 'banned' });
  assert.equal(rows.total, 1);
  assert.equal(rows.accounts[0].banReason, '理由');
  const privacy = readFileSync(new URL('../public/privacy.html', import.meta.url), 'utf8');
  assert.match(privacy, /実名やメールアドレスは保存・表示のいずれも行いません/);
  assert.match(privacy, /BANすると/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /家を取り上げて空き家に戻し/);
  assert.match(app, /openHouseMap/);
  assert.match(app, /\/privacy/);
});

test('ユーザー情報の名前はプレイヤー名だけ (Google実名を出さない)', async () => {
  const store = createMemoryStore();
  const a = await googleAccount(store, '実名らしき名前', 'subName');
  // プレイヤー名未設定: 管理一覧でも実名らしき名前は返らない
  let rows = filterAccounts(await store.listAccounts(), {});
  assert.equal(rows.accounts[0].playerName, '');
  assert.equal(rows.accounts[0].displayName, 'プレイヤー名未設定');
  // プレイヤー名設定済み: そちらだけが出る
  const accounts = await store.listAccounts();
  accounts[0].playerName = 'ぷれいやー';
  rows = filterAccounts(accounts, {});
  assert.equal(rows.accounts[0].displayName, 'ぷれいやー');
  // 実名の保存・表示経路がコードに残っていない
  const profile = readFileSync(new URL('../api/_profile.js', import.meta.url), 'utf8');
  assert.doesNotMatch(profile, /claims\.name/);
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /claims\.name/);
  assert.match(app, /プレイヤー名: /);
  // BGM: 自動再生拒否後も操作で再試行し、手動一時停止は自動再開しない
  assert.match(app, /retryBgmOnGesture/);
  assert.match(app, /bgmManualPause/);
});
