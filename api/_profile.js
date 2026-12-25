// 共有モジュール: /api/profile の実体 (入口は api/index.js)。
// ログインと個人設定。ログイン方法は ID/pass (発行制・部屋権限付き) と
// Google / Apple。どちらもアカウント単位で、後勝ち1セッション。
// Googleログインでアカウントが作られ、地図から空き家を選んで持てる。
// ID/passアカウントへGoogleを連携した場合は同じ家を引き継ぐ。
//
//   POST {action:'login', provider:'Google'|'Apple', credential}
//   POST {action:'login-password', loginId, password}
//   POST {action:'change-password', currentPassword, newPassword} (要ログイン)
//   POST {action:'link-google', credential}   (ID/passログイン中にGoogle連携)
//   POST {action:'link-password', loginId, password} (Googleログイン中に連携)
//   POST {action:'unlink-google'}             (要アカウントログイン)
//   POST {action:'logout'}                    (要ログイン)
//   GET / PUT 個人設定 (要ログイン、DB優先)
import { createHash, randomBytes } from 'node:crypto';
import { buildTownPlots } from '../public/town-layout.js';
import { getStore, sanitizeDbError } from './_store.js';
import {
  accountUserKey, authFailureReason, bearerToken, clientIp, dummyPasswordHash,
  followTokenForReplaced, hashPassword, isSuperuserClaims, issueSession,
  linkIdentity, normalizeLoginId, publicUser, readBody, requireSession,
  fallbackPlayerName, playerNameForAccount, playerNameFromProfile,
  resolveIdentityAccount,
  sanitizeProfile, send, verifyIdToken, verifyPassword,
} from './_auth.js';

async function loginSuccess(store, res, { userKey, superuser, account, provider, sub }) {
  // セッション発行・プロフィール取得・最終ログイン記録は互いに
  // 依存しない。直列に待つとログイン応答が遅れ、画面では
  // 「ログインできたのに切り替わらない」ように見えるため並行する。
  const [sessionToken, profile] = await Promise.all([
    issueSession(store, {
      userKey, superuser, accountId: account ? account.accountId : null,
    }),
    store.getProfile(userKey),
    account ? store.touchLastLogin(account.accountId).catch(() => {}) : null,
  ]);
  const cleanProfile = sanitizeProfile(profile);
  send(res, 200, {
    ok: true, sessionToken,
    user: publicUser({
      provider, sub, superuser, account,
      playerName: playerNameFromProfile(cleanProfile) || fallbackPlayerName(account),
    }),
    profile: cleanProfile,
  });
}

async function passwordLogin(store, req, res, body) {
  const loginId = normalizeLoginId(body.loginId);
  const password = String(body.password || '');
  const ipHash = createHash('sha256').update(clientIp(req)).digest('hex');
  const idHash = createHash('sha256').update(loginId).digest('hex');
  const entries = [
    { key: 'idip:' + createHash('sha256').update(loginId + '|' + ipHash).digest('hex'), limit: 8 },
    { key: 'id:' + idHash, limit: 25 },
  ];
  const keys = entries.map((e) => e.key);
  if (await store.loginLocked(keys)) {
    send(res, 429, { ok: false, reason: 'too-many-attempts' });
    return null;
  }
  const account = loginId ? await store.getAccountByLoginId(loginId) : null;
  const hash = account ? account.passwordHash : await dummyPasswordHash();
  const passwordOk = password.length > 0 && password.length <= 256 &&
    await verifyPassword(password, hash);
  if (!account || account.status !== 'active' || !passwordOk) {
    await store.recordLoginFailure(entries);
    // IDの存在有無・停止中かどうかが分かる応答にしない
    send(res, 401, { ok: false, reason: 'invalid-credentials' });
    return null;
  }
  await store.clearLoginFailures(keys);
  return account;
}

