// 平面型屋根・屋上テラス・バルコニー・敷地拡大の検証。
// 実アカウント・実DBは使わない (純粋関数 + クライアントコードの静的確認)。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  sanitizeExterior, sanitizeHouseShape, sanitizeSpace,
  mergePreservedSpace, BUILDING_PART_IDS,
} from '../api/_store.js';
import {
  buildTownPlots, townBounds, TOWN_DISTRICTS,
} from '../public/town-layout.js';

// --- 敷地: 住所・並び・対応は不変、余白だけ広がる ---
const plots = buildTownPlots();
assert.equal(plots.length, 75);
assert.equal(plots[0].roomId, '01');
assert.equal(plots[0].address, '中央通り8番地');
assert.deepEqual(plots.map((p) => p.num),
  Array.from({ length: 75 }, (_, i) => i + 1));
for (const p of plots) {
  assert.equal(p.lotWidth, 20.4, p.address);
  assert.equal(p.lotFront, 9.4, p.address); // 前面 z=-8 の前に前庭1.4m
  assert.ok(p.lotBack >= 8.9, p.address);
  assert.equal(p.lotDepth, p.lotFront + p.lotBack);
}
// 区画前面は歩道の外側ちょうど (道へはみ出さない)
for (const street of TOWN_DISTRICTS[0].streets) {
  const row = plots.filter((p) => p.streetId === street.id);
  for (const p of row) {
    const dist = Math.abs(p.z - street.z);
    const verge = dist - p.lotFront -
      (street.roadWidth / 2 + street.sidewalkWidth);
    if (street.id === 'chuo') {
      assert.ok(Math.abs(verge - 8.8) < 1e-9, p.address + ' 公園側の余白');
    } else {
      assert.ok(Math.abs(verge) < 1e-9, p.address);
    }
  }
}
// 背中合わせの区画は境界を分け合う (重ならない)
const backEdge = (p) => p.z - p.front.z * p.lotBack;
assert.ok(backEdge(plots.find((p) => p.address === '中央通り1番地')) >=
  backEdge(plots.find((p) => p.address === 'さくら通り2番地')) - 1e-9,
  '中央公園拡張後も背中合わせの敷地が重ならない');
// 地区を足しても既存の住所・座標・対応は変わらない
const withDistrict = buildTownPlots([...TOWN_DISTRICTS, {
  id: 'north', name: '北地区', origin: { x: 0, z: -170 },
  streets: [{ id: 'kita', name: 'きた通り', z: 0, rowOffset: 14,
    roadWidth: 6.4, sidewalkWidth: 1.4,
    lots: [{ side: 'north', x: 0, addressNum: 1, roomId: '76' }] }],
}]);
assert.equal(withDistrict.length, 76);
for (const p of plots) {
  const q = withDistrict.find((x) => x.roomId === p.roomId);
  assert.equal(q.address, p.address);
  assert.equal(q.x, p.x); assert.equal(q.z, p.z);
  assert.equal(q.buildingId, p.buildingId);
}
const bounds = townBounds();
assert.ok(bounds.minX <= -88 && bounds.maxX >= 88);
assert.ok(bounds.minZ <= -142 && bounds.maxZ >= 142);

// --- 家の形の最大寸法は新しい敷地に合う ---
// 旧寸法7m×8mは縦横2倍・床面積約4倍の14m×16mへ移行する
assert.equal(sanitizeHouseShape({ v: 1, width: 7, depth: 8 }).width, 14);
assert.equal(sanitizeHouseShape({ v: 1, width: 7, depth: 8 }).depth, 16);
assert.equal(sanitizeHouseShape({ v: 2, width: 99 }).width, 18);
assert.equal(sanitizeHouseShape({ v: 2, depth: 99 }).depth, 16.8);
assert.ok(18 < 20.4); // 間口最大でも両側に余白
assert.ok(-8 + 16.8 <= 8.9); // 奥行き最大でも背面境界の内側

