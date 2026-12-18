// 街の配置ルール・家具配置・ドア開閉の純粋ロジック。
// ブラウザ (app.js) とテストの両方から読む。描画や保存には依存しない。

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/* ---- 街灯・木・ベンチ等の配置 ----
   候補位置を細かく刻み、門 (家の正面中心)・屋台・広場・既に置いた
   ものとの間隔を満たす位置だけを選ぶ。地区や敷地が変わっても、
   間隔ルールが守られればめり込みは再発しない。 */
export const PLACEMENT_CLEARANCE = {
  lampTree: 2.45,    // 街灯と木 (樹冠の張り出し約1.6m + 街灯の笠)
  lampGate: 2.4,    // 街灯と家の門・玄関動線
  lampLamp: 15,     // 街灯どうし
  lampBench: 2.6,
  lampStall: 3.2,
  treeGate: 2.8,    // 木と門・玄関動線
  treeTree: 9,
  treeBench: 2.8,
  treeStall: 3.4,
  benchGate: 2.6,
  benchBench: 4.6,
};

// streets: [{id,z,roadWidth,sidewalkWidth}], plots: buildTownPlots の結果,
// stalls: [{x,z}], plaza: 広場中央を開ける範囲
export function planStreetFurniture(streets, plots, stalls, plaza) {
  const plazaRect = plaza && typeof plaza === 'object' ? plaza : null;
  const plazaRadius = plazaRect ? 0 : (plaza || 13);
  const inPlaza = (pt) => plazaRect
    ? Math.abs(pt.x) < plazaRect.halfX + 1.2 &&
      Math.abs(pt.z) < plazaRect.halfZ + 1.2
    : Math.hypot(pt.x, pt.z) < plazaRadius;
  const trees = [], lamps = [], benches = [];
  const gates = (plots || []).map((p) => ({
    x: p.x, z: p.z + p.front.z * (p.lotFront + 0.7),
    streetZ: p.streetZ, side: p.side,
  }));
  const stallPts = (stalls || []).map((s) => ({ x: s.x, z: s.z }));
  const clearOf = (pt, list, min) => list.every((o) => dist2(pt, o) >= min);
  const gateClear = (pt, street, side, min) => gates
    .filter((g) => g.streetZ === street.z && g.side === side)
    .every((g) => Math.abs(pt.x - g.x) >= min);

  for (const street of streets || []) {
    const walkCenter = (street.roadWidth || 6.4) / 2 +
      (street.sidewalkWidth || 1.4) / 2;
    for (const sideSign of [-1, 1]) {
      const side = sideSign < 0 ? 'north' : 'south';
      const z = street.z + sideSign * walkCenter;
      // 木: 区画境界寄りを優先しつつ、門から離れた候補だけを間隔を空けて選ぶ
      for (let x = -45.9; x <= 46; x += 2.55) {
        const pt = { x: Math.round(x * 100) / 100, z };
        if (street.z === 0 && inPlaza(pt)) continue;
        if (!gateClear(pt, street, side, PLACEMENT_CLEARANCE.treeGate)) continue;
        // 木どうしの間隔は同じ通り・同じ側だけ (向かい側とは道を挟む)
        if (!clearOf(pt, trees.filter((t) => t.streetId === street.id && t.side === side),
          PLACEMENT_CLEARANCE.treeTree)) continue;
        if (!clearOf(pt, stallPts, PLACEMENT_CLEARANCE.treeStall)) continue;
        trees.push({ ...pt, streetId: street.id, side });
      }
      // 街灯: 木と門の両方から離れた候補だけを選ぶ (木と同座標にしない)
      for (let x = -45.05; x <= 45; x += 0.85) {
        const pt = { x: Math.round(x * 100) / 100, z };
        if (street.z === 0 && inPlaza(pt)) continue;
        if (!gateClear(pt, street, side, PLACEMENT_CLEARANCE.lampGate)) continue;
        if (!clearOf(pt, trees, PLACEMENT_CLEARANCE.lampTree)) continue;
        if (!clearOf(pt, lamps.filter((l) => l.streetId === street.id && l.side === side),
          PLACEMENT_CLEARANCE.lampLamp)) continue;
        if (!clearOf(pt, stallPts, PLACEMENT_CLEARANCE.lampStall)) continue;
        lamps.push({ ...pt, streetId: street.id, side });
      }
    }
  }
  if (plazaRect && plazaRect.halfX >= 24) {
    const parkTrees = [
      [-19, -13], [-10, -8], [-17, -5], [-8, -14],
      [19, -13], [10, -8], [17, -5], [8, -14],
      [-19, 13], [-10, 8], [-17, 5], [-8, 14],
      [19, 13], [10, 8], [17, 5], [8, 14],
    ];
    for (const [x, z] of parkTrees) {
      trees.push({ x, z, streetId: 'chuo', side: z < 0 ? 'north' : 'south' });
    }
    const parkLamps = [
      [-20, -10], [-12, -15], [12, -15], [20, -10],
      [-20, 10], [-12, 15], [12, 15], [20, 10],
      [-20, 0], [20, 0],
    ];
    for (const [x, z] of parkLamps) {
      lamps.push({ x, z, streetId: 'chuo', side: z < 0 ? 'north' : 'south' });
    }
  }
  // ベンチ: 広場の周りに斜め配置し、噴水・花壇・門・街灯・木を避ける
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const benchRadius = plazaRect ? (plazaRect.benchRadius || 9.3) : 6.6;
    const pt = { x: Math.sin(a) * benchRadius, z: Math.cos(a) * benchRadius, ry: a + Math.PI };
    if (!clearOf(pt, lamps, PLACEMENT_CLEARANCE.lampBench)) continue;
    if (!clearOf(pt, trees, PLACEMENT_CLEARANCE.treeBench)) continue;
    if (!clearOf(pt, benches, PLACEMENT_CLEARANCE.benchBench)) continue;
    benches.push(pt);
  }
  return { trees, lamps, benches };
}

