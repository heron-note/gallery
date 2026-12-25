// 共有モジュール: POST /api/multi の実体 (入口は api/index.js)。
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
import {
  normalizeAvatarCatalog, sanitizeEmote,
} from '../public/avatar-catalog.js';
import {
  CHARA_PRESETS, normalizeCharaParams,
} from '../public/chara-params.js';

function sanitizeName(raw) {
  return String(raw || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
}
function sanitizeAvatar(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const out = Object.assign({
    name: '', facePattern: 1, skin: '#ffe0bd', hairColor: '#6b4226',
    topColor: '#7fb3d5', bottomColor: '#4a5a7a',
  }, normalizeAvatarCatalog(a));
  for (const key of ['skin', 'hairColor', 'topColor', 'bottomColor']) {
    if (typeof a[key] === 'string' && /^#[0-9a-fA-F]{6}$/.test(a[key])) out[key] = a[key];
  }
  const fp = Math.trunc(Number(a.facePattern));
  out.facePattern = fp >= 1 && fp <= 10 ? fp : 1;
  // モデル種別と CharaCraft パラメータ (Phase 1 では他人の表示に使わないが、
  // プロフィール保存と同じ形で通し、Phase 2 の他人表示に備える)
  out.model = a.model === 'chara' ? 'chara' : 'round';
  out.charaPreset = CHARA_PRESETS.some((p) => p.id === a.charaPreset)
    ? a.charaPreset : '';
  out.chara = (a.chara && typeof a.chara === 'object' && !Array.isArray(a.chara))
    ? normalizeCharaParams(a.chara) : null;
  out.name = sanitizeName(a.name);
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
    // 在室区画: 'town'=街の屋外、'bld-...:階'=家の中
    zone: /^[A-Za-z0-9:_-]{0,64}$/.test(String(body.zone || '')) ? String(body.zone || '') : '',
    yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    moving: body.moving === true,
    pitch: clampNum(body.pitch, -0.15, 1.15, 0.32),
    camYaw: clampNum(body.camYaw, -Math.PI * 4, Math.PI * 4, yaw),
    camDist: clampNum(body.camDist, 2.6, 11, 6.2),
    firstPerson: body.firstPerson === true,
    touring: body.touring === true,
    emote: sanitizeEmote(body.emote, Date.now()),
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
      send(res, 200, { serverNow: Date.now(), stateRev: await store.getStateRev(), ...(await store.pollFollow(input, followToken)) });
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
          : session.status === 'account-banned' ? 'account-banned'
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
    send(res, 200, { serverNow: Date.now(), stateRev: await store.getStateRev(), ...(await store.pollPresence(input, auth)) });
  } catch (err) {
    console.error('gallery multi error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500,
      { ok: false, reason, dbError: sanitizeDbError(err) });
  }
}
