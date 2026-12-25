// Vercel Hobby の関数数上限 (1デプロイあたり Serverless Functions
// 12個まで) の回帰テスト。2026-12-25、api/ のエンドポイントが
// 12個 + Middleware で上限を超え、全デプロイが Deploy 段階で
// 失敗した事故の再発防止。エンドポイントを増やすときは、
// 既存エンドポイントへの同梱 (rewrite + __ep 振り分け) を検討する。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('api/ のエンドポイント (関数) は12個以下', () => {
  const endpoints = readdirSync(join(root, 'api'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .sort();
  assert.ok(
    endpoints.length <= 12,
    `関数数が上限超過: ${endpoints.length}個 (${endpoints.join(', ')})`);
});

test('統合エンドポイントの rewrite と __ep 振り分けが揃っている', () => {
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const rewrites = new Map(
    (vercel.rewrites || []).map((r) => [r.source, r.destination]));
  assert.equal(rewrites.get('/api/ogp-image'), '/api/ogp?__ep=image');
  assert.equal(rewrites.get('/api/config'), '/api/state?__ep=config');
  assert.equal(rewrites.get('/api/facebook'), '/api/accounts?__ep=facebook');
  const ogp = readFileSync(join(root, 'api/ogp.js'), 'utf8');
  assert.ok(ogp.includes("searchParams.get('__ep') === 'image'"),
    'api/ogp.js に画像振り分けがある');
  const state = readFileSync(join(root, 'api/state.js'), 'utf8');
  assert.ok(state.includes("searchParams.get('__ep') === 'config'"),
    'api/state.js に config 振り分けがある');
  const accounts = readFileSync(join(root, 'api/accounts.js'), 'utf8');
  assert.ok(accounts.includes("searchParams.get('__ep') === 'facebook'"),
    'api/accounts.js に facebook 振り分けがある');
});
