// 認証共通処理: ID/pass (scrypt)・Google/Apple IDトークン検証・セッション発行。
// アカウント単位 (user_key) で扱い、ログイン方法に依存しない。
// メールアドレスは返さない・表示しない・保存しない。
import {
  createHash, createPublicKey, randomBytes, scrypt, timingSafeEqual,
  verify as cryptoVerify,
} from 'node:crypto';
import { accountHashOf } from './_store.js';
import {
  AVATAR_CATALOG, normalizeAvatarCatalog, normalizeEmoteOrder,
} from '../public/avatar-catalog.js';
import {
  CHARA_PRESETS, normalizeCharaParams,
} from '../public/chara-params.js';

export function send(res, status, obj) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(status).json(obj);
    return;
  }
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}
export async function readBody(req, maxBytes) {
  const limit = maxBytes || 64 * 1024;
  if (req.body !== undefined && req.body !== null && req.body !== '') {
    return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('payload-too-large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}
export function bearerToken(req) {
  const header = String((req.headers && req.headers.authorization) || '');
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}
export function clientIp(req) {
  const fwd = String((req.headers && req.headers['x-forwarded-for']) || '');
  return (fwd.split(',')[0] || '').trim() ||
    String((req.headers && req.headers['x-real-ip']) || '') || 'unknown';
}

/* ---------------- パスワード (scrypt・ソルト付き) ---------------- */
const SCRYPT = { N: 32768, r: 8, p: 1, keylen: 64, maxmem: 128 * 1024 * 1024 };
function scryptAsync(password, salt, keylen, opts) {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key)));
  });
}
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(String(password), salt, SCRYPT.keylen, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p,
    salt.toString('base64'), key.toString('base64')].join('$');
}
export async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    const opts = {
      N: Number(parts[1]), r: Number(parts[2]), p: Number(parts[3]),
      maxmem: SCRYPT.maxmem,
    };
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (!expected.length) return false;
    const actual = await scryptAsync(String(password), salt, expected.length, opts);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}
// アカウントが無い場合も同じ時間をかけるためのダミーハッシュ
let dummyHashPromise = null;
export function dummyPasswordHash() {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(randomBytes(24).toString('base64'));
  return dummyHashPromise;
}

const ID_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';
function randomString(chars, len) {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += chars[bytes[i] % chars.length];
  return out;
}
export function generateLoginId() { return 'g' + randomString(ID_CHARS, 8); }
export function generatePassword() {
  return [0, 1, 2, 3].map(() => randomString(ID_CHARS, 4)).join('-');
}
export const normalizeLoginId = (v) => String(v || '').trim().toLowerCase().slice(0, 64);

/* ---------------- IDトークン検証 (Google / Apple) ---------------- */
const PROVIDERS = {
  Google: {
    jwksUrl: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
    audience: () => process.env.GOOGLE_CLIENT_ID || '',
  },
  Apple: {
    jwksUrl: 'https://appleid.apple.com/auth/keys',
    issuers: ['https://appleid.apple.com'],
    audience: () => process.env.APPLE_CLIENT_ID || '',
  },
};
const jwksCache = new Map();
async function fetchJwks(url, force) {
  const cached = jwksCache.get(url);
  if (!force && cached && Date.now() - cached.fetchedAt < 3600 * 1000) return cached.keys;
  const controller = typeof AbortController !== 'undefined'
    ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), 5000) : 0;
  let res;
  try {
    res = await fetch(url, controller ? { signal: controller.signal } : undefined);
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!res.ok) throw new Error('jwks-fetch-failed');
  const data = await res.json();
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(url, { keys, fetchedAt: Date.now() });
  return keys;
}
function b64urlJson(part) {
  return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}
