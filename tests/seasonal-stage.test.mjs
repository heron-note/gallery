import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  jstParts, seasonalStageAt, seasonalStageInfo,
} from '../public/seasonal-stage.js';
import { manifestEntry } from '../public/asset-manifest.js';
import {
  OMIKUJI_RESULTS, drawOmikuji, omikujiShareText,
} from '../public/omikuji.js';

const utc = (iso) => Date.parse(iso);

// 日本時間の境界で切り替わる。端末のタイムゾーンには依存しない。
assert.equal(seasonalStageAt(utc('2026-11-30T14:59:59Z')), 'normal');
assert.equal(seasonalStageAt(utc('2026-11-30T15:00:00Z')), 'christmas');
assert.equal(seasonalStageAt(utc('2026-12-20T00:00:00Z')), 'christmas');
assert.equal(seasonalStageAt(utc('2026-12-25T14:59:59Z')), 'christmas');
assert.equal(seasonalStageAt(utc('2026-12-25T15:00:00Z')), 'newyear');
// お正月は12月26日0時から翌年1月7日いっぱいまで (年をまたぐ)。
assert.equal(seasonalStageAt(utc('2026-12-28T00:00:00Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2026-12-31T14:59:59Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2026-12-31T15:00:00Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2027-01-03T00:00:00Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2027-01-07T14:59:59Z')), 'newyear');
assert.equal(seasonalStageAt(utc('2027-01-07T15:00:00Z')), 'normal');
assert.deepEqual(jstParts(utc('2026-12-25T15:00:00Z')), {
  year: 2026, month: 12, day: 26, hour: 0, minute: 0, second: 0,
});
assert.equal(seasonalStageInfo(utc('2026-12-20T00:00:00Z')).christmas, true);
assert.equal(seasonalStageInfo(utc('2027-01-03T00:00:00Z')).newyear, true);
assert.equal(seasonalStageInfo(utc('2026-12-28T00:00:00Z')).newyear, true);
// 年をまたぐシーズンの情報: 1月は前年12月26日開始、翌年1月8日から通常。
assert.equal(seasonalStageInfo(utc('2027-01-03T00:00:00Z')).newyearFrom,
  '2026-12-26 00:00:00 JST');
assert.equal(seasonalStageInfo(utc('2027-01-03T00:00:00Z')).newyearThrough,
  '2027-01-07 23:59:59 JST');
assert.equal(seasonalStageInfo(utc('2026-12-28T00:00:00Z')).normalFrom,
  '2027-01-08 00:00:00 JST');
assert.equal(seasonalStageAt(utc('2026-06-01T00:00:00Z'), 'christmas'),
  'christmas');
assert.equal(seasonalStageAt(utc('2026-06-01T00:00:00Z'), 'newyear'),
  'newyear');
assert.equal(seasonalStageAt(utc('2026-12-20T00:00:00Z'), 'normal'),
  'normal');

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
// ステージは物理的に別モジュール (全ステージ保持・翌年も再利用)。
const christmas = readFileSync(
  new URL('../public/stage-christmas.js', import.meta.url), 'utf8');
const newyear = readFileSync(
  new URL('../public/stage-newyear.js', import.meta.url), 'utf8');
const stageKit = readFileSync(
  new URL('../public/stage-kit.js', import.meta.url), 'utf8');
