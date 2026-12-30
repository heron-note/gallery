// お正月ステージ (1月1日〜7日) の独立モジュール。
// 通常ステージ・クリスマスステージとは物理的に別ファイルとして
// 保持し、翌年もそのまま差し込んで使う。共通側 (app.js) は現在の
// ステージを選んで createStage を呼ぶだけ。
// build: buildBase (公園の飾り・社と鳥居) + queueCellDecor (門松・
// 家の注連縄)。dispose: 噴水の表示を戻し、おみくじのUIを外す。
import * as THREE from 'three';
import {
  seasonalRnd, seasonalSphereGeo, seasonalBulbGeo,
} from './stage-kit.js?v=20261230-newyear3';
import { drawOmikuji, omikujiShareText } from './omikuji.js?v=20261230-newyear3';

export const STAGE_ID = 'newyear';

let ctx = null;
let stats = null;
let stageGroup = null;

// ---- お正月ステージ (1月1日〜7日) ----
// 門松と家の注連縄は部品ごとに共通ジオメトリへまとめ、区画ごとに
// InstancedMesh で出す (全戸分でも描画コールは部品の数だけ)。
// 門松は門の入口に大きめに置き、通りから見えるようにする。
// 公園の飾り (注連縄門・大きな門松・紅白幕・看板・鏡餅・凧) は
// buildNewYearBase が先に出す。室内には何も出さない。
function newYearCutStalkGeo(rTop, rBottom, h, drop) {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, h, 7, 1);
  geo.translate(0, h / 2, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    // 切り口は手前 (-z) が低く、奥が高い斜めにする。
    const plane = h - ((pos.getZ(i) + rTop) / (2 * rTop)) * drop;
    if (pos.getY(i) > plane) pos.setY(i, plane);
  }
  geo.computeVertexNormals();
  return geo;
}
function newYearBambooGeo() {
  return ctx.sharedGeo('newyear-bamboo', () => {
    const stalk = (h, x, z, drop) => {
      const cut = newYearCutStalkGeo(0.052, 0.06, h, drop);
      // 節の輪 (少し太い短い円柱) を高さの約6割に付ける。
      const node = new THREE.CylinderGeometry(0.058, 0.058, 0.045, 7);
      node.translate(0, h * 0.58, 0);
      const merged = ctx.mergeGeometries([cut, node]);
      merged.translate(x, 0, z);
      return merged;
    };
    // 定番の3本組: 中央が一番高く、左右が一段ずつ低い。
    return ctx.mergeGeometries([
      stalk(1.42, 0, 0.03, 0.10),
      stalk(1.24, -0.088, -0.045, 0.09),
      stalk(1.08, 0.088, -0.045, 0.08),
    ]);
  });
}
function newYearKadomatsuBaseGeo() {
  return ctx.sharedGeo('newyear-kadomatsu-base', () => {
    const g = new THREE.CylinderGeometry(0.185, 0.205, 0.17, 10);
    g.translate(0, 0.085, 0);
    return g;
  });
}
function newYearKadomatsuBandGeo() {
  return ctx.sharedGeo('newyear-kadomatsu-band', () => {
    const g = new THREE.CylinderGeometry(0.148, 0.152, 0.07, 9);
    g.translate(0, 0.66, 0);
    return g;
  });
}
function newYearPineGeo() {
  return ctx.sharedGeo('newyear-pine', () =>
    new THREE.ConeGeometry(0.17, 0.6, 7));
}
function newYearPlumBranchGeo() {
  return ctx.sharedGeo('newyear-plum-branch', () => {
    const g = new THREE.CylinderGeometry(0.011, 0.017, 0.52, 5);
    g.translate(0, 0.26, 0);
    return g;
  });
}
function newYearPlumGeo() {
  return ctx.sharedGeo('newyear-plum', () =>
    new THREE.SphereGeometry(0.5, 6, 5));
}
function newYearTasselStemGeo() {
  return ctx.sharedGeo('newyear-tassel-stem', () =>
    new THREE.CylinderGeometry(0.028, 0.028, 0.14, 6));
}
function newYearTasselGeo() {
  return ctx.sharedGeo('newyear-tassel', () =>
    new THREE.ConeGeometry(0.095, 0.44, 7));
}
// 橙の実: 少しだけ潰した丸い球にする (角張った低ポリ球は使わない)。
function newYearDaidaiGeo() {
  return ctx.sharedGeo('newyear-daidai', () => {
    const g = new THREE.SphereGeometry(0.5, 10, 8);
    g.scale(1, 0.88, 1);
    return g;
  });
}
// 橙のヘタ (茎): 実の上にちょこんと付く小さな円柱。
function newYearDaidaiStemGeo() {
  return ctx.sharedGeo('newyear-daidai-stem', () =>
    new THREE.CylinderGeometry(0.013, 0.017, 0.04, 6));
}
// 橙の葉: 円錐ではなく、付け根から横へ伸びる平たい葉の形にする。
function newYearDaidaiLeafGeo() {
  return ctx.sharedGeo('newyear-daidai-leaf', () => {
    const g = new THREE.SphereGeometry(0.5, 8, 5);
    g.scale(0.13, 0.016, 0.052);
    g.translate(0.045, 0, 0);
    return g;
  });
}
// 家の玄関用の注連縄: ドア幅に合わせた小さな弧 (両端が高く中央が垂れる)。
function newYearHouseShimenawaRopeGeo() {
  return ctx.sharedGeo('newyear-house-shimenawa-rope', () => {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.98, 0, 0),
      new THREE.Vector3(0, -0.30, 0),
      new THREE.Vector3(0.98, 0, 0));
    return new THREE.TubeGeometry(curve, 12, 0.06, 7);
  });
}
// 家用の紙垂: 上下2枚をくの字に折った形を1つのジオメトリにまとめる。
function newYearHouseShideGeo() {
  return ctx.sharedGeo('newyear-house-shide', () => {
    const upper = new THREE.BoxGeometry(0.085, 0.17, 0.012);
    upper.rotateX(0.45);
    upper.translate(0, -0.085, 0);
    const lower = new THREE.BoxGeometry(0.085, 0.17, 0.012);
    lower.rotateX(-0.45);
    lower.translate(0, -0.235, 0);
    return ctx.mergeGeometries([upper, lower]);
  });
}
// 提灯: 球を少し潰し、上下に口金を付けた形を1つにまとめる。
function newYearLanternGeo() {
  return ctx.sharedGeo('newyear-lantern', () => {
    const body = new THREE.SphereGeometry(0.17, 10, 8);
    body.scale(1, 0.82, 1);
    const top = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 8);
    top.translate(0, 0.155, 0);
    const bottom = new THREE.CylinderGeometry(0.075, 0.075, 0.05, 8);
    bottom.translate(0, -0.155, 0);
    return ctx.mergeGeometries([body, top, bottom]);
  });
}
function buildShimenawaGate(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const wood = ctx.sharedMat('#7a5a38', { roughness: 0.85 });
  const up = new THREE.Vector3(0, 1, 0);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(
      ctx.sharedGeo('newyear-gate-post', () =>
        new THREE.CylinderGeometry(0.09, 0.11, 3.0, 8)), wood);
    post.position.set(side * 2.9, 1.5, 0);
    post.castShadow = true;
    g.add(post);
    const w = new THREE.Vector3(side * 2.9, 0, 0)
      .applyAxisAngle(up, ry).add(new THREE.Vector3(x, 0, z));
    ctx.addCollision({ x: w.x, z: w.z, r: 0.18 });
  }
  // 注連縄: 両端から中央へ垂れる太縄に、房と紙垂を下げる。
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-2.9, 2.86, 0),
    new THREE.Vector3(0, 2.02, 0),
    new THREE.Vector3(2.9, 2.86, 0));
  const rope = new THREE.Mesh(
    ctx.sharedGeo('newyear-shimenawa-rope', () =>
      new THREE.TubeGeometry(curve, 16, 0.085, 7)),
    ctx.sharedMat('#c9a86a', { roughness: 0.95 }));
  rope.castShadow = true;
  g.add(rope);
  const tasselMat = ctx.sharedMat('#b8934f', { roughness: 0.95 });
  for (const t of [0.25, 0.5, 0.75]) {
    const p = curve.getPoint(t);
    const stem = new THREE.Mesh(newYearTasselStemGeo(), tasselMat);
    stem.position.set(p.x, p.y - 0.10, p.z);
    g.add(stem);
    const tassel = new THREE.Mesh(newYearTasselGeo(), tasselMat);
    tassel.position.set(p.x, p.y - 0.39, p.z);
    g.add(tassel);
  }
  const shideMat = ctx.sharedMat('#f7f5ee', {
    roughness: 0.6, side: THREE.DoubleSide,
  });
  for (const t of [0.12, 0.38, 0.62, 0.88]) {
    const p = curve.getPoint(t);
    const shide = new THREE.Group();
    shide.position.set(p.x, p.y - 0.06, p.z);
    const upper = new THREE.Mesh(
      ctx.sharedGeo('newyear-shide', () =>
        new THREE.BoxGeometry(0.085, 0.17, 0.012)), shideMat);
    upper.position.y = -0.085;
    upper.rotation.x = 0.45;
    const lower = new THREE.Mesh(
      ctx.sharedGeo('newyear-shide', () =>
        new THREE.BoxGeometry(0.085, 0.17, 0.012)), shideMat);
    lower.position.y = -0.235;
    lower.rotation.x = -0.45;
    shide.add(upper);
    shide.add(lower);
    g.add(shide);
  }
  // 提灯: 縄の下に赤提灯を5つ下げ、入口を目立たせる。
  const lanternMat = ctx.sharedMat('#d23c2e', { roughness: 0.5 });
  const dropMat = ctx.sharedMat('#3a2e22', { roughness: 0.8 });
  for (const t of [0.18, 0.34, 0.5, 0.66, 0.82]) {
    const p = curve.getPoint(t);
    const drop = new THREE.Mesh(
      ctx.sharedGeo('newyear-lantern-drop', () =>
        new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5)), dropMat);
    drop.position.set(p.x, p.y - 0.16, p.z);
    g.add(drop);
    const lantern = new THREE.Mesh(newYearLanternGeo(), lanternMat);
    lantern.position.set(p.x, p.y - 0.42, p.z);
    lantern.castShadow = true;
    g.add(lantern);
    if (stats) stats.lanterns++;
  }
  parent.add(g);
  if (stats) stats.shimenawa++;
  return g;
}
function buildKagamiMochi(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  // 三方 (台) の上に大小2段の鏡餅と橙。
  g.add(ctx.box(0.68, 0.06, 0.68, '#8a5a33', 0, 0.33, 0));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      g.add(ctx.box(0.07, 0.30, 0.07, '#8a5a33', sx * 0.26, 0.15, sz * 0.26));
    }
  }
  const mochiMat = ctx.sharedMat('#fdfdf8', { roughness: 0.45 });
  const lower = new THREE.Mesh(seasonalSphereGeo(), mochiMat);
  lower.scale.set(0.56, 0.32, 0.56);
  lower.position.y = 0.51;
  lower.castShadow = true;
  g.add(lower);
  const upper = new THREE.Mesh(seasonalSphereGeo(), mochiMat);
  upper.scale.set(0.40, 0.24, 0.40);
  upper.position.y = 0.76;
  upper.castShadow = true;
  g.add(upper);
  const daidai = new THREE.Mesh(newYearDaidaiGeo(),
    ctx.sharedMat('#f08c1e', { roughness: 0.5 }));
  daidai.scale.setScalar(0.15);
  daidai.position.y = 0.93;
  g.add(daidai);
  const stem = new THREE.Mesh(newYearDaidaiStemGeo(),
    ctx.sharedMat('#4a6b2f', { roughness: 0.8 }));
  stem.position.y = 1.005;
  g.add(stem);
  const leaf = new THREE.Mesh(newYearDaidaiLeafGeo(),
    ctx.sharedMat('#2e7d32', { roughness: 0.7 }));
  leaf.rotation.z = -0.38;
  leaf.position.set(0.012, 1.02, 0);
  g.add(leaf);
  parent.add(g);
  ctx.addCollision({ x, z, r: 0.5 });
  if (stats) stats.kagamiMochi++;
  return g;
}
function buildNewYearKite(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  // 展示台の支柱と横木。
  const poleMat = ctx.sharedMat('#6e4a2e', { roughness: 0.9 });
  for (const side of [-1, 1]) {
    const pole = new THREE.Mesh(
      ctx.sharedGeo('newyear-kite-pole', () =>
        new THREE.CylinderGeometry(0.032, 0.038, 1.45, 6)), poleMat);
    pole.position.set(side * 0.42, 0.74, 0.18);
    pole.rotation.x = 0.18;
    g.add(pole);
  }
  g.add(ctx.box(0.95, 0.05, 0.05, '#6e4a2e', 0, 1.42, 0.16));
  const kite = new THREE.Group();
  kite.position.set(0, 1.18, -0.02);
  kite.rotation.x = -0.30;
  g.add(kite);
  kite.add(ctx.box(0.95, 1.25, 0.03, '#f5f1e6', 0, 0, 0));
  const sun = new THREE.Mesh(
    ctx.sharedGeo('newyear-kite-sun', () =>
      new THREE.CircleGeometry(0.29, 20)),
    ctx.sharedMat('#d23c2e', { roughness: 0.55 }));
  sun.position.set(0, 0.20, 0.018);
  kite.add(sun);
  kite.add(ctx.box(0.95, 0.24, 0.036, '#20548c', 0, -0.44, 0));
  for (const e of [-1, 1]) {
    kite.add(ctx.box(0.045, 1.25, 0.036, '#2b3a4a', e * 0.452, 0, 0));
    kite.add(ctx.box(0.95, 0.045, 0.036, '#2b3a4a', 0, e * 0.602, 0));
  }
  // 尾: 白と赤の小片を交互に垂らす (静止した飾り)。
  for (let i = 0; i < 5; i++) {
    const seg = ctx.box(0.17, 0.10, 0.012, i % 2 ? '#d23c2e' : '#f5f1e6',
      Math.sin(i * 0.7) * 0.10, -0.72 - i * 0.12, 0.05 + i * 0.04);
    seg.rotation.set(0.25, i % 2 ? 0.5 : -0.5, 0.15);
    kite.add(seg);
  }
  parent.add(g);
  ctx.addCollision({ x, z, r: 0.55 });
  if (stats) stats.kites++;
  return g;
}
// 広場用の大きな門松: 家の門松と同じ部品ジオメトリを通常メッシュで
// 組む (基数が少ないので InstancedMesh にはしない)。
function buildKadomatsuUnit(parent, x, z, ry, scale) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  g.scale.setScalar(scale);
  const base = new THREE.Mesh(newYearKadomatsuBaseGeo(),
    ctx.sharedMat('#c8a165', { roughness: 0.9 }));
  base.castShadow = true;
  g.add(base);
  g.add(new THREE.Mesh(newYearKadomatsuBandGeo(),
    ctx.sharedMat('#a33327', { roughness: 0.7 })));
  const bamboo = new THREE.Mesh(newYearBambooGeo(),
    ctx.sharedMat('#7fae4c', { roughness: 0.55 }));
  bamboo.castShadow = true;
  g.add(bamboo);
  const pineMat = ctx.sharedMat('#256b41', { roughness: 0.85 });
  [-0.85, 0, 0.85].forEach((a) => {
    const pine = new THREE.Mesh(newYearPineGeo(), pineMat);
    pine.position.set(Math.sin(a) * 0.14, 0.52, Math.cos(a) * 0.14);
    pine.rotation.order = 'YXZ';
    pine.rotation.y = a;
    pine.rotation.x = 0.5;
    g.add(pine);
  });
  const branchA = Math.PI - 0.55;
  const branch = new THREE.Mesh(newYearPlumBranchGeo(),
    ctx.sharedMat('#5a4632', { roughness: 0.9 }));
  branch.position.set(Math.sin(branchA) * 0.10, 0.78,
    Math.cos(branchA) * 0.10);
  branch.rotation.order = 'YXZ';
  branch.rotation.y = branchA;
  branch.rotation.x = 0.42;
  g.add(branch);
  const bDir = new THREE.Vector3(
    Math.sin(branchA) * Math.sin(0.42), Math.cos(0.42),
    Math.cos(branchA) * Math.sin(0.42));
  const PLUM_TONES = ['#f4a9c0', '#ffffff', '#e5534b', '#f4a9c0'];
  [0.35, 0.58, 0.8, 0.98].forEach((f, i) => {
    const plum = new THREE.Mesh(newYearPlumGeo(),
      ctx.sharedMat(PLUM_TONES[i % PLUM_TONES.length], { roughness: 0.5 }));
    const len = 0.52 * f;
    plum.position.set(
      Math.sin(branchA) * 0.10 + bDir.x * len,
      0.78 + bDir.y * len,
      Math.cos(branchA) * 0.10 + bDir.z * len);
    plum.scale.setScalar(0.055);
    g.add(plum);
  });
  parent.add(g);
  ctx.addCollision({ x, z, r: 0.30 * scale });
  if (stats) stats.plazaKadomatsu++;
  return g;
}
let kohakuTextureCache = null;
function kohakuStripeTexture() {
  if (kohakuTextureCache) return kohakuTextureCache;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const stripes = 16;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? '#f7f5ee' : '#d23c2e';
    ctx.fillRect(Math.floor(i * canvas.width / stripes), 0,
      Math.ceil(canvas.width / stripes) + 1, canvas.height);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  ctx.fillRect(0, 0, canvas.width, 10);
  kohakuTextureCache = new THREE.CanvasTexture(canvas);
  kohakuTextureCache.colorSpace = THREE.SRGBColorSpace;
  return kohakuTextureCache;
}
// 紅白幕: 柱3本と横木に、紅白の縦縞の幕を張る。
function buildKohakuCurtain(parent, x, z, ry, length) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const postMat = ctx.sharedMat('#6e4a2e', { roughness: 0.9 });
  for (const px of [-length / 2, 0, length / 2]) {
    const post = new THREE.Mesh(
      ctx.sharedGeo('newyear-kohaku-post', () =>
        new THREE.CylinderGeometry(0.045, 0.055, 1.95, 7)), postMat);
    post.position.set(px, 0.975, 0);
    post.castShadow = true;
    g.add(post);
  }
  const barGeo = new THREE.CylinderGeometry(0.03, 0.03, length, 6);
  barGeo.rotateZ(Math.PI / 2);
  const bar = new THREE.Mesh(barGeo, postMat);
  bar.position.y = 1.9;
  g.add(bar);
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.95, 0.03),
    new THREE.MeshStandardMaterial({
      map: kohakuStripeTexture(), roughness: 0.85,
      side: THREE.DoubleSide,
    }));
  panel.position.y = 1.38;
  panel.castShadow = true;
  g.add(panel);
  parent.add(g);
  // 幕をすり抜けないよう、柱と幕の下に当たり判定を並べる。
  const c = Math.cos(ry), s = Math.sin(ry);
  for (let d = -length / 2 + 0.7; d < length / 2; d += 1.4) {
    ctx.addCollision({
      x: x + d * c, z: z - d * s, r: 0.8,
    });
  }
  if (stats) stats.kohaku++;
  return g;
}
// 空の凧: 広場の空に揚げたままの凧 (静止)。糸は地面の糸巻きまで引く。
function buildSkyKite(parent, x, y, z, ry, anchor) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.rotation.x = -0.42;
  g.add(ctx.box(1.5, 1.95, 0.03, '#f5f1e6', 0, 0, 0));
  const sun = new THREE.Mesh(
    ctx.sharedGeo('newyear-skykite-sun', () =>
      new THREE.CircleGeometry(0.45, 20)),
    ctx.sharedMat('#d23c2e', { roughness: 0.55 }));
  sun.position.set(0, 0.32, 0.018);
  g.add(sun);
  g.add(ctx.box(1.5, 0.38, 0.036, '#20548c', 0, -0.68, 0));
  for (const e of [-1, 1]) {
    g.add(ctx.box(0.06, 1.95, 0.036, '#2b3a4a', e * 0.72, 0, 0));
    g.add(ctx.box(1.5, 0.06, 0.036, '#2b3a4a', 0, e * 0.945, 0));
  }
  for (let i = 0; i < 6; i++) {
    const seg = ctx.box(0.26, 0.15, 0.012, i % 2 ? '#d23c2e' : '#f5f1e6',
      Math.sin(i * 0.7) * 0.16, -1.12 - i * 0.19, 0.08 + i * 0.05);
    seg.rotation.set(0.25, i % 2 ? 0.5 : -0.5, 0.15);
    g.add(seg);
  }
  parent.add(g);
  const from = new THREE.Vector3(x, y - 1.1, z);
  const to = new THREE.Vector3(anchor.x, 0.12, anchor.z);
  const dir = to.clone().sub(from);
  const len = dir.length();
  const string = new THREE.Mesh(
    ctx.sharedGeo('newyear-skykite-string', () =>
      new THREE.CylinderGeometry(0.012, 0.012, 1, 5)),
    ctx.sharedMat('#9a938a', { roughness: 0.8 }));
  string.scale.y = len;
  string.position.copy(from).add(to).multiplyScalar(0.5);
  string.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(string);
  const spool = new THREE.Mesh(
    ctx.sharedGeo('newyear-skykite-spool', () =>
      new THREE.CylinderGeometry(0.09, 0.09, 0.3, 8)),
    ctx.sharedMat('#6e4a2e', { roughness: 0.9 }));
  spool.position.set(anchor.x, 0.15, anchor.z);
  spool.rotation.z = 0.5;
  parent.add(spool);
  ctx.addCollision({ x: anchor.x, z: anchor.z, r: 0.2 });
  if (stats) stats.skyKites++;
  return g;
}
let newYearSignTextureCache = null;
function newYearSignTexture() {
  if (newYearSignTextureCache) return newYearSignTextureCache;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 440;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fdf6e3';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#b02a20';
  ctx.lineWidth = 18;
  ctx.strokeRect(14, 14, canvas.width - 28, canvas.height - 28);
  ctx.lineWidth = 5;
  ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#b02a20';
  ctx.font = 'bold 185px "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
  ctx.fillText('謹賀新年', canvas.width / 2, 185);
  ctx.fillStyle = '#5a4632';
  ctx.font = '58px "Hiragino Sans", "Noto Sans CJK JP", sans-serif';
  ctx.fillText('あけましておめでとうございます', canvas.width / 2, 345);
  newYearSignTextureCache = new THREE.CanvasTexture(canvas);
  newYearSignTextureCache.colorSpace = THREE.SRGBColorSpace;
  return newYearSignTextureCache;
}
// 謹賀新年の立て看板: 柱2本と板に文字面を貼る。
function buildNewYearSign(parent, x, z, ry) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = ry;
  const postMat = ctx.sharedMat('#6e4a2e', { roughness: 0.9 });
  const c = Math.cos(ry), s = Math.sin(ry);
  for (const px of [-1.55, 1.55]) {
    const post = new THREE.Mesh(
      ctx.sharedGeo('newyear-sign-post', () =>
        new THREE.BoxGeometry(0.14, 2.3, 0.14)), postMat);
    post.position.set(px, 1.15, 0);
    post.castShadow = true;
    g.add(post);
    ctx.addCollision({
      x: x + px * c, z: z - px * s, r: 0.16,
    });
  }
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(3.5, 1.55, 0.07),
    ctx.sharedMat('#fdf6e3', { roughness: 0.8 }));
  board.position.y = 1.62;
  board.castShadow = true;
  g.add(board);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(3.38, 1.45),
    new THREE.MeshStandardMaterial({
      map: newYearSignTexture(), roughness: 0.8,
    }));
  face.position.set(0, 1.62, 0.045);
  g.add(face);
  parent.add(g);
  if (stats) stats.signs++;
  return g;
}
// 社 (小さな神社の社殿): お正月期間だけ噴水の代わりに公園中央へ置く。
// 正面は南 (+z) の通路と鳥居に向け、参拝とおみくじの目印にする。
function buildShrine(parent, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const add = (mesh, cast = true) => {
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  // 石の基壇と階段。
  add(ctx.box(5.0, 0.3, 4.0, '#9b958a', 0, 0.15, 0, { roughness: 0.95 }));
  add(ctx.box(2.4, 0.15, 0.6, '#8a8478', 0, 0.075, 2.25, { roughness: 0.95 }));
  // 床と柱。
  add(ctx.box(3.6, 0.16, 2.8, '#7a5a38', 0, 0.38, 0, { roughness: 0.85 }));
  for (const px of [-1.55, 1.55]) {
    for (const pz of [-1.05, 1.05]) {
      add(ctx.box(0.18, 1.5, 0.18, '#5a4030', px, 1.13, pz,
        { roughness: 0.85 }));
    }
  }
  // 背面と側面の板壁。
  add(ctx.box(3.3, 1.5, 0.1, '#77552f', 0, 1.13, -1.05, { roughness: 0.85 }));
  for (const px of [-1.55, 1.55]) {
    add(ctx.box(0.1, 1.5, 2.0, '#77552f', px, 1.13, 0, { roughness: 0.85 }));
  }
  // 正面の格子戸 (2枚)。縦格子を細い板で並べる。
  for (const doorX of [-0.78, 0.78]) {
    add(ctx.box(1.5, 1.5, 0.07, '#6b4a2f', doorX, 1.13, 1.05,
      { roughness: 0.85 }));
    for (let i = 0; i < 4; i++) {
      add(ctx.box(0.07, 1.34, 0.03, '#8a6238',
        doorX - 0.51 + i * 0.34, 1.13, 1.10, { roughness: 0.85 }), false);
    }
  }
  // 屋根 (切妻) と棟木、千木。
  const roof = new THREE.Mesh(ctx.gableRoofGeo(),
    ctx.sharedMat('#46525e', { roughness: 0.8 }));
  roof.scale.set(4.6, 1.15, 3.6);
  roof.position.y = 1.88;
  roof.castShadow = true;
  g.add(roof);
  add(ctx.box(4.8, 0.14, 0.22, '#39434d', 0, 3.06, 0, { roughness: 0.8 }));
  for (const rx of [-2.2, 2.2]) {
    for (const tilt of [-0.5, 0.5]) {
      const chigi = ctx.box(0.09, 0.55, 0.09, '#39434d', rx, 3.22, 0,
        { roughness: 0.8 });
      chigi.rotation.z = tilt;
      add(chigi);
    }
  }
  // 正面の注連縄・紙垂・房と、鈴と鈴緒。
  const rope = new THREE.Mesh(newYearHouseShimenawaRopeGeo(),
    ctx.sharedMat('#c9a86a', { roughness: 0.95 }));
  rope.scale.set(1.5, 1.1, 1.5);
  rope.position.set(0, 2.0, 1.12);
  g.add(rope);
  const shideMat = ctx.sharedMat('#f7f5ee', {
    roughness: 0.6, side: THREE.DoubleSide,
  });
  for (const sx of [-0.62, 0, 0.62]) {
    const shide = new THREE.Mesh(newYearHouseShideGeo(), shideMat);
    shide.scale.setScalar(1.3);
    shide.position.set(sx, 1.86, 1.12);
    g.add(shide);
  }
  const tasselMat = ctx.sharedMat('#b8934f', { roughness: 0.95 });
  for (const tx of [-1.05, 1.05]) {
    const stem = new THREE.Mesh(newYearTasselStemGeo(), tasselMat);
    stem.scale.setScalar(1.4);
    stem.position.set(tx, 1.9, 1.12);
    g.add(stem);
    const tassel = new THREE.Mesh(newYearTasselGeo(), tasselMat);
    tassel.scale.setScalar(1.1);
    tassel.position.set(tx, 1.62, 1.12);
    g.add(tassel);
  }
  const bell = new THREE.Mesh(seasonalBulbGeo(),
    ctx.sharedMat('#c9a227', { roughness: 0.35, metalness: 0.55 }));
  bell.scale.setScalar(0.11);
  bell.position.set(0, 1.66, 1.12);
  g.add(bell);
  const bellRope = new THREE.Mesh(
    ctx.sharedGeo('newyear-bell-rope', () =>
      new THREE.CylinderGeometry(0.022, 0.022, 0.55, 6)),
    ctx.sharedMat('#b03a2e', { roughness: 0.8 }));
  bellRope.position.set(0, 1.32, 1.12);
  g.add(bellRope);
  // 賽銭箱 (上面に格子)。
  add(ctx.box(1.3, 0.5, 0.55, '#6b4a2f', 0, 0.55, 1.62, { roughness: 0.85 }));
  for (let i = 0; i < 4; i++) {
    add(ctx.box(1.3, 0.04, 0.08, '#543824', 0, 0.82, 1.44 + i * 0.12,
      { roughness: 0.85 }), false);
  }
  // 参道の両脇に石灯籠。
  for (const lx of [-2.9, 2.9]) {
    const lantern = new THREE.Group();
    lantern.position.set(lx, 0, 2.9);
    const stoneMat = ctx.sharedMat('#9b958a', { roughness: 0.95 });
    const base = new THREE.Mesh(
      ctx.sharedGeo('newyear-stone-lantern-base', () =>
        new THREE.BoxGeometry(0.55, 0.2, 0.55)), stoneMat);
    base.position.y = 0.1;
    lantern.add(base);
    const pillar = new THREE.Mesh(
      ctx.sharedGeo('newyear-stone-lantern-pillar', () =>
        new THREE.CylinderGeometry(0.09, 0.11, 0.55, 8)), stoneMat);
    pillar.position.y = 0.475;
    lantern.add(pillar);
    const middle = new THREE.Mesh(
      ctx.sharedGeo('newyear-stone-lantern-middle', () =>
        new THREE.BoxGeometry(0.42, 0.12, 0.42)), stoneMat);
    middle.position.y = 0.81;
    lantern.add(middle);
    const fireBox = new THREE.Mesh(
      ctx.sharedGeo('newyear-stone-lantern-firebox', () =>
        new THREE.BoxGeometry(0.4, 0.34, 0.4)),
      ctx.sharedMat('#ffd9a0', {
        emissive: '#ff9d3c', emissiveIntensity: 0.55, roughness: 0.6,
      }));
    fireBox.position.y = 1.04;
    lantern.add(fireBox);
    const cap = new THREE.Mesh(
      ctx.sharedGeo('newyear-stone-lantern-cap', () =>
        new THREE.ConeGeometry(0.42, 0.3, 4)), stoneMat);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 1.36;
    cap.castShadow = true;
    lantern.add(cap);
    const jewel = new THREE.Mesh(seasonalSphereGeo(), stoneMat);
    jewel.scale.setScalar(0.14);
    jewel.position.y = 1.56;
    lantern.add(jewel);
    g.add(lantern);
    ctx.addCollision({ x: x + lx, z: z + 2.9, r: 0.35 });
  }
  parent.add(g);
  if (stats) stats.shrine++;
  return g;
}
// 鳥居: 社の正面 (南の通路) に立てる。朱塗り、柱2本に当たり判定。
function buildTorii(parent, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  const vermillion = ctx.sharedMat('#c73e2c', { roughness: 0.6 });
  for (const px of [-1.75, 1.75]) {
    const post = new THREE.Mesh(
      ctx.sharedGeo('newyear-torii-post', () =>
        new THREE.CylinderGeometry(0.15, 0.17, 3.1, 10)), vermillion);
    post.position.set(px, 1.55, 0);
    post.castShadow = true;
    g.add(post);
    ctx.addCollision({ x: x + px, z, r: 0.3 });
  }
  const kasagi = new THREE.Mesh(
    ctx.sharedGeo('newyear-torii-kasagi', () =>
      new THREE.BoxGeometry(4.6, 0.28, 0.34)),
    ctx.sharedMat('#8e2f22', { roughness: 0.6 }));
  kasagi.position.y = 3.32;
  kasagi.castShadow = true;
  g.add(kasagi);
  const shimaki = new THREE.Mesh(
    ctx.sharedGeo('newyear-torii-shimaki', () =>
      new THREE.BoxGeometry(4.0, 0.22, 0.4)), vermillion);
  shimaki.position.y = 3.08;
  g.add(shimaki);
  const nuki = new THREE.Mesh(
    ctx.sharedGeo('newyear-torii-nuki', () =>
      new THREE.BoxGeometry(3.9, 0.18, 0.2)), vermillion);
  nuki.position.y = 2.35;
  g.add(nuki);
  const plaque = new THREE.Mesh(
    ctx.sharedGeo('newyear-torii-plaque', () =>
      new THREE.BoxGeometry(0.3, 0.5, 0.1)),
    ctx.sharedMat('#543824', { roughness: 0.85 }));
  plaque.position.y = 2.82;
  g.add(plaque);
  parent.add(g);
  if (stats) stats.torii++;
  return g;
}
function buildNewYearBase(parent) {
  stats = {
    stage: 'newyear', kadomatsu: 0, shimenawa: 0, kagamiMochi: 0,
    kites: 0, builtCells: [], queuedCells: [],
    houseShimenawa: 0, plazaKadomatsu: 0, kohaku: 0, skyKites: 0,
    signs: 0, lanterns: 0, shrine: 0, torii: 0, fountainHidden: false,
  };
  const g = new THREE.Group();
  g.name = 'newyear-stage';
  parent.add(g);
  stageGroup = g;
  // 期間中は噴水を隠して社と鳥居に置き換える。噴水のコードは
  // 消さず、期間外やステージ差し替えでは街の作り直しで戻る。
  const fountain = ctx.townFountain;
  if (fountain) {
    fountain.visible = false;
    stats.fountainHidden = true;
  }
  buildShrine(g, ctx.TOWN_PLAZA.x, ctx.TOWN_PLAZA.z);
  buildTorii(g, ctx.TOWN_PLAZA.x, ctx.TOWN_PLAZA.z + 5.4);
  // 公園の東西の入口に大きな注連縄を渡す。
  buildShimenawaGate(g,
    ctx.TOWN_PLAZA.x + ctx.TOWN_PLAZA.halfX - 1.4, ctx.TOWN_PLAZA.z, Math.PI / 2);
  buildShimenawaGate(g,
    ctx.TOWN_PLAZA.x - ctx.TOWN_PLAZA.halfX + 1.4, ctx.TOWN_PLAZA.z, Math.PI / 2);
  // 入口の両脇に大きな門松を通路に向けて立てる。
  buildKadomatsuUnit(g, 22.5, 3.6, 0, 2.3);
  buildKadomatsuUnit(g, 22.5, -3.6, Math.PI, 2.3);
  buildKadomatsuUnit(g, -22.5, 3.6, 0, 2.3);
  buildKadomatsuUnit(g, -22.5, -3.6, Math.PI, 2.3);
  // 東西の通路の両側 (円盤の外側) に紅白幕を張る。
  buildKohakuCurtain(g, 17.25, 3.3, 0, 8.5);
  buildKohakuCurtain(g, 17.25, -3.3, 0, 8.5);
  buildKohakuCurtain(g, -17.25, 3.3, 0, 8.5);
  buildKohakuCurtain(g, -17.25, -3.3, 0, 8.5);
  // 謹賀新年の看板を東西の入口の脇に、外向きに立てる。
  buildNewYearSign(g, 23.4, -5.6, Math.PI / 2);
  buildNewYearSign(g, -23.4, 5.6, -Math.PI / 2);
  // 鏡餅と凧は十字路・噴水・ベンチ・木・街灯と重ならない四隅寄りに。
  buildKagamiMochi(g, 8.2, 11.8, Math.atan2(-8.2, -11.8));
  buildKagamiMochi(g, -8.2, -11.8, Math.atan2(8.2, 11.8));
  buildNewYearKite(g, -8.2, 11.8, Math.atan2(8.2, -11.8));
  buildNewYearKite(g, 8.2, -11.8, Math.atan2(-8.2, 11.8));
  // 南北の通路の突き当たりに大きな鏡餅を飾る。
  const bigMochiA = buildKagamiMochi(g, 0, 15.4, Math.PI);
  bigMochiA.scale.setScalar(2.1);
  ctx.addCollision({ x: 0, z: 15.4, r: 1.15 });
  const bigMochiB = buildKagamiMochi(g, 0, -15.4, 0);
  bigMochiB.scale.setScalar(2.1);
  ctx.addCollision({ x: 0, z: -15.4, r: 1.15 });
  // 空に凧を揚げる (静止した飾り。糸は地面の糸巻きまで引く)。
  buildSkyKite(g, -9, 14.5, -5, 0.4, { x: -4.5, z: -2 });
  buildSkyKite(g, 11, 16, 3, -0.5, { x: 15, z: 5.5 });
  buildSkyKite(g, 0, 15, 9.5, 0.1, { x: 4, z: 12 });
  return g;
}
function* buildNewYearCellDecor(cell) {
  if (!stageGroup || ctx.stageId !== 'newyear') return;
  // 途中で取り消された／失敗した再試行でも、作りかけの飾りと
  // 当たり判定を二重に積まない (クリスマス区画飾りと同じ扱い)。
  if (cell.seasonalGroup) {
    stageGroup.remove(cell.seasonalGroup);
    ctx.disposeGroup(cell.seasonalGroup);
    cell.seasonalGroup = null;
  }
  ctx.dropCellCollisions(cell);
  const g = new THREE.Group();
  g.name = 'newyear-cell:' + cell.key;
  cell.seasonalGroup = g;
  stageGroup.add(g);
  const bamboo = [], bases = [], bands = [], pines = [];
  const branches = [], plums = [];
  const houseRopes = [], houseTasselStems = [], houseTassels = [];
  const houseShides = [], houseDaidais = [], houseLeaves = [];
  const houseStems = [];
  const BAMBOO_TONES = ['#7fae4c', '#74a245', '#88b657'];
  const PINE_TONES = ['#1e5c38', '#256b41', '#1a5231'];
  const PLUM_TONES = ['#f4a9c0', '#ffffff', '#e5534b', '#f4a9c0'];
  // 門松は門の入口 (敷地前面の生垣の内側) に大きめに置く。玄関脇では
  // 家の周りの植木に隠れて通りから見えなかったため、敷石の道の
  // 入口両脇へ移した。生垣 (高さ約1m) より高くし、通り側から
  // はっきり見えるようにする。敷石の道 (|x|<0.65) と門柱
  // (±1.18) には重ねない。
  const KADO = 1.45;
  for (const plot of cell.plots) {
    for (const sideSign of [-1, 1]) {
      const anchor = ctx.plotWorld(plot, sideSign * 1.62,
        -plot.lotFront + 0.45, 0);
      const c = Math.cos(plot.rotY), s = Math.sin(plot.rotY);
      const local = (ox, oz, y) => new THREE.Vector3(
        anchor.x + ox * c + oz * s, y, anchor.z - ox * s + oz * c);
      const tone = BAMBOO_TONES[
        (plot.num + (sideSign > 0 ? 1 : 0)) % BAMBOO_TONES.length];
      bamboo.push({ pos: anchor, ry: plot.rotY, sx: KADO, sy: KADO, sz: KADO, color: tone });
      bases.push({ pos: anchor, ry: plot.rotY, sx: KADO, sy: KADO, sz: KADO, color: '#c8a165' });
      bands.push({ pos: anchor, ry: plot.rotY, sx: KADO, sy: KADO, sz: KADO, color: '#a33327' });
      // 松は竹の背面と両脇に3本、外向きに傾けて広げる。
      [-0.85, 0, 0.85].forEach((a, i) => {
        pines.push({
          pos: local(Math.sin(a) * 0.14 * KADO, Math.cos(a) * 0.14 * KADO, 0.52 * KADO),
          ry: plot.rotY + a, rx: 0.5, order: 'YXZ',
          sx: KADO, sy: KADO, sz: KADO,
          color: PINE_TONES[(plot.num + i) % PINE_TONES.length],
        });
      });
      // 梅は手前右の枝に。枝の向きに沿って花を付ける。
      const branchA = Math.PI - 0.55;
      const bDir = new THREE.Vector3(
        Math.sin(branchA) * Math.sin(0.42), Math.cos(0.42),
        Math.cos(branchA) * Math.sin(0.42));
      const bBase = { ox: Math.sin(branchA) * 0.10 * KADO, oz: Math.cos(branchA) * 0.10 * KADO };
      branches.push({
        pos: local(bBase.ox, bBase.oz, 0.78 * KADO),
        ry: plot.rotY + branchA, rx: 0.42, order: 'YXZ',
        sx: KADO, sy: KADO, sz: KADO,
      });
      [0.35, 0.58, 0.8, 0.98].forEach((f, i) => {
        const len = 0.52 * KADO * f;
        plums.push({
          pos: local(
            bBase.ox + bDir.x * len + (seasonalRnd(plot.num * 7 + i) - 0.5) * 0.05,
            bBase.oz + bDir.z * len + (seasonalRnd(plot.num * 13 + i) - 0.5) * 0.05,
            0.78 * KADO + bDir.y * len),
          sx: 0.055 * KADO, sy: 0.055 * KADO, sz: 0.055 * KADO,
          color: PLUM_TONES[(plot.num + i) % PLUM_TONES.length],
        });
      });
      ctx.addCollision({
        x: anchor.x, z: anchor.z, r: 0.30 * KADO, cellKey: cell.key,
      });
      if (stats) stats.kadomatsu++;
    }
    // 家の注連縄: 玄関ドアの上、看板の下端に沿って縄を渡し、房・
    // 紙垂・橙を下げる。看板 (ドアの真上) と重ならないよう、縄の
    // 高さは看板の下端から決める (看板位置の計算は詳細表示と同じ)。
    // 縄の垂れは浅くし、飾りがドアの上部に収まるようにする。
    const frontZ = ctx.HOUSE_FRONT_Z - 0.30;
    const houseData = ctx.state.rooms[plot.id];
    const signY = ctx.clamp(ctx.houseShapeOf(houseData).floorHeights[0] - 0.62,
      2.55, ctx.BUILDING_ANCHORS.sign.y);
    const ropeY = signY - ctx.BUILDING_ANCHORS.sign.h / 2 + 0.06;
    const SAG = 0.45;
    houseRopes.push({
      pos: ctx.plotWorld(plot, 0, frontZ, ropeY), ry: plot.rotY,
      sx: 1, sy: SAG, sz: 1, color: '#c9a86a',
    });
    const curvePt = (t) => ({
      x: 0.98 * (2 * t - 1), y: -0.6 * t * (1 - t) * SAG,
    });
    for (const t of [0.28, 0.5, 0.72]) {
      const p = curvePt(t);
      houseTasselStems.push({
        pos: ctx.plotWorld(plot, p.x, frontZ, ropeY + p.y - 0.09),
        ry: plot.rotY, sx: 0.85, sy: 0.85, sz: 0.85, color: '#b8934f',
      });
      houseTassels.push({
        pos: ctx.plotWorld(plot, p.x, frontZ, ropeY + p.y - 0.34),
        ry: plot.rotY, sx: 0.85, sy: 0.85, sz: 0.85, color: '#b8934f',
      });
    }
    for (const t of [0.1, 0.38, 0.62, 0.9]) {
      const p = curvePt(t);
      houseShides.push({
        pos: ctx.plotWorld(plot, p.x, frontZ, ropeY + p.y - 0.05),
        ry: plot.rotY, sx: 1.15, sy: 1.15, sz: 1.15, color: '#f7f5ee',
      });
    }
    houseDaidais.push({
      pos: ctx.plotWorld(plot, 0, frontZ, ropeY + 0.06),
      sx: 0.15, sy: 0.15, sz: 0.15, color: '#f08c1e',
    });
    houseStems.push({
      pos: ctx.plotWorld(plot, 0, frontZ, ropeY + 0.135),
      sx: 1, sy: 1, sz: 1, color: '#4a6b2f',
    });
    houseLeaves.push({
      pos: ctx.plotWorld(plot, 0.015, frontZ, ropeY + 0.15),
      ry: plot.rotY, rz: -0.38, sx: 0.9, sy: 0.9, sz: 0.9,
      color: '#2e7d32',
    });
    if (stats) stats.houseShimenawa++;
  }
  yield;
  ctx.addInstanced(g, newYearBambooGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.55 }), bamboo, { castShadow: false });
  ctx.addInstanced(g, newYearKadomatsuBaseGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.9 }), bases, { castShadow: false });
  ctx.addInstanced(g, newYearKadomatsuBandGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.7 }), bands, { castShadow: false });
  ctx.addInstanced(g, newYearPineGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.85 }), pines, { castShadow: false });
  ctx.addInstanced(g, newYearPlumBranchGeo(),
    ctx.sharedMat('#5a4632', { roughness: 0.9 }), branches, { castShadow: false });
  ctx.addInstanced(g, newYearPlumGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.5 }), plums, { castShadow: false });
  ctx.addInstanced(g, newYearHouseShimenawaRopeGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.95 }), houseRopes,
    { castShadow: false });
  ctx.addInstanced(g, newYearTasselStemGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.95 }), houseTasselStems,
    { castShadow: false });
  ctx.addInstanced(g, newYearTasselGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.95 }), houseTassels,
    { castShadow: false });
  ctx.addInstanced(g, newYearHouseShideGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.6 }), houseShides,
    { castShadow: false });
  ctx.addInstanced(g, newYearDaidaiGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.5 }), houseDaidais,
    { castShadow: false });
  ctx.addInstanced(g, newYearDaidaiStemGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.8 }), houseStems,
    { castShadow: false });
  ctx.addInstanced(g, newYearDaidaiLeafGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.7 }), houseLeaves,
    { castShadow: false });
  if (stats && !stats.builtCells.includes(cell.key)) {
    stats.builtCells.push(cell.key);
  }
  return true;
}
function queueNewYearCellDecor(cell, distance) {
  // 撮影ステージでは季節飾りの区画詳細を読み込まない。
  if (ctx.photoStage) return;
  if (ctx.stageId !== 'newyear' || cell.seasonalBuilt ||
      cell.seasonalQueued) return;
  cell.seasonalQueued = true;
  if (stats && !stats.queuedCells.includes(cell.key)) {
    stats.queuedCells.push(cell.key);
  }
  ctx.queueAsset({
    id: 'town:seasonal:' + cell.key, manifestId: 'seasonal:newyear',
    distance, loadRadius: ctx.QUALITY.detailRadius + 4, position: cell.center,
    label: cell.streetName + 'のお正月飾り', cache: false,
    meta: { kind: 'seasonal', cellKey: cell.key },
    onCancel: () => { cell.seasonalQueued = false; },
    load: function* () {
      try {
        yield* buildNewYearCellDecor(cell);
        cell.seasonalBuilt = true;
        return true;
      } finally {
        cell.seasonalQueued = false;
      }
    },
  });
}
// おみくじ: 社の近くにいるときだけボタンを出し、引いた結果を
// ポップアップで見せる。ゲストでも引ける (ログイン状態に依存
// しない)。結果は既存のチャット経路で近くの人にも流す (ゲストの
// チャット可否は既存仕様のまま、ここでは広げない)。
// お正月ステージの間だけ有効で、dispose で UI を外す。
function createOmikujiRuntime(rtCtx) {
  let btn = null;
  let popup = null;
  let resultEl = null;
  let messageEl = null;
  let detailEl = null;
  let lastDrawAt = 0;
  let lastCheckAt = 0;

  function ensureDom() {
    if (btn) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'btnOmikuji';
    btn.className = 'hidden';
    btn.textContent = 'おみくじを引く';
    btn.addEventListener('click', draw);
    document.body.appendChild(btn);
    popup = document.createElement('div');
    popup.id = 'omikujiPopup';
    popup.className = 'hidden';
    popup.innerHTML =
      '<div class="omikuji-card">' +
      '<div class="omikuji-title">おみくじ</div>' +
      '<div class="omikuji-result"></div>' +
      '<p class="omikuji-message"></p>' +
      '<p class="omikuji-detail"></p>' +
      '<button type="button" class="omikuji-close">閉じる</button>' +
      '</div>';
    resultEl = popup.querySelector('.omikuji-result');
    messageEl = popup.querySelector('.omikuji-message');
    detailEl = popup.querySelector('.omikuji-detail');
    popup.querySelector('.omikuji-close').addEventListener('click', () => {
      popup.classList.add('hidden');
    });
    document.body.appendChild(popup);
  }

  function nearShrine() {
    if (rtCtx.photoStage || rtCtx.followActive() || rtCtx.tourActive()) {
      return false;
    }
    const p = rtCtx.playerPos();
    if (!p || p.y >= 0.5) return false;
    const c = rtCtx.TOWN_PLAZA;
    // 社は公園中央。正面の鳥居 (中心から約5.4m) の内側までを範囲に
    // する。中心の当たり判定 (噴水と共通の半径3.35m) の外からでも
    // 参拝位置で引ける。
    return Math.hypot(p.x - c.x, p.z - c.z) <= 5.2;
  }

  function draw() {
    const now = performance.now();
    if (now - lastDrawAt < 4000) {
      rtCtx.showToast('おみくじは少し間をあけて引いてください');
      return;
    }
    lastDrawAt = now;
    ensureDom();
    const result = drawOmikuji();
    resultEl.textContent = result.label;
    messageEl.textContent = result.message;
    detailEl.textContent = result.detail;
    popup.classList.remove('hidden');
    rtCtx.shareChat(omikujiShareText(result));
  }

  return {
    update() {
      const now = performance.now();
      if (now - lastCheckAt < 200) return;
      lastCheckAt = now;
      if (!btn) {
        if (nearShrine()) ensureDom();
        else return;
      }
      btn.classList.toggle('hidden', !nearShrine());
    },
    dispose() {
      if (btn) { btn.remove(); btn = null; }
      if (popup) { popup.remove(); popup = null; }
      resultEl = messageEl = detailEl = null;
    },
  };
}

export function createStage(appCtx) {
  ctx = appCtx;
  stats = null;
  stageGroup = null;
  const runtime = createOmikujiRuntime(appCtx);
  return {
    id: STAGE_ID,
    buildBase(parent) { return buildNewYearBase(parent); },
    queueCellDecor(cell, distance) { queueNewYearCellDecor(cell, distance); },
    getStats() {
      return stats ? {
        ...stats,
        builtCells: [...stats.builtCells],
        queuedCells: [...stats.queuedCells],
      } : null;
    },
    getGroup() { return stageGroup; },
    update() { runtime.update(); },
    dispose() {
      runtime.dispose();
      stats = null;
      stageGroup = null;
    },
  };
}
