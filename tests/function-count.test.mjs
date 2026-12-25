// Vercel Hobby の関数数上限 (1デプロイあたり Serverless Functions
// 12個まで) の回帰テスト。
// 2026-12-25、api/ のエンドポイントが12個 + Middleware で上限を
// 超え、全デプロイが Deploy 段階で失敗した。再発防止として構造を
// 「入口は api/index.js の単一ディスパッチャだけ。各処理は
// api/_<name>.js の共有モジュールに置き、vercel.json の rewrites で
// 振り分ける」に変えた。エンドポイントを増やすときは
// モジュール + ROUTES + rewrites に足すだけで、入口関数は増やさない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// 入口関数の上限。単一ディスパッチャが原則で、増やす場合も
// ここを超えたら事故として落とす。
const ENTRY_LIMIT = 3;

test('api/ の入口関数 (非 _ ファイル) は上限以下', () => {
  const entries = readdirSync(join(root, 'api'))
    .filter((f) => f.endsWith('.js') && !f.startsWith('_'))
    .sort();
  assert.ok(
    entries.length <= ENTRY_LIMIT,
    `入口関数が上限超過: ${entries.length}個 (${entries.join(', ')})`);
  assert.deepEqual(entries, ['index.js'],
    '入口は単一ディスパッチャ api/index.js だけ');
});

test('全公開パスがディスパッチャ経由でモジュールに届く', async () => {
  const { ROUTES } = await import('../api/index.js');
  const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  const rewrites = new Map(
    (vercel.rewrites || []).map((r) => [r.source, r.destination]));
  const names = Object.keys(ROUTES).sort();
  assert.ok(names.length > 0, 'ROUTES が空でない');
  for (const name of names) {
    assert.equal(typeof ROUTES[name], 'function', `ROUTES.${name} は関数`);
    assert.equal(
      rewrites.get('/api/' + name), '/api/index?__path=' + name,
      `vercel.json に /api/${name} の rewrite がある`);
    assert.ok(
      existsSync(join(root, 'api', '_' + name + '.js')),
      `api/_${name}.js モジュールが存在する`);
  }
  // rewrite だけあって処理が無いパスが無いことも確認する。
  for (const source of rewrites.keys()) {
    if (!source.startsWith('/api/')) continue;
    const name = source.slice('/api/'.length);
    assert.ok(name in ROUTES, `${source} に対応する ROUTES がある`);
  }
});
