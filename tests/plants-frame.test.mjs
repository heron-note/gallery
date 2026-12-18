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
  assert.match(app, /左右の短い足が底から見える/);
  assert.match(app, /裏面輪郭が谷間を埋めて足が見えなくなる/);
  assert.match(app, /vertexColors: kind === 'omochi'/);
  assert.match(app, /足は腰の下、前後中心に置く短い突起/);
  assert.match(app, /side \* \(kind === 'omochi' \? 0\.20 : 0\.235\), footY, 0/);
  assert.match(app, /function omochiFootGeometry\(\)/);
  assert.match(app, /底が丸く平らな短い突起/);
  assert.match(app, /color: '#c3d3da'/);
  assert.match(app, /foot\.userData\.baseY = footY/);
});

test('移動中は順次ロード予算を絞り、フレーム計測を持つ', () => {
  assert.match(app, /interacting\s*\n?\s*\? \(IS_MOBILE \? 1\.2 : 2\)/);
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
  assert.match(app, /function plantAssetGeo\(assetId\)/);
  assert.match(app, /return sharedGeo\(assetId/);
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
