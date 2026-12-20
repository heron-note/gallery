// 街レイアウト定義 (データ駆動)。
// 地区 (district) > 通り (street) > 区画 (lot) の順に定義し、建物は
// 区画から生成する。新しい地区・通り・区画を足しても、既存区画の
// 住所・座標・部屋対応は変わらない (区画ごとに住所と座標が固定される)。
// 建物ID (buildingId) と部屋番号 (roomId) は分離してある。区画に
// roomId を明示すれば 75 棟を超える建物・部屋も追加できる。
// このモジュールはブラウザ (app.js) とテストの両方から読む純粋データ。
//
// 家は旧寸法 (7m × 8m) の縦横2倍、床面積で約4倍 (14m × 16m)。
// 区画間隔も20.4mへ広げ、家の正面 (z=-8) の前に前庭1.4mを取る
// (区画前面は家ローカル z=-9.4)。住所・家の並び・部屋対応は変えず、
// 通り・隣の通り・拡張予定地も外へずらして敷地を重ねない。
// 中央公園 (52m × 36.2m) 自体は据え置き、中央通りの家は公園の
// 南北へ離して配置する。

export const TOWN_LOT_WIDTH = 20.4; // 区画の間口 (隣家との間隔)
export const TOWN_LOT_FRONT = 9.4; // 家中心から区画前面まで (前庭込み)
export const TOWN_MARKET_LANE_X = 84.2; // 東西市場レーンの中心

const NORTH_XS = [-71.4, -51, -30.6, -10.2, 10.2, 30.6, 51, 71.4];
const SOUTH_XS = [-61.2, -40.8, -20.4, 0, 20.4, 40.8, 61.2];

// 通り定義: z は地区原点からの相対座標。roomStart から区画順に部屋を
// 割り当てる (order: 'plaza-first' は広場に近い区画から)。
// rowOffset は通り中心から家中心まで。roadWidth / sidewalkWidth と
// 合わせて、区画前面が歩道の外側に来るようにする。
// lotBackNorth / lotBackSouth は家中心から区画背面までの距離で、
// 背中合わせの隣区画と境界を分け合う (外側の通りは庭を広く取る)。
// 区画を個別に指定したい通りは lots: [{side, x, addressNum, roomId,
// buildingId}] を書く。その場合 roomStart は使わない。
export const TOWN_DISTRICTS = [
  {
    id: 'central',
    name: '中央地区',
    origin: { x: 0, z: 0 },
    plaza: { x: 0, z: 0, halfX: 26, halfZ: 18.1, fountainRadius: 3.45 },
    streets: [
      { id: 'chuo', name: '中央通り', z: 0, roomStart: 1, rowOffset: 27.5,
        order: 'plaza-first', roadWidth: 15.4, sidewalkWidth: 1.6,
        lotBackNorth: 8.9, lotBackSouth: 8.9 },
      { id: 'sakura', name: 'さくら通り', z: -59.3, roomStart: 16, rowOffset: 14,
        roadWidth: 6.4, sidewalkWidth: 1.4,
        lotBackNorth: 9.6, lotBackSouth: 8.9 },
      { id: 'momiji', name: 'もみじ通り', z: 59.3, roomStart: 31, rowOffset: 14,
        roadWidth: 6.4, sidewalkWidth: 1.4,
        lotBackNorth: 8.9, lotBackSouth: 9.6 },
      { id: 'aozora', name: 'あおぞら通り', z: -106.5, roomStart: 46, rowOffset: 14,
        roadWidth: 6.4, sidewalkWidth: 1.4,
        lotBackNorth: 10, lotBackSouth: 9.6 },
      { id: 'hoshizora', name: 'ほしぞら通り', z: 106.5, roomStart: 61, rowOffset: 14,
        roadWidth: 6.4, sidewalkWidth: 1.4,
        lotBackNorth: 9.6, lotBackSouth: 10 },
    ],
  },
];

// 拡張予定地: 将来地区を足す方向を示す空き地。建物は建てず、
// 看板と区画線だけを表示する。地区を追加するときはここを置き換える。
export const TOWN_EXPANSION_AREAS = [
  { id: 'north', name: '北地区（拡張予定）', x: 0, z: -137, w: 176, d: 10 },
  { id: 'south', name: '南地区（拡張予定）', x: 0, z: 137, w: 176, d: 10 },
];

const padRoomId = (n) => String(n).padStart(2, '0');

