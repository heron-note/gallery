import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  jstParts, seasonalStageAt, seasonalStageInfo,
} from '../public/seasonal-stage.js';
import { manifestEntry } from '../public/asset-manifest.js';

const utc = (iso) => Date.parse(iso);

// 日本時間の境界で切り替わる。端末のタイムゾーンには依存しない。
assert.equal(seasonalStageAt(utc('2026-11-30T14:59:59Z')), 'normal');
assert.equal(seasonalStageAt(utc('2026-11-30T15:00:00Z')), 'christmas');
assert.equal(seasonalStageAt(utc('2026-12-20T00:00:00Z')), 'christmas');
assert.equal(seasonalStageAt(utc('2026-12-25T14:59:59Z')), 'christmas');
assert.equal(seasonalStageAt(utc('2026-12-25T15:00:00Z')), 'normal');
// お正月は1月1日0時から1月7日いっぱいまで。12月26日〜31日は通常。
assert.equal(seasonalStageAt(utc('2026-12-31T14:59:59Z')), 'normal');
assert.equal(seasonalStageAt(utc('2026-12-31T15:00:00Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2027-01-03T00:00:00Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2027-01-07T14:59:59Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2027-01-07T15:00:00Z')), 'normal');
assert.deepEqual(jstParts(utc('2026-12-25T15:00:00Z')), {
  year: 2026, month: 12, day: 26, hour: 0, minute: 0, second: 0,
});
assert.equal(seasonalStageInfo(utc('2026-12-20T00:00:00Z')).christmas, true);
assert.equal(seasonalStageInfo(utc('2027-01-03T00:00:00Z')).newyear, true);
assert.equal(seasonalStageInfo(utc('2026-12-28T00:00:00Z')).newyear, false);
assert.equal(seasonalStageAt(utc('2026-06-01T00:00:00Z'), 'christmas'),
  'christmas');
assert.equal(seasonalStageAt(utc('2026-06-01T00:00:00Z'), 'newyear'),
  'newyear');
assert.equal(seasonalStageAt(utc('2026-12-20T00:00:00Z'), 'normal'),
  'normal');

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
// 通常ステージを残し、クリスマスは別レイヤーで重ねる。
assert.match(app, /function buildChristmasBase\(parent\)/);
assert.match(app, /g\.name = 'christmas-stage'/);
assert.match(app, /if \(seasonalStage === 'christmas'\) \{\n    buildChristmasBase\(g\);/);
assert.match(app, /function buildChristmasTree\(parent\)/);
assert.match(app, /centralTreeHeight = 9\.9/);
// ツリーの段下と雪の裏側が白く見えないよう、底面のない葉・雪と
// 濃い緑の裏面で段同士をつなぐ。
assert.match(app, /new THREE\.ConeGeometry\(tier\.r, tier\.h, 22, 1, true\)/);
assert.match(app, /christmas-tree-underside/);
assert.match(app, /sharedMat\('#06301e'/);
assert.match(app, /snowPatches\.push/);
assert.match(app, /christmas-tree-snow/);
assert.doesNotMatch(app, /ConeGeometry\(tier\.r \* 0\.68/);
assert.doesNotMatch(app, /ConeGeometry\(tier\.r \* 0\.475/);
assert.match(app, /function buildChristmasSnowGround\(parent\)/);
assert.match(app, /道路・歩道・市場レーン・中央公園/);
assert.match(app, /function buildSnowman\(/);
assert.match(app, /seasonalStats\.houseDecor\+\+/);
assert.match(app, /seasonalStats\.lampDecor\+\+/);
assert.match(app, /seasonalStats\.stallDecor\+\+/);
assert.match(app, /seasonalStats\.parkTreeDecor\+\+/);
assert.match(app, /queueChristmasCellDecor\(cell, dist\)/);
assert.match(app, /manifestId: 'seasonal:christmas'/);
// 家の中では季節飾りを家の中のもの全部より後ろへ回す。
assert.match(app, /if \(kind === 'seasonal'\) return 70 \+ near;/);
// 屋外では街の基本 (木・街灯・ベンチ) が季節飾りより先。
// 飾りが先に来てベンチが見えない状態にしない。
assert.match(app, /if \(kind === 'street-furniture'\) return 8\.5 \+ near;/);
assert.match(app, /if \(kind === 'seasonal'\) return 13 \+ near;/);
// ベンチは簡略表示でも必ず見せる (座席判定だけ先にあるため)。
assert.match(app, /ベンチは座席判定が最初からあるため、簡略表示でも必ず見せる/);
assert.match(app, /cell\.furnitureBuilt = true;/);
// 日付境界を過ぎたら、操作・モーダル・ログイン切り替えを壊さず差し替える。
assert.match(app, /function maybeRefreshSeasonalStage\(reason\)/);
assert.match(app, /avatarSettingsOpen \|\| modalIsOpen\(\)/);
assert.match(app, /stage: \(\) => seasonalStageSnapshot\(\)/);
assert.equal(manifestEntry('seasonal:christmas').kind, 'seasonal');
// お正月ステージ: 公園の飾りは土台で先に出し、門松は区画ごとに積む。
// クリスマスの資産・コードは残したまま、別レイヤーとして重ねる。
assert.match(app, /function buildNewYearBase\(parent\)/);
assert.match(app, /g\.name = 'newyear-stage'/);
assert.match(app, /if \(seasonalStage === 'newyear'\) \{\n    buildNewYearBase\(g\);/);
assert.match(app, /function buildShimenawaGate\(parent, x, z, ry\)/);
assert.match(app, /function buildKagamiMochi\(parent, x, z, ry\)/);
assert.match(app, /function buildNewYearKite\(parent, x, z, ry\)/);
assert.match(app, /function\* buildNewYearCellDecor\(cell\)/);
assert.match(app, /function queueNewYearCellDecor\(cell, distance\)/);
assert.match(app, /manifestId: 'seasonal:newyear'/);
// 門松は共通ジオメトリの InstancedMesh で出し、戸ごとに増やさない。
assert.match(app, /function newYearBambooGeo\(\)/);
assert.match(app, /seasonalStats\.kadomatsu\+\+/);
assert.equal(manifestEntry('seasonal:newyear').kind, 'seasonal');
// 門松は門の入口 (敷地前面) に大きめに置き、通りから見えるようにする。
assert.match(app, /-plot\.lotFront \+ 0\.45, 0\)/);
assert.match(app, /const KADO = 1\.45;/);
// 家の注連縄は看板の下端に沿わせ、ドアの上に付ける。
assert.match(app, /function newYearHouseShimenawaRopeGeo\(\)/);
assert.match(app, /seasonalStats\.houseShimenawa\+\+/);
assert.match(app, /BUILDING_ANCHORS\.sign\.h \/ 2/);
// 広場は大げさに: 大門松・紅白幕・謹賀新年看板・空の凧・提灯。
assert.match(app, /function buildKadomatsuUnit\(parent, x, z, ry, scale\)/);
assert.match(app, /function buildKohakuCurtain\(parent, x, z, ry, length\)/);
assert.match(app, /function buildSkyKite\(parent, x, y, z, ry, anchor\)/);
assert.match(app, /function buildNewYearSign\(parent, x, z, ry\)/);
assert.match(app, /seasonalStats\.plazaKadomatsu\+\+/);
assert.match(app, /seasonalStats\.kohaku\+\+/);
assert.match(app, /seasonalStats\.skyKites\+\+/);
assert.match(app, /seasonalStats\.signs\+\+/);
assert.match(app, /seasonalStats\.lanterns\+\+/);

console.log('seasonal-stage checks ok');
