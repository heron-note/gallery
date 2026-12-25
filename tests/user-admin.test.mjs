// ユーザー管理画面の検証: 権限 (ゲスト・一般・スーパーユーザー)、
// 検索・絞り込み・並び替え・ページ分け、発行・再発行・停止/再開・
// 解放・再割り当て、詳細、操作記録。実アカウント・実DBは使わない。
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { filterAccounts, addressOfRoom } from '../api/_accounts.js';

const PORT = 3219;
const BASE = 'http://127.0.0.1:' + PORT;
const SUPER = 'local-super-token-for-admin-test';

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

function unitChecks() {
  // 住所対応 (家01は中央通り8番地で固定)
  assert.equal(addressOfRoom('01'), '中央通り8番地');
  const mk = (i, extra = {}) => Object.assign({
    accountId: 'a' + i, loginId: 'guser' + i, displayName: 'ユーザー' + i,
    memo: i % 3 === 0 ? 'note作家' : '', roomId: String(i + 2).padStart(2, '0'),
    releasedRoomId: null, status: 'active', googleLinked: i % 2 === 0,
    createdAt: new Date(2026, 0, i + 1).toISOString(),
    lastLoginAt: i % 4 === 0 ? null : new Date(2026, 5, i + 1).toISOString(),
  }, extra);
  const many = Array.from({ length: 45 }, (_, i) => mk(i));
  many.push(mk(99, { displayName: '停止中の人', status: 'suspended', roomId: '60' }));
  many.push(mk(98, { displayName: '解放済みの人', status: 'released', roomId: null, releasedRoomId: '61' }));

  // 検索: 表示名・メモ・家番号・住所
  assert.equal(filterAccounts(many, { q: '停止中' }).total, 1);
  assert.ok(filterAccounts(many, { q: 'note作家' }).total >= 10);
  assert.equal(filterAccounts(many, { q: '家60' }).total, 1);
  assert.ok(filterAccounts(many, { q: '中央通り' }).total > 0);
  // 絞り込み: 状態・連携
  assert.equal(filterAccounts(many, { status: 'suspended' }).total, 1);
  assert.equal(filterAccounts(many, { status: 'released' }).total, 1);
  assert.ok(filterAccounts(many, { google: 'linked' }).accounts
    .every((a) => a.googleLinked));
  assert.ok(filterAccounts(many, { google: 'unlinked' }).accounts
    .every((a) => !a.googleLinked));
  // 並び替えとページ分け
  const page1 = filterAccounts(many, { page: 1, pageSize: 20 });
  const page2 = filterAccounts(many, { page: 2, pageSize: 20 });
  const page3 = filterAccounts(many, { page: 3, pageSize: 20 });
  assert.equal(page1.total, 47);
  assert.equal(page1.pages, 3);
  assert.equal(page1.accounts.length, 20);
  assert.equal(page3.accounts.length, 7);
  const ids = new Set([...page1.accounts, ...page2.accounts, ...page3.accounts]
    .map((a) => a.accountId));
  assert.equal(ids.size, 47, 'ページ間で重複しない');
  const byName = filterAccounts(many, { sort: 'name', pageSize: 100 });
  assert.ok(byName.accounts[0].displayName <= byName.accounts[1].displayName);
  // 一覧に住所・発行日・最終ログインが含まれる
  assert.ok(page1.accounts[0].address.includes('番地'));
  assert.ok(page1.accounts[0].createdAt);
  console.log('user-admin unit checks ok');
}

