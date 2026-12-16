// Vercel Function: GET /api/state , PUT /api/state
// DATABASE_URL があれば Neon(Postgres) の kv テーブルに保存する。
// 無ければ seed を返し、保存は { ok:false, reason:'no-database' } を返す
// (クライアントは localStorage にフォールバックする)。
// PUT (共有状態の上書き) は編集パスワード必須: 環境変数
// GALLERY_EDIT_PASSWORD とヘッダー x-gallery-edit-password が一致した場合のみ。
// 例外: スーパーユーザー (指定Googleアカウント) のセッション
// (Authorization: Bearer) でも編集できる。
// パスワード未設定のまま公開されても上書きできないよう、未設定時は拒否する
// (fail-closed)。閲覧 (GET) は誰でも可。

import { createHash } from 'node:crypto';

const STATE_KEY = 'gallery-state-v1';
const MAX_BODY_BYTES = 9 * 1024 * 1024; // Vercel Functions のリクエスト上限に配慮

export function seedState() {
  return {
    version: 1,
    rooms: {
      '01': {
        name: 'へろんの部屋',
        owner: 'へろん',
        occupied: true,
        sign: 'へろんの部屋',
        wallColor: '#f3e2c7',
        bgm: { title: 'うきうきクリスマス', url: '/api/asset?name=ukiuki_christmas.mp3', dataUrl: '' },
        exhibits: [
          { title: '3方式で喋らせた！', url: 'https://note.com/nifty_sheep7386/n/n00b95bd62d5f', imageUrl: '/api/asset?name=note-tts3way.jpg', dataUrl: '', color: '#7fb3d5' },
          { title: '工場ロア第1回', url: 'https://youtu.be/NhcLqmhzIHQ', imageUrl: '/api/asset?name=lore-ep01.jpg', dataUrl: '', color: '#f2b880' },
          { title: '工場ロア第2回「月の満ち欠け」', url: 'https://youtu.be/SC9zBSadCF0', imageUrl: '/api/asset?name=lore-ep02.jpg', dataUrl: '', color: '#a3b8e8' },
          { title: 'ブラウザだけでボイスチェンジャー！', url: 'https://note.com/nifty_sheep7386/n/na5c4727898d1', imageUrl: '/api/asset?name=note-voicechanger.jpg', dataUrl: '', color: '#b8e0c8' },
          { title: '既に半分、足をつっこんでいます。Muse Voiceと、声でやっていないだけ', url: 'https://note.com/heron_sub/n/naf3ec4c67c03', imageUrl: '/api/asset?name=note-voice.jpg', dataUrl: '', color: '#e8b8d0' },
          { title: '工場画像 2026-12-15 (1)', url: '', imageUrl: '/api/asset?name=factory-20261215-1.jpg', dataUrl: '', color: '#f7dc6f' },
          { title: '工場画像 2026-12-15 (2)', url: '', imageUrl: '/api/asset?name=factory-20261215-2.jpg', dataUrl: '', color: '#f5b7b1' },
          { title: '工場画像 2026-12-16', url: '', imageUrl: '/api/asset?name=factory-20261216.jpg', dataUrl: '', color: '#aed6f1' }
        ]
      }
    },
    booths: {},
    avatar: {
      name: '', nameCustom: false,
      gender: 'female', skin: '#ffe0bd', hairStyle: 'bob', hairColor: '#6b4226',
      topStyle: 'hoodie', topColor: '#7fb3d5',
      bottomType: 'longPants', bottomColor: '#4a5a7a', accessory: 'none'
    },
    volume: 0.6,
    muted: false
  };
}

// 名前・色・表示情報・音量は個人設定で共有状態ではない。
// 未ログインはクライアントのローカル保存、ログイン中は /api/profile の
// DB 保存が優先される。旧版が共有保存した個人設定を新規訪問者が
// 引き継がないよう、読み書きの両方で除去する。
function stripPersonalName(state) {
  if (state && typeof state === 'object' && !Array.isArray(state)) {
    delete state.avatar;
    delete state.volume;
    delete state.muted;
  }
  return state;
}

