// クリスマスステージ (12月1日〜25日) の独立モジュール。
// 通常ステージ・お正月ステージとは物理的に別ファイルとして保持し、
// 翌年もそのまま差し込んで使う。共通側 (app.js) は現在のステージを
// 選んで createStage を呼ぶだけ。
// build: buildBase (土台) + queueCellDecor (区画ごとの飾り)
// dispose: ステージ差し替え時に状態を捨てる (街の作り直しで
// グループごと破棄されるため、ここでは参照を外すだけ)。
import * as THREE from 'three';
import {
  seasonalRnd, seasonalBasicMat, seasonalSnowMat, seasonalSphereGeo,
  seasonalBulbGeo, seasonalWreathGeo,
} from './stage-kit.js?v=20261230-newyear3';

export const STAGE_ID = 'christmas';

let ctx = null;
let stats = null;
let stageGroup = null;

/* ---- クリスマスステージ (通常ステージとは別レイヤー) ----
   中央公園の中央ツリーと路面の雪は土台として先に出し、家・街灯・
   屋台・公園の飾りは近い区画から順次ロードする。家に入ったら
   contextScoreFor が季節飾りを家の中のもの全部より後ろへ回すため、
   室内・展示プレビュー・BGMの順序を壊さない。 */
const CHRISTMAS_COLORS = ['#e23b3b', '#f2b705', '#2f9e6e', '#3a7bd5',
  '#ff7bac', '#fff3c4'];