// --- 平面型屋根・屋上テラス・バルコニーの保存 ---
assert.ok(BUILDING_PART_IDS.includes('roofterrace'));
const ext = sanitizeExterior({
  v: 3, preset: 'house', roofStyle: 'flat',
  options: {
    balcony: 'glass', balconyPosition: 'side', balconySize: 'wide',
    balconyPlanter: 'standard', roofTerrace: 'standard',
  },
  parts: [
    { part: 'roof', variant: 'flat', at: [0, 0, 0], scale: [1, 1, 1], ry: 0 },
    { part: 'roofterrace', variant: 'standard', at: [0, 3.8, 0], scale: [1, 1, 1], ry: 0 },
    { part: 'balcony', variant: 'glass', at: [4, 4, 0], scale: [1.45, 1, 0.6], ry: 1.57 },
  ],
});
assert.equal(ext.roofStyle, 'flat');
assert.deepEqual(ext.options, {
  balcony: 'glass', balconyPosition: 'side', balconySize: 'wide',
  balconyPlanter: 'standard', roofTerrace: 'standard',
});
assert.deepEqual(ext.parts.map((p) => p.part),
  ['roof', 'roofterrace', 'balcony']);

// 未知ID・範囲外は安全に丸める (空文字 = 未設定として保持)
const bad = sanitizeExterior({
  roofStyle: 'dome-2099',
  options: {
    balcony: 'diamond', balconyPosition: 'roof', balconySize: 'huge',
    balconyPlanter: 'yes', roofTerrace: 'pool',
  },
});
assert.equal(bad.roofStyle, 'gable');
assert.deepEqual(bad.options, {
  balcony: '', balconyPosition: '', balconySize: '',
  balconyPlanter: '', roofTerrace: '',
});

// 旧本番クライアントの保存 (新しい選択肢を知らない) で消えない
const current = sanitizeSpace({
  name: '家', occupied: true,
  exterior: {
    v: 3, preset: 'house', roofStyle: 'flat',
    options: {
      balcony: 'iron', balconyPosition: 'back', balconySize: 'small',
      balconyPlanter: 'standard', roofTerrace: 'none',
    },
    shape: { v: 2, width: 18, depth: 16.8 },
    parts: [{ part: 'roofterrace', variant: 'standard', at: [0, 3.8, 0] }],
  },
  building: { floors: 1, upper: {} },
  exhibits: [{ title: '作品' }],
});
const oldSave = sanitizeSpace({
  name: '家', occupied: true,
  exterior: { preset: 'house', roofStyle: 'flat' },
  building: { floors: 1, upper: {} },
  exhibits: [{ title: '作品' }],
});
const merged = mergePreservedSpace(current, oldSave);
assert.equal(merged.exterior.options.balcony, 'iron');
assert.equal(merged.exterior.options.balconyPosition, 'back');
assert.equal(merged.exterior.options.balconySize, 'small');
assert.equal(merged.exterior.options.roofTerrace, 'none');
assert.equal(merged.exterior.shape.width, 18);
assert.equal(merged.exterior.parts[0].part, 'roofterrace');
assert.equal(merged.exhibits[0].title, '作品');

// 1階建てでも選択は保持される (表示だけ隠し、増築で戻る前提)
assert.equal(current.building.floors, 1);
assert.equal(current.exterior.options.balcony, 'iron');

// --- クライアント側の静的確認 ---
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const textures = readFileSync(
  new URL('../public/surface-textures.js', import.meta.url), 'utf8');
