// Vercel Function: /api/accounts
// スーパーユーザー専用のユーザー管理: 一覧 (検索・絞り込み・並び替え・
// ページ分け)、詳細、ID/pass発行・再発行・停止/再開・家の解放・
// 家の再割り当て、操作記録。画面を隠すだけでなくサーバー側で権限を強制する。
// 初期パスワードの平文は発行/再発行の応答で1回だけ返し、
// DBにはscryptハッシュだけ保存する。メールアドレスは扱わない。
import { getStore, sanitizeDbError } from './_store.js';
import {
  accountUserKey, authFailureReason, fallbackPlayerName, generateLoginId,
  generatePassword, hashPassword, playerNameForAccount,
  playerNamesForAccounts, readBody, requireSession, send,
} from './_auth.js';
import { buildTownPlots } from '../public/town-layout.js';
import facebookHandler from './_facebook.js';

const ADDRESS_BY_ROOM = new Map(
  buildTownPlots().map((p) => [p.roomId, p.address]));

export function addressOfRoom(roomId) {
  return roomId ? (ADDRESS_BY_ROOM.get(roomId) || '') : '';
}

function publicAccount(a) {
  // 表示名はプレイヤー名だけ。Google等で作られたアカウントの
  // displayName (旧版では実名の可能性) は返さない。
  const playerName = a.playerName != null ? a.playerName : fallbackPlayerName(a);
  return {
    accountId: a.accountId, loginId: a.loginId,
    playerName,
    displayName: playerName || 'プレイヤー名未設定',
    memo: a.memo, roomId: a.roomId, releasedRoomId: a.releasedRoomId,
    address: addressOfRoom(a.roomId),
    releasedAddress: addressOfRoom(a.releasedRoomId),
    status: a.status, googleLinked: a.googleLinked,
    facebookLinked: a.facebookLinked === true,
    banReason: a.banReason || '', bannedAt: a.bannedAt || null,
    bannedBy: a.bannedBy || '',
    createdAt: a.createdAt, lastLoginAt: a.lastLoginAt,
    passwordChangedAt: a.passwordChangedAt || null,
  };
}

// 検索・絞り込み・並び替え・ページ分け (人数が増えても使える形)。
// q は表示名・ID・メモ・家番号・住所への部分一致。
export function filterAccounts(accounts, params = {}) {
  const q = String(params.q || '').trim().toLowerCase();
  const status = String(params.status || '');
  const google = String(params.google || '');
  const sort = String(params.sort || 'created-desc');
  const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(params.pageSize)) || 20));
  let rows = accounts.map(publicAccount);
  if (q) {
    rows = rows.filter((a) => [
      a.playerName, a.displayName, a.loginId, a.memo, a.roomId || '', a.releasedRoomId || '',
      a.address, a.releasedAddress,
      a.roomId ? '家' + a.roomId : '',
    ].join('\n').toLowerCase().includes(q));
  }
  if (['active', 'suspended', 'released', 'banned'].includes(status)) {
    rows = rows.filter((a) => a.status === status);
  }
  if (google === 'linked') rows = rows.filter((a) => a.googleLinked);
  if (google === 'unlinked') rows = rows.filter((a) => !a.googleLinked);
  const byDate = (key, dir) => (x, y) => {
    const xv = x[key] ? new Date(x[key]).getTime() : 0;
    const yv = y[key] ? new Date(y[key]).getTime() : 0;
    return (xv - yv) * dir;
  };
  const sorters = {
    'created-desc': byDate('createdAt', -1),
    'created-asc': byDate('createdAt', 1),
    'login-desc': byDate('lastLoginAt', -1),
    'name': (x, y) => String(x.displayName).localeCompare(String(y.displayName), 'ja'),
    'room': (x, y) => String(x.roomId || 'zz').localeCompare(String(y.roomId || 'zz')),
  };
  rows.sort(sorters[sort] || sorters['created-desc']);
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(params.page)) || 1));
  return {
    accounts: rows.slice((page - 1) * pageSize, page * pageSize),
    total, page, pages, pageSize,
  };
}