function addSeasonalBulbs(parent, items) {
  if (!items.length) return;
  ctx.addInstanced(parent, seasonalBulbGeo(), seasonalBasicMat(), items,
    { castShadow: false, receiveShadow: false });
  if (stats) stats.bulbs += items.length;
}
function addSeasonalOrnaments(parent, items) {
  if (!items.length) return;
  ctx.addInstanced(parent, seasonalSphereGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.32, metalness: 0.18 }), items,
    { castShadow: false });
  if (stats) stats.ornaments += items.length;
}
function seasonalGarlandItems(from, to, sag, count, seed, size = 0.11) {
  const items = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    items.push({
      pos: new THREE.Vector3(
        from.x + (to.x - from.x) * t,
        from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * sag,
        from.z + (to.z - from.z) * t),
      sx: size, sy: size, sz: size,
      color: CHRISTMAS_COLORS[(i + Math.trunc(seed)) %
        CHRISTMAS_COLORS.length],
    });
  }
  return items;
}
function buildSnowman(x, z, ry, scale, scarfColor) {
  const g = new THREE.Group();
  g.position.set(x, 0.04, z);
  g.rotation.y = ry;
  g.scale.setScalar(scale);
  const snow = ctx.sharedMat('#ffffff', { roughness: 0.58 });
  const lower = new THREE.Mesh(seasonalSphereGeo(), snow);
  lower.scale.set(1.05, 0.92, 1.05); lower.position.y = 0.48;
  lower.castShadow = true; lower.receiveShadow = true; g.add(lower);
  const upper = new THREE.Mesh(seasonalSphereGeo(), snow);
  upper.scale.set(0.72, 0.68, 0.72); upper.position.y = 1.18;
  upper.castShadow = true; g.add(upper);
  const head = new THREE.Mesh(seasonalSphereGeo(), snow);
  head.scale.set(0.5, 0.48, 0.5); head.position.y = 1.72;
  head.castShadow = true; g.add(head);
  const coal = ctx.sharedMat('#26303a', { roughness: 0.45 });
  for (const ex of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(seasonalBulbGeo(), coal);
    eye.scale.setScalar(0.055); eye.position.set(ex, 1.80, 0.235); g.add(eye);
  }
  for (const by of [1.28, 1.08, 0.88]) {
    const button = new THREE.Mesh(seasonalBulbGeo(), coal);
    button.scale.setScalar(0.065); button.position.set(0, by, 0.34); g.add(button);
  }
  const carrot = new THREE.Mesh(
    ctx.sharedGeo('seasonal-carrot', () =>
      new THREE.ConeGeometry(0.055, 0.34, 10)),
    ctx.sharedMat('#ef7d1a', { roughness: 0.55 }));
  carrot.rotation.x = Math.PI / 2;
  carrot.position.set(0, 1.70, 0.38); g.add(carrot);
  const scarf = new THREE.Mesh(
    ctx.sharedGeo('seasonal-scarf', () =>
      new THREE.TorusGeometry(0.27, 0.075, 8, 18)),
    ctx.sharedMat(scarfColor, { roughness: 0.8 }));
  scarf.rotation.x = Math.PI / 2; scarf.position.y = 1.47; g.add(scarf);
  const scarfTail = ctx.box(0.16, 0.48, 0.045, scarfColor, 0.20, 1.18, 0.31);
  scarfTail.rotation.z = -0.12; g.add(scarfTail);
  const hatMat = ctx.sharedMat('#26303a', { roughness: 0.5 });
  const brim = new THREE.Mesh(
    ctx.sharedGeo('seasonal-hat-brim', () =>
      new THREE.CylinderGeometry(0.34, 0.34, 0.045, 18)), hatMat);
  brim.position.y = 1.98; g.add(brim);
  const hat = new THREE.Mesh(
    ctx.sharedGeo('seasonal-hat', () =>
      new THREE.CylinderGeometry(0.23, 0.25, 0.34, 18)), hatMat);
  hat.position.y = 2.16; hat.castShadow = true; g.add(hat);
  const armMat = ctx.sharedMat('#6e4a2e', { roughness: 0.9 });
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(
      ctx.sharedGeo('seasonal-arm', () =>
        new THREE.CylinderGeometry(0.025, 0.035, 0.78, 7)), armMat);
    arm.position.set(side * 0.48, 1.28, 0);
    arm.rotation.z = side * 1.05;
    g.add(arm);
  }
  if (stats) stats.snowmen += 1;
  return g;
}
function buildChristmasTree(parent) {
  const g = new THREE.Group();
  g.position.set(ctx.TOWN_PLAZA.x, 0, ctx.TOWN_PLAZA.z);
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.38, 2.1, 12),
    ctx.surfMat('wood', '#6e4a2e', 1, 2));
  trunk.position.y = 1.35; trunk.castShadow = true; g.add(trunk);
  const tiers = [
    { y: 2.75, r: 3.05, h: 2.55 },
    { y: 4.15, r: 2.62, h: 2.35 },
    { y: 5.45, r: 2.14, h: 2.15 },
    { y: 6.65, r: 1.62, h: 1.95 },
    { y: 7.75, r: 1.08, h: 1.75 },
  ];
  const greenMats = ['#17603a', '#1d7042', '#155734', '#207a49', '#17603a']
    .map((c) => ctx.sharedMat(c, { roughness: 0.82 }));
  const ornaments = [], bulbs = [], snowPatches = [];
  const undersideMat = ctx.sharedMat('#06301e', {
    roughness: 0.96, side: THREE.DoubleSide,
  });
  tiers.forEach((tier, ti) => {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(tier.r, tier.h, 22, 1, true), greenMats[ti]);
    cone.name = 'christmas-tree-tier';
    cone.position.y = tier.y; cone.castShadow = true;
    cone.receiveShadow = true; g.add(cone);
    // 段の下側は平らな底面ではなく、中心へ上がる濃い緑の裏面にする。
    // 下の段へ少し重なるため、下から見ても白い楕円や隙間にならない。
    const undersideH = Math.min(0.42, tier.h * 0.22);
    const underside = new THREE.Mesh(
      new THREE.CylinderGeometry(tier.r * 0.30, tier.r * 0.995,
        undersideH, 22, 1, true), undersideMat);
    underside.name = 'christmas-tree-underside';
    underside.position.y = tier.y - tier.h / 2 - 0.07 + undersideH / 2;
    underside.receiveShadow = true; g.add(underside);
    // 雪は一周する円錐にせず、葉の斜面上部へまだらに積もらせる。
    // 一周させると下から見たときに段間の白い帯になるため。
    const snowCount = 16 - ti * 2;
    for (let i = 0; i < snowCount; i++) {
      const t = seasonalRnd(ti * 2000 + i * 53 + 7);
      const a = i * 2.399963 + ti * 0.9 + t * 0.45;
      const frac = 0.50 + t * 0.34;
      const yy = tier.y - tier.h / 2 + frac * tier.h;
      const rr = tier.r * (1 - frac) + 0.06;
      snowPatches.push({
        pos: new THREE.Vector3(Math.sin(a) * rr, yy, Math.cos(a) * rr),
        sx: 0.46 - ti * 0.04, sy: 0.09, sz: 0.27,
        rx: Math.atan2(tier.r, tier.h) * 0.75, ry: a, order: 'YXZ',
      });
    }
    const count = 34 - ti * 4;
    for (let i = 0; i < count; i++) {
      const t = seasonalRnd(ti * 1000 + i * 37 + 11);
      const a = i * 2.399963 + ti * 0.7 + t * 0.35;
      const yy = tier.y - tier.h / 2 + 0.28 + t * (tier.h - 0.55);
      const rr = tier.r * (1 - (yy - (tier.y - tier.h / 2)) / tier.h) + 0.055;
      ornaments.push({
        pos: new THREE.Vector3(Math.sin(a) * rr, yy, Math.cos(a) * rr),
        sx: 0.17, sy: 0.17, sz: 0.17,
        color: CHRISTMAS_COLORS[(i + ti * 2) % CHRISTMAS_COLORS.length],
      });
    }
  });
  for (let i = 0; i < 150; i++) {
    const t = i / 149;
    const y = 1.95 + t * 6.65;
    const tier = tiers[Math.min(tiers.length - 1,
      Math.floor(t * tiers.length))];
    const local = Math.max(0, Math.min(1,
      (y - (tier.y - tier.h / 2)) / tier.h));
    const r = tier.r * (1 - local) + 0.10;
    const a = t * Math.PI * 2 * 5.2;
    bulbs.push({
      pos: new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r),
      sx: 0.115, sy: 0.115, sz: 0.115,
      color: CHRISTMAS_COLORS[i % CHRISTMAS_COLORS.length],
    });
  }
  const snowMesh = ctx.addInstanced(g, seasonalSphereGeo(),
    ctx.sharedMat('#ffffff', {
      roughness: 0.62, transparent: true, opacity: 0.92,
    }), snowPatches, { castShadow: false });
  if (snowMesh) snowMesh.name = 'christmas-tree-snow';
  addSeasonalOrnaments(g, ornaments);
  addSeasonalBulbs(g, bulbs);
  // 星は板を十字に組んで、どの向きからも星らしく見せる。
  const starShape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + i * Math.PI / 5;
    const r = i % 2 === 0 ? 0.62 : 0.27;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) starShape.moveTo(x, y); else starShape.lineTo(x, y);
  }
  starShape.closePath();
  const starGeo = new THREE.ShapeGeometry(starShape);
  const starMat = new THREE.MeshBasicMaterial({
    color: '#ffd94d', side: THREE.DoubleSide,
  });
  for (const ry of [0, Math.PI / 2]) {
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.y = 9.25; star.rotation.y = ry; g.add(star);
  }
  // 噴水の外側へプレゼントを置く。箱の対角まで当たり判定に入れ、
  // 体が箱へ入る位置まで進めないようにする。
  const presentColors = ['#c62828', '#1565c0', '#2e7d32', '#ef6c00',
    '#6a1b9a', '#00838f'];
  for (let i = 0; i < 10; i++) {
    const a = i / 10 * Math.PI * 2 + 0.18;
    const r = 4.35 + (i % 2) * 0.45;
    const size = 0.52 + (i % 3) * 0.13;
    const present = ctx.box(size, size * 0.72, size,
      presentColors[i % presentColors.length],
      Math.sin(a) * r, 0.08 + size * 0.36, Math.cos(a) * r);
    present.rotation.y = a + 0.35; present.castShadow = true; g.add(present);
    const ribbonA = ctx.box(size * 1.02, size * 0.76, 0.09, '#fff3c4',
      present.position.x, present.position.y, present.position.z);
    ribbonA.rotation.y = present.rotation.y; g.add(ribbonA);
    const ribbonB = ctx.box(0.09, size * 0.76, size * 1.02, '#fff3c4',
      present.position.x, present.position.y, present.position.z);
    ribbonB.rotation.y = present.rotation.y; g.add(ribbonB);
    ctx.addCollision({
      x: present.position.x, z: present.position.z, r: size * 0.72,
    });
  }
  parent.add(g);
  if (stats) {
    stats.centralTree = true;
    stats.centralTreeHeight = 9.9;
    stats.presents += 10;
  }
  return g;
}
function buildChristmasSnowGround(parent) {
  const snowMat = seasonalSnowMat();
  let pieces = 0;
  const addPlane = (w, d, x, z, y = 0.038) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), snowMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.renderOrder = 1;
    parent.add(m);
    pieces++;
    return m;
  };
  // 道路・歩道・市場レーン・中央公園・拡張予定地へ雪を積もらせる。
  // 家の中へは入れない。前庭だけは家の飾り側で薄く重ねる。
  for (const street of TOWN_STREETS) {
    const isCentral = street.z === 0;
    const roadW = street.roadWidth || (isCentral ? 9.4 : 6.4);
    const walkW = street.sidewalkWidth || 1.4;
    const segments = isCentral
      ? [[TOWN_BOUNDS.minX, -ctx.TOWN_PLAZA.halfX],
         [ctx.TOWN_PLAZA.halfX, TOWN_BOUNDS.maxX]]
      : [[TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX]];
    for (const [minX, maxX] of segments) {
      const len = maxX - minX, cx = (minX + maxX) / 2;
      addPlane(len, roadW + 0.18, cx, street.z, 0.040);
      for (const side of [-1, 1]) {
        addPlane(len, walkW + 0.22, cx,
          street.z + side * (roadW / 2 + walkW / 2), 0.044);
      }
    }
  }
  for (const lx of [-TOWN_MARKET_LANE_X, TOWN_MARKET_LANE_X]) {
    addPlane(5.3, TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ, lx, 0, 0.042);
  }
  addPlane(ctx.TOWN_PLAZA.halfX * 2 + 0.4, ctx.TOWN_PLAZA.halfZ * 2 + 0.4,
    ctx.TOWN_PLAZA.x, ctx.TOWN_PLAZA.z, 0.046);
  for (const area of TOWN_EXPANSION_AREAS) {
    addPlane(area.w, area.d, area.x, area.z, 0.040);
  }
  // 雪の盛り上がりと吹きだまり。平らな白面だけにしない。
  const drifts = [];
  const pushDrift = (x, z, sx, sz, seed) => {
    drifts.push({
      pos: new THREE.Vector3(x, 0.055, z),
      ry: seasonalRnd(seed) * Math.PI,
      sx, sy: 0.16 + seasonalRnd(seed + 1) * 0.13, sz,
      color: seasonalRnd(seed + 2) > 0.35 ? '#ffffff' : '#e8f2ff',
    });
  };
  for (const street of TOWN_STREETS) {
    const roadW = street.roadWidth || 6.4;
    for (let x = TOWN_BOUNDS.minX + 2; x < TOWN_BOUNDS.maxX; x += 3.4) {
      if (street.z === 0 && Math.abs(x) < ctx.TOWN_PLAZA.halfX + 1) continue;
      for (const side of [-1, 1]) {
        pushDrift(x + seasonalRnd(x * 3 + street.z) * 1.4,
          street.z + side * (roadW / 2 + 0.55),
          1.5 + seasonalRnd(x + side) * 1.8, 0.75,
          x * 10 + street.z + side);
      }
      if (Math.trunc(x) % 7 === 0) {
        pushDrift(x, street.z + (seasonalRnd(x) - 0.5) * roadW * 0.55,
          2.4, 1.1, x * 17 + street.z);
      }
    }
  }
  for (let i = 0; i < 90; i++) {
    const x = (seasonalRnd(i * 31 + 7) * 2 - 1) * (ctx.TOWN_PLAZA.halfX - 1);
    const z = (seasonalRnd(i * 43 + 13) * 2 - 1) * (ctx.TOWN_PLAZA.halfZ - 1);
    if (Math.hypot(x, z) < 4.2) continue;
    pushDrift(x, z, 1.2 + seasonalRnd(i) * 2.2,
      0.8 + seasonalRnd(i + 5) * 1.3, i * 19);
  }
  ctx.addInstanced(parent, seasonalSphereGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.66 }), drifts,
    { castShadow: false });
  if (stats) {
    stats.snowGroundPieces += pieces;
    stats.snowDrifts += drifts.length;
  }
}
function buildChristmasBase(parent) {
  stats = {
    stage: 'christmas', centralTree: false, centralTreeHeight: 0,
    snowGroundPieces: 0, snowDrifts: 0, snowmen: 0, wreaths: 0,
    bulbs: 0, ornaments: 0, garlands: 0, presents: 0,
    houseDecor: 0, lampDecor: 0, stallDecor: 0, parkTreeDecor: 0,
    builtCells: [], queuedCells: [],
  };
  const g = new THREE.Group();
  g.name = 'christmas-stage';
  parent.add(g);
  stageGroup = g;
  buildChristmasSnowGround(g);
  buildChristmasTree(g);
  g.add(buildSnowman(5.8, 5.4, -0.55, 1.0, '#c62828'));
  g.add(buildSnowman(-5.8, 5.4, 0.55, 0.92, '#1565c0'));
  g.add(buildSnowman(7.2, -5.6, 2.65, 0.86, '#2e7d32'));
  // 雪だるまは枝の腕の先 (中心から約0.84×倍率) まで判定に入れる。
  ctx.addCollision(
    { x: 5.8, z: 5.4, r: 0.84 }, { x: -5.8, z: 5.4, r: 0.77 },
    { x: 7.2, z: -5.6, r: 0.72 });
  // 公園の入口と十字路へガーランドを渡す。
  const bulbs = [];
  const spans = [
    [new THREE.Vector3(-5.2, 3.35, 10.5), new THREE.Vector3(5.2, 3.35, 10.5)],
    [new THREE.Vector3(-5.2, 3.35, -10.5), new THREE.Vector3(5.2, 3.35, -10.5)],
    [new THREE.Vector3(-14, 3.35, -5.2), new THREE.Vector3(-14, 3.35, 5.2)],
    [new THREE.Vector3(14, 3.35, -5.2), new THREE.Vector3(14, 3.35, 5.2)],
  ];
  spans.forEach(([a, b], i) => {
    const items = seasonalGarlandItems(a, b, 0.72, 24, i * 7, 0.13);
    bulbs.push(...items);
    const wireGeo = new THREE.BufferGeometry().setFromPoints(
      items.map((item) => item.pos));
    const wire = new THREE.Line(wireGeo, new THREE.LineBasicMaterial({
      color: '#234d33', transparent: true, opacity: 0.85,
    }));
    wire.renderOrder = 2;
    g.add(wire);
    stats.garlands++;
  });
  addSeasonalBulbs(g, bulbs);
  return g;
}
function* buildChristmasCellDecor(cell) {
  if (!stageGroup || ctx.stageId !== 'christmas') return;
  // 途中で取り消された／失敗した再試行でも、作りかけの飾りと
  // 当たり判定を二重に積まない。
  if (cell.seasonalGroup) {
    stageGroup.remove(cell.seasonalGroup);
    ctx.disposeGroup(cell.seasonalGroup);
    cell.seasonalGroup = null;
  }
  ctx.dropCellCollisions(cell);
  const g = new THREE.Group();
  g.name = 'christmas-cell:' + cell.key;
  cell.seasonalGroup = g;
  stageGroup.add(g);
  if (cell.parkQuadrant) {
    const qx = cell.parkQuadrant.x, qz = cell.parkQuadrant.z;
    const spots = [
      [qx * 12.5, qz * 11.5, Math.atan2(-qx, -qz), 0.92, '#c62828'],
      [qx * 20.5, qz * 5.5, Math.atan2(-qx, 0), 0.78, '#1565c0'],
    ];
    for (const [x, z, ry, scale, color] of spots) {
      g.add(buildSnowman(x, z, ry, scale, color));
      ctx.addCollision({ x, z, r: 0.84 * scale, cellKey: cell.key });
    }
  }
  const bulbs = [], ornaments = [], wreaths = [], bows = [];
  const snowRoofs = [], snowBoxes = [], frontSnow = [];
  const snowmanBodies = [], snowmanHeads = [], carrots = [], scarves = [];
  for (const plot of cell.plots) {
    const data = ctx.state.rooms[plot.id];
    const shape = ctx.houseShapeOf(data);
    const floors = ctx.buildingFloors(data);
    const wallH = shape.floorHeights.slice(0, floors)
      .reduce((a, b) => a + b, 0);
    const ext = ctx.normalizeExterior(data.exterior, plot.num);
    const roofCenterZ = ctx.HOUSE_FRONT_Z + shape.depth / 2;
    if (ext.roofStyle === 'flat') {
      // 屋上テラスがある家では、雪の上面をデッキ上面
      // (wallH+0.36*sy+0.14) より下に置く。固定値 wallH+0.42 の
      // ままだと屋根高さが低い家では雪箱がデッキと足元を覆う。
      // デッキの周囲に雪の縁として見える高さにする。
      const flatSy = Math.max(0.55, shape.roofHeight / 1.7);
      const hasTerrace = outdoorAreasOf(data, plot)
        .some((area) => area.kind === 'terrace');
      const snowTop = hasTerrace
        ? wallH + 0.36 * flatSy + 0.11 : wallH + 0.42;
      snowBoxes.push({
        pos: ctx.plotWorld(plot, 0, roofCenterZ, snowTop - 0.08),
        ry: plot.rotY, sx: shape.width + 0.45, sy: 0.16,
        sz: shape.depth + 0.45, color: '#ffffff',
      });
    } else {
      snowRoofs.push({
        pos: ctx.plotWorld(plot, 0, roofCenterZ, wallH + 0.045),
        ry: plot.rotY, sx: shape.width + 0.62,
        sy: shape.roofHeight + 0.10, sz: shape.depth + 0.62,
        color: '#ffffff',
      });
    }
    // 前庭の雪は門から玄関への敷石の道 (|x|<0.65) を避け、上面も
    // 敷石の上面 (y=0.065) より下に置く。全面に敷くと敷石が雪に
    // 隠れて道が見えなくなる。
    {
      const snowSegW = (plot.lotWidth - 0.18) / 2 - 0.65;
      for (const sideSign of [-1, 1]) {
        frontSnow.push({
          pos: ctx.plotWorld(plot, sideSign * (0.65 + snowSegW / 2),
            (-plot.lotFront + ctx.HOUSE_FRONT_Z - 0.02) / 2, 0.032),
          ry: plot.rotY, sx: snowSegW, sy: 0.025,
          sz: Math.max(0.4, plot.lotFront + ctx.HOUSE_FRONT_Z - 0.02),
          color: '#f7fbff',
        });
      }
    }
    // 玄関脇のリースとリボン。看板・ウィンドウ展示・入口は塞がない。
    const wreathPos = ctx.plotWorld(plot, 1.52, ctx.HOUSE_FRONT_Z - 0.18, 1.82);
    wreaths.push({
      pos: wreathPos, ry: plot.rotY + Math.PI,
      sx: 1, sy: 1, sz: 1, color: '#1d7042',
    });
    bows.push({
      pos: ctx.plotWorld(plot, 1.52, ctx.HOUSE_FRONT_Z - 0.30, 1.42),
      ry: plot.rotY, sx: 0.34, sy: 0.16, sz: 0.08, color: '#c62828',
    });
    stats.wreaths++;
    stats.houseDecor++;
    // 軒先と玄関回りのイルミネーション。
    const eaveY = Math.min(shape.floorHeights[0] - 0.18, 3.05);
    for (let i = 0; i <= 14; i++) {
      const lx = -shape.width / 2 + 0.25 +
        i / 14 * (shape.width - 0.5);
      bulbs.push({
        pos: ctx.plotWorld(plot, lx, ctx.HOUSE_FRONT_Z - 0.24,
          eaveY - Math.sin(i / 14 * Math.PI * 4) * 0.07),
        sx: 0.105, sy: 0.105, sz: 0.105,
        color: CHRISTMAS_COLORS[(i + plot.num) %
          CHRISTMAS_COLORS.length],
      });
    }
    for (let i = 0; i < 7; i++) {
      const y = 0.45 + i * 0.34;
      for (const lx of [-1.08, 1.08]) {
        bulbs.push({
          pos: ctx.plotWorld(plot, lx, ctx.HOUSE_FRONT_Z - 0.22, y),
          sx: 0.09, sy: 0.09, sz: 0.09,
          color: CHRISTMAS_COLORS[(i + plot.num + (lx > 0 ? 2 : 0)) %
            CHRISTMAS_COLORS.length],
        });
      }
    }
    if (plot.num % 5 === 0) {
      const side = plot.num % 10 === 0 ? -1 : 1;
      const base = ctx.plotWorld(plot, side * 5.5, ctx.HOUSE_FRONT_Z - 0.82, 0);
      snowmanBodies.push({
        pos: new THREE.Vector3(base.x, 0.42, base.z),
        sx: 0.82, sy: 0.76, sz: 0.82, color: '#ffffff',
      });
      snowmanHeads.push({
        pos: new THREE.Vector3(base.x, 1.08, base.z),
        sx: 0.52, sy: 0.50, sz: 0.52, color: '#ffffff',
      });
      const face = ctx.plotWorld(plot, side * 5.5, ctx.HOUSE_FRONT_Z - 1.13, 1.08);
      carrots.push({
        pos: face, ry: plot.rotY + Math.PI, rx: Math.PI / 2,
        order: 'YXZ', sx: 0.8, sy: 0.8, sz: 0.8, color: '#ef7d1a',
      });
      scarves.push({
        pos: new THREE.Vector3(base.x, 0.86, base.z),
        ry: plot.rotY, sx: 0.58, sy: 0.13, sz: 0.58,
        color: CHRISTMAS_COLORS[plot.num % CHRISTMAS_COLORS.length],
      });
      stats.snowmen++;
      ctx.addCollision({ x: base.x, z: base.z, r: 0.55, cellKey: cell.key });
    }
  }
  yield;
  for (const lamp of cell.lamps) {
    const inPark = Math.abs(lamp.x) <= ctx.TOWN_PLAZA.halfX &&
      Math.abs(lamp.z) <= ctx.TOWN_PLAZA.halfZ;
    const ry = inPark ? Math.atan2(-lamp.x, -lamp.z) : 0;
    wreaths.push({
      pos: new THREE.Vector3(lamp.x, 2.48, lamp.z),
      ry, sx: 0.92, sy: 0.92, sz: 0.92, color: '#1d7042',
    });
    bows.push({
      pos: new THREE.Vector3(
        lamp.x + Math.sin(ry) * 0.10, 2.10,
        lamp.z + Math.cos(ry) * 0.10),
      ry, sx: 0.30, sy: 0.14, sz: 0.08, color: '#c62828',
    });
    stats.wreaths++;
    stats.lampDecor++;
    for (let i = 0; i < 14; i++) {
      const t = i / 13, a = t * Math.PI * 4;
      bulbs.push({
        pos: new THREE.Vector3(
          lamp.x + Math.sin(a) * 0.17, 0.55 + t * 2.35,
          lamp.z + Math.cos(a) * 0.17),
        sx: 0.09, sy: 0.09, sz: 0.09,
        color: CHRISTMAS_COLORS[(i + Math.trunc(lamp.x + lamp.z)) %
          CHRISTMAS_COLORS.length],
      });
    }
  }
  for (const stall of cell.stalls || []) {
    const c = Math.cos(stall.rotY), s = Math.sin(stall.rotY);
    const local = (lx, ly, lz) => new THREE.Vector3(
      stall.x + lx * c + lz * s, ly, stall.z - lx * s + lz * c);
    snowBoxes.push({
      pos: local(0, 2.42, 0), ry: stall.rotY, rx: 0.16, order: 'YXZ',
      sx: 2.86, sy: 0.13, sz: 1.86, color: '#ffffff',
    });
    wreaths.push({
      pos: local(-0.92, 1.55, 0.62), ry: stall.rotY,
      sx: 0.78, sy: 0.78, sz: 0.78, color: '#1d7042',
    });
    bows.push({
      pos: local(-0.92, 1.22, 0.70), ry: stall.rotY,
      sx: 0.26, sy: 0.12, sz: 0.07, color: '#c62828',
    });
    stats.wreaths++;
    stats.stallDecor++;
    bulbs.push(...seasonalGarlandItems(
      local(-1.32, 2.28, 0.88), local(1.32, 2.28, 0.88),
      0.28, 16, stall.x + stall.z, 0.105));
    stats.garlands++;
  }
  for (const tree of cell.trees) {
    const inPark = Math.abs(tree.x) <= ctx.TOWN_PLAZA.halfX &&
      Math.abs(tree.z) <= ctx.TOWN_PLAZA.halfZ;
    const v = treeVariant(tree.x, tree.z, tree.streetId);
    const crownY = (v.species.trunkH + v.species.crownLift) * v.scale;
    const crownR = v.species.crown[0] * v.scale * 0.82;
    const count = inPark ? 26 : 12;
    for (let i = 0; i < count; i++) {
      const a = i * 2.399963 + seasonalRnd(i + tree.x) * 0.5;
      const yy = crownY - v.species.crown[1] * v.scale * 0.42 +
        seasonalRnd(i * 7 + tree.z) * v.species.crown[1] * v.scale * 0.9;
      const rr = crownR * (0.72 + seasonalRnd(i * 11 + tree.x) * 0.34);
      const item = {
        pos: new THREE.Vector3(
          tree.x + Math.sin(a) * rr, yy, tree.z + Math.cos(a) * rr),
        sx: inPark ? 0.13 : 0.10, sy: inPark ? 0.13 : 0.10,
        sz: inPark ? 0.13 : 0.10,
        color: CHRISTMAS_COLORS[(i + Math.trunc(tree.x)) %
          CHRISTMAS_COLORS.length],
      };
      if (i % 2 === 0) bulbs.push(item); else ornaments.push(item);
    }
    snowBoxes.push({
      pos: new THREE.Vector3(tree.x,
        crownY + v.species.crown[1] * v.scale * 0.48, tree.z),
      sx: crownR * 1.15, sy: 0.18, sz: crownR * 1.15,
      color: '#ffffff',
    });
    if (inPark) stats.parkTreeDecor++;
  }
  yield;
  ctx.addInstanced(g, gableRoofGeo(),
    ctx.sharedMat('#ffffff', { side: THREE.DoubleSide, roughness: 0.66 }),
    snowRoofs, { castShadow: false });
  ctx.addInstanced(g, unitBoxGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.66 }), snowBoxes,
    { castShadow: false });
  ctx.addInstanced(g, unitBoxGeo(), seasonalSnowMat(), frontSnow,
    { castShadow: false });
  ctx.addInstanced(g, seasonalWreathGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.85 }), wreaths,
    { castShadow: false });
  ctx.addInstanced(g, unitBoxGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.65 }), bows,
    { castShadow: false });
  ctx.addInstanced(g, seasonalSphereGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.62 }), snowmanBodies,
    { castShadow: false });
  ctx.addInstanced(g, seasonalSphereGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.62 }), snowmanHeads,
    { castShadow: false });
  ctx.addInstanced(g, ctx.sharedGeo('seasonal-carrot', () =>
    new THREE.ConeGeometry(0.055, 0.34, 10)),
  ctx.sharedMat('#ffffff', { roughness: 0.55 }), carrots,
  { castShadow: false });
  ctx.addInstanced(g, unitBoxGeo(),
    ctx.sharedMat('#ffffff', { roughness: 0.8 }), scarves,
    { castShadow: false });
  addSeasonalOrnaments(g, ornaments);
  addSeasonalBulbs(g, bulbs);
  if (stats && !stats.builtCells.includes(cell.key)) {
    stats.builtCells.push(cell.key);
  }
  return true;
}
function queueChristmasCellDecor(cell, distance) {
  // 撮影ステージでは季節飾りの区画詳細を読み込まない。
  if (ctx.photoStage) return;
  if (ctx.stageId !== 'christmas' || cell.seasonalBuilt ||
      cell.seasonalQueued) return;
  cell.seasonalQueued = true;
  if (stats && !stats.queuedCells.includes(cell.key)) {
    stats.queuedCells.push(cell.key);
  }
  ctx.queueAsset({
    id: 'town:seasonal:' + cell.key, manifestId: 'seasonal:christmas',
    distance, loadRadius: ctx.QUALITY.detailRadius + 4, position: cell.center,
    label: cell.streetName + 'のクリスマス飾り', cache: false,
    meta: { kind: 'seasonal', cellKey: cell.key },
    onCancel: () => { cell.seasonalQueued = false; },
    load: function* () {
      try {
        yield* buildChristmasCellDecor(cell);
        cell.seasonalBuilt = true;
        return true;
      } finally {
        cell.seasonalQueued = false;
      }
    },
  });
}
export function createStage(appCtx) {
  ctx = appCtx;
  stats = null;
  stageGroup = null;
  return {
    id: STAGE_ID,
    buildBase(parent) { return buildChristmasBase(parent); },
    queueCellDecor(cell, distance) { queueChristmasCellDecor(cell, distance); },
    getStats() {
      return stats ? {
        ...stats,
        builtCells: [...stats.builtCells],
        queuedCells: [...stats.queuedCells],
      } : null;
    },
    getGroup() { return stageGroup; },
    dispose() { stats = null; stageGroup = null; },
  };
}
