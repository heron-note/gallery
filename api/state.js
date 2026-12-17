// Vercel Function: GET /api/state , PUT /api/state
// GET は誰でも閲覧可。PUT は部屋/ブース1件分の編集だけを受け付ける。
// - スーパーユーザー: 全室・全ブース編集可
// - ID/passアカウント (Google連携後も同じ): 割り当て部屋だけ編集可
// - ゲスト / 未連携Google: 編集不可
// 共有状態全体の上書きは受け付けないため、他人の部屋・全体設定は
// 構造的に変更できない。編集用共通パスワードは使わない。
import { getStore, sanitizeDbError, sanitizeSpace, seedState, stripPersonal } from './_store.js';
import {
  authFailureReason, followTokenForReplaced, readBody, requireSession, send,
} from './_auth.js';

export { seedState };

export default async function handler(req, res) {
  try {
    const store = await getStore();
    if (req.method === 'GET') {
      if (store.kind === 'none') {
        send(res, 200, {
          ok: true, serverNow: Date.now(), source: 'seed', database: false,
          state: stripPersonal(seedState()),
        });
        return;
      }
      const result = await store.getState();
      send(res, 200, { ok: true, serverNow: Date.now(), ...result });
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
    // 部屋番号は将来の地区追加で75を超えられるよう3桁まで許す
    const validId = kind === 'room' ? /^\d{2,3}$/.test(id) && Number(id) >= 1 && Number(id) <= 999
      : kind === 'booth' ? /^[a-z0-9-]{1,32}$/.test(id) : false;
    if (!validId || !space) { send(res, 400, { ok: false, reason: 'invalid-edit' }); return; }

    const account = session.account;
    const ownRoom = kind === 'room' && account && account.status === 'active' &&
      account.roomId === id;
    if (!session.superuser && !ownRoom) {
      send(res, 403, { ok: false, reason: 'forbidden' });
      return;
    }
    if (ownRoom) {
      // 割り当て部屋は入居中・オーナー表示を固定する (解放は管理画面から)
      space.occupied = true;
      space.owner = account.displayName;
      if (!space.name) space.name = account.displayName + 'の部屋';
    }
    if (session.superuser && kind === 'room') {
      // 割り当て済み部屋を編集画面から空室化しない (解放は管理画面から)
      const accounts = await store.listAccounts();
      const assigned = accounts.find((a) => a.roomId === id && a.status !== 'released');
      if (assigned) {
        space.occupied = true;
        space.owner = assigned.displayName;
      }
    }
    const state = await store.putSpace(kind, id, space);
    send(res, 200, { ok: true, serverNow: Date.now(), source: store.kind, database: true, state });
  } catch (err) {
    if (req.method === 'GET') {
      console.error('gallery db error:', sanitizeDbError(err));
      send(res, 200, {
        ok: true, serverNow: Date.now(), source: 'seed-fallback', database: false,
        dbError: sanitizeDbError(err), state: stripPersonal(seedState()),
      });
      return;
    }
    console.error('gallery state error:', sanitizeDbError(err));
    const reason = err && err.message === 'payload-too-large' ? 'payload-too-large' : 'server-error';
    send(res, reason === 'payload-too-large' ? 413 : 500, { ok: false, reason });
  }
}