function houseSummary(state, roomId) {
  if (!roomId) return null;
  const room = (state.rooms || {})[roomId];
  if (!room) return { roomId, address: addressOfRoom(roomId), occupied: false };
  const countExhibits = (list) => (Array.isArray(list) ? list : [])
    .filter((ex) => ex && (ex.title || ex.imageUrl || ex.dataUrl || ex.url)).length;
  let exhibitCount = countExhibits(room.exhibits);
  const floors = room.building && room.building.floors
    ? Math.min(3, Math.max(1, Math.trunc(room.building.floors))) : 1;
  const upper = (room.building && room.building.upper) || {};
  for (const key of Object.keys(upper)) {
    exhibitCount += countExhibits(upper[key] && upper[key].exhibits);
  }
  return {
    roomId, address: addressOfRoom(roomId),
    occupied: room.occupied === true,
    name: room.name || '', sign: room.sign || '', owner: room.owner || '',
    floors, exhibitCount,
    bgmTitle: (room.bgm && room.bgm.title) || '',
    hasBgm: !!(room.bgm && (room.bgm.dataUrl || room.bgm.url || room.bgm.hasDataUrl)),
  };
}

function vacantRooms(state, accounts, exceptAccountId) {
  const taken = new Set(accounts
    .filter((a) => a.accountId !== exceptAccountId && a.roomId && a.status !== 'released')
    .map((a) => a.roomId));
  const out = [];
  for (let n = 1; n <= 75; n++) {
    const roomId = String(n).padStart(2, '0');
    if (taken.has(roomId)) continue;
    if (state.rooms[roomId] && state.rooms[roomId].occupied) continue;
    out.push({ roomId, address: addressOfRoom(roomId) });
  }
  return out;
}

