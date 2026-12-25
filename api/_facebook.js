// 共有モジュール: /api/facebook の実体。Vercel の関数数上限
// (Hobby 12個) 対策で単独エンドポイントにはせず api/accounts.js に
// 同梱し、vercel.json の rewrite
// (/api/facebook -> /api/accounts?__ep=facebook) で振り分ける。
// Facebookログイン (Meta)。サーバー側で認可コードを交換し、
// debug_token でアプリIDと有効性を検証する。取得は識別子のみで、
// メールアドレスや実名は取得・保存・表示しない (scope は public_profile)。
//   GET  ?action=start[&mode=link]   Facebookへリダイレクト (state付き)
//   GET  ?action=callback&code&state 検証してセッション発行、/#fb=... へ
//   POST ?action=data-deletion       Metaからの削除要求 (signed_request)
//   GET  ?action=deletion-status&code=... 削除状況
// 環境変数: FACEBOOK_APP_ID / FACEBOOK_APP_SECRET (秘密はサーバーのみ)
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getStore, sanitizeDbError } from './_store.js';
import {
  accountUserKey, issueSession, linkIdentity, playerNameForAccount, publicUser,
  resolveIdentityAccount, sanitizeProfile, send,
} from './_auth.js';

const GRAPH = 'https://graph.facebook.com/v21.0';

