// 同種デグレ監査 (2026-12-21) の回帰テスト。
// BGMと同じ「一度失敗したら固定される」「簡略表示が覆う／
// 見えないのに操作できる」壊れ方の残りを静的に固定する。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

// (a) 星空生成が失敗しても登録済みフラグで固定しない
assert.match(app, /finally \{ skyDetailQueued = false; \}/,
  'skyDetailQueued は成否にかかわらず外す');

// (a) 途中で取り消されたセルの再試行で作りかけを二重に積まない
assert.match(app, /function\* buildTownCell\(cell\) \{[\s\S]{0,600}removeClickablesIn\(dg\);/,
  'buildTownCell は再試行前に作りかけを外す');
assert.match(app, /townDoors = townDoors\.filter\(\(d\) => d\.cellKey !== cell\.key\);/,
  'buildTownCell は作りかけのドア登録を外す');

// (a) クリスマス飾りの再試行で作りかけと当たり判定を二重に積まない
assert.match(app, /seasonalCollisionCircles = seasonalCollisionCircles\s*\n\s*\.filter\(\(c\) => c\.cellKey !== cell\.key\);/,
  '季節飾りは再試行前に当たり判定を外す');
// 季節飾りの構築はステージごとのモジュールへ分離された。
const stageModules = ['../public/stage-christmas.js',
  '../public/stage-newyear.js'].map((p) =>
  readFileSync(new URL(p, import.meta.url), 'utf8')).join('\n');
assert.match(stageModules, /cell\.seasonalGroup = g;/, '季節飾りグループをセルに保持する');

// (a) 室内は登録済み＝完成にしない。作りかけは捨てて作り直す
assert.match(app, /g\.userData\.interiorComplete = false;/,
  '室内は未完成として登録する');
assert.match(app, /g\.userData\.interiorComplete = true;/,
  '室内は完成時にだけ完成扱いにする');
assert.match(app, /const partial = townInteriors\.get\(plot\.id\);/,
  '作りかけ室内を検出して作り直す');
assert.match(app, /if \(want && !complete\) \{/,
  '未完成の室内は再び生成を積む');

// (a) data: URL の先頭だけをキーにしない (別画像・別曲の取り違え防止)
assert.match(app, /function srcFingerprint\(src\)/, 'srcFingerprint がある');
assert.doesNotMatch(app, /exhibit-img:' \+ src\.slice/,
  '展示画像キーは先頭切り取りにしない');
assert.doesNotMatch(app, /bgm:deferred:' \+ src\.slice/,
  'BGM遅延キーは先頭切り取りにしない');
assert.doesNotMatch(app, /src\.slice\(0, 64\)/,
  'BGM曲キーは先頭切り取りにしない');

// (a) 案内役・歩行キャラの生成失敗で毎フレーム作り直さない
assert.match(app, /npc\.retryAt = performance\.now\(\) \+ 3000;/,
  '案内役の生成失敗は間隔を置いて再試行する');
assert.match(app, /walker\.retryAt = performance\.now\(\) \+ 3000;/,
  '歩行キャラの生成失敗は間隔を置いて再試行する');

// (a) BGMファイル取得失敗後は次回読み直す
assert.match(app, /el\.addEventListener\('error', \(\) => \{ el\.dataset\.src = ''; \}\);/,
  'BGM取得失敗で src 記録を外す');
assert.match(app, /if \(audio\.src && !audio\.error\) tryPlayBgm\(\);/,
  'エラー状態の要素へ play() を繰り返さない');

// (a) Googleボタンの読み込み失敗を空白のままにしない
assert.match(app, /sc\.onerror = \(\) => \{/,
  'Googleスクリプト失敗時に理由を表示する');

// (b) 見えない物・壁の向こうの室内展示・看板の裏側は操作できない
assert.match(app, /const clickableHit = raycaster\.intersectObjects\(clickables, false\)/,
  'クリック判定は候補を順に確かめる');
assert.match(app, /if \(!node\.visible\) return false;/,
  '非表示の祖先を持つ物はクリックできない');
assert.match(app, /if \(!inside \|\| inside\.plot\.id !== ud\.exhibitRef\.id\) return false;/,
  '室内展示は同じ家の中からだけ開ける');
assert.match(app, /if \(normal\.dot\(toPlayer\) <= 0\) return false;/,
  '看板は表側からだけ開ける');

console.log('regression audit 20261221 tests passed');