async function httpChecks() {
  // ゲストは一覧も操作も不可
  let r = await api('/api/accounts');
  assert.equal(r.status, 401);
  r = await api('/api/accounts?audit=1');
  assert.equal(r.status, 401);
  r = await api('/api/accounts', { body: { action: 'issue', confirmNewPerson: true, displayName: 'X' } });
  assert.equal(r.status, 401);

  // スーパーユーザーが発行
  r = await api('/api/accounts', {
    token: SUPER,
    body: { action: 'issue', confirmNewPerson: true, displayName: '花子', memo: 'note: updated' },
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  const hanako = r.data;
  assert.equal(hanako.account.roomId, '02');
  assert.ok(hanako.account.address.includes('番地'));
  assert.ok(hanako.password, '初期パスワードは発行時に1回だけ返る');
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'issue', confirmNewPerson: true, displayName: '太郎', memo: '' },
  });
  const taro = r.data;
  assert.equal(taro.account.roomId, '03');

  // 新規確認なしでは発行できない (既存の人へ使うと家が2つになるため)
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'issue', displayName: '花子' },
  });
  assert.equal(r.status, 409);
  assert.equal(r.data.reason, 'confirm-new-person-required');
  // 既存アカウントへの発行は同じ家・同じIDで、空き家を増やさない
  r = await api('/api/accounts', {
    token: SUPER,
    body: { action: 'issue', existingAccountId: hanako.account.accountId },
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(r.data.existingAccount, true);
  assert.equal(r.data.account.accountId, hanako.account.accountId);
  assert.equal(r.data.account.roomId, '02');
  assert.equal(r.data.loginId, hanako.loginId);
  hanako.password = r.data.password;
  r = await api('/api/accounts', { token: SUPER });
  assert.equal(r.data.total, 2, '既存発行でアカウントは増えない');

  // 表示名とメモは後から保存でき、開き直しても残る
  r = await api('/api/accounts', {
    token: SUPER,
    body: { action: 'update-profile', accountId: hanako.account.accountId,
      displayName: '花子2', memo: 'note: updated' },
  });
  assert.equal(r.data.ok, true);
  assert.equal(r.data.account.displayName, '花子2');
  assert.equal(r.data.account.memo, 'note: updated');
  r = await api('/api/accounts?detail=' + hanako.account.accountId,
    { token: SUPER });
  assert.equal(r.data.account.displayName, '花子2');
  assert.equal(r.data.account.memo, 'note: updated');

  // 一般ユーザーは管理APIを使えない (一覧・詳細・記録・操作すべて)
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: hanako.loginId, password: hanako.password },
  });
  assert.equal(r.data.ok, true);
  const userToken = r.data.sessionToken;
  for (const path of ['/api/accounts', '/api/accounts?audit=1',
      '/api/accounts?detail=' + hanako.account.accountId]) {
    r = await api(path, { token: userToken });
    assert.equal(r.status, 403, path);
  }
  r = await api('/api/accounts', {
    token: userToken,
    body: { action: 'suspend', accountId: taro.account.accountId },
  });
  assert.equal(r.status, 403);

  // プロフィール保存 → 詳細に出る。メールやパスワード平文は出ない
  r = await api('/api/profile', {
    method: 'PUT', token: userToken,
    body: {
      profile: {
        avatar: {
          name: '花子さん', nameCustom: true, gender: 'female',
          hairStyle: 'long', topStyle: 'kimono', bottomType: 'longSkirt',
          accessory: 'ribbon', shoeType: 'heels', bodyType: 'standard',
        },
        volume: 0.5, muted: false,
      },
    },
  });
  assert.equal(r.data.ok, true);
  r = await api('/api/accounts?detail=' + hanako.account.accountId, { token: SUPER });
  assert.equal(r.data.ok, true);
  assert.equal(r.data.profile.name, '花子さん');
  assert.equal(r.data.profile.avatar.topStyle, 'kimono');
  assert.equal(r.data.house.roomId, '02');
  assert.equal(r.data.house.occupied, true);
  assert.equal(typeof r.data.house.exhibitCount, 'number');
  assert.ok(Array.isArray(r.data.vacantRooms) && r.data.vacantRooms.length > 0);
  const detailJson = JSON.stringify(r.data);
  assert.ok(!detailJson.includes(hanako.password), 'パスワード平文を出さない');
  assert.ok(!detailJson.includes('@'), 'メールアドレスを出さない');

  // 検索・絞り込み (HTTP)
  r = await api('/api/accounts?q=' + encodeURIComponent('花子'), { token: SUPER });
  assert.equal(r.data.total, 1);
  r = await api('/api/accounts?q=' + encodeURIComponent('note: updated'), { token: SUPER });
  assert.equal(r.data.total, 1);
  r = await api('/api/accounts?status=active&pageSize=1&page=2', { token: SUPER });
  assert.equal(r.data.accounts.length, 1);
  assert.equal(r.data.pages, 2);
  assert.ok(r.data.vacantCount > 0);

  // 再発行: 旧パスワード無効、新パスワードで入れる
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'reissue', accountId: hanako.account.accountId },
  });
  assert.equal(r.data.ok, true);
  const newPassword = r.data.password;
  assert.notEqual(newPassword, hanako.password);
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: hanako.loginId, password: hanako.password },
  });
  assert.notEqual(r.data.ok, true);
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: hanako.loginId, password: newPassword },
  });
  assert.equal(r.data.ok, true);

  // 停止 → ログイン不可、再開 → ログイン可
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'suspend', accountId: taro.account.accountId },
  });
  assert.equal(r.data.account.status, 'suspended');
  r = await api('/api/accounts?status=suspended', { token: SUPER });
  assert.equal(r.data.total, 1);
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: taro.loginId, password: taro.password },
  });
  assert.notEqual(r.data.ok, true);
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'resume', accountId: taro.account.accountId },
  });
  assert.equal(r.data.account.status, 'active');
  r = await api('/api/profile', {
    body: { action: 'login-password', loginId: taro.loginId, password: taro.password },
  });
  assert.equal(r.data.ok, true);

  // 再割り当て: 展示ごと移り、旧家は空く。入居中の家へは移せない
  const stateBefore = (await api('/api/state')).data.state;
  const room02 = JSON.parse(JSON.stringify(stateBefore.rooms['02']));
  room02.exhibits[0].title = '花子の作品';
  r = await api('/api/state', {
    method: 'PUT', token: SUPER,
    body: { edit: { kind: 'room', id: '02', space: room02 } },
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  r = await api('/api/accounts', {
    token: SUPER,
    body: { action: 'reassign', accountId: hanako.account.accountId, roomId: '03' },
  });
  assert.equal(r.status, 409, '入居中の家へは再割り当てできない');
  r = await api('/api/accounts', {
    token: SUPER,
    body: { action: 'reassign', accountId: hanako.account.accountId, roomId: '10' },
  });
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  assert.equal(r.data.account.roomId, '10');
  let st = (await api('/api/state')).data.state;
  assert.equal(st.rooms['10'].occupied, true);
  assert.equal(st.rooms['10'].exhibits[0].title, '花子の作品', '展示ごと移る');
  assert.equal(st.rooms['02'].occupied, false, '旧家は空く');
  assert.equal(st.rooms['01'].occupied, true, '家01は壊れない');

  // 解放 → 再割り当てで有効に戻る
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'release', accountId: taro.account.accountId },
  });
  assert.equal(r.data.account.status, 'released');
  st = (await api('/api/state')).data.state;
  assert.equal(st.rooms['03'].occupied, false);
  r = await api('/api/accounts', {
    token: SUPER, body: { action: 'reassign', accountId: taro.account.accountId },
  });
  assert.equal(r.data.ok, true);
  assert.equal(r.data.account.status, 'active');
  assert.ok(r.data.account.roomId);

  // 操作記録: 発行・再発行・停止・再開・解放・再割り当てが残る
  r = await api('/api/accounts?audit=1&pageSize=50', { token: SUPER });
  assert.equal(r.data.ok, true);
  const actions = r.data.entries.map((e) => e.action);
  for (const expected of ['issue', 'reissue', 'suspend', 'resume', 'release', 'reassign']) {
    assert.ok(actions.includes(expected), '記録に ' + expected + ' がある');
  }
  const reassignEntry = r.data.entries.find((e) => e.action === 'reassign' &&
    e.targetLoginId === hanako.loginId);
  assert.equal(reassignEntry.detail.fromRoomId, '02');
  assert.equal(reassignEntry.detail.toRoomId, '10');
  assert.ok(reassignEntry.actor, '操作者が分かる');
  assert.ok(reassignEntry.createdAt, '時刻が分かる');
  const auditJson = JSON.stringify(r.data);
  assert.ok(!auditJson.includes(newPassword), '記録にパスワードを残さない');
  // ユーザーごとの記録
  r = await api('/api/accounts?detail=' + hanako.account.accountId, { token: SUPER });
  assert.ok(r.data.audit.length >= 3);
  assert.ok(r.data.audit.every((e) => e.targetAccountId === hanako.account.accountId));
  console.log('user-admin http checks ok');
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
  unitChecks();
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
