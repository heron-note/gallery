// ログインセッション期限: 発行時は365日、使うたびに自動で延びる
// (スライディング)。残りが364日を切った有効セッションだけを認証時に
// now+365日へ延長し、書き込みは1セッション最大1日1回に収まる。
// 失効済み・期限切れは延長で復活しない。後勝ち1セッションは維持。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createMemoryStore, hashToken, SESSION_DAYS, SESSION_RENEW_WITHIN_MS,
} from '../api/_store.js';

const DAY_MS = 24 * 3600 * 1000;
assert.equal(SESSION_DAYS, 365, 'セッション期限は365日');
assert.equal(SESSION_RENEW_WITHIN_MS, (SESSION_DAYS - 1) * DAY_MS,
  '延長閾値は残り364日 (延長後の書き込みは最大1日1回)');

const store = createMemoryStore();
const rec = (token) => store.sessions.get(hashToken(token));

// 発行直後の期限は約365日先
{
  const before = Date.now();
  await store.createSession({ userKey: 'account:s1', superuser: false, accountId: null, token: 's1' });
  const s = rec('s1');
  assert.ok(s, 'セッションが記録される');
  assert.ok(s.expiresAt >= before + SESSION_DAYS * DAY_MS - 1000 &&
    s.expiresAt <= Date.now() + SESSION_DAYS * DAY_MS + 1000,
    '発行時の期限は365日先');
}

// 残りが十分 (364日超) なら認証しても延長しない
{
  const s = rec('s1');
  const fixed = Date.now() + SESSION_DAYS * DAY_MS - 12 * 3600 * 1000; // 残り364.5日
  s.expiresAt = fixed;
  assert.equal((await store.getSession('s1')).status, 'valid');
  assert.equal(rec('s1').expiresAt, fixed, '残りが閾値以上なら延長しない');
}

// 残りが閾値を切ったら、認証時に now+365日 へ延長する
{
  const s = rec('s1');
  s.expiresAt = Date.now() + 10 * DAY_MS; // 残り10日
  const before = Date.now();
  assert.equal((await store.getSession('s1')).status, 'valid');
  const extended = rec('s1').expiresAt;
  assert.ok(extended >= before + SESSION_DAYS * DAY_MS - 1000 &&
    extended <= Date.now() + SESSION_DAYS * DAY_MS + 1000,
    '使うと期限が365日先へ延びる');
  // 延長直後は残りが閾値以上なので、続けて認証しても再延長しない
  assert.equal((await store.getSession('s1')).status, 'valid');
  assert.equal(rec('s1').expiresAt, extended, '延長直後は再延長しない (書き込み抑制)');
}

// 期限切れは延長で復活しない
{
  await store.createSession({ userKey: 'account:s2', superuser: false, accountId: null, token: 's2' });
  const s = rec('s2');
  const past = Date.now() - 1000;
  s.expiresAt = past;
  assert.equal((await store.getSession('s2')).status, 'expired');
  assert.equal(rec('s2').expiresAt, past, '期限切れは延長しない');
}

// 後勝ちで失効した旧セッションは、残りが少なくても延長されない
{
  await store.createSession({ userKey: 'account:s3', superuser: false, accountId: null, token: 's3-old' });
  rec('s3-old').expiresAt = Date.now() + 10 * DAY_MS;
  await store.createSession({ userKey: 'account:s3', superuser: false, accountId: null, token: 's3-new' });
  const oldExpiry = rec('s3-old').expiresAt;
  assert.equal((await store.getSession('s3-old')).status, 'replaced');
  assert.equal(rec('s3-old').expiresAt, oldExpiry, '失効済みは延長しない');
  assert.equal((await store.getSession('s3-new')).status, 'valid');
}

// Neon (本番) 側も同じ延長経路を通ること (ソース確認)
{
  const src = readFileSync(new URL('../api/_store.js', import.meta.url), 'utf8');
  const neon = src.slice(src.indexOf('class NeonStore'), src.indexOf('class MemoryStore'));
  assert.ok(neon.includes('await this.extendSessionExpiry(hashToken(token), r.expires_at);'),
    'Neon getSession は有効判定の直前に延長する');
  assert.ok(neon.includes('UPDATE user_sessions SET expires_at'),
    'Neon 延長は user_sessions.expires_at を更新する');
  assert.ok(neon.includes('SESSION_RENEW_WITHIN_MS'),
    'Neon 延長も同じ閾値を使う');
  const create = neon.slice(neon.indexOf('async createSession'), neon.indexOf('async getSession'));
  assert.ok(create.includes("revoke_reason = 'replaced'"),
    '後勝ち失効は従来どおり');
}

console.log('session-expiry tests passed');