// 通常ステージを残し、クリスマスは別レイヤーで重ねる。
// ステージ分離: 共通側 (app.js) はステージを選んで差し込むだけ。
// ステージ固有の構築は各モジュールに閉じ、app.js には残らない。
assert.match(app, /const STAGE_FACTORIES = \{/);
assert.match(app, /christmas: createChristmasStage/);
assert.match(app, /newyear: createNewYearStage/);
assert.match(app, /activeStage\.queueCellDecor\(cell, dist\)/);
assert.match(app, /activeStage\.buildBase\(g\)/);
assert.doesNotMatch(app, /function buildChristmasBase\(parent\)/);
assert.doesNotMatch(app, /function buildNewYearBase\(parent\)/);
assert.doesNotMatch(app, /function buildKagamiMochi\(/);
assert.match(christmas, /export function createStage\(appCtx\)/);
assert.match(newyear, /export function createStage\(appCtx\)/);
assert.match(stageKit, /export function seasonalSphereGeo\(\)/);

assert.match(christmas, /function buildChristmasBase\(parent\)/);
assert.match(christmas, /g\.name = 'christmas-stage'/);
assert.match(christmas, /function buildChristmasTree\(parent\)/);
assert.match(christmas, /centralTreeHeight = 9\.9/);
// ツリーの段下と雪の裏側が白く見えないよう、底面のない葉・雪と
// 濃い緑の裏面で段同士をつなぐ。
assert.match(christmas, /new THREE\.ConeGeometry\(tier\.r, tier\.h, 22, 1, true\)/);
assert.match(christmas, /christmas-tree-underside/);
assert.match(christmas, /sharedMat\('#06301e'/);
assert.match(christmas, /snowPatches\.push/);
assert.match(christmas, /christmas-tree-snow/);
assert.doesNotMatch(christmas, /ConeGeometry\(tier\.r \* 0\.68/);
assert.doesNotMatch(christmas, /ConeGeometry\(tier\.r \* 0\.475/);
assert.match(christmas, /function buildChristmasSnowGround\(parent\)/);
assert.match(christmas, /道路・歩道・市場レーン・中央公園/);
assert.match(christmas, /function buildSnowman\(/);
assert.match(christmas, /stats\.houseDecor\+\+/);
assert.match(christmas, /stats\.lampDecor\+\+/);
assert.match(christmas, /stats\.stallDecor\+\+/);
assert.match(christmas, /stats\.parkTreeDecor\+\+/);
assert.match(christmas, /function queueChristmasCellDecor\(cell, distance\)/);
assert.match(christmas, /manifestId: 'seasonal:christmas'/);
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
assert.match(newyear, /function buildNewYearBase\(parent\)/);
assert.match(newyear, /g\.name = 'newyear-stage'/);
assert.match(newyear, /function buildShimenawaGate\(parent, x, z, ry\)/);
assert.match(newyear, /function buildKagamiMochi\(parent, x, z, ry\)/);
assert.match(newyear, /function buildNewYearKite\(parent, x, z, ry\)/);
assert.match(newyear, /function\* buildNewYearCellDecor\(cell\)/);
assert.match(newyear, /function queueNewYearCellDecor\(cell, distance\)/);
assert.match(newyear, /manifestId: 'seasonal:newyear'/);
// 門松は共通ジオメトリの InstancedMesh で出し、戸ごとに増やさない。
assert.match(newyear, /function newYearBambooGeo\(\)/);
assert.match(newyear, /stats\.kadomatsu\+\+/);
assert.equal(manifestEntry('seasonal:newyear').kind, 'seasonal');
// 門松は門の入口 (敷地前面) に大きめに置き、通りから見えるようにする。
assert.match(newyear, /-plot\.lotFront \+ 0\.45, 0\)/);
assert.match(newyear, /const KADO = 1\.45;/);
// 家の注連縄は看板の下端に沿わせ、ドアの上に付ける。
assert.match(newyear, /function newYearHouseShimenawaRopeGeo\(\)/);
assert.match(newyear, /stats\.houseShimenawa\+\+/);
assert.match(newyear, /BUILDING_ANCHORS\.sign\.h \/ 2/);
// 広場は大げさに: 大門松・紅白幕・謹賀新年看板・空の凧・提灯。
assert.match(newyear, /function buildKadomatsuUnit\(parent, x, z, ry, scale\)/);
assert.match(newyear, /function buildKohakuCurtain\(parent, x, z, ry, length\)/);
assert.match(newyear, /function buildSkyKite\(parent, x, y, z, ry, anchor\)/);
assert.match(newyear, /function buildNewYearSign\(parent, x, z, ry\)/);
assert.match(newyear, /stats\.plazaKadomatsu\+\+/);
assert.match(newyear, /stats\.kohaku\+\+/);
assert.match(newyear, /stats\.skyKites\+\+/);
assert.match(newyear, /stats\.signs\+\+/);
assert.match(newyear, /stats\.lanterns\+\+/);
// 橙は丸い実＋小さなヘタ＋平たい葉。円錐の葉は使わない。
assert.match(newyear, /function newYearDaidaiGeo\(\)/);
assert.match(newyear, /function newYearDaidaiStemGeo\(\)/);
assert.match(newyear, /function newYearDaidaiLeafGeo\(\)/);
assert.doesNotMatch(newyear, /ConeGeometry\(0\.055, 0\.16, 6\)/);
// 期間中は噴水を隠して社と鳥居に置き換える (噴水は消さない)。
assert.match(newyear, /function buildShrine\(parent, x, z\)/);
assert.match(newyear, /function buildTorii\(parent, x, z\)/);
assert.match(newyear, /fountain\.visible = false/);
assert.match(newyear, /stats\.shrine\+\+/);
assert.match(newyear, /stats\.torii\+\+/);
assert.match(app, /townFountain = new THREE\.Group\(\)/);
// おみくじ: お正月モジュールの中だけにあり、期間外は存在しない。
assert.match(newyear, /function createOmikujiRuntime\(rtCtx\)/);
assert.match(newyear, /btnOmikuji/);
assert.match(newyear, /shareChat\(omikujiShareText\(result\)\)/);
assert.doesNotMatch(app, /btnOmikuji/);
assert.doesNotMatch(christmas, /btnOmikuji/);

// おみくじの抽選: 6段階・重みの境界・全結果が出ること。
assert.deepEqual(OMIKUJI_RESULTS.map((r) => r.label),
  ['大吉', '中吉', '小吉', '吉', '末吉', '凶']);
assert.equal(OMIKUJI_RESULTS.reduce((a, r) => a + r.weight, 0), 100);
assert.equal(drawOmikuji(() => 0).label, '大吉');
assert.equal(drawOmikuji(() => 0.1499).label, '大吉');
assert.equal(drawOmikuji(() => 0.15).label, '中吉');
assert.equal(drawOmikuji(() => 0.9999).label, '凶');
{
  // 決定的な疑似乱数で全段階が出ることと、大まかな比率を見る。
  let seed = 1234567;
  const rng = () => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed % 100000) / 100000;
  };
  const counts = {};
  for (let i = 0; i < 6000; i++) {
    const r = drawOmikuji(rng);
    counts[r.label] = (counts[r.label] || 0) + 1;
  }
  for (const r of OMIKUJI_RESULTS) {
    assert.ok(counts[r.label] > 0, r.label + ' が一度も出ない');
    const ratio = counts[r.label] / 6000;
    assert.ok(Math.abs(ratio - r.weight / 100) < 0.05,
      r.label + ' の比率が重みから外れている: ' + ratio);
  }
}
assert.ok(omikujiShareText(OMIKUJI_RESULTS[0]).includes('大吉'));
assert.ok(omikujiShareText(OMIKUJI_RESULTS[5]).includes('凶'));

console.log('seasonal-stage checks ok');