export default async function handler(req, res) {
  try {
    const store = await getStore();
    if (store.kind === 'none') { send(res, 200, { ok: false, reason: 'no-database' }); return; }

    if (req.method === 'GET' || req.method === 'PUT') {
      const { session } = await requireSession(store, req);
      if (session.status !== 'valid') {
        const followToken = await followTokenForReplaced(store, req, session);
        send(res, 401, {
          ok: false, reason: authFailureReason(session),
          ...(followToken ? { followToken } : {}),
        });
        return;
      }
      if (req.method === 'GET') {
        send(res, 200, {
          ok: true, superuser: session.superuser,
          user: publicUser({
            provider: session.account ? 'ID/pass' : session.userKey.split(':')[0],
            playerName: playerNameFromProfile(
              sanitizeProfile(await store.getProfile(session.userKey))) ||
              await playerNameForAccount(store, session.account),
            sub: '', superuser: session.superuser, account: session.account,
          }),
          profile: sanitizeProfile(await store.getProfile(session.userKey)),
        });
        return;
      }
      const body = await readBody(req);
      const profile = sanitizeProfile(body && body.profile ? body.profile : body);
      if (!profile) { send(res, 400, { ok: false, reason: 'invalid-profile' }); return; }
      await store.putProfile(session.userKey, profile);
      send(res, 200, { ok: true, profile });
      return;
    }

    if (req.method !== 'POST') {
      res.setHeader?.('Allow', 'GET, PUT, POST');
      send(res, 405, { ok: false, reason: 'method-not-allowed' });
      return;
    }
    const body = await readBody(req);
    const action = String((body && body.action) || '');

    if (action === 'logout') {
      const token = bearerToken(req);
      const session = await store.getSession(token);
      if (session && session.status === 'valid') await store.revokeSession(token);
      if (session && session.status === 'valid' && session.userKey) {
        // 追従側へ即座に終了を伝えるため在室表示も消す
        await store.revokeUserSessions(session.userKey, { reason: 'replaced' })
          .catch(() => {});
      }
      send(res, 200, { ok: true });
      return;
    }

    if (action === 'login-password') {
      const account = await passwordLogin(store, req, res, body);
      if (!account) return;
      await loginSuccess(store, res, {
        userKey: accountUserKey(account.accountId), superuser: false,
        account, provider: 'ID/pass', sub: '',
      });
      return;
    }

    if (action === 'login') {
      const provider = String(body.provider || '');
      let claims;
      try {
        claims = await verifyIdToken(provider, body.credential);
      } catch (e) {
        send(res, 401, {
          ok: false,
          reason: e && e.message === 'provider-not-configured'
            ? 'provider-not-configured' : 'invalid-credential',
        });
        return;
      }
      const superuser = isSuperuserClaims(provider, claims);
      const linked = await resolveIdentityAccount(store, provider, String(claims.sub));
      if (linked && linked.status === 'banned' && !superuser) {
        send(res, 403, { ok: false, reason: 'account-banned' });
        return;
      }
      if (linked && linked.status === 'active') {
        await loginSuccess(store, res, {
          userKey: accountUserKey(linked.accountId), superuser,
          account: linked, provider, sub: String(claims.sub),
        });
        return;
      }
      if (linked && linked.status !== 'active' && !superuser) {
        send(res, 401, { ok: false, reason: 'invalid-credential' });
        return;
      }
      if (superuser) {
        await loginSuccess(store, res, {
          userKey: provider + ':' + claims.sub, superuser,
          account: null, provider, sub: String(claims.sub),
        });
        return;
      }
      // 未連携Google: アカウントを作って連携し、家は地図で選んでもらう。
      // 実名・メールアドレスは保存も表示もしない (識別子 sub のみ)。
      // プレイヤー名は本人が名前設定で決めるまで未設定。
      const displayName = 'ゲスト';
      let created = null;
      for (let i = 0; i < 5 && !created; i++) {
        try {
          created = await store.createAccountWithoutRoom({
            displayName,
            loginId: 'g' + randomBytes(6).toString('hex'),
          });
        } catch (e) { if (!e || e.code !== '23505') throw e; }
      }
      if (!created) { send(res, 500, { ok: false, reason: 'server-error' }); return; }
      const linkResult = await linkIdentity(
        store, created.account.accountId, provider, String(claims.sub));
      if (!linkResult.ok) {
        // 同時ログインで先に作られたアカウントを使う
        const raced = await resolveIdentityAccount(store, provider, String(claims.sub));
        if (raced && raced.status === 'active') {
          await loginSuccess(store, res, {
            userKey: accountUserKey(raced.accountId), superuser,
            account: raced, provider, sub: String(claims.sub),
          });
          return;
        }
        send(res, 409, { ok: false, reason: 'identity-already-linked' });
        return;
      }
      const fresh = await store.getAccountById(created.account.accountId);
      await store.recordAudit({
        actor: 'google-login', action: 'google-account',
        accountId: fresh.accountId, roomId: null,
        detail: {},
      }).catch(() => {});
      await loginSuccess(store, res, {
        userKey: accountUserKey(fresh.accountId), superuser,
        account: fresh, provider, sub: String(claims.sub),
      });
      return;
    }

    // 以降はログイン必須
    const { token, session } = await requireSession(store, req);
    if (session.status !== 'valid') {
      const followToken = await followTokenForReplaced(store, req, session);
      send(res, 401, {
        ok: false, reason: authFailureReason(session),
        ...(followToken ? { followToken } : {}),
      });
      return;
    }

    if (action === 'house-map' || action === 'claim-house') {
      if (!session.account) { send(res, 403, { ok: false, reason: 'no-account' }); return; }
      if (session.account.status === 'banned') {
        send(res, 403, { ok: false, reason: 'account-banned' }); return;
      }
      if (action === 'house-map') {
        const accounts = await store.listAccounts();
        const taken = new Set(accounts
          .filter((a) => a.roomId && a.status !== 'released')
          .map((a) => a.roomId));
        const { state } = await store.getState();
        const plots = buildTownPlots().map((pl) => {
          const space = (state.rooms || {})[pl.roomId];
          const occupied = taken.has(pl.roomId) || !!(space && space.occupied);
          return {
            roomId: pl.roomId, street: pl.street, address: pl.address,
            x: pl.x, z: pl.z, vacant: !occupied,
            mine: session.account.roomId === pl.roomId,
          };
        });
        send(res, 200, {
          ok: true, plots, myRoomId: session.account.roomId || null,
          vacantCount: plots.filter((x) => x.vacant).length,
        });
        return;
      }
      const roomId = String(body.roomId || '');
      const plot = buildTownPlots().find((pl) => pl.roomId === roomId);
      if (!plot) { send(res, 400, { ok: false, reason: 'unknown-house' }); return; }
      const result = await store.claimRoom(session.account.accountId, roomId);
      if (result.error === 'room-taken') {
        send(res, 409, {
          ok: false, reason: 'room-taken',
          message: '先に決まりました。別の空き家を選んでください。',
        });
        return;
      }
      if (result.error === 'already-has-room') {
        send(res, 409, { ok: false, reason: 'already-has-room', roomId: result.roomId });
        return;
      }
      if (result.error) { send(res, 403, { ok: false, reason: result.error }); return; }
      await store.recordAudit({
        actor: 'google-login', action: 'google-house-claim',
        accountId: session.account.accountId, roomId,
        detail: { address: plot.address },
      }).catch(() => {});
      send(res, 200, {
        ok: true, roomId,
        user: publicUser({
          provider: 'Google', sub: '',
          playerName: await playerNameForAccount(store, result.account),
          superuser: session.superuser, account: result.account,
        }),
      });
      return;
    }

    if (action === 'mcp-reissue') {
      const session = await requireSession(store, req).then((r) => r.session)
        .catch(() => null);
      if (!session || session.status !== 'valid' ||
          (!session.superuser && !session.account)) {
        send(res, 401, { ok: false, reason: 'login-required' }); return;
      }
      const issued = await store.createMcpToken({
        accountId: session.superuser ? null : session.account.accountId,
        superuser: session.superuser === true,
        label: '自分で再発行', scope: 'write',
      });
      send(res, 200, { ok: true, ...issued,
        superuser: session.superuser === true,
        roomId: session.account ? session.account.roomId : null });
      return;
    }
    if (action === 'change-password') {
      if (!session.account) { send(res, 403, { ok: false, reason: 'no-account' }); return; }
      const current = String(body.currentPassword || '');
      const next = String(body.newPassword || '');
      if (next.length < 10 || next.length > 256) {
        send(res, 400, { ok: false, reason: 'weak-password' });
        return;
      }
      const account = await store.getAccountById(session.account.accountId);
      if (!account || !(await verifyPassword(current, account.passwordHash))) {
        send(res, 401, { ok: false, reason: 'invalid-credentials' });
        return;
      }
      await store.updateAccountPassword(account.accountId, await hashPassword(next));
      // 他セッションを無効化する (現在のセッションだけ残す)
      await store.revokeUserSessions(session.userKey, {
        exceptToken: token, reason: 'credentials-changed',
      });
      send(res, 200, { ok: true });
      return;
    }

    if (action === 'link-google') {
      if (!session.account) { send(res, 403, { ok: false, reason: 'no-account' }); return; }
      let claims;
      try {
        claims = await verifyIdToken('Google', body.credential);
      } catch (e) {
        send(res, 401, { ok: false, reason: 'invalid-credential' });
        return;
      }
      const result = await linkIdentity(
        store, session.account.accountId, 'Google', String(claims.sub));
      if (!result.ok) {
        send(res, 409, { ok: false, reason: 'identity-already-linked' });
        return;
      }
      const account = await store.getAccountById(session.account.accountId);
      send(res, 200, {
        ok: true,
        user: publicUser({
          provider: 'ID/pass', sub: '',
          superuser: session.superuser, account,
        }),
      });
      return;
    }

    if (action === 'link-password') {
      // Googleログイン中 (未連携) にID/passを入力して連携する経路
      if (session.account) { send(res, 409, { ok: false, reason: 'already-linked' }); return; }
      const sep = session.userKey.indexOf(':');
      const provider = session.userKey.slice(0, sep);
      const subject = session.userKey.slice(sep + 1);
      if (!['Google', 'Apple'].includes(provider) || !subject) {
        send(res, 403, { ok: false, reason: 'no-account' });
        return;
      }
      const account = await passwordLogin(store, req, res, body);
      if (!account) return;
      const result = await linkIdentity(store, account.accountId, provider, subject);
      if (!result.ok) {
        send(res, 409, { ok: false, reason: 'identity-already-linked' });
        return;
      }
      // プロフィールはアカウント側を正とし、無ければGoogle側を引き継ぐ
      const accountKey = accountUserKey(account.accountId);
      if (!(await store.getProfile(accountKey))) {
        const googleProfile = await store.getProfile(session.userKey);
        if (googleProfile) await store.putProfile(accountKey, googleProfile);
      }
      const fresh = await store.getAccountById(account.accountId);
      await loginSuccess(store, res, {
        userKey: accountKey, superuser: session.superuser,
        account: fresh, provider, sub: subject,
      });
      return;
    }

    if (action === 'unlink-facebook') {
      if (!session.account) { send(res, 403, { ok: false, reason: 'no-account' }); return; }
      await store.unlinkIdentity(session.account.accountId, 'Facebook');
      const account = await store.getAccountById(session.account.accountId);
      send(res, 200, {
        ok: true,
        user: publicUser({
          provider: 'ID/pass', sub: '',
          superuser: session.superuser, account,
        }),
      });
      return;
    }

    if (action === 'unlink-google') {
      if (!session.account) { send(res, 403, { ok: false, reason: 'no-account' }); return; }
      await store.unlinkIdentity(session.account.accountId, 'Google');
      const account = await store.getAccountById(session.account.accountId);
      send(res, 200, {
        ok: true,
        user: publicUser({
          provider: 'ID/pass', sub: '',
          superuser: session.superuser, account,
        }),
      });
      return;
    }

    send(res, 400, { ok: false, reason: 'invalid-action' });
  } catch (err) {
    console.error('gallery profile error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500, { ok: false, reason });
  }
}