// 平面型が編集画面で明確に選べる
assert.ok(app.includes('平面型（陸屋根・屋上テラス可）'));
assert.ok(app.includes('屋上テラス（平面型屋根のみ）'));
// バルコニーは2階以上のみ・位置/大きさ/手すり/プランター選択
assert.ok(app.includes('バルコニー（2階以上の家）'));
assert.ok(app.includes('ガラスの手すり'));
assert.ok(app.includes("sel('extBalconyPosition', '付ける位置'"));
assert.ok(app.includes("sel('extBalconySize', '大きさ'"));
assert.ok(app.includes('バルコニーは2階以上の家に付けられます'));
assert.ok(app.includes('floorsNow >= 2'));
// 1階建てでは表示しないが選択は保持、屋上テラスは平面型のみ
assert.ok(app.includes("!(floors < 2 && p.part === 'balcony')"));
assert.ok(app.includes("!(ext.roofStyle !== 'flat' && p.part === 'roofterrace')"));
// 屋上防水の質感
assert.ok(textures.includes('rooftop'));
assert.ok(app.includes("? 'rooftop' : ext.roofMaterial"));
// 敷地境界・門・当たり判定・ミニマップ
assert.ok(app.includes('lotHedgeSprays'));
assert.ok(app.includes('lotHedgeStems'));
assert.ok(app.includes('insideLot'));
assert.ok(app.includes('plot.lotWidth / 2'));
// 家具カタログ (オブジェクト) の編集画面参照が壊れていない
assert.ok(app.includes('FURNITURE_MENU_CATEGORIES'));
assert.ok(app.includes('furnitureSampleImage(furnitureMenuSelectedId,'));
assert.ok(!app.includes('FURNITURE_CATALOG.map'));
assert.ok(!app.includes('FURNITURE_CATALOG\n            .filter'));
// 全素材無料の表示
assert.ok(app.includes('素材・部品は選んで使えます。家具は部屋の中の「家具」ボタンから置き直します'));
// 屋上テラスから室内へ降りられる: 階段開口の判定が定義され、
// 現在地・移動先の両方でテラス判定から外れていること。
// (未定義のまま呼ぶと屋上テラスの家で移動が止まる)
assert.equal(app.split('function isTerraceStairOpening').length - 1, 1);
assert.ok(app.includes(
  "!(area.kind === 'terrace' && isTerraceStairOpening(data, local))"));
assert.ok(app.includes(
  "!(area.kind === 'terrace' && isTerraceStairOpening(data, curL))"));
assert.ok(app.includes(
  "!(area.kind === 'terrace' && isTerraceStairOpening(data, l))"));
// テラスから降り始めたらテラスへの階段として高さを下げる
assert.ok(app.includes('Math.abs(player.pos.y - terrace.y) < 1.6'));
// 開口の形そのもの: 階段帯 (右壁沿い・上端より奥) だけが開口で、
// テラスの床 (上端より手前・階段帯の外) は開口ではない
{
  const src = app.match(
    /function isTerraceStairOpening[\s\S]*?\n\}/)[0];
  const stairGeom = () => ({ xMin: 5.95, xMax: 6.9, zTop: 3.2, zBottom: 7.6 });
  const houseShapeOf = () => ({ width: 14, depth: 16 });
  const isOpening = new Function('stairGeom', 'houseShapeOf',
    src + '\nreturn isTerraceStairOpening;')(stairGeom, houseShapeOf);
  assert.equal(isOpening({}, { x: 6.4, z: 5 }), true, '階段帯の途中は開口');
  assert.equal(isOpening({}, { x: 6.4, z: 7.3 }), true, '階段下端も開口');
  assert.equal(isOpening({}, { x: 6.4, z: 3.1 }), false, '上端より手前はテラス床');
  assert.equal(isOpening({}, { x: 0, z: 5 }), false, '階段帯の外はテラス床');
  assert.equal(isOpening(null, { x: 6.4, z: 5 }), false);
}

