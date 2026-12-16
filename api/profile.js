// Vercel Function: /api/profile
// ログインしたユーザーの個人設定 (名前・アバターの色/表示・音量) を
// Neon に保存する。未ログイン時はクライアントが localStorage に保存する。
//
// 認証: Google / Apple の ID トークンをサーバー側で検証 (JWKS 署名・
// aud・iss・exp) してから、ランダムなセッショントークンを発行する。
// DB にはセッショントークンの SHA-256 ハッシュだけを保存する。
// クライアントが申告する sub / email は信用しない (なりすまし防止)。
//
//   POST {action:'login', provider:'Google'|'Apple', credential:'<id_token>'}
//     -> {ok, sessionToken, user:{provider,name,sub,superuser}, profile|null}
// メールアドレスは返さない・表示しない。スーパーユーザー判定は
// 環境変数 GALLERY_SUPERUSER_EMAIL_SHA256 (小文字メールアドレスの
// SHA-256) と検証済みIDトークンのメールをサーバー側で照合する。
//   GET  Authorization: Bearer <sessionToken> -> {ok, profile|null}
//   PUT  Authorization: Bearer <sessionToken> {profile} -> {ok, profile}
//   POST {action:'logout'} Authorization: Bearer <sessionToken> -> {ok}

import { createHash, createPublicKey, randomBytes, timingSafeEqual, verify as cryptoVerify } from 'node:crypto';

const MAX_BODY_BYTES = 64 * 1024;
const SESSION_DAYS = 30;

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

