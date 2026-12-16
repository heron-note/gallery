// Vercel Function: /api/profile
// ログインと個人設定。ログイン方法は ID/pass (発行制・部屋権限付き) と
// Google / Apple。どちらもアカウント単位で、後勝ち1セッション。
// Googleログインだけでは部屋使用権限にならない。ID/passアカウントへ
// Googleを連携すると、権限・プロフィールごとGoogleでも入れる。
//
//   POST {action:'login', provider:'Google'|'Apple', credential}
//   POST {action:'login-password', loginId, password}
//   POST {action:'change-password', currentPassword, newPassword} (要ログイン)
//   POST {action:'link-google', credential}   (ID/passログイン中にGoogle連携)
//   POST {action:'link-password', loginId, password} (Googleログイン中に連携)
//   POST {action:'unlink-google'}             (要アカウントログイン)
//   POST {action:'logout'}                    (要ログイン)
//   GET / PUT 個人設定 (要ログイン、DB優先)
import { createHash } from 'node:crypto';
import { getStore, sanitizeDbError } from './_store.js';
import {
  accountUserKey, authFailureReason, bearerToken, clientIp, dummyPasswordHash,
  followTokenForReplaced, hashPassword, isSuperuserClaims, issueSession,
  linkIdentity, normalizeLoginId, publicUser, readBody, requireSession,
  resolveIdentityAccount, sanitizeProfile, send, verifyIdToken, verifyPassword,
} from './_auth.js';

async function loginSuccess(store, res, { userKey, superuser, account, provider, name, sub }) {
  const sessionToken = await issueSession(store, {
    userKey, superuser, accountId: account ? account.accountId : null,
  });
  if (account) await store.touchLastLogin(account.accountId);
  send(res, 200, {
    ok: true, sessionToken,
    user: publicUser({ provider, name, sub, superuser, account }),
    profile: sanitizeProfile(await store.getProfile(userKey)),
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
            name: '', sub: '', superuser: session.superuser, account: session.account,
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
        account, provider: 'ID/pass', name: account.displayName, sub: '',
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
      if (linked && linked.status === 'active') {
        await loginSuccess(store, res, {
          userKey: accountUserKey(linked.accountId), superuser,
          account: linked, provider, name: claims.name || '', sub: String(claims.sub),
        });
        return;
      }
      if (linked && linked.status !== 'active' && !superuser) {
        send(res, 401, { ok: false, reason: 'invalid-credential' });
        return;
      }
      // 未連携Google: プロフィール保存のみ。部屋使用権限は付かない。
      await loginSuccess(store, res, {
        userKey: provider + ':' + claims.sub, superuser,
        account: null, provider, name: claims.name || '', sub: String(claims.sub),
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
          provider: 'ID/pass', name: account.displayName, sub: '',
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
        account: fresh, provider, name: fresh.displayName, sub: subject,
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
          provider: 'ID/pass', name: account.displayName, sub: '',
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
