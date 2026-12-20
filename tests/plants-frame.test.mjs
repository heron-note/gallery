import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const townLife = readFileSync(new URL('../public/town-life.js', import.meta.url), 'utf8');
const surfaces = readFileSync(new URL('../public/surface-textures.js', import.meta.url), 'utf8');

test('花は花びら・中心・葉で構成され玉ではない', () => {
  assert.match(app, /flower-head-/);
  assert.match(app, /flower-stem-/);
  assert.match(app, /petalGeometry/);
  assert.match(app, /headTilt/);
  assert.match(app, /flower-center/);
  assert.match(app, /flower-leaf/);
  assert.doesNotMatch(app, /sharedGeo\('flower', \(\) => new THREE\.IcosahedronGeometry/);
});

test('花は真上を向かず種類ごとに横・斜め下へ傾く', () => {
  assert.match(app, /kind === 0 \? 1\.12 \+ h3 \* 0\.48/);
  assert.match(app, /kind === 1 \? 0\.48 \+ h3 \* 0\.42/);
  assert.match(app, /kind === 2 \? 1\.35 \+ h3 \* 0\.55/);
  assert.match(app, /: 0\.62 \+ h3 \* 0\.55/);
  assert.match(app, /ry: headDir, rx: headTilt, rz: headRoll/);
  assert.match(app, /stemTipOut/);
});

test('おもちさんは高さと幅がほぼ同じで底から足が見える', () => {
  assert.match(app, /function omochiBodyGeometry\(\)/);
  assert.match(app, /左右の短い足が底の輪郭から下へ見える/);
  assert.match(app, /裏面輪郭が谷間を埋める/);
  assert.match(app, /vertexColors: kind === 'omochi'/);
  assert.match(app, /足は腰の下、前後中心に置く短い突起/);
  assert.match(app, /side \* \(kind === 'omochi' \? 0\.195 : 0\.235\), footY, 0/);
  assert.match(app, /function omochiFootGeometry\(\)/);
  assert.match(app, /足は丸い球ではなく、デザイン画どおり側面がほぼ真っすぐで/);
  assert.match(app, /底が丸く平らな短い突起/);
  assert.match(app, /\[0\.072, 0\.045\], \[0\.072, 0\.105\]/);
  assert.doesNotMatch(app, /SphereGeometry\(kind === 'omochi'/);
  assert.match(app, /color: '#c3d3da'/);
  assert.match(app, /foot\.userData\.baseY = footY/);
});

test('おもちさんの顔部品は体の表面へ埋めて付ける', () => {
  assert.match(app, /function omochiFacePart\(mesh, side, x, y, bodyRadius\)/);
  assert.match(app, /bodyRadius \* bodyRadius - x \* x\)\) - 0\.008/);
  assert.match(app, /omochiFacePart\(eye, side, 0\.155, 0\.63, 0\.455\)/);
  assert.match(app, /omochiFacePart\(cheek, side, 0\.27, 0\.525, 0\.464\)/);
  assert.match(app, /function omochiMouthGeometry\(\)/);
  assert.match(app, /体の曲面に沿う小さな/);
  assert.match(app, /new THREE\.TubeGeometry\(/);
  assert.match(app, /0\.0105, 10, false/);
  assert.doesNotMatch(app, /kind === 'omochi' \? 0\.452 : 0\.475/);
  assert.doesNotMatch(app, /kind === 'omochi' \? 0\.43 : 0\.42/);
});

test('移動中は背景ロードを止め、今必要なものだけ進め、フレーム計測を持つ', () => {
  assert.match(app, /背景素材は移動・視点・ボタン・/);
  assert.match(app, /assetQueue\.hasContextWork\(\)/);
  assert.match(app, /!interacting && !modalIsOpen\(\)/);
  assert.match(app, /maxSteps: 1, maxStarts: 1/);
  assert.match(app, /frameStats/);
  assert.match(app, /frames: \(\) => frameStats\.summary\(\)/);
  assert.doesNotMatch(app, /assetQueue\.pump\(IS_MOBILE \? 24 : 36\)/);
});

test('頭は元のまん丸モデルに戻した', () => {
  assert.match(app, /SphereGeometry\(0\.42, 24, 20\)/);
  assert.match(app, /skull\.scale\.set\(1, 0\.94, 0\.96\)/);
  assert.match(app, /onFace\(nose, 0, -0\.045, -0\.006\)/);
  assert.doesNotMatch(app, /naturalHeadGeometry/);
});

test('中央公園は道幅ではなく噴水と区画遅延ロードがある', () => {
  assert.match(app, /TOWN_PLAZA\.halfX \* 2/);
  assert.match(app, /fountain-jet/);
  assert.match(app, /fountain-fall/);
  assert.doesNotMatch(app, /townOrb/);
  assert.match(app, /parkQuadrant/);
  assert.match(app, /52m × 36\.2m/);
});


test('木は幹・枝・葉房の骨格で球や塊ではない', () => {
  assert.match(townLife, /PLANT_ASSET_CATALOG/);
  assert.match(townLife, /export function treeArchitecture/);
  assert.match(townLife, /form: 'umbrella'/);
  assert.match(townLife, /form: 'layered'/);
  assert.match(townLife, /form: 'broad'/);
  assert.match(townLife, /form: 'upright'/);
  assert.match(townLife, /form: 'tiered'/);
  assert.match(app, /treeArchitecture\(v, 'simple'\)/);
  assert.match(app, /treeArchitecture\(v, 'detailed'\)/);
  assert.match(app, /function leafSprayGeometry/);
  assert.doesNotMatch(app, /simple-canopy/);
  assert.doesNotMatch(app, /sharedGeo\('tree-leaf'/);
  assert.doesNotMatch(app, /leafBall/);
});

test('植物素材は共有カタログを使い回す', () => {
  assert.match(app, /function plantAssetGeo\(assetId, simple = false\)/);
  assert.match(app, /return sharedGeo\(cacheKey/);
  assert.match(app, /plantAssetGeo\('plant:hedge-spray'\)/);
  assert.match(app, /plantAssetGeo\('plant:leaf-spray-broad'\)/);
  assert.match(app, /plantAssetGeo\('plant:shrub-stem'\)/);
  assert.match(townLife, /export function hedgeSprayLayout/);
  assert.doesNotMatch(app, /sharedGeo\('flower-bed'/);
});


test('共有植物素材は区画を離れて戻っても再生成しない', () => {
  assert.match(townLife, /treeArchitectureCache/);
  assert.match(townLife, /hedgeSprayLayoutCache/);
  assert.match(app, /plantAssetMaterialCache/);
  assert.match(app, /pinned: true/);
  assert.match(surfaces, /pair2\.pinned/);
  assert.match(surfaces, /mat\.userData\.pinned/);
  assert.match(app, /geometry\.userData\.shared/);
});

test('ロード完了と操作可能を合わせ裏側読み込みで止めない', () => {
  assert.match(app, /キャラと街の最初の画面が出た時点でロード完了として操作可能に/);
  assert.match(app, /重い描画フレームを2回待ってから覆いを外すと、その間/);
  assert.doesNotMatch(app, /bootDeadline/);
  assert.match(app, /player\.moving \|\| joy\.active \|\| viewJoy\.active/);
  assert.match(app, /!!drag \|\| Object\.values\(keys\)\.some\(Boolean\)/);
  assert.match(app, /ロードのために動かない機能があっては本末転倒/);
  assert.match(app, /operationPriorityUntil = performance\.now\(\) \+ 350/);
  assert.match(app, /!interacting && !modalIsOpen\(\)/);
  assert.match(app, /nowMs >= operationPriorityUntil/);
  assert.match(app, /assetQueue\.pump\(IS_MOBILE \? \(interacting \? 0\.8 : 1\.2\) : 2, \{\s+maxSteps: backgroundOnly \? 24 : 1,\s+maxStarts: backgroundOnly \? 4 : 1,/);
  assert.match(app, /既にフレームが落ちている最中は背景生成を重ねない/);
});