/* ---- 樹種 ----
   通りごとに樹種を変え、同じ通りでも個体差 (高さ・樹冠・色) を付ける。
   季節はアプリ内日付から決める (1時間=1日なので季節もゆっくり巡る)。 */
export const TREE_SPECIES = {
  sakura: { label: '桜', trunk: '#6e5240', leaf: ['#f2c4d4', '#eeb0c4', '#f6d3de', '#e8a4bc'],
    crown: [1.9, 1.35, 1.9], trunkH: 2.1, spread: 1.25 },
  maple: { label: '紅葉', trunk: '#5e4632', leaf: ['#c96a3a', '#d98a4a', '#b85a34', '#e0a458'],
    crown: [1.55, 1.5, 1.55], trunkH: 2.3, spread: 1.0 },
  camphor: { label: 'クスノキ', trunk: '#54402e', leaf: ['#4a7a4e', '#5a8a58', '#3e6e46', '#6a9a62'],
    crown: [1.8, 1.7, 1.8], trunkH: 2.6, spread: 1.15 },
  ginkgo: { label: 'イチョウ', trunk: '#6a563e', leaf: ['#8ab85e', '#a8c86e', '#7aa854', '#c9c25e'],
    crown: [1.25, 2.0, 1.25], trunkH: 2.8, spread: 0.8 },
  pine: { label: '松', trunk: '#5a4430', leaf: ['#3e6e52', '#4a7e5e', '#35624a', '#578a68'],
    crown: [1.6, 1.1, 1.6], trunkH: 2.4, spread: 1.3 },
};
export const STREET_TREE_SPECIES = {
  chuo: 'camphor', sakura: 'sakura', momiji: 'maple',
  aozora: 'ginkgo', hoshizora: 'pine',
};
function hash01(n) {
  let x = (Math.trunc(n) * 1103515245 + 12345) >>> 0;
  x ^= x >> 13; x = Math.imul(x, 1274126177) >>> 0; x ^= x >> 16;
  return (x % 10000) / 10000;
}
// 木1本分の個体パラメータ (位置から決定的に決まる)
export function treeVariant(x, z, streetId) {
  const speciesId = STREET_TREE_SPECIES[streetId] || 'camphor';
  const sp = TREE_SPECIES[speciesId];
  const h1 = hash01(x * 10 + z * 3 + 7);
  const h2 = hash01(x * 7 - z * 11 + 31);
  const h3 = hash01(x * 13 + z * 5 + 57);
  return {
    speciesId, species: sp,
    scale: 0.88 + h1 * 0.34,
    lean: (h2 - 0.5) * 0.09,
    rotY: h3 * Math.PI * 2,
    leafColor: sp.leaf[Math.floor(h2 * sp.leaf.length) % sp.leaf.length],
    seed: Math.floor(h1 * 1e6) + Math.floor(h3 * 1e3),
  };
}

