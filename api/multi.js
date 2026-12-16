// Vercel Function: POST /api/multi
// マルチユーザー (presence + 近距離チャット) を Neon テーブル + ポーリングで実現する。
// 外部リアルタイムサービスは使わない。クライアントは約1.5秒間隔で
// 自分の位置・アバターを送り、同じフロアの他ユーザーと、半径8m以内の
// チャットを受け取る。
//
// - presence: session_id ごとに1行。更新が止まって12秒経つと他者から見えなくなり、
//   20秒で削除される (切断時の後始末)。離脱時は leave:true でも消せる。
// - chat_messages: 送信者のフロアと位置付きで保存し、受信側の現在位置から
//   半径8m以内・同じフロアのものだけを返す。1時間で削除。
// - 荒らし対策: 1.5秒未満の連投と、60秒に8通以上の送信を拒否する。
//   文字数は120文字まで。
// DATABASE_URL が無いローカル確認時はメモリ内ストアで動く (source:'memory')。
// Vercel 上で DATABASE_URL が無い場合はメモリに逃がさず正直に失敗を返す
// (インスタンスごとに分かれて同期しないため)。

const CHAT_RADIUS = 8;
const CHAT_MAX_CHARS = 120;
const CHAT_MIN_INTERVAL_MS = 1500;
const CHAT_MAX_PER_MINUTE = 8;
const PRESENCE_VISIBLE_SEC = 12;
const PRESENCE_DELETE_SEC = 20;
const MAX_BODY_BYTES = 64 * 1024;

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

let tablesReady = false;
async function ensureTables(sql) {
  if (tablesReady) return;
  await sql`CREATE TABLE IF NOT EXISTS presence (
    session_id text PRIMARY KEY,
    name text NOT NULL,
    avatar jsonb NOT NULL,
    floor int NOT NULL,
    x double precision NOT NULL,
    z double precision NOT NULL,
    yaw double precision NOT NULL,
    moving boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS chat_messages (
    id bigserial PRIMARY KEY,
    session_id text NOT NULL,
    name text NOT NULL,
    text text NOT NULL,
    floor int NOT NULL,
    x double precision NOT NULL,
    z double precision NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS chat_messages_created_idx
            ON chat_messages (created_at)`;
  await sql`CREATE INDEX IF NOT EXISTS chat_messages_session_idx
            ON chat_messages (session_id, created_at)`;
  tablesReady = true;
}

/* ---------------- 入力の検証 ---------------- */
const AVATAR_ENUMS = {
  gender: ['female', 'male'],
  hairStyle: ['short', 'bob', 'long', 'twin', 'ponytail', 'mohawk'],
  topStyle: ['tshirt', 'hoodie', 'sailor', 'dress', 'suit', 'leather', 'kimono'],
  bottomType: ['longPants', 'shorts', 'miniSkirt', 'longSkirt'],
  accessory: ['none', 'bunnyWhite', 'bunnyPink', 'catEars', 'crown'],
};
const AVATAR_DEFAULTS = {
  name: '', gender: 'female', facePattern: 1, skin: '#ffe0bd', hairStyle: 'bob', hairColor: '#6b4226',
  topStyle: 'hoodie', topColor: '#7fb3d5', bottomType: 'longPants',
  bottomColor: '#4a5a7a', accessory: 'none',
};
function sanitizeAvatar(raw) {
  const out = Object.assign({}, AVATAR_DEFAULTS);
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, allowed] of Object.entries(AVATAR_ENUMS)) {
    if (allowed.includes(raw[key])) out[key] = raw[key];
  }
  for (const key of ['skin', 'hairColor', 'topColor', 'bottomColor']) {
    if (typeof raw[key] === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw[key])) out[key] = raw[key];
  }
  const fp = Math.trunc(Number(raw.facePattern));
  out.facePattern = fp >= 1 && fp <= 10 ? fp : 1;
  out.name = sanitizeName(raw.name);
  return out;
}
function sanitizeName(raw) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
}
// 名前未送信のクライアントでも全員「ゲスト」で重ならないよう、
// セッションIDから安定した固有ゲスト名を作る
function guestNameForSession(sessionId) {
  let hash = 0;
  for (const ch of String(sessionId)) hash = ((hash * 31) + ch.charCodeAt(0)) >>> 0;
  return 'ゲスト' + String(1000 + (hash % 9000));
}
function parseInput(body) {
  if (!body || typeof body !== 'object') return null;
  const sessionId = String(body.sessionId || '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sessionId)) return null;
  const floor = Math.trunc(Number(body.floor));
  const x = Number(body.x), z = Number(body.z), yaw = Number(body.yaw);
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) return null;
  const name = sanitizeName(body.name) || guestNameForSession(sessionId);
  const avatar = sanitizeAvatar(body.avatar);
  if (!avatar.name) avatar.name = name;
  const chatText = typeof body.chatText === 'string'
    ? body.chatText.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX_CHARS)
    : '';
  const lastChatId = Number.isFinite(Number(body.lastChatId))
    ? Math.trunc(Number(body.lastChatId)) : -1;
  return {
    sessionId, name, avatar,
    floor: Math.min(10, Math.max(1, floor || 1)),
    x: Math.min(30, Math.max(-30, x)),
    z: Math.min(30, Math.max(-30, z)),
    yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    moving: body.moving === true,
    chatText, lastChatId,
    leave: body.leave === true,
  };
}

