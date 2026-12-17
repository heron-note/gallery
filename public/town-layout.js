// 街レイアウト定義 (データ駆動)。
// 地区 (district) > 通り (street) > 区画 (lot) の順に定義し、建物は
// 区画から生成する。新しい地区・通り・区画を足しても、既存区画の
// 住所・座標・部屋対応は変わらない (区画ごとに住所と座標が固定される)。
// 建物ID (buildingId) と部屋番号 (roomId) は分離してある。区画に
// roomId を明示すれば 75 棟を超える建物・部屋も追加できる。
// このモジュールはブラウザ (app.js) とテストの両方から読む純粋データ。

const NORTH_XS = [-31.5, -22.5, -13.5, -4.5, 4.5, 13.5, 22.5, 31.5];
const SOUTH_XS = [-27, -18, -9, 0, 9, 18, 27];

// 通り定義: z は地区原点からの相対座標。roomStart から区画順に部屋を
// 割り当てる (order: 'plaza-first' は広場に近い区画から)。
// 区画を個別に指定したい通りは lots: [{side, x, addressNum, roomId,
// buildingId}] を書く。その場合 roomStart は使わない。
export const TOWN_DISTRICTS = [
  {
    id: 'central',
    name: '中央地区',
    origin: { x: 0, z: 0 },
    plaza: { x: 0, z: 0 },
    streets: [
      { id: 'chuo', name: '中央通り', z: 0, roomStart: 1, rowOffset: 10, order: 'plaza-first' },
      { id: 'sakura', name: 'さくら通り', z: -26, roomStart: 16, rowOffset: 8 },
      { id: 'momiji', name: 'もみじ通り', z: 26, roomStart: 31, rowOffset: 8 },
      { id: 'aozora', name: 'あおぞら通り', z: -50, roomStart: 46, rowOffset: 8 },
      { id: 'hoshizora', name: 'ほしぞら通り', z: 50, roomStart: 61, rowOffset: 8 },
    ],
  },
];

// 拡張予定地: 将来地区を足す方向を示す空き地。建物は建てず、
// 看板と区画線だけを表示する。地区を追加するときはここを置き換える。
export const TOWN_EXPANSION_AREAS = [
  { id: 'north', name: '北地区（拡張予定）', x: 0, z: -66, w: 84, d: 7 },
  { id: 'south', name: '南地区（拡張予定）', x: 0, z: 66, w: 84, d: 7 },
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
    }));
  }
  const northXs = street.northXs || NORTH_XS;
  const southXs = street.southXs || SOUTH_XS;
  const lots = [];
  northXs.forEach((x, i) => lots.push({ side: 'north', x, addressNum: i * 2 + 1 }));
  southXs.forEach((x, i) => lots.push({ side: 'south', x, addressNum: i * 2 + 2 }));
  if (street.order === 'plaza-first') {
    // 中央通りは広場に近い区画から部屋番号を割り当てる。
    // 部屋01「へろんの部屋」が広場に面した一等地 (中央通り9番地)。
    lots.sort((a, b) =>
      (Math.abs(a.x) + (a.side === 'south' ? 2 : 0)) -
      (Math.abs(b.x) + (b.side === 'south' ? 2 : 0)));
  }
  return lots;
}

// 地区定義から建物区画 (plot) の一覧を生成する。
// plot: { buildingId, roomId, num, id(=roomId 互換), districtId,
//         districtName, streetId, street, streetZ, side, x, z, rotY,
//         front, addressNum, address, fullAddress }
export function buildTownPlots(districts) {
  const plots = [];
  for (const district of districts || TOWN_DISTRICTS) {
    const ox = (district.origin && district.origin.x) || 0;
    const oz = (district.origin && district.origin.z) || 0;
    for (const street of district.streets || []) {
      const streetZ = oz + street.z;
      streetLots(street).forEach((lot, i) => {
        const roomNum = lot.roomId ? Math.trunc(Number(lot.roomId))
          : (street.roomStart || 1) + i;
        const roomId = lot.roomId || padRoomId(roomNum);
        const north = lot.side !== 'south';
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
          z: streetZ + (north ? -street.rowOffset : street.rowOffset),
          rotY: north ? Math.PI : 0,
          front: { x: 0, z: north ? 1 : -1 },
          addressNum: lot.addressNum,
          address: street.name + lot.addressNum + '番地',
          fullAddress: district.name + ' ' + street.name + lot.addressNum + '番地',
        });
      });
    }
  }
  return plots.sort((a, b) => a.num - b.num);
}

// 街全体の範囲 (ミニマップ・移動制限・地面サイズの基準)。
// 地区や拡張予定地を足すと自動で広がる。
export function townBounds(districts, expansionAreas) {
  const plots = buildTownPlots(districts);
  let minX = -42, maxX = 42, minZ = -64, maxZ = 64;
  for (const p of plots) {
    minX = Math.min(minX, p.x - 6); maxX = Math.max(maxX, p.x + 6);
    minZ = Math.min(minZ, p.z - 7); maxZ = Math.max(maxZ, p.z + 7);
  }
  for (const a of expansionAreas || TOWN_EXPANSION_AREAS) {
    minX = Math.min(minX, a.x - a.w / 2); maxX = Math.max(maxX, a.x + a.w / 2);
    minZ = Math.min(minZ, a.z - a.d / 2); maxZ = Math.max(maxZ, a.z + a.d / 2);
  }
  return { minX, maxX, minZ, maxZ };
}