// 季節で葉色を変える (月 1-12)。桜は春に桃色、夏は緑、紅葉は秋に赤、
// イチョウは秋に黄。常緑のクスノキ・松は濃淡だけ変わる。
export function seasonalLeafColor(speciesId, baseColor, month) {
  const m = ((Math.trunc(month) - 1) % 12 + 12) % 12 + 1;
  if (speciesId === 'sakura') {
    if (m >= 3 && m <= 4) return baseColor;
    if (m >= 5 && m <= 9) return '#6a9a62';
    if (m >= 10 && m <= 11) return '#c98a5a';
    return '#8a7a68';
  }
  if (speciesId === 'maple') {
    if (m >= 10 && m <= 11) return baseColor;
    if (m >= 5 && m <= 9) return '#5a8a58';
    if (m === 12 || m <= 2) return '#7a6a58';
    return '#8ab85e';
  }
  if (speciesId === 'ginkgo') {
    if (m >= 10 && m <= 11) return '#e3c84e';
    if (m === 12 || m <= 2) return '#9a8a6a';
    return baseColor;
  }
  return baseColor;
}

/* ---- 家具配置 ----
   旧形式 {id, slot} は決め位置へ移行し、新形式は
   {uid, id, x, z, ry} で複数配置・移動・回転できる。 */
export const FURNITURE_SIZES = {
  rug: [3.1, 3.1], table: [1.55, 1.0], chair: [0.55, 0.55],
  sofa: [2.1, 0.95], plant: [0.6, 0.6], lamp: [0.45, 0.45],
  bookshelf: [1.7, 0.5], bed: [1.35, 2.3],
};
export const FURNITURE_MAX = 24;
export function furnitureFootprint(item) {
  const [w, d] = FURNITURE_SIZES[item.id] || [0.6, 0.6];
  const c = Math.abs(Math.cos(item.ry || 0)), s = Math.abs(Math.sin(item.ry || 0));
  return { x: item.x, z: item.z, w: w * c + d * s, d: w * s + d * c };
}
const overlaps = (a, b, pad) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 + (pad || 0) &&
  Math.abs(a.z - b.z) < (a.d + b.d) / 2 + (pad || 0);

// 配置可否: 壁の内側、入口動線、階段、展示壁際、他の家具との重なり。
// shape: {width, depth} (正面 z=-4 固定)。floor>1 は階段開口も避ける。
export function furniturePlacementOk(item, others, shape, floor) {
  if (!FURNITURE_SIZES[item.id]) return false;
  const fp = furnitureFootprint(item);
  const half = shape.width / 2, back = -4 + shape.depth;
  if (fp.x - fp.w / 2 < -half + 0.18 || fp.x + fp.w / 2 > half - 0.18) return false;
  if (fp.z - fp.d / 2 < -3.82 || fp.z + fp.d / 2 > back - 0.18) return false;
  if (item.id === 'rug') return true; // ラグは動線の下でもよい
  // 入口から奥への動線 (中央 2.1m 幅、正面寄り)
  if (overlaps(fp, { x: 0, z: -2.9, w: 2.1, d: 2.2 })) return false;
  // 階段 (右壁沿い) とその出入り
  const stair = { x: half - 0.58, z: (back - 0.4 + -1.2) / 2,
    w: 1.35, d: (back - 0.4) - (-1.2) + 0.8 };
  if (overlaps(fp, stair)) return false;
  // 展示枠のある壁際 (奥・左右・入口内側) には背の高い家具を置かない
  if (['bookshelf', 'bed', 'sofa'].includes(item.id)) {
    if (fp.z + fp.d / 2 > back - 0.55) return false;
    if (fp.x - fp.w / 2 < -half + 0.55 || fp.x + fp.w / 2 > half - 0.55) {
      // 壁沿い配置そのものは可。展示の中心付近だけ避ける
      const centerZ = -4 + shape.depth / 2;
      if (Math.abs(fp.z - (centerZ - 1.6)) < 1.0 ||
          Math.abs(fp.z - (centerZ + 1.6)) < 1.0) return false;
    }
  }
  for (const other of others || []) {
    if (other.uid === item.uid || other.id === 'rug') continue;
    if (overlaps(fp, furnitureFootprint(other), 0.04)) return false;
  }
  return true;
}

// 空き位置を探す (追加ボタン用)。決め位置の候補から順に試す。
export function findFurnitureSpot(id, others, shape, floor) {
  const half = shape.width / 2, back = -4 + shape.depth;
  const candidates = [];
  for (let z = -2.6; z <= back - 0.8; z += 0.55) {
    for (let x = -half + 0.9; x <= half - 0.9; x += 0.55) {
      candidates.push({ x: Math.round(x * 20) / 20, z: Math.round(z * 20) / 20 });
    }
  }
  candidates.sort((a, b) =>
    (Math.abs(a.x) + Math.abs(a.z - 0.4)) - (Math.abs(b.x) + Math.abs(b.z - 0.4)));
  for (const c of candidates) {
    for (const ry of [0, Math.PI / 2]) {
      const item = { uid: '__new__', id, x: c.x, z: c.z, ry };
      if (furniturePlacementOk(item, others, shape, floor)) return item;
    }
  }
  return null;
}

