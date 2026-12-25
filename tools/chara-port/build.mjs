// CharaCraft-3D エンジンの展示室ポートを public/chara-engine.js へ束ねる。
// 使い方: node tools/chara-port/build.mjs (esbuild を npx 経由で使う)
// 元リポジトリ: heron-note/characraft-3d @ 36ab6d765f040bd78ecae6d4329444d7cc484efe
// ポート差分は tools/chara-port/src 側に閉じている:
// - engine/galleryConfig.ts (新規): 顔解像度の段階化とテクスチャ共有キャッシュ
// - engine/headBuilder.ts: 顔テクスチャを 512/256 化し、同じ顔は共有
// - engine/materials.ts: テクスチャ生成関数を引数キーの共有ラッパーへ
// - gallery-entry.ts (新規): tier・影キャスター削減・統計の入口
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const entry = join(here, 'src/gallery-entry.ts');
const outfile = join(here, '../../public/chara-engine.js');
const banner = [
  '/* chara-engine.js — CharaCraft-3D (heron-note/characraft-3d) の展示室ポート。',
  ' * 生成物。直接編集せず、tools/chara-port/src を直して build.mjs で再生成すること。',
  ' * 展示室側の差分: 顔テクスチャ 512/256 化、テクスチャ共有キャッシュ、',
  ' * 影キャスター削減 (gallery-entry.ts)。three は外部 (importmap の 0.160) を使う。 */',
].join('\n');

execFileSync('npx', [
  '-y', 'esbuild', entry,
  '--bundle', '--format=esm', '--platform=browser',
  '--external:three', '--charset=utf8',
  '--banner:js=' + banner,
  '--outfile=' + outfile,
], { stdio: 'inherit' });
console.log('built', outfile);
