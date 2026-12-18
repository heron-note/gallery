import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

test('花は花びら・中心・葉で構成され玉ではない', () => {
  assert.match(app, /flower-petals/);
  assert.match(app, /flower-center/);
  assert.match(app, /flower-leaf/);
  assert.doesNotMatch(app, /sharedGeo\('flower', \(\) => new THREE\.IcosahedronGeometry/);
});

test('おもちさんの足は前下へ突き出して見える', () => {
  assert.match(app, /foot\.position\.set\(side \* 0\.24, 0\.055, 0\.40\)/);
  assert.match(app, /footOutline/);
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