export async function verifyIdToken(provider, credential) {
  const cfg = PROVIDERS[provider];
  if (!cfg) throw new Error('unknown-provider');
  const audience = cfg.audience();
  if (!audience) throw new Error('provider-not-configured');
  const parts = String(credential || '').split('.');
  if (parts.length !== 3) throw new Error('invalid-token');
  const header = b64urlJson(parts[0]);
  const claims = b64urlJson(parts[1]);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('invalid-token');
  if (!cfg.issuers.includes(claims.iss)) throw new Error('invalid-issuer');
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!auds.includes(audience)) throw new Error('invalid-audience');
  const now = Math.floor(Date.now() / 1000);
  if (!claims.exp || claims.exp <= now) throw new Error('token-expired');
  if (!claims.sub) throw new Error('invalid-token');
  let keys = await fetchJwks(cfg.jwksUrl, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchJwks(cfg.jwksUrl, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error('unknown-key');
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  const signed = Buffer.from(parts[0] + '.' + parts[1]);
  const signature = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (!cryptoVerify('RSA-SHA256', signed, key, signature)) throw new Error('invalid-signature');
  return claims;
}
// スーパーユーザー判定: メールアドレス自体は置かず、ハッシュと照合する。
export function isSuperuserClaims(provider, claims) {
  const expected = String(process.env.GALLERY_SUPERUSER_EMAIL_SHA256 ||
    'a3b41c9458d5fd5c027ccf0b12538908e5faee277ba6e99188ce863c4b984c01').trim().toLowerCase();
  if (provider !== 'Google' || !expected) return false;
  if (!(claims.email_verified === true || claims.email_verified === 'true')) return false;
  const email = String(claims.email || '').trim().toLowerCase();
  if (!email) return false;
  const actual = createHash('sha256').update(email).digest('hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

/* ---------------- 個人設定の検証 ---------------- */
const ENUMS = Object.fromEntries(
  Object.entries(AVATAR_CATALOG).map(([k, opts]) => [k, opts.map(([id]) => id)]));
export function sanitizeProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const a = (raw.avatar && typeof raw.avatar === 'object' && !Array.isArray(raw.avatar))
    ? raw.avatar : {};
  const avatar = {
    name: String(a.name == null ? '' : a.name).trim().slice(0, 16),
    nameCustom: a.nameCustom === true,
  };
  Object.assign(avatar, normalizeAvatarCatalog(a));
  const fp = Math.trunc(Number(a.facePattern));
  avatar.facePattern = fp >= 1 && fp <= 10 ? fp : 1;
  // モデル種別と CharaCraft パラメータ (検証は chara-params.js に寄せる)
  avatar.model = a.model === 'chara' ? 'chara' : 'round';
  avatar.charaPreset = CHARA_PRESETS.some((p) => p.id === a.charaPreset)
    ? a.charaPreset : '';
  avatar.chara = (a.chara && typeof a.chara === 'object' && !Array.isArray(a.chara))
    ? normalizeCharaParams(a.chara) : null;
  for (const field of ['skin', 'hairColor', 'topColor', 'bottomColor', 'shoeColor', 'eyeColor']) {
    avatar[field] = /^#[0-9a-fA-F]{6}$/.test(a[field] || '') ? a[field].toLowerCase() : null;
  }
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume)
    ? Math.min(1, Math.max(0, raw.volume)) : 0.6;
  return {
    avatar, volume, muted: raw.muted === true,
    emoteOrder: normalizeEmoteOrder(raw.emoteOrder),
  };
}

/* ---------------- セッション / アカウント ---------------- */
export const accountUserKey = (accountId) => 'account:' + accountId;
// ユーザー情報として表示する名前はプレイヤー名だけにする。
// Google等の実名 (claims.name) は保存も表示もしない。
export function playerNameFromProfile(profile) {
  const a = profile && profile.avatar;
  if (!a || a.nameCustom !== true) return '';
  return String(a.name || '').trim().slice(0, 16);
}
// Google/Facebookログインで作られたアカウントは memo が固定値。
// その displayName は旧版で実名が入っている可能性があるため表示に使わない。
export function isProviderCreatedAccount(account) {
  return !!account && account.memo === 'Googleログイン';
}
export function fallbackPlayerName(account) {
  if (!account || isProviderCreatedAccount(account)) return '';
  const name = String(account.displayName || '').trim();
  return name && name !== 'ゲスト' ? name : '';
}
export async function playerNameForAccount(store, account) {
  if (!account) return '';
  const profile = await store.getProfile(accountUserKey(account.accountId))
    .catch(() => null);
  return playerNameFromProfile(profile) || fallbackPlayerName(account);
}
export async function playerNamesForAccounts(store, accounts) {
  const out = new Map();
  let profiles = null;
  if (store && typeof store.listProfiles === 'function') {
    profiles = await store.listProfiles().catch(() => null);
  }
  for (const a of accounts || []) {
    let name = '';
    if (profiles) name = playerNameFromProfile(profiles.get(accountUserKey(a.accountId)));
    else name = await playerNameForAccount(store, a);
    out.set(a.accountId, name || fallbackPlayerName(a));
  }
  return out;
}
export function publicUser({ provider, playerName, sub, superuser, account }) {
  const name = String(playerName || '').trim().slice(0, 16);
  return {
    provider,
    name,
    playerName: name,
    sub: sub || '',
    superuser: superuser === true,
    accountId: account ? account.accountId : null,
    loginId: account ? account.loginId : null,
    displayName: name || null,
    roomId: account ? account.roomId : null,
    googleLinked: account ? account.googleLinked === true : false,
    facebookLinked: account ? account.facebookLinked === true : false,
    needsHouse: !!(account && !account.roomId && account.status === 'active'),
  };
}
// 新規セッション発行 = 同一アカウントの旧セッション失効 (後勝ち1セッション)
export async function issueSession(store, { userKey, superuser, accountId }) {
  const token = randomBytes(32).toString('base64url');
  await store.createSession({ userKey, superuser, accountId, token });
  return token;
}
export async function requireSession(store, req) {
  const token = bearerToken(req);
  const session = await store.getSession(token);
  return { token, session };
}
// 置き換えられた旧端末へ、読み取り専用の追従トークンを発行する
export async function followTokenForReplaced(store, req, session) {
  if (!session || session.status !== 'replaced' || !session.userKey) return null;
  const presenceSessionId = String(
    (req.headers && req.headers['x-gallery-presence-session']) || '').slice(0, 64);
  return store.issueFollowToken(
    session.userKey, session.account ? session.account.accountId : null, presenceSessionId);
}
export function authFailureReason(session) {
  if (!session || session.status === 'invalid') return 'login-required';
  if (session.status === 'replaced') return 'session-replaced';
  if (session.status === 'credentials-changed') return 'credentials-changed';
  if (session.status === 'account-banned') return 'account-banned';
  if (session.status === 'account-suspended') return 'account-suspended';
  if (session.status === 'expired') return 'session-expired';
  return 'login-required';
}
// Google連携: 既に別アカウントへ連携済みのGoogleは横取りできない
export async function linkIdentity(store, accountId, provider, subject) {
  return store.linkIdentity(accountId, provider, subject);
}
export async function resolveIdentityAccount(store, provider, subject) {
  const identity = await store.getIdentity(provider, subject);
  if (!identity) return null;
  return store.getAccountById(identity.accountId);
}
export { accountHashOf };
