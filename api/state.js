// Vercel Function: GET /api/state , PUT /api/state
// GET は誰でも閲覧可。PUT は家/屋台1件分の編集だけを受け付ける。
// - スーパーユーザー: 全ての家・屋台を編集可
// - ID/passアカウント (Google連携後も同じ): 割り当て家だけ編集可
// - ゲスト / 未連携Google: 編集不可
// 共有状態全体の上書きは受け付けないため、他人の家・全体設定は
// 構造的に変更できない。編集用共通パスワードは使わない。
import { getStore, sanitizeDbError, sanitizeSpace, seedState, stripHeavyState, stripPersonal } from './_store.js';
import {
  authFailureReason, followTokenForReplaced, isProviderCreatedAccount,
  playerNameForAccount, playerNamesForAccounts, readBody, requireSession, send,
} from './_auth.js';
import configHandler from './_config.js';

// 家のオーナー・看板に旧版で入った実名が残っていても表示しない。
// Google等で作られたアカウントの家は、プレイヤー名基準へ置き換える。
async function scrubHouseNames(store, fullState) {
  if (!fullState || !fullState.rooms) return fullState;
  const accounts = await store.listAccounts().catch(() => []);
  const targets = accounts.filter((a) => a.roomId && a.status !== 'released' &&
    isProviderCreatedAccount(a));
  if (!targets.length) return fullState;
  const names = await playerNamesForAccounts(store, targets);
  const rooms = { ...fullState.rooms };
  for (const a of targets) {
    const room = rooms[a.roomId];
    if (!room) continue;
    const pn = names.get(a.accountId) || '';
    const old = String(a.displayName || '');
    const next = { ...room, owner: pn };
    const squash = (v) => String(v || '').replace(/\s+/g, '');
    for (const key of ['name', 'sign']) {
      if (old && [old + 'の家', old + 'の部屋', old]
          .some((v) => squash(room[key]) === squash(v))) {
        next[key] = pn ? pn + 'の家' : '新しい家';
      }
    }
    rooms[a.roomId] = next;
  }
  return { ...fullState, rooms };
}

export { seedState };

export default async function handler(req, res) {
  // 関数数上限 (Hobby 12個) 対策: /api/config は vercel.json の
  // rewrite で /api/state?__ep=config として届く。設定応答はそちらへ。
  const routeUrl = new URL(req.url || '/', 'http://localhost');
  if (routeUrl.searchParams.get('__ep') === 'config') {
    configHandler(req, res);
    return;
  }
  try {
    const store = await getStore();
    if (req.method === 'GET') {
      // view=bootstrap: アップロード素材の本体を外した軽い状態 (初期表示用)
      // space=room:01 / stall:hall-1: その1件だけ本体込みで返す (必要時)
      const url = new URL(req.url || '/', 'http://localhost');
      const view = url.searchParams.get('view') || '';
      const spaceParam = url.searchParams.get('space') || '';
      let fullState;
      let source = 'seed';
      let database = false;
      if (store.kind === 'none') {
        fullState = stripPersonal(seedState());
      } else {
        const result = await store.getState();
        fullState = await scrubHouseNames(store, result.state);
        source = result.source || store.kind;
        database = true;
      }
      if (spaceParam) {
        const m = spaceParam.match(/^(room|stall|booth):([A-Za-z0-9-]{1,32})$/);
        const section = m && (m[1] === 'room' ? 'rooms' : 'booths');
        const space = m && fullState && fullState[section]
          ? fullState[section][m[2]] : null;
        if (!space) { send(res, 404, { ok: false, reason: 'not-found' }); return; }
        send(res, 200, { ok: true, serverNow: Date.now(), source, database,
          kind: m[1], id: m[2], space });
        return;
      }
      send(res, 200, { ok: true, serverNow: Date.now(), source, database,
        state: view === 'bootstrap' ? stripHeavyState(fullState) : fullState });
      return;
    }
    if (req.method !== 'PUT') {
      res.setHeader?.('Allow', 'GET, PUT');
      send(res, 405, { ok: false, reason: 'method-not-allowed' });
      return;
    }
    if (store.kind === 'none') {
      send(res, 200, { ok: false, reason: 'no-database' });
      return;
    }
    const { session } = await requireSession(store, req);
    if (session.status !== 'valid') {
      const followToken = await followTokenForReplaced(store, req, session);
      send(res, 401, {
        ok: false, reason: authFailureReason(session),
        ...(followToken ? { followToken } : {}),
      });
      return;
    }
    const body = await readBody(req, 9 * 1024 * 1024);
    const edit = body && body.edit ? body.edit : null;
    const kind = edit && edit.kind;
    const id = edit && String(edit.id || '');
    const space = sanitizeSpace(edit && edit.space);
    // 家番号は将来の地区追加で75を超えられるよう3桁まで許す
    const validId = kind === 'room' ? /^\d{2,3}$/.test(id) && Number(id) >= 1 && Number(id) <= 999
      : kind === 'stall' || kind === 'booth' ? /^[a-z0-9-]{1,32}$/.test(id) : false;
    if (!validId || !space) { send(res, 400, { ok: false, reason: 'invalid-edit' }); return; }

    const account = session.account;
    const ownRoom = kind === 'room' && account && account.status === 'active' &&
      account.roomId === id;
    if (!session.superuser && !ownRoom) {
      send(res, 403, { ok: false, reason: 'forbidden' });
      return;
    }
    if (ownRoom) {
      // 割り当て家は入居中・オーナー表示を固定する (解放は管理画面から)
      space.occupied = true;
      space.owner = await playerNameForAccount(store, account);
      if (!space.name && space.owner) space.name = space.owner + 'の家';
    }
    if (session.superuser && kind === 'room') {
      // 割り当て済みの家を編集画面から空室化しない (解放は管理画面から)
      const accounts = await store.listAccounts();
      const assigned = accounts.find((a) => a.roomId === id && a.status !== 'released');
      if (assigned) {
        space.occupied = true;
        space.owner = await playerNameForAccount(store, assigned);
      }
    }
    const state = await store.putSpace(kind, id, space);
    send(res, 200, { ok: true, serverNow: Date.now(), source: store.kind, database: true, state: stripHeavyState(state) });
  } catch (err) {
    if (req.method === 'GET') {
      console.error('gallery db error:', sanitizeDbError(err));
      send(res, 200, {
        ok: true, serverNow: Date.now(), source: 'seed-fallback', database: false,
        dbError: sanitizeDbError(err), state: stripHeavyState(stripPersonal(seedState())),
      });
      return;
    }
    console.error('gallery state error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500, { ok: false, reason });
  }
}