export function facebookConfig(env = process.env) {
  return {
    appId: String(env.FACEBOOK_APP_ID || ''),
    appSecret: String(env.FACEBOOK_APP_SECRET || ''),
  };
}
function redirectUri(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0];
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  return proto + '://' + host + '/api/facebook?action=callback';
}
function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function redirect(res, url, cookie) {
  res.statusCode = 302;
  res.setHeader('Location', url);
  if (cookie) res.setHeader('Set-Cookie', cookie);
  res.end();
}
// アクセストークンが自アプリ向けで有効か debug_token で検証し、
// /me?fields=id で識別子だけ取る (名前・メールは取らない)。
export async function verifyFacebookToken(accessToken, cfg, fetchFn = fetch) {
  const appToken = cfg.appId + '|' + cfg.appSecret;
  const dbgRes = await fetchFn(GRAPH + '/debug_token?input_token=' +
    encodeURIComponent(accessToken) + '&access_token=' +
    encodeURIComponent(appToken));
  const dbg = await dbgRes.json().catch(() => ({}));
  const data = dbg && dbg.data;
  if (!data || data.is_valid !== true || String(data.app_id) !== cfg.appId ||
      !data.user_id) {
    throw new Error('invalid-facebook-token');
  }
  const meRes = await fetchFn(GRAPH + '/me?fields=id&access_token=' +
    encodeURIComponent(accessToken));
  const me = await meRes.json().catch(() => ({}));
  if (!me || String(me.id) !== String(data.user_id)) {
    throw new Error('invalid-facebook-token');
  }
  return { userId: String(data.user_id) };
}
// Metaの signed_request (データ削除要求) を HMAC-SHA256 で検証する。
export function verifySignedRequest(signedRequest, appSecret) {
  const parts = String(signedRequest || '').split('.');
  if (parts.length !== 2 || !appSecret) return null;
  const [sigPart, payloadPart] = parts;
  const expected = createHmac('sha256', appSecret)
    .update(payloadPart).digest();
  let given;
  try {
    given = Buffer.from(sigPart.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  } catch (e) { return null; }
  if (given.length !== expected.length ||
      !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(
      payloadPart.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    if (payload.algorithm && payload.algorithm !== 'HMAC-SHA256') return null;
    return payload;
  } catch (e) { return null; }
}

export default async function handler(req, res) {
  try {
    const cfg = facebookConfig();
    const url = new URL(req.url || '/api/facebook', 'http://localhost');
    const action = url.searchParams.get('action') || '';
    const store = await getStore();

    if (action === 'deletion-status') {
      const code = String(url.searchParams.get('code') || '').slice(0, 64);
      const found = code ? await store.getDeletionRequest(code) : null;
      send(res, found ? 200 : 404, found
        ? { ok: true, code: found.code, status: found.status }
        : { ok: false, reason: 'not-found' });
      return;
    }

    if (action === 'data-deletion' && req.method === 'POST') {
      // Metaからの削除要求。署名検証できないものは受け付けない。
      let body = '';
      for await (const chunk of req) body += chunk;
      const params = new URLSearchParams(body);
      const payload = cfg.appSecret
        ? verifySignedRequest(params.get('signed_request'), cfg.appSecret)
        : null;
      if (!payload || !payload.user_id) {
        send(res, 400, { ok: false, reason: 'invalid-signed-request' });
        return;
      }
      const account = await resolveIdentityAccount(
        store, 'Facebook', String(payload.user_id));
      let roomId = null;
      if (account) {
        const result = await store.deleteAccountData(account.accountId);
        roomId = result.roomId || null;
        await store.recordAudit({
          actor: 'meta-data-deletion', action: 'data-deletion',
          accountId: account.accountId, roomId, detail: {},
        }).catch(() => {});
      }
      const code = randomBytes(12).toString('hex');
      await store.recordDeletionRequest(code);
      const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0];
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      send(res, 200, {
        url: proto + '://' + host + '/data-deletion?code=' + code,
        confirmation_code: code,
      });
      return;
    }

    if (!cfg.appId || !cfg.appSecret) {
      send(res, 503, { ok: false, reason: 'facebook-not-configured' });
      return;
    }

    if (action === 'start') {
      const mode = url.searchParams.get('mode') === 'link' ? 'link' : 'login';
      const state = randomBytes(24).toString('base64url');
      // link時は現在のセッションを httpOnly cookie で引き継ぐ
      const sessionToken = mode === 'link'
        ? String(url.searchParams.get('session') || '') : '';
      const cookieValue = encodeURIComponent(JSON.stringify(
        { state, mode, sessionToken }));
      const dialog = 'https://www.facebook.com/v21.0/dialog/oauth' +
        '?client_id=' + encodeURIComponent(cfg.appId) +
        '&redirect_uri=' + encodeURIComponent(redirectUri(req)) +
        '&state=' + encodeURIComponent(state) +
        '&scope=public_profile&response_type=code';
      redirect(res, dialog,
        'fb_oauth=' + cookieValue + '; Path=/api/facebook; HttpOnly; ' +
        'SameSite=Lax; Max-Age=600' +
        (String(req.headers['x-forwarded-proto'] || '').includes('https')
          ? '; Secure' : ''));
      return;
    }

    if (action === 'callback') {
      const cookies = parseCookies(req);
      let saved = null;
      try { saved = JSON.parse(cookies.fb_oauth || 'null'); } catch (e) { saved = null; }
      const clearCookie = 'fb_oauth=; Path=/api/facebook; HttpOnly; ' +
        'SameSite=Lax; Max-Age=0';
      const fail = (reason) => redirect(res, '/#fb_error=' + reason, clearCookie);
      if (!saved || !saved.state ||
          saved.state !== url.searchParams.get('state')) {
        fail('state-mismatch');
        return;
      }
      const code = url.searchParams.get('code') || '';
      if (!code) { fail('no-code'); return; }
      const tokenRes = await fetch(GRAPH + '/oauth/access_token' +
        '?client_id=' + encodeURIComponent(cfg.appId) +
        '&client_secret=' + encodeURIComponent(cfg.appSecret) +
        '&redirect_uri=' + encodeURIComponent(redirectUri(req)) +
        '&code=' + encodeURIComponent(code));
      const tokenData = await tokenRes.json().catch(() => ({}));
      if (!tokenData.access_token) { fail('token-exchange-failed'); return; }
      let verified;
      try {
        verified = await verifyFacebookToken(tokenData.access_token, cfg);
      } catch (e) { fail('invalid-token'); return; }
      const subject = verified.userId;

      if (saved.mode === 'link') {
        const session = await store.getSession(saved.sessionToken);
        if (session.status !== 'valid' || !session.account) {
          fail('link-session-invalid');
          return;
        }
        const result = await linkIdentity(
          store, session.account.accountId, 'Facebook', subject);
        if (!result.ok) { fail('identity-already-linked'); return; }
        redirect(res, '/#fb_linked=1', clearCookie);
        return;
      }

      let account = await resolveIdentityAccount(store, 'Facebook', subject);
      if (account && account.status === 'banned') { fail('account-banned'); return; }
      if (account && account.status !== 'active') { fail('account-suspended'); return; }
      if (!account) {
        let created = null;
        for (let i = 0; i < 5 && !created; i++) {
          try {
            created = await store.createAccountWithoutRoom({
              displayName: 'ゲスト',
              loginId: 'f' + randomBytes(6).toString('hex'),
            });
          } catch (e) { if (!e || e.code !== '23505') throw e; }
        }
        if (!created) { fail('server-error'); return; }
        const linkResult = await linkIdentity(
          store, created.account.accountId, 'Facebook', subject);
        if (!linkResult.ok) {
          account = await resolveIdentityAccount(store, 'Facebook', subject);
          if (!account || account.status !== 'active') {
            fail('identity-already-linked');
            return;
          }
        } else {
          account = await store.getAccountById(created.account.accountId);
          await store.recordAudit({
            actor: 'facebook-login', action: 'facebook-account',
            accountId: account.accountId, roomId: null, detail: {},
          }).catch(() => {});
        }
      }
      const sessionToken = await issueSession(store, {
        userKey: accountUserKey(account.accountId),
        superuser: false, accountId: account.accountId,
      });
      await store.touchLastLogin(account.accountId);
      const user = publicUser({
        provider: 'Facebook', sub: '',
        playerName: await playerNameForAccount(store, account),
        superuser: false, account,
      });
      const profile = sanitizeProfile(
        await store.getProfile(accountUserKey(account.accountId)));
      const payload = Buffer.from(JSON.stringify(
        { sessionToken, user, profile })).toString('base64url');
      redirect(res, '/#fb=' + payload, clearCookie);
      return;
    }

    send(res, 400, { ok: false, reason: 'invalid-action' });
  } catch (err) {
    console.error('gallery facebook error:', sanitizeDbError(err));
    send(res, 500, { ok: false, reason: 'server-error' });
  }
}