function send(res, status, obj) {
  const body = JSON.stringify(obj);
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    res.status(status).json(obj);
    return;
  }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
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
  // コピー時に付いた引用符や psql コマンド形式を除去する
  url = url.replace(/^psql\s+/, '').replace(/^['"]|['"]$/g, '').trim();
  try {
    const u = new URL(url);
    // serverless ドライバが解釈できないパラメータを落とす
    u.searchParams.delete('channel_binding');
    if (!u.searchParams.get('sslmode')) u.searchParams.set('sslmode', 'require');
    return u.toString();
  } catch { return url; }
}
function sanitizeDbError(err) {
  let msg = String((err && err.message) || err || 'unknown');
  msg = msg.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[database-url]');
  msg = msg.replace(/password=[^\s&]+/gi, 'password=[redacted]');
  return msg.slice(0, 300);
}
async function getSql() {
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (!url) return null;
  const { neon } = await import('@neondatabase/serverless');
  return neon(url);
}

async function ensureTable(sql) {
  await sql`CREATE TABLE IF NOT EXISTS kv (key text PRIMARY KEY, value jsonb NOT NULL)`;
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      const sql = await getSql();
      if (!sql) {
        send(res, 200, { ok: true, source: 'seed', database: false, state: stripPersonalName(seedState()) });
        return;
      }
      await ensureTable(sql);
      const rows = await sql`SELECT value FROM kv WHERE key = ${STATE_KEY}`;
      if (rows.length === 0) {
        const seed = stripPersonalName(seedState());
        await sql`INSERT INTO kv (key, value) VALUES (${STATE_KEY}, ${JSON.stringify(seed)}::jsonb)
                  ON CONFLICT (key) DO NOTHING`;
        send(res, 200, { ok: true, source: 'neon-seed', database: true, state: seed });
        return;
      }
      send(res, 200, { ok: true, source: 'neon', database: true, state: stripPersonalName(rows[0].value) });
      return;
    }

    if (req.method === 'PUT') {
      const sql = await getSql();
      // スーパーユーザーのセッションなら編集パスワード不要
      let superuser = false;
      const authHeader = String((req.headers && req.headers.authorization) || '');
      const bearer = authHeader.match(/^Bearer\s+(.+)$/i);
      if (sql && bearer) {
        try {
          const tokenHash = createHash('sha256').update(bearer[1].trim()).digest('hex');
          const rows = await sql`SELECT is_superuser FROM user_sessions
            WHERE token_hash = ${tokenHash} AND expires_at > now()`;
          superuser = rows.length > 0 && rows[0].is_superuser === true;
        } catch (e) { superuser = false; }
      }
      if (!superuser) {
        const expected = process.env.GALLERY_EDIT_PASSWORD || '';
        if (!expected) {
          send(res, 503, { ok: false, reason: 'edit-password-not-configured' });
          return;
        }
        const given = String((req.headers && req.headers['x-gallery-edit-password']) || '');
        let diff = given.length ^ expected.length;
        for (let i = 0; i < Math.max(given.length, expected.length); i++) {
          diff |= (given.charCodeAt(i) || 0) ^ (expected.charCodeAt(i) || 0);
        }
        if (diff !== 0) {
          send(res, 401, { ok: false, reason: 'edit-password-required' });
          return;
        }
      }
      if (!sql) {
        // 保存先が無いことを正直に返す。クライアントは localStorage へ退避する。
        send(res, 200, { ok: false, reason: 'no-database' });
        return;
      }
      const body = await readBody(req);
      const state = body && body.state ? body.state : body;
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        send(res, 400, { ok: false, reason: 'invalid-state' });
        return;
      }
      const json = JSON.stringify(stripPersonalName(state));
      if (json.length > MAX_BODY_BYTES) {
        send(res, 413, { ok: false, reason: 'payload-too-large' });
        return;
      }
      await ensureTable(sql);
      await sql`INSERT INTO kv (key, value) VALUES (${STATE_KEY}, ${json}::jsonb)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
      send(res, 200, { ok: true, source: 'neon', database: true });
      return;
    }

    res.setHeader?.('Allow', 'GET, PUT');
    send(res, 405, { ok: false, reason: 'method-not-allowed' });
  } catch (err) {
    // GET は DB 接続に失敗しても seed を返し、展示が表示されない状態にしない
    if (req.method === 'GET') {
      console.error('gallery db error:', sanitizeDbError(err));
      send(res, 200, { ok: true, source: 'seed-fallback', database: false, dbError: sanitizeDbError(err), state: stripPersonalName(seedState()) });
      return;
    }
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500, { ok: false, reason });
  }
}
