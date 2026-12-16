// Vercel Function: /api/accounts
// スーパーユーザー専用: ID/pass発行・一覧・再発行・停止/再開・部屋解放。
// 発行時に空き部屋を自動で1つ割り当てる。初期パスワードの平文は
// 発行/再発行の応答で1回だけ返し、DBにはscryptハッシュだけ保存する。
import { getStore, sanitizeDbError } from './_store.js';
import {
  accountUserKey, authFailureReason, generateLoginId, generatePassword,
  hashPassword, readBody, requireSession, send,
} from './_auth.js';

function publicAccount(a) {
  return {
    accountId: a.accountId, loginId: a.loginId, displayName: a.displayName,
    memo: a.memo, roomId: a.roomId, releasedRoomId: a.releasedRoomId,
    status: a.status, googleLinked: a.googleLinked,
    createdAt: a.createdAt, lastLoginAt: a.lastLoginAt,
  };
}

export default async function handler(req, res) {
  try {
    const store = await getStore();
    if (store.kind === 'none') { send(res, 503, { ok: false, reason: 'no-database' }); return; }
    const { session } = await requireSession(store, req);
    if (session.status !== 'valid') {
      send(res, 401, { ok: false, reason: authFailureReason(session) });
      return;
    }
    if (!session.superuser) { send(res, 403, { ok: false, reason: 'forbidden' }); return; }

    if (req.method === 'GET') {
      const accounts = await store.listAccounts();
      send(res, 200, { ok: true, accounts: accounts.map(publicAccount) });
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader?.('Allow', 'GET, POST');
      send(res, 405, { ok: false, reason: 'method-not-allowed' });
      return;
    }
    const body = await readBody(req);
    const action = String((body && body.action) || '');

    if (action === 'issue') {
      const displayName = String(body.displayName || '').trim().slice(0, 40);
      const memo = String(body.memo || '').trim().slice(0, 500);
      if (!displayName) { send(res, 400, { ok: false, reason: 'display-name-required' }); return; }
      const password = generatePassword();
      const passwordHash = await hashPassword(password);
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          const result = await store.issueAccount({
            displayName, memo, loginId: generateLoginId(), passwordHash,
          });
          if (result.error === 'no-vacancy') {
            send(res, 409, { ok: false, reason: 'no-vacancy' });
            return;
          }
          send(res, 200, {
            ok: true, account: publicAccount(result.account),
            loginId: result.account.loginId, password,
          });
          return;
        } catch (e) {
          if (e && (e.code === '23505' || /unique|duplicate/i.test(String(e.message)))) continue;
          throw e;
        }
      }
      send(res, 500, { ok: false, reason: 'issue-failed' });
      return;
    }

    const accountId = String(body.accountId || '');
    const account = accountId ? await store.getAccountById(accountId) : null;
    if (!account) { send(res, 404, { ok: false, reason: 'account-not-found' }); return; }

    if (action === 'reissue') {
      if (account.status === 'released') {
        send(res, 409, { ok: false, reason: 'account-released' });
        return;
      }
      const password = generatePassword();
      await store.updateAccountPassword(accountId, await hashPassword(password));
      await store.revokeUserSessions(accountUserKey(accountId), {
        reason: 'credentials-changed',
      });
      send(res, 200, {
        ok: true, account: publicAccount(await store.getAccountById(accountId)),
        loginId: account.loginId, password,
      });
      return;
    }
    if (action === 'suspend' || action === 'resume' || action === 'release') {
      const status = action === 'suspend' ? 'suspended'
        : action === 'resume' ? 'active' : 'released';
      if (account.status === 'released' && status !== 'released') {
        send(res, 409, { ok: false, reason: 'account-released' });
        return;
      }
      const updated = await store.setAccountStatus(accountId, status);
      send(res, 200, { ok: true, account: publicAccount(updated) });
      return;
    }
    send(res, 400, { ok: false, reason: 'invalid-action' });
  } catch (err) {
    console.error('gallery accounts error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500, { ok: false, reason });
  }
}