/* ---------------- Neon 実装 ---------------- */
async function handleNeon(sql, input) {
  await ensureTables(sql);
  if (input.leave) {
    await sql`DELETE FROM presence WHERE session_id = ${input.sessionId}`;
    return { ok: true, source: 'neon', peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
  }
  // Neon への往復を減らすため、1回のポーリング分をまとめて送る
  const queries = [];
  queries.push(sql`INSERT INTO presence (session_id, name, avatar, floor, x, z, yaw, moving, updated_at)
            VALUES (${input.sessionId}, ${input.name}, ${JSON.stringify(input.avatar)}::jsonb,
                    ${input.floor}, ${input.x}, ${input.z}, ${input.yaw}, ${input.moving}, now())
            ON CONFLICT (session_id) DO UPDATE SET
              name = EXCLUDED.name, avatar = EXCLUDED.avatar, floor = EXCLUDED.floor,
              x = EXCLUDED.x, z = EXCLUDED.z, yaw = EXCLUDED.yaw,
              moving = EXCLUDED.moving, updated_at = now()`);
  // 切断したまま残った presence と古いチャットの掃除は時々でよい
  // (表示側は更新時刻で絞るので、残っていても見えない)
  if (Math.random() < 0.1) {
    queries.push(sql`DELETE FROM presence
              WHERE updated_at < now() - (${PRESENCE_DELETE_SEC} * interval '1 second')`);
    queries.push(sql`DELETE FROM chat_messages WHERE created_at < now() - interval '1 hour'`);
  }
  let chatIndex = -1;
  if (input.chatText) {
    // 連投制限: 直前送信から1.5秒未満、または60秒に8通以上は受け付けない。
    // 判定と挿入を1クエリにして、同時送信でもすり抜けにくくする。
    chatIndex = queries.length;
    queries.push(sql`
      INSERT INTO chat_messages (session_id, name, text, floor, x, z)
      SELECT ${input.sessionId}, ${input.name}, ${input.chatText},
             ${input.floor}, ${input.x}, ${input.z}
      WHERE NOT EXISTS (
        SELECT 1 FROM chat_messages
        WHERE session_id = ${input.sessionId}
          AND created_at > now() - (${CHAT_MIN_INTERVAL_MS} * interval '1 millisecond')
      ) AND (
        SELECT count(*) FROM chat_messages
        WHERE session_id = ${input.sessionId}
          AND created_at > now() - interval '60 seconds'
      ) < ${CHAT_MAX_PER_MINUTE}
      RETURNING id`);
  }
  const peersIndex = queries.length;
  queries.push(sql`
    SELECT session_id, name, avatar, floor, x, z, yaw, moving FROM presence
    WHERE session_id <> ${input.sessionId} AND floor = ${input.floor}
      AND updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')
    ORDER BY updated_at DESC LIMIT 100`);
  const onlineIndex = queries.length;
  queries.push(sql`
    SELECT count(*)::int AS n FROM presence
    WHERE updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')`);
  const latestIndex = queries.length;
  queries.push(sql`SELECT COALESCE(max(id), 0)::bigint AS id FROM chat_messages`);
  // 初回 (lastChatId < 0) は過去ログを配らず、最新IDだけ返す
  let chatsIndex = -1;
  if (input.lastChatId >= 0) {
    chatsIndex = queries.length;
    queries.push(sql`
      SELECT id, session_id, name, text FROM chat_messages
      WHERE id > ${input.lastChatId} AND session_id <> ${input.sessionId}
        AND floor = ${input.floor}
        AND (x - ${input.x}) * (x - ${input.x}) + (z - ${input.z}) * (z - ${input.z})
            <= ${CHAT_RADIUS * CHAT_RADIUS}
        AND created_at > now() - interval '20 seconds'
      ORDER BY id ASC LIMIT 50`);
  }

  const results = await sql.transaction(queries);
  const chatAccepted = chatIndex >= 0 && results[chatIndex].length > 0;
  const peers = results[peersIndex];
  const chats = chatsIndex >= 0 ? results[chatsIndex] : [];

  return {
    ok: true, source: 'neon',
    peers: peers.map((p) => ({
      sessionId: p.session_id, name: p.name, avatar: p.avatar, floor: p.floor,
      x: p.x, z: p.z, yaw: p.yaw, moving: p.moving,
    })),
    chats: chats.map((c) => ({
      id: Number(c.id), sessionId: c.session_id, name: c.name, text: c.text,
    })),
    latestChatId: Number(results[latestIndex][0].id),
    online: results[onlineIndex][0].n,
    chatAccepted,
    chatRejected: input.chatText && !chatAccepted ? 'rate-limit' : '',
  };
}

/* ---------------- メモリ実装 (ローカル確認用) ---------------- */
const mem = { presence: new Map(), chats: [], nextId: 1 };
function handleMemory(input) {
  const now = Date.now();
  if (input.leave) {
    mem.presence.delete(input.sessionId);
    return { ok: true, source: 'memory', peers: [], chats: [], latestChatId: input.lastChatId, online: mem.presence.size };
  }
  mem.presence.set(input.sessionId, Object.assign({}, input, { updatedAt: now }));
  for (const [id, p] of mem.presence) {
    if (now - p.updatedAt > PRESENCE_DELETE_SEC * 1000) mem.presence.delete(id);
  }
  mem.chats = mem.chats.filter((c) => now - c.createdAt < 3600 * 1000);

  let chatAccepted = false;
  let chatRejected = '';
  if (input.chatText) {
    const mine = mem.chats.filter((c) => c.sessionId === input.sessionId);
    const last = mine.length ? mine[mine.length - 1].createdAt : 0;
    const recent = mine.filter((c) => now - c.createdAt < 60 * 1000).length;
    if (now - last >= CHAT_MIN_INTERVAL_MS && recent < CHAT_MAX_PER_MINUTE) {
      mem.chats.push({
        id: mem.nextId++, sessionId: input.sessionId, name: input.name,
        text: input.chatText, floor: input.floor, x: input.x, z: input.z, createdAt: now,
      });
      chatAccepted = true;
    } else {
      chatRejected = 'rate-limit';
    }
  }

  const visible = [...mem.presence.values()]
    .filter((p) => now - p.updatedAt <= PRESENCE_VISIBLE_SEC * 1000);
  const peers = visible
    .filter((p) => p.sessionId !== input.sessionId && p.floor === input.floor)
    .slice(0, 100)
    .map((p) => ({
      sessionId: p.sessionId, name: p.name, avatar: p.avatar, floor: p.floor,
      x: p.x, z: p.z, yaw: p.yaw, moving: p.moving,
    }));
  const latestChatId = mem.chats.length ? mem.chats[mem.chats.length - 1].id : 0;
  const chats = input.lastChatId < 0 ? [] : mem.chats
    .filter((c) => c.id > input.lastChatId && c.sessionId !== input.sessionId
      && c.floor === input.floor && now - c.createdAt < 20 * 1000
      && (c.x - input.x) ** 2 + (c.z - input.z) ** 2 <= CHAT_RADIUS * CHAT_RADIUS)
    .slice(0, 50)
    .map((c) => ({ id: c.id, sessionId: c.sessionId, name: c.name, text: c.text }));

  return {
    ok: true, source: 'memory', peers, chats, latestChatId,
    online: visible.length, chatAccepted, chatRejected,
  };
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader?.('Allow', 'POST');
      send(res, 405, { ok: false, reason: 'method-not-allowed' });
      return;
    }
    const input = parseInput(await readBody(req));
    if (!input) {
      send(res, 400, { ok: false, reason: 'invalid-input' });
      return;
    }
    const sql = await getSql();
    if (!sql) {
      if (process.env.VERCEL) {
        send(res, 503, { ok: false, reason: 'no-database' });
        return;
      }
      send(res, 200, handleMemory(input));
      return;
    }
    send(res, 200, await handleNeon(sql, input));
  } catch (err) {
    console.error('gallery multi error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500,
      { ok: false, reason, dbError: sanitizeDbError(err) });
  }
}