function streetLots(street) {
  if (Array.isArray(street.lots) && street.lots.length) {
    return street.lots.map((lot) => ({
      side: lot.side === 'south' ? 'south' : 'north',
      x: Number(lot.x) || 0,
      addressNum: Math.trunc(Number(lot.addressNum)) || 1,
      roomId: lot.roomId ? String(lot.roomId) : null,
      buildingId: lot.buildingId ? String(lot.buildingId) : null,
      lotWidth: Number(lot.lotWidth) || null,
      lotFront: Number(lot.lotFront) || null,
      lotBack: Number(lot.lotBack) || null,
    }));
  }
  const northXs = street.northXs || NORTH_XS;
  const southXs = street.southXs || SOUTH_XS;
  const lots = [];
  northXs.forEach((x, i) => lots.push({ side: 'north', x, addressNum: i * 2 + 1 }));
  southXs.forEach((x, i) => lots.push({ side: 'south', x, addressNum: i * 2 + 2 }));
  if (street.order === 'plaza-first') {
    // 中央通りは広場に近い区画から部屋番号を割り当てる。
    // 部屋01「へろんの家」が広場に面した一等地 (中央通り8番地)。
    lots.sort((a, b) =>
      (Math.abs(a.x) + (a.side === 'south' ? 2 : 0)) -
      (Math.abs(b.x) + (b.side === 'south' ? 2 : 0)));
  }
  return lots;
}

// 地区定義から建物区画 (plot) の一覧を生成する。
// plot: { buildingId, roomId, num, id(=roomId 互換), districtId,
//         districtName, streetId, street, streetZ, side, x, z, rotY,
//         front, addressNum, address, fullAddress,
//         lotWidth, lotFront, lotBack, lotDepth }
export function buildTownPlots(districts) {
  const plots = [];
  for (const district of districts || TOWN_DISTRICTS) {
    const ox = (district.origin && district.origin.x) || 0;
    const oz = (district.origin && district.origin.z) || 0;
    for (const street of district.streets || []) {
      const streetZ = oz + street.z;
      const rowOffset = Number(street.rowOffset) || 10;
      streetLots(street).forEach((lot, i) => {
        const roomNum = lot.roomId ? Math.trunc(Number(lot.roomId))
          : (street.roomStart || 1) + i;
        const roomId = lot.roomId || padRoomId(roomNum);
        const north = lot.side !== 'south';
        const lotWidth = lot.lotWidth || street.lotWidth || TOWN_LOT_WIDTH;
        const lotFront = lot.lotFront || street.lotFront || TOWN_LOT_FRONT;
        const lotBack = lot.lotBack ||
          (north ? street.lotBackNorth : street.lotBackSouth) || 9.6;
        plots.push({
          buildingId: lot.buildingId ||
            ('bld-' + district.id + '-' + street.id + '-' + lot.addressNum),
          roomId,
          num: roomNum,
          id: roomId,
          districtId: district.id,
          districtName: district.name,
          streetId: street.id,
          street: street.name,
          streetZ,
          side: lot.side,
          x: ox + lot.x,
          z: streetZ + (north ? -rowOffset : rowOffset),
          rotY: north ? Math.PI : 0,
          front: { x: 0, z: north ? 1 : -1 },
          addressNum: lot.addressNum,
          address: street.name + lot.addressNum + '番地',
          fullAddress: district.name + ' ' + street.name + lot.addressNum + '番地',
          lotWidth,
          lotFront,
          lotBack,
          lotDepth: lotFront + lotBack,
        });
      });
    }
  }
  return plots.sort((a, b) => a.num - b.num);
}

// 街全体の範囲 (ミニマップ・移動制限・地面サイズの基準)。
// 区画の敷地まで含め、地区や拡張予定地を足すと自動で広がる。
export function townBounds(districts, expansionAreas) {
  const plots = buildTownPlots(districts);
  let minX = -88, maxX = 88, minZ = -142, maxZ = 142;
  for (const p of plots) {
    minX = Math.min(minX, p.x - p.lotWidth / 2 - 4);
    maxX = Math.max(maxX, p.x + p.lotWidth / 2 + 4);
    // 前面は通りの向き、背面はその反対へ伸びる
    const frontZ = p.z + p.front.z * p.lotFront;
    const backZ = p.z - p.front.z * p.lotBack;
    minZ = Math.min(minZ, frontZ - 3, backZ - 3);
    maxZ = Math.max(maxZ, frontZ + 3, backZ + 3);
  }
  for (const a of expansionAreas || TOWN_EXPANSION_AREAS) {
    minX = Math.min(minX, a.x - a.w / 2); maxX = Math.max(maxX, a.x + a.w / 2);
    minZ = Math.min(minZ, a.z - a.d / 2); maxZ = Math.max(maxZ, a.z + a.d / 2);
  }
  return { minX, maxX, minZ, maxZ };
}