export default async function handler(req, res) {
  // 関数数上限 (Hobby 12個) 対策: /api/facebook は vercel.json の
  // rewrite で /api/accounts?__ep=facebook として届く。FB処理はそちらへ。
  const routeUrl = new URL(req.url || '/', 'http://localhost');
  if (routeUrl.searchParams.get('__ep') === 'facebook') {
    await facebookHandler(req, res);
    return;
  }
  try {
    const store = await getStore();
    if (store.kind === 'none') { send(res, 503, { ok: false, reason: 'no-database' }); return; }
    const { session } = await requireSession(store, req);
    if (session.status !== 'valid') {
      send(res, 401, { ok: false, reason: authFailureReason(session) });
      return;
    }
    if (!session.superuser) { send(res, 403, { ok: false, reason: 'forbidden' }); return; }
    const actor = 'スーパーユーザー' + (session.account
      ? ' (' + session.account.loginId + ')' : '');
    const actorAccountId = session.account ? session.account.accountId : null;
    const audit = async (action, account, detail) => store.recordAudit({
      actor, actorAccountId, action, account, detail,
      targetDisplayName: account
        ? (await playerNameForAccount(store, account)) || null : null,
    }).catch(() => { /* 記録失敗で操作自体は止めない */ });

    if (req.method === 'GET') {
      const url = new URL(req.url || '/api/accounts', 'http://localhost');
      const params = Object.fromEntries(url.searchParams.entries());
      if (params.mcpTokens) {
        // トークン一覧 (平文・ハッシュは返さない)。名前はプレイヤー名だけ。
        const tokens = await store.listMcpTokens();
        const accounts = await store.listAccounts();
        const names = await playerNamesForAccounts(store, accounts);
        for (const t of tokens) {
          t.playerName = t.accountId ? (names.get(t.accountId) || '') : '';
          t.displayName = t.playerName || 'プレイヤー名未設定';
        }
        send(res, 200, { ok: true, tokens });
        return;
      }
      if (params.audit) {
        const pageSize = Math.min(100, Math.max(1, Math.trunc(Number(params.pageSize)) || 50));
        const page = Math.max(1, Math.trunc(Number(params.page)) || 1);
        const result = await store.listAudit({
          limit: pageSize, offset: (page - 1) * pageSize,
          accountId: params.accountId || null,
        });
        // 旧記録に実名が残っていても表示しない。対象は現在の
        // プレイヤー名、操作者は役割名だけに置き換える。
        const auditAccounts = await store.listAccounts();
        const auditNames = await playerNamesForAccounts(store, auditAccounts);
        for (const e of result.entries) {
          e.targetDisplayName = e.targetAccountId
            ? (auditNames.get(e.targetAccountId) || '') : '';
          e.actor = ['google-login', 'facebook-login'].includes(e.actor)
            ? e.actor : (String(e.actor || '').startsWith('MCP') ? 'MCP' : 'スーパーユーザー');
          if (e.detail && e.detail.displayName) delete e.detail.displayName;
        }
        send(res, 200, {
          ok: true, entries: result.entries, total: result.total,
          page, pages: Math.max(1, Math.ceil(result.total / pageSize)), pageSize,
        });
        return;
      }
      if (params.detail) {
        const account = await store.getAccountById(params.detail);
        if (!account) { send(res, 404, { ok: false, reason: 'account-not-found' }); return; }
        const profile = await store.getProfile(accountUserKey(account.accountId));
        const state = (await store.getState()).state;
        const accounts = await store.listAccounts();
        const auditResult = await store.listAudit({
          limit: 50, offset: 0, accountId: account.accountId,
        });
        account.playerName = await playerNameForAccount(store, account);
        for (const e of auditResult.entries) {
          e.targetDisplayName = account.playerName || '';
          e.actor = ['google-login', 'facebook-login'].includes(e.actor)
            ? e.actor : (String(e.actor || '').startsWith('MCP') ? 'MCP' : 'スーパーユーザー');
          if (e.detail && e.detail.displayName) delete e.detail.displayName;
        }
        send(res, 200, {
          ok: true,
          account: publicAccount(account),
          profile: profile ? {
            name: (profile.avatar && profile.avatar.name) || '',
            nameCustom: !!(profile.avatar && profile.avatar.nameCustom),
            avatar: profile.avatar || {},
          } : null,
          house: houseSummary(state, account.roomId),
          vacantRooms: vacantRooms(state, accounts, account.accountId),
          audit: auditResult.entries,
        });
        return;
      }
      const accounts = await store.listAccounts();
      const names = await playerNamesForAccounts(store, accounts);
      for (const a of accounts) a.playerName = names.get(a.accountId) || '';
      const result = filterAccounts(accounts, params);
      const state = (await store.getState()).state;
      send(res, 200, {
        ok: true, ...result,
        vacantCount: vacantRooms(state, accounts, null).length,
      });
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
      // 既存アカウントへの発行は、同じアカウント・同じ家へ
      // ID・パスワードを付ける。空き家は新たに割り当てない。
      const existingAccountId = String(body.existingAccountId || '');
      if (existingAccountId) {
        const existing = await store.getAccountById(existingAccountId);
        if (!existing) { send(res, 404, { ok: false, reason: 'account-not-found' }); return; }
        if (existing.status === 'released') {
          send(res, 409, { ok: false, reason: 'account-released' }); return;
        }
        const password = generatePassword();
        await store.updateAccountPassword(existingAccountId,
          await hashPassword(password));
        await store.revokeUserSessions(accountUserKey(existingAccountId), {
          reason: 'credentials-changed',
        });
        const updated = await store.getAccountById(existingAccountId);
        await audit('reissue', updated, { existingAccount: true,
          roomId: updated.roomId });
        send(res, 200, { ok: true, existingAccount: true,
          account: publicAccount(updated),
          loginId: updated.loginId, password });
        return;
      }
      // 新規発行は新しいアカウントと空き家を作る。Google/Facebook連携済み
      // など既存の人へ使うと家が2つになるため、新規の人である確認を必須にする。
      if (body.confirmNewPerson !== true) {
        send(res, 409, { ok: false, reason: 'confirm-new-person-required' });
        return;
      }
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
          await audit('issue', result.account, {
            roomId: result.account.roomId,
            address: addressOfRoom(result.account.roomId),
          });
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

    if (action === 'mcp-revoke') {
      const tokenId = String(body.tokenId || '');
      const done = tokenId ? await store.revokeMcpToken(tokenId) : false;
      if (!done) { send(res, 404, { ok: false, reason: 'token-not-found' }); return; }
      await audit('mcp-revoke', null, { tokenId });
      send(res, 200, { ok: true });
      return;
    }
    if (action === 'mcp-issue') {
      // 部屋設定MCPトークン発行。平文はこの応答で一度だけ返す。
      const scope = 'write'; // 権限範囲の選択はなし。自分の家は変更可能
      const label = String(body.label || '').trim().slice(0, 80);
      // 全家対象トークンはスーパーユーザー（へろん）のセッションでだけ
      // 発行できる。一般入居者はこのAPI自体を使えない (上の403)。
      if (body.superuser === true) {
        const issued = await store.createMcpToken({
          accountId: null, superuser: true, label, scope });
        await audit('mcp-issue', null, {
          tokenId: issued.tokenId, scope, superuser: true });
        send(res, 200, { ok: true, ...issued, superuser: true });
        return;
      }
      const targetId = String(body.accountId || '');
      const target = targetId ? await store.getAccountById(targetId) : null;
      if (!target) { send(res, 404, { ok: false, reason: 'account-not-found' }); return; }
      if (target.status !== 'active') {
        send(res, 409, { ok: false, reason: 'account-not-active' }); return;
      }
      const issued = await store.createMcpToken({
        accountId: target.accountId, superuser: false, label, scope });
      await audit('mcp-issue', target, {
        tokenId: issued.tokenId, scope });
      send(res, 200, { ok: true, ...issued, account: publicAccount(target) });
      return;
    }
    const accountId = String(body.accountId || '');
    const account = accountId ? await store.getAccountById(accountId) : null;
    if (!account) { send(res, 404, { ok: false, reason: 'account-not-found' }); return; }

    if (action === 'update-profile') {
      // プレイヤー名の編集。空なら未設定に戻す (実名は入れない)。
      const displayName = String(body.displayName || '').trim().slice(0, 40) || 'ゲスト';
      let memo = String(body.memo || '').trim().slice(0, 500);
      // 管理画面でプレイヤー名を設定したら、Google作成時の印は外す
      // (設定した名前が表示に使われるようにする)。
      if (displayName !== 'ゲスト' && memo === 'Googleログイン') memo = '';
      const updated = await store.updateAccountProfile(
        accountId, displayName, memo);
      if (!updated) { send(res, 404, { ok: false, reason: 'account-not-found' }); return; }
      updated.playerName = displayName === 'ゲスト' ? '' : displayName;
      send(res, 200, { ok: true, account: publicAccount(updated) });
      return;
    }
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
      const updated = await store.getAccountById(accountId);
      await audit('reissue', updated, {});
      send(res, 200, {
        ok: true, account: publicAccount(updated),
        loginId: account.loginId, password,
      });
      return;
    }
    if (action === 'reassign') {
      const requested = String(body.roomId || '').trim();
      if (requested && !/^\d{1,2}$/.test(requested)) {
        send(res, 400, { ok: false, reason: 'invalid-room' });
        return;
      }
      const roomId = requested ? requested.padStart(2, '0') : null;
      if (roomId && (Number(roomId) < 1 || Number(roomId) > 75)) {
        send(res, 400, { ok: false, reason: 'invalid-room' });
        return;
      }
      const result = await store.reassignAccountRoom(accountId, roomId);
      if (result.error === 'no-vacancy') {
        send(res, 409, { ok: false, reason: 'no-vacancy' });
        return;
      }
      if (result.error === 'room-not-vacant') {
        send(res, 409, { ok: false, reason: 'room-not-vacant' });
        return;
      }
      if (result.error) { send(res, 404, { ok: false, reason: result.error }); return; }
      await audit('reassign', result.account, {
        fromRoomId: result.fromRoomId, toRoomId: result.roomId,
        fromAddress: addressOfRoom(result.fromRoomId),
        toAddress: addressOfRoom(result.roomId),
        wasReleased: account.status === 'released',
      });
      send(res, 200, { ok: true, account: publicAccount(result.account) });
      return;
    }
    if (action === 'ban' || action === 'unban') {
      const reason = String(body.reason || '').trim().slice(0, 500);
      const updated = await store.setBan(
        accountId, action === 'ban', reason, actor);
      await audit(action, updated, {
        roomId: (updated && updated.takenRoomId) || account.roomId || null,
        address: addressOfRoom(
          (updated && updated.takenRoomId) || account.roomId),
        reason: action === 'ban' ? reason : '',
      });
      send(res, 200, { ok: true, account: publicAccount(updated) });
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
      await audit(action, updated, {
        roomId: account.roomId || account.releasedRoomId || null,
        address: addressOfRoom(account.roomId || account.releasedRoomId),
      });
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