/* ---- ドア開閉 ----
   近づくと開き、離れると閉まる。距離で目標開度を決め、
   実際の開度はなめらかに追随させる (急に開閉しない)。 */
export const DOOR_OPEN_DIST = 2.7;
export const DOOR_CLOSE_DIST = 3.6;
export function doorTargetOpenness(distance) {
  if (distance <= DOOR_OPEN_DIST) return 1;
  if (distance >= DOOR_CLOSE_DIST) return 0;
  const t = (DOOR_CLOSE_DIST - distance) / (DOOR_CLOSE_DIST - DOOR_OPEN_DIST);
  return t * t * (3 - 2 * t); // smoothstep
}
export function doorStepOpenness(current, target, dt) {
  const rate = target > current ? 2.6 : 1.9; // 開く方が少し速い
  const next = current + (target - current) * Math.min(1, dt * rate);
  return clamp(next, 0, 1);
}
export const doorAngleOf = (openness) =>
  (openness * openness * (3 - 2 * openness)) * 1.85; // 最大約106度

/* ---- 街を歩くキャラクター (決定論的な巡回) ----
   サーバー時刻から位置が決まるので、全員の画面で同じ場所にいる。
   DBには書き込まない。経路は広場と歩道の上だけを通り、
   家・屋台・噴水・街灯・木にめり込まない。 */
export function buildTownStallSpots() {
  const spots = [];
  for (let i = 0; i < 9; i++) {
    spots.push({ x: 23.8, z: -12 + i * 3, rotY: -Math.PI / 2 });
  }
  for (let i = 0; i < 9; i++) {
    spots.push({ x: -23.8, z: -12 + i * 3, rotY: Math.PI / 2 });
  }
  for (let i = 0; i < 13; i++) {
    spots.push({ x: 43.5, z: -26 + i * 4.35, rotY: -Math.PI / 2 });
  }
  for (let i = 0; i < 13; i++) {
    spots.push({ x: -43.5, z: -26 + i * 4.35, rotY: Math.PI / 2 });
  }
  return spots;
}

export const WALKER_ROUTES = {
  // おもちさん: 中央公園をぐるっと回る (噴水と花壇の外側)
  omochi: {
    speed: 0.55, dwell: 2.5, phase: 0,
    points: [[0, 10.5], [7.4, 7.4], [10.5, 0], [7.4, -7.4], [0, -10.5], [-7.4, -7.4], [-10.5, 0], [-7.4, 7.4]],
  },
  // マシュマロ緑: 中央通り北側 (屋台レーンの内側) を行き来する
  marshGreen: {
    speed: 0.5, dwell: 3, phase: 40, pingpong: true,
    points: [[-34, 15.5], [34, 15.5]],
  },
  // マシュマロ赤: 中央通り南側 (屋台レーンの内側)
  marshRed: {
    speed: 0.48, dwell: 3, phase: 130, pingpong: true,
    points: [[34, -15.5], [-34, -15.5]],
  },
  // マシュマロ黄: もみじ通り北側の歩道
  marshYellow: {
    speed: 0.46, dwell: 4, phase: 220, pingpong: true,
    points: [[-30, 40.5], [30, 40.5]],
  },
};
// 時刻 tSec (サーバー時刻の秒) から位置と向きと歩行位相を決める。
// 同じ tSec なら誰の画面でも同じ結果になる。
export function walkerPositionAt(route, tSec) {
  // pingpong は往復、通常は周回
  const pts = route.pingpong && route.points.length > 1
    ? [...route.points, ...route.points.slice(1, -1).reverse()]
    : route.points;
  const segs = [];
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const walk = len / route.speed;
    segs.push({ a, b, len, walk, dwell: route.dwell });
    total += walk + route.dwell;
  }
  let t = ((tSec + (route.phase || 0)) % total + total) % total;
  for (const seg of segs) {
    if (t < seg.walk) {
      const k = seg.len ? (t * route.speed) / seg.len : 0;
      const x = seg.a[0] + (seg.b[0] - seg.a[0]) * k;
      const z = seg.a[1] + (seg.b[1] - seg.a[1]) * k;
      return {
        x, z, moving: true,
        yaw: Math.atan2(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]),
        phase: t * route.speed * 5.2,
      };
    }
    t -= seg.walk;
    if (t < seg.dwell) {
      return {
        x: seg.b[0], z: seg.b[1], moving: false,
        yaw: Math.atan2(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]),
        phase: 0,
      };
    }
    t -= seg.dwell;
  }
  const p = pts[0];
  return { x: p[0], z: p[1], moving: false, yaw: 0, phase: 0 };
}
