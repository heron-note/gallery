// Vercel Function: POST /api/multi
// マルチユーザー (presence + 近距離チャット) を Neon テーブル + ポーリングで実現する。
// ログイン中のポーリングではセッションを検証し、後勝ちで置き換えられた
// 旧端末へは読み取り専用の追従トークンを発行する。追従側は在室せず
// (アバターが2体にならない)、操作側の視点・動きだけを受け取る。
// 追従者がいる間、操作側へ followers 数を返し、クライアントが
// ポーリング間隔を約250msへ上げる (通常時は約1秒)。
import {
  accountHashOf, CHAT_MAX_CHARS, getStore, sanitizeDbError,
} from './_store.js';
import { bearerToken, readBody, send } from './_auth.js';

const AVATAR_ENUMS = {
  gender: ['female', 'male'],
  hairStyle: ['short', 'bob', 'long', 'twin', 'ponytail', 'mohawk'],
  topStyle: ['tshirt', 'hoodie', 'sailor', 'dress', 'suit', 'leather', 'kimono'],
  bottomType: ['longPants', 'shorts', 'miniSkirt', 'longSkirt'],
  accessory: ['none', 'bunnyWhite', 'bunnyPink', 'catEars', 'crown'],
};
const AVATAR_DEFAULTS = {
  name: '', gender: 'female', facePattern: 1, skin: '#ffe0bd', hairStyle: 'bob',
  hairColor: '#6b4226', topStyle: 'hoodie', topColor: '#7fb3d5',
  bottomType: 'longPants', bottomColor: '#4a5a7a', accessory: 'none',
};
function sanitizeName(raw) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
}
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
function guestNameForSession(sessionId) {
  let hash = 0;
  for (const ch of String(sessionId)) hash = ((hash * 31) + ch.charCodeAt(0)) >>> 0;
  return 'ゲスト' + String(1000 + (hash % 9000));
}
const clampNum = (v, a, b, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : fallback;
};
function parseInput(body) {
  if (!body || typeof body !== 'object') return null;
  const sessionId = String(body.sessionId || '');
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(sessionId)) return null;
  const x = Number(body.x), z = Number(body.z), yaw = Number(body.yaw);
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(yaw)) return null;
  const name = sanitizeName(body.name) || guestNameForSession(sessionId);
  const avatar = sanitizeAvatar(body.avatar);
  if (!avatar.name) avatar.name = name;
  return {
    sessionId, name, avatar,
    floor: Math.min(11, Math.max(1, Math.trunc(Number(body.floor)) || 1)), // 11=街
    x: clampNum(x, -160, 160, 0), z: clampNum(z, -160, 160, 0),
    y: clampNum(body.y, 0, 14, 0),
    // 在室区画: ''=展示室ビル、'town'=街の屋外、'bld-...:階'=建物内
    zone: /^[A-Za-z0-9:_-]{0,64}$/.test(String(body.zone || '')) ? String(body.zone || '') : '',
    yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    moving: body.moving === true,
    pitch: clampNum(body.pitch, -0.15, 1.15, 0.32),
    camYaw: clampNum(body.camYaw, -Math.PI * 4, Math.PI * 4, yaw),
    camDist: clampNum(body.camDist, 2.6, 11, 6.2),
    firstPerson: body.firstPerson === true,
    touring: body.touring === true,
    chatText: typeof body.chatText === 'string'
      ? body.chatText.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX_CHARS)
      : '',
    lastChatId: Number.isFinite(Number(body.lastChatId))
      ? Math.trunc(Number(body.lastChatId)) : -1,
    leave: body.leave === true,
  };
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader?.('Allow', 'POST');
      send(res, 405, { ok: false, reason: 'method-not-allowed' });
      return;
    }
    const body = await readBody(req);
    const input = parseInput(body);
    if (!input) { send(res, 400, { ok: false, reason: 'invalid-input' }); return; }
    const store = await getStore();
    if (store.kind === 'none') {
      send(res, 503, { ok: false, reason: 'no-database' });
      return;
    }

    // 追従モード: 読み取り専用。在室もチャット送信もしない。
    const followToken = String(body.followToken || '');
    if (followToken) {
      // 追従側は在室しない (同一アカウントのアバターを2体にしない)
      await store.deletePresence(input.sessionId);
      if (body.followLeave === true) {
        await store.revokeFollowToken(followToken);
        send(res, 200, {
          ok: true, serverNow: Date.now(), follow: { status: 'ended', reason: 'left' },
          peers: [], chats: [], latestChatId: input.lastChatId, online: 0,
        });
        return;
      }
      send(res, 200, { serverNow: Date.now(), ...(await store.pollFollow(input, followToken)) });
      return;
    }

    const token = bearerToken(req) || String(body.authToken || '');
    let auth = null;
    if (token) {
      const session = await store.getSession(token);
      if (session.status !== 'valid') {
        // 置き換えられた旧端末は在室させず、追従へ移す
        await store.deletePresence(input.sessionId);
        const reason = session.status === 'replaced' ? 'session-replaced'
          : session.status === 'credentials-changed' ? 'credentials-changed'
          : session.status === 'account-suspended' ? 'account-suspended'
          : session.status === 'expired' ? 'session-expired' : 'login-required';
        const issued = session.status === 'replaced' && session.userKey
          ? await store.issueFollowToken(
            session.userKey,
            session.account ? session.account.accountId : null,
            input.sessionId)
          : null;
        send(res, 200, {
          ok: true, serverNow: Date.now(), auth: { status: reason }, followToken: issued,
          peers: [], chats: [], latestChatId: input.lastChatId, online: 0,
          chatAccepted: false, chatRejected: input.chatText ? reason : '',
        });
        return;
      }
      auth = { userKey: session.userKey, accountHash: accountHashOf(session.userKey) };
    }
    send(res, 200, { serverNow: Date.now(), ...(await store.pollPresence(input, auth)) });
  } catch (err) {
    console.error('gallery multi error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500,
      { ok: false, reason, dbError: sanitizeDbError(err) });
  }
}