function send(res, status, obj) {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(status).json(obj);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== '') {
    return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new Error('payload-too-large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function normalizeDatabaseUrl(raw) {
  let url = String(raw || '').trim();
  url = url.replace(/^psql\s+/, '').replace(/^['"]|['"]$/g, '').trim();
  try {
    const u = new URL(url);
    u.searchParams.delete('channel_binding');
    if (!u.searchParams.get('sslmode')) u.searchParams.set('sslmode', 'require');
    return u.toString();
  } catch { return url; }
}
async function getSql() {
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (!url) return null;
  const { neon } = await import('@neondatabase/serverless');
  return neon(url);
}
async function ensureTables(sql) {
  await sql`CREATE TABLE IF NOT EXISTS user_profiles (
    user_key text PRIMARY KEY, profile jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now())`;
  await sql`CREATE TABLE IF NOT EXISTS user_sessions (
    token_hash text PRIMARY KEY, user_key text NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now())`;
  await sql`ALTER TABLE user_sessions
    ADD COLUMN IF NOT EXISTS is_superuser boolean NOT NULL DEFAULT false`;
}

/* ---------------- ID トークン検証 ---------------- */
const jwksCache = new Map(); // url -> {keys, fetchedAt}
async function fetchJwks(url, force) {
  const cached = jwksCache.get(url);
  if (!force && cached && Date.now() - cached.fetchedAt < 60 * 60 * 1000) return cached.keys;
  const res = await fetch(url);
  if (!res.ok) throw new Error('jwks-fetch-failed');
  const data = await res.json();
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache.set(url, { keys, fetchedAt: Date.now() });
  return keys;
}
function b64urlJson(part) {
  return JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
}
async function verifyIdToken(provider, credential) {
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

/* ---------------- 個人設定の検証 ---------------- */
const ENUMS = {
  gender: ['female', 'male'],
  hairStyle: ['short', 'bob', 'long', 'twin', 'ponytail', 'mohawk'],
  topStyle: ['tshirt', 'hoodie', 'sailor', 'dress', 'suit', 'leather', 'kimono'],
  bottomType: ['longPants', 'shorts', 'miniSkirt', 'longSkirt'],
  accessory: ['none', 'bunnyWhite', 'bunnyPink', 'catEars', 'crown'],
};
const COLOR_FIELDS = ['skin', 'hairColor', 'topColor', 'bottomColor'];
function sanitizeProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const a = (raw.avatar && typeof raw.avatar === 'object' && !Array.isArray(raw.avatar)) ? raw.avatar : {};
  const avatar = {
    name: String(a.name == null ? '' : a.name).trim().slice(0, 16),
    nameCustom: a.nameCustom === true,
  };
  for (const [field, allowed] of Object.entries(ENUMS)) {
    avatar[field] = allowed.includes(a[field]) ? a[field] : allowed[0];
  }
  const fp = Math.trunc(Number(a.facePattern));
  avatar.facePattern = fp >= 1 && fp <= 10 ? fp : 1;
  for (const field of COLOR_FIELDS) {
    avatar[field] = /^#[0-9a-fA-F]{6}$/.test(a[field] || '') ? a[field].toLowerCase() : null;
  }
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume)
    ? Math.min(1, Math.max(0, raw.volume)) : 0.6;
  return { avatar, volume, muted: raw.muted === true };
}

/* ---------------- セッション ---------------- */
const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
function bearerToken(req) {
  const header = String((req.headers && req.headers.authorization) || '');
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}
async function sessionInfo(sql, req) {
  const token = bearerToken(req);
  if (!token) return null;
  const rows = await sql`SELECT user_key, is_superuser FROM user_sessions
    WHERE token_hash = ${hashToken(token)} AND expires_at > now()`;
  return rows.length
    ? { userKey: rows[0].user_key, superuser: rows[0].is_superuser === true } : null;
}
// スーパーユーザー: 指定Googleアカウントのみ。メールアドレス自体は
// コード・DB・画面のどこにも置かず、環境変数のハッシュと照合する。
function isSuperuserClaims(provider, claims) {
  const expected = String(process.env.GALLERY_SUPERUSER_EMAIL_SHA256 || 'a3b41c9458d5fd5c027ccf0b12538908e5faee277ba6e99188ce863c4b984c01').trim().toLowerCase();
  if (provider !== 'Google' || !expected) return false;
  if (!(claims.email_verified === true || claims.email_verified === 'true')) return false;
  const email = String(claims.email || '').trim().toLowerCase();
  if (!email) return false;
  const actual = createHash('sha256').update(email).digest('hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}
async function loadProfile(sql, userKey) {
  const rows = await sql`SELECT profile FROM user_profiles WHERE user_key = ${userKey}`;
  return rows.length ? sanitizeProfile(rows[0].profile) : null;
}

export default async function handler(req, res) {
  try {
    const sql = await getSql();
    if (!sql) { send(res, 200, { ok: false, reason: 'no-database' }); return; }
    await ensureTables(sql);

    if (req.method === 'GET') {
      const session = await sessionInfo(sql, req);
      if (!session) { send(res, 401, { ok: false, reason: 'login-required' }); return; }
      send(res, 200, { ok: true, superuser: session.superuser,
        profile: await loadProfile(sql, session.userKey) });
      return;
    }

    if (req.method === 'PUT') {
      const session = await sessionInfo(sql, req);
      if (!session) { send(res, 401, { ok: false, reason: 'login-required' }); return; }
      const userKey = session.userKey;
      const body = await readBody(req);
      const profile = sanitizeProfile(body && body.profile ? body.profile : body);
      if (!profile) { send(res, 400, { ok: false, reason: 'invalid-profile' }); return; }
      await sql`INSERT INTO user_profiles (user_key, profile, updated_at)
        VALUES (${userKey}, ${JSON.stringify(profile)}::jsonb, now())
        ON CONFLICT (user_key) DO UPDATE
          SET profile = EXCLUDED.profile, updated_at = now()`;
      send(res, 200, { ok: true, profile });
      return;
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      if (body && body.action === 'logout') {
        const token = bearerToken(req);
        if (token) await sql`DELETE FROM user_sessions WHERE token_hash = ${hashToken(token)}`;
        send(res, 200, { ok: true });
        return;
      }
      if (body && body.action === 'login') {
        const provider = String(body.provider || '');
        let claims;
        try {
          claims = await verifyIdToken(provider, body.credential);
        } catch (e) {
          const reason = e && e.message === 'provider-not-configured'
            ? 'provider-not-configured' : 'invalid-credential';
          send(res, 401, { ok: false, reason });
          return;
        }
        const userKey = provider + ':' + claims.sub;
        const sessionToken = randomBytes(32).toString('base64url');
        const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
        await sql`DELETE FROM user_sessions WHERE expires_at <= now()`;
        const superuser = isSuperuserClaims(provider, claims);
        await sql`INSERT INTO user_sessions (token_hash, user_key, expires_at, is_superuser)
          VALUES (${hashToken(sessionToken)}, ${userKey}, ${expires}::timestamptz, ${superuser})`;
        send(res, 200, {
          ok: true,
          sessionToken,
          user: {
            provider,
            name: String(claims.name || ''),
            sub: String(claims.sub),
            superuser,
          },
          profile: await loadProfile(sql, userKey),
        });
        return;
      }
      send(res, 400, { ok: false, reason: 'invalid-action' });
      return;
    }

    res.setHeader?.('Allow', 'GET, PUT, POST');
    send(res, 405, { ok: false, reason: 'method-not-allowed' });
  } catch (err) {
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500, { ok: false, reason });
  }
}
