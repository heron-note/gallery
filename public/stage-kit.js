// 季節ステージ共通の小さな部品 (球・電球マテリアル・雪マテリアル等)。
// ステージごとのモジュール (stage-christmas.js / stage-newyear.js) が
// 共有する。app.js 本体には置かず、ステージ側で閉じる。
// 共有ジオメトリ／マテリアルの実体は app.js のキャッシュで、
// setStageKitCtx で渡された ctx 経由で使う。
import * as THREE from 'three';

let ctx = null;
let seasonalLightMat = null;

export function setStageKitCtx(appCtx) { ctx = appCtx; }
export function seasonalLightMatRef() { return seasonalLightMat; }

export function seasonalRnd(seed) {
  let x = (Math.trunc(seed) * 1103515245 + 12345) >>> 0;
  x ^= x >> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >> 16;
  return (x % 10000) / 10000;
}
export function seasonalBasicMat() {
  if (!seasonalLightMat) {
    seasonalLightMat = new THREE.MeshBasicMaterial({
      color: '#ffffff', transparent: true, opacity: 0.96,
    });
    seasonalLightMat.userData.shared = true;
  }
  return seasonalLightMat;
}
export function seasonalSnowMat() {
  return ctx.sharedMat('#f7fbff', {
    roughness: 0.62, transparent: true, opacity: 0.94,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
}
export function seasonalSphereGeo() {
  return ctx.sharedGeo('seasonal-sphere', () =>
    new THREE.SphereGeometry(0.5, 10, 8));
}
export function seasonalBulbGeo() {
  return ctx.sharedGeo('seasonal-bulb', () =>
    new THREE.SphereGeometry(0.5, 7, 5));
}
export function seasonalWreathGeo() {
  return ctx.sharedGeo('seasonal-wreath', () =>
    new THREE.TorusGeometry(0.34, 0.095, 8, 20));
}