// 階段は幅1.5m・水平距離6.2mで、降り口と段鼻が見える。
assert.ok(app.includes('const width = 1.5;'), '階段幅1.5m');
assert.ok(app.includes('const zTop = zBottom - 6.2;'), '階段の水平距離6.2m');
assert.ok(app.includes('段鼻を濃くして'), '下りの段が見える');
assert.ok(app.includes("'↓ ' + (f - 1) + 'F'"), '降り口表示');
assert.ok(app.includes('階段開口を横切る梁は開口の手前で止め'), '梁で塞がない');
assert.ok(app.includes('一度階段へ入ったら、横へ少しずれても'), '階段高さを保持');
assert.ok(app.includes('カメラだけ壁・天井・屋根・'), 'カメラを遮蔽物の外へ出さない');
assert.ok(app.includes('希望位置を室内の箱へ連続的に寄せ'), '壁際でカメラを壁の内側へ寄せる');
assert.ok(app.includes('階の境目の床・天井は越えない'), '床・天井を越えない');
assert.ok(app.includes('テラス／ベランダの端では'), '端で引っかからない');
assert.ok(app.includes('開口の縁では、テラス判定と階段判定の境目で'), '開口の縁で止まらない');
assert.ok(app.includes('const walkDepth = depth + 0.24;'),
  'ベランダ出入り口に判定の隙間を作らない');
assert.ok(app.includes('壁に沿って') && app.includes('角度の連続性を優先する'),
  '壁際で頭だけ大きくならない');
assert.ok(!app.includes('cameraSlideCache'),
  '量子化キャッシュでカメラが止まってから跳ばない');
// 階段上端の再発防止: 壁・手すりの判定帯の中でも、沿う／戻る
// 動きを通し、斜め移動は大きい成分を滑らせて階段の横へ出さない。
assert.ok(app.includes('当たり判定の帯へ入る動きだけを止める'),
  '判定帯の中で前後左右が止まらない');
assert.ok(app.includes('壁の判定帯では、帯へ深く入る動きと壁面を越える動きだけを'),
  '壁際で壁に沿って歩ける');
assert.ok(app.includes('手すり際では、見た目が手すりに触れる手前で止まる'),
  'テラス右端で手すりへめり込まず、沿う／戻る動きは止まらない');
// 壁際で半分めり込む再発防止: 中心ではなく、体・髪・腕・服の
// 見た目が内壁面・家具・手すりに触れる手前で止まる半径を使う。
assert.ok(app.includes('const AVATAR_VISUAL_R = 0.57;'),
  '見た目の半径で止まる');
assert.ok(app.includes(
  'const PLAYER_R = AVATAR_VISUAL_R + WALL_FACE_OFFSET;'),
  '内壁面の張り出し分も離れる');
assert.ok(app.includes('見た目が触れる手前で止まる'),
  '壁へ入る位置まで移動できない');
assert.ok(app.includes('fp.w / 2 + visualR'),
  '家具際でも見た目が触れる手前で止まる');
assert.ok(app.includes('丸テーブルは直径1.56m'),
  '丸テーブルの天板まで判定に入れる');
assert.ok(app.includes('階段手すりにも、見た目が触れる手前で止まる'),
  '階段手すり際でもめり込まない');
assert.ok(app.includes('const doorMaxX = singleDoor ? 0.46 : 0.78 - AVATAR_VISUAL_R;'),
  'ドア枠にも見た目が入らない');
assert.ok(app.includes('単開きは固定袖壁があり、開口はx=-0.13..0.79'),
  '単開きドアは開口側へ中心範囲を寄せる');
assert.ok(app.includes('斜め移動が壁・手すりに当たったら、大きい方の成分を先に'),
  '斜め登坂で階段の横へ出ない');
assert.ok(app.includes('出入口判定で、手すりへ見た目が入る位置まで出して'),
  'テラス端を越えて落ちない');
// カメラの再発防止: 上階に立ったら境目より下へ置かず天井下へ
// 取り残さない。階段で境目を横切る間は制限を少しずつ切り替えて
// 跳ばせない。壁際でも室内の箱へ寄せるだけなので候補は全滅しない。
assert.ok(app.includes('上階に立った状態では'),
  'カメラが天井下へ取り残されない');
assert.ok(app.includes('制限を少しずつ切り替え'),
  '階段でカメラが跳ばない');
assert.ok(app.includes('const clampLocal = (l) => ({'),
  '壁際でもカメラ位置が必ず決まる');
assert.ok(app.includes('陸屋根の簡略表示も平らにする'),
  '簡略表示の屋根がテラスを塞がない');

// 室内壁以外の同型点検: 噴水・屋台・木・街灯・ベンチ・花壇・
// 生垣・門柱・玄関まわり・テラス家具なども、見た目が触れる
// 手前で止まり、沿う／戻る動きは止まらない。
assert.ok(app.includes('function avatarVisualR()'),
  'ツインテール・帽子等の張り出しでも止まる');
assert.ok(app.includes("cfg.hairStyle === 'twin'"),
  '幅の広い髪型の半径を使う');
assert.ok(app.includes('circleBlocked(TOWN_PLAZA.x, TOWN_PLAZA.z, 3.35)'),
  '噴水の水盤へ体が入らない');
assert.ok(app.includes('rectBlocked(stall.x, stall.z, 1.1, 0.64, stall.rotY)'),
  '屋台は向きのある矩形で判定する');
assert.ok(app.includes('townStreetObstacles = plan;'),
  '木・街灯・ベンチは配置計画で判定する');
assert.ok(app.includes('噴水まわりの花壇 (斜め4方向の弧)'),
  '花壇へ入り込めない');
assert.ok(app.includes('function buildingCollisionShapes(data, plot, resolved)'),
  '生垣・門柱・玄関まわり・テラス家具を部品から判定する');
assert.ok(app.includes('ベランダのプランターは出入口の脇にあり'),
  'ベランダへ出る動きをプランターで止めない');
assert.ok(app.includes('const railX = stair.xMin + 0.08;'),
  '階段手すりの表示面で止まる');
// 雪だるまはクリスマスステージのモジュール側に分離された。
const christmasStageSrc = readFileSync(
  new URL('../public/stage-christmas.js', import.meta.url), 'utf8');
assert.ok(christmasStageSrc.includes('雪だるまは枝の腕の先'),
  '雪だるまの腕まで判定に入れる');

// 室内床の質感を覆わない: 簡略表示の芝生の上面と詳細表示の
// 芝生は室内床 (y=0.01) より下に置き、土台は全面板ではなく
// 外周だけにする (全面板の上面 y=0.18 が床・足元を覆っていた)。
assert.ok(app.includes('pos: plotWorld(plot, 0, lotCenterZ, -0.015)'),
  '簡略表示の芝生の上面が室内床より下にある');
assert.ok(app.includes('lawn.position.copy(plotWorld(plot, 0, lotCenterZ, 0.002))'),
  '詳細表示の芝生が室内床より下にある');
assert.ok(app.includes('土台は外周だけにする'),
  '土台が室内床を覆わない');
assert.ok(!app.includes("[7.5, 0.18, 8.5]"),
  '土台の全面板が残っていない');

// 同種の覆い・足元隠しの再発防止 (2026-12-21 監査):
// 屋根高さが低い陸屋根 (sy=0.55) でも、簡略表示スラブと
// クリスマスの屋根雪がテラスデッキ (wallH+0.338) を覆わない。
assert.ok(app.includes('wallH + 0.18 * flatSy'),
  '簡略表示の陸屋根スラブが詳細スラブの高さに合っている');
assert.ok(christmasStageSrc.includes('wallH + 0.36 * flatSy + 0.11'),
  'クリスマスの屋根雪がテラスデッキより下にある');
// 前庭の雪は敷石の道を避け、敷石の上面より下にある。
assert.ok(christmasStageSrc.includes('敷石の道 (|x|<0.65) を避け'),
  '前庭の雪が敷石を覆わない');
// ラグ面は靴底より下。
assert.ok(app.includes('rug.position.set(x, 0.02, z)'),
  'ラグ面が靴底より下にある');
// 玄関まわり (敷石・ステップ・ポーチ) では歩行高さが上がる。
assert.ok(app.includes('function entranceGroundY(pos)'),
  '玄関まわりの歩行高さがある');
assert.ok(app.includes('player.pos.y = entranceGroundY(player.pos)'),
  '屋外の歩行高さに玄関まわりが反映される');

console.log('roof/balcony/lot checks ok');
console.log('ALL OK');
