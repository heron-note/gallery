// データ保存層: Neon (本番) とメモリ (ローカル確認・テスト) で同じ操作を提供する。
// アカウント・セッション・部屋割り当て・共有状態・presence をここに集約し、
// ハンドラ側はログイン方法 (ID/pass・Google) に依存しないアカウント単位で扱う。
import { createHash, randomBytes, randomUUID } from 'node:crypto';

export const STATE_KEY = 'gallery-state-v1';
export const CHAT_RADIUS = 8;
export const CHAT_MAX_CHARS = 120;
const CHAT_MIN_INTERVAL_MS = 1500;
const CHAT_MAX_PER_MINUTE = 8;
const PRESENCE_VISIBLE_SEC = 12;
const PRESENCE_DELETE_SEC = 20;
export const SESSION_DAYS = 365;
const DAY_MS = 24 * 3600 * 1000;
// スライディング延長: 有効なセッションは、認証チェック時に残りが
// SESSION_RENEW_WITHIN_MS を切っていたら now + SESSION_DAYS へ延長する。
// 延長直後の残りは SESSION_DAYS ちょうどになるため、DB 書き込みは
// 1セッションあたり最大で1日1回までしか発生しない。
export const SESSION_RENEW_WITHIN_MS = (SESSION_DAYS - 1) * DAY_MS;

export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
export const accountHashOf = (userKey) => createHash('sha256').update(String(userKey)).digest('hex');
const pad2 = (n) => String(n).padStart(2, '0');
const clone = (v) => JSON.parse(JSON.stringify(v));
// 家のオーナー表示はプレイヤー名だけ。Google等で作られたアカウントの
// displayName (旧版では実名の可能性) は表示に使わない。
export function playerNameOfProfile(profile) {
  const a = profile && profile.avatar;
  return a && a.nameCustom === true ? String(a.name || '').trim().slice(0, 16) : '';
}
export function houseOwnerName(account, profile) {
  const pn = playerNameOfProfile(profile);
  if (pn) return pn;
  if (!account || account.memo === 'Googleログイン') return '';
  const name = String(account.displayName || '').trim();
  return name && name !== 'ゲスト' ? name : '';
}

export function emptyExhibits() {
  const colors = ['#7fb3d5', '#f2b880', '#a3b8e8', '#b8e0c8', '#e8b8d0', '#f7dc6f', '#f5b7b1', '#aed6f1'];
  return colors.map((color) => ({ title: '', url: '', imageUrl: '', dataUrl: '', color }));
}
export function defaultSpace(name, owner, occupied) {
  return {
    name: name || '', owner: owner || '', occupied: occupied === true,
    sign: occupied ? (name || '') : '', wallColor: '#efe6d8',
    // 街モードの建物外観。旧コードが読んでも展示は消えず、未知フィールドとして無視される。
    // 質感IDが空文字は「自動」(クライアントが家番号・プリセットで割り当てる)
    exterior: { v: 3, preset: 'gallery', wallColor: '#f7e3c3', roofColor: '#e07856', roofStyle: 'gable', wallMaterial: '', roofMaterial: '', parts: null },
    // 内装の質感 (床材・壁材)。空文字は自動割り当て。
    interior: { floorMaterial: '', wallMaterial: '' },
    // 増築: floors=現在の階数 (1-3)。upper は2F/3Fの展示・壁紙・BGM。
    // 減築しても upper は保持され、再増築で戻る。
    building: { v: 1, floors: 1, upper: {} },
    bgm: { title: '', url: '', dataUrl: '' }, exhibits: emptyExhibits(),
  };
}
export function seedState() {
  const room = defaultSpace('へろんの部屋', 'へろん', true);
  room.wallColor = '#f3e2c7';
  room.exterior = { v: 3, preset: 'gallery', wallColor: '#fff0d6', roofColor: '#e07856', roofStyle: 'gable', wallMaterial: 'plaster', roofMaterial: 'tile', parts: null };
  room.interior = { floorMaterial: 'oak', wallMaterial: 'plaster' };
  room.bgm = { title: 'うきうきクリスマス', url: '/api/asset?name=ukiuki_christmas.mp3', dataUrl: '' };
  room.exhibits = [
    { title: '3方式で喋らせた！', url: 'https://note.com/nifty_sheep7386/n/n00b95bd62d5f', imageUrl: '/api/asset?name=note-tts3way.jpg', dataUrl: '', color: '#7fb3d5' },
    { title: '工場ロア第1回', url: 'https://youtu.be/NhcLqmhzIHQ', imageUrl: '/api/asset?name=lore-ep01.jpg', dataUrl: '', color: '#f2b880' },
    { title: '工場ロア第2回「月の満ち欠け」', url: 'https://youtu.be/SC9zBSadCF0', imageUrl: '/api/asset?name=lore-ep02.jpg', dataUrl: '', color: '#a3b8e8' },
    { title: 'ブラウザだけでボイスチェンジャー！', url: 'https://note.com/nifty_sheep7386/n/na5c4727898d1', imageUrl: '/api/asset?name=note-voicechanger.jpg', dataUrl: '', color: '#b8e0c8' },
    { title: '既に半分、足をつっこんでいます。Muse Voiceと、声でやっていないだけ', url: 'https://note.com/heron_sub/n/naf3ec4c67c03', imageUrl: '/api/asset?name=note-voice.jpg', dataUrl: '', color: '#e8b8d0' },
    { title: '工場画像 2026-12-15 (1)', url: '', imageUrl: '/api/asset?name=factory-20261215-1.jpg', dataUrl: '', color: '#f7dc6f' },
    { title: '工場画像 2026-12-15 (2)', url: '', imageUrl: '/api/asset?name=factory-20261215-2.jpg', dataUrl: '', color: '#f5b7b1' },
    { title: '工場画像 2026-12-16', url: '', imageUrl: '/api/asset?name=factory-20261216.jpg', dataUrl: '', color: '#aed6f1' },
  ];
  return { version: 1, rooms: { '01': room }, booths: {} };
}
// ブートストラップ取得用: アップロード画像・BGMの本体 (dataUrl) を外し、
// 有無だけを hasDataUrl で残す。素材が増えても初期取得が重くならない。
// 本体は /api/state?space=room:01 のように1件ずつ必要時に取る。
function stripHeavySpace(space) {
  if (!space || typeof space !== 'object') return space;
  // 個別OGP画像の本体は初期取得に入れない (有無だけ残す)。
  // 実物は /api/ogp-image が配信し、表示側は使わない。
  // 撮影時ハッシュ (ogpHash) は小さいのでそのまま残し、通常アプリの
  // 自動撮影が「配置が変わったか」の判定に使う。
  // 旧パイプライン版の登録は未登録として扱う (有無フラグを立てない)。
  if (space.ogpImage) {
    space.ogpImage = '';
    space.hasOgpImage = isCurrentOgpHash(space.ogpHash);
  }
  const stripFloor = (fd) => {
    if (!fd || typeof fd !== 'object') return;
    if (fd.bgm && fd.bgm.dataUrl) {
      fd.bgm = { ...fd.bgm, dataUrl: '', hasDataUrl: true };
    }
    if (Array.isArray(fd.exhibits)) {
      fd.exhibits = fd.exhibits.map((ex) => ex && ex.dataUrl
        ? { ...ex, dataUrl: '', hasDataUrl: true } : ex);
    }
  };
  stripFloor(space);
  const upper = space.building && space.building.upper;
  if (upper && typeof upper === 'object') {
    for (const fd of Object.values(upper)) stripFloor(fd);
  }
  return space;
}
export function stripHeavyState(state) {
  if (!state || typeof state !== 'object') return state;
  const out = clone(state);
  for (const section of ['rooms', 'booths']) {
    if (!out[section]) continue;
    for (const space of Object.values(out[section])) stripHeavySpace(space);
  }
  out.bootstrap = true;
  return out;
}
export function spaceHasHeavy(space) {
  if (!space || typeof space !== 'object') return false;
  const floorHas = (fd) => !!fd && (
    !!(fd.bgm && fd.bgm.hasDataUrl) ||
    (Array.isArray(fd.exhibits) && fd.exhibits.some((ex) => ex && ex.hasDataUrl)));
  if (floorHas(space)) return true;
  const upper = space.building && space.building.upper;
  return !!upper && Object.values(upper).some(floorHas);
}

export function stripPersonal(state) {
  if (state && typeof state === 'object' && !Array.isArray(state)) {
    delete state.avatar; delete state.volume; delete state.muted;
  }
  return state;
}

function cleanText(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}
function cleanUrl(v, max) {
  const url = cleanText(v, max || 2048);
  if (!url) return '';
  if (/^https?:\/\/[^\s]+$/i.test(url)) return url;
  if (/^\/api\/asset\?[A-Za-z0-9_=&%.-]+$/.test(url)) return url;
  return '';
}
function cleanDataUrl(v, kinds, max) {
  const url = String(v || '');
  if (!url || url.length > max) return '';
  const m = url.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,[A-Za-z0-9+/=]+$/i);
  return m && kinds.includes(m[1].toLowerCase().split('/')[0]) ? url : '';
}
const cleanColor = (v, fallback) => (/^#[0-9a-fA-F]{6}$/.test(v || '') ? v.toLowerCase() : fallback);
// 個別OGP画像が「どの配置から撮影されたか」を示すハッシュ。
// 通常アプリの自動撮影がクライアント側で計算して登録時に付ける。
// 配置が変わったのにハッシュが古いままなら、次にオーナーが家を
// 開いたときに自動で撮り直す判定に使う。英数字とハイフンだけ。
function cleanOgpHash(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[a-z0-9-]{1,64}$/i.test(s) ? s : '';
}
// 撮影パイプラインの版。クライアントの配置ハッシュはこの
// プレフィックスで始まるものだけを「現行の登録」とみなす。
// 撮影方式を変えたら版を上げ、旧版プレフィックスの登録は
// 未登録として扱う (配信しない・有無フラグを立てない)。
// 旧画像の実物はDBに残るが、どこからも配信されなくなり、
// 次にオーナーが家を開いたときに現行方式で撮り直される。
// 個別OGPは家ごとに1枚だけ (ogpImage / ogpHash の1対) で、
// 撮り直しは常にその1枠の上書き。履歴は保持しない。
export const OGP_CURRENT_HASH_PREFIX = 'v2-';
export function isCurrentOgpHash(v) {
  return String(v || '').startsWith(OGP_CURRENT_HASH_PREFIX);
}
// 建物外観の部品カタログID (クライアント側 PART_CATALOG と一致させる)。
// 未知部品は捨てるが、建物自体は preset から生成されて表示される。
export const BUILDING_PRESETS = ['gallery', 'cafe', 'house', 'shop'];
// 質感ID (クライアント側の選択肢と一致させる)。未知IDは '' (自動) になる。
export const WALL_MATERIALS = ['brick', 'wood', 'plaster', 'stone'];
export const ROOF_MATERIALS = ['tile', 'shingle', 'metal'];
export const FLOOR_MATERIALS = ['oak', 'walnut', 'parquet', 'stonefloor'];
export const INTERIOR_WALL_MATERIALS = ['plaster', 'cloth', 'brick', 'wood'];
export const FURNITURE_IDS = ['rug', 'table', 'chair', 'sofa', 'plant',
  'lamp', 'bookshelf', 'bed'];
const FURNITURE_VARIANTS = {
  rug: ['round-red', 'square-blue', 'oval-green'],
  table: ['wood', 'round-white', 'glass'],
  chair: ['wood', 'cushion-red', 'white'],
  sofa: ['green', 'leather', 'blue'],
  plant: ['green', 'flower', 'tall'],
  lamp: ['warm', 'white', 'paper'],
  bookshelf: ['wood', 'white', 'dark'],
  bed: ['blue', 'pink', 'check'],
};
const FURNITURE_SLOTS = ['center', 'left', 'back-left', 'front-left',
  'front-right', 'back-center', 'left-wall', 'right-wall'];
const FURNITURE_DEFAULT_SLOTS = {
  rug: 'center', table: 'left', chair: 'left', sofa: 'back-left',
  plant: 'front-left', lamp: 'front-right', bookshelf: 'back-center',
  bed: 'left-wall',
};
// 家具は共通部品カタログの配置列。tier は将来の有料素材用で今は無料。
// 未設定は null (クライアントが既定配置を使う)、空配列は「家具なし」。
// 新形式は {uid,id,x,z,ry} で同じ家具を複数置ける。旧形式 {id,slot}
// はそのまま保持し、クライアントが決め位置へ移行する。
export const FURNITURE_MAX = 24;
export function sanitizeFurniture(raw) {
  if (!Array.isArray(raw)) return null;
  const seenUid = new Set();
  const out = [];
  const num = (v, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null;
  };
  for (const item of raw.slice(0, FURNITURE_MAX)) {
    const id = typeof item === 'string' ? item : item && item.id;
    if (!FURNITURE_IDS.includes(id)) continue;
    const rawUid = item && typeof item.uid === 'string' ? item.uid : '';
    let uid = /^[a-zA-Z0-9_-]{1,40}$/.test(rawUid) ? rawUid : '';
    if (!uid || seenUid.has(uid)) uid = 'f' + (out.length + 1) + '-' + id;
    while (seenUid.has(uid)) uid += 'x';
    seenUid.add(uid);
    const entry = {
      v: 2,
      uid, id,
      slot: item && FURNITURE_SLOTS.includes(item.slot)
        ? item.slot : FURNITURE_DEFAULT_SLOTS[id],
      tier: 'free',
      variant: item && FURNITURE_VARIANTS[id].includes(item.variant)
        ? item.variant : FURNITURE_VARIANTS[id][0],
    };
    // 家が縦横2倍 (14m×16m、正面z=-8) になったため、旧座標は
    // 相対位置を保って2倍へ移行する。家具自体の大きさは変えない。
    const scale = item && Number(item.v) >= 2 ? 1 : 2;
    const x = item ? num(Number(item.x) * scale, -8.8, 8.8) : null;
    const z = item ? num(Number(item.z) * scale, -7.9, 8.8) : null;
    const ry = item ? num(item.ry, -Math.PI, Math.PI) : null;
    if (x !== null && z !== null &&
        Number.isFinite(Number(item.x)) && Number.isFinite(Number(item.z))) {
      entry.x = Math.round(x * 100) / 100;
      entry.z = Math.round(z * 100) / 100;
      entry.ry = ry === null ? 0 : Math.round(ry * 1000) / 1000;
    }
    out.push(entry);
  }
  return out;
}
// 位置情報を持つ配置かどうか (旧クライアント保存の判定に使う)
const furnitureHasPlacement = (list) =>
  Array.isArray(list) && list.some((f) => f && typeof f.x === 'number');
function mergeFurniture(prev, next) {
  if (next == null) return prev ?? null;
  // 位置を知らない旧クライアントの保存では、既存の配置を消さない
  if (next.length && !furnitureHasPlacement(next) &&
      furnitureHasPlacement(prev)) return clone(prev);
  return next;
}
export function sanitizeInterior(raw) {
  const e = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return {
    floorMaterial: FLOOR_MATERIALS.includes(e.floorMaterial) ? e.floorMaterial : '',
    wallMaterial: INTERIOR_WALL_MATERIALS.includes(e.wallMaterial) ? e.wallMaterial : '',
    furniture: sanitizeFurniture(e.furniture),
  };
}
// 家の形パラメータ。旧寸法 (7m×8m) から縦横2倍・床面積約4倍
// (14m×16m) へ移行し、敷地 (区画幅20.4m) を超えない範囲に丸める。
// 未知パラメータは捨て、範囲外は安全な範囲へ寄せる。
export function sanitizeHouseShape(raw) {
  const e = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const num = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
  const heights = Array.isArray(e.floorHeights) ? e.floorHeights : [];
  const legacy = !(Number(e.v) >= 2);
  const scale = legacy ? 2 : 1;
  return {
    v: 2,
    width: num(Number(e.width) * scale, 12.8, 18, 14),
    depth: num(Number(e.depth) * scale, 12.8, 16.8, 16),
    floorHeights: [0, 1, 2].map((i) => num(heights[i], 2.8, 4.2, 3.4)),
    roofHeight: num(Number(e.roofHeight) * (legacy ? 1.5 : 1), 0.7, 3.4, 2.6),
    porch: pick(e.porch, ['none', 'standard', 'wide'], 'none'),
    bayWindow: pick(e.bayWindow, ['none', 'square', 'round'], 'none'),
    tower: pick(e.tower, ['none', 'left', 'right'], 'none'),
    tier: 'free',
  };
}
export const BUILDING_PART_IDS = ['foundation', 'step', 'wall', 'roof', 'door',
  'window', 'awning', 'signboard', 'chimney', 'balcony', 'fence',
  'planter', 'lamp', 'porch', 'baywindow', 'tower', 'roofterrace'];
export function sanitizeBuildingParts(raw) {
  if (!Array.isArray(raw)) return null;
  const num = (v, lo, hi, dflt) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const vec = (v, lo, hi, dflt) => [0, 1, 2].map((i) =>
    num(Array.isArray(v) ? v[i] : undefined, lo, hi, dflt[i]));
  const parts = [];
  for (const item of raw.slice(0, 96)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (!BUILDING_PART_IDS.includes(item.part)) continue;
    parts.push({
      part: item.part,
      variant: /^[a-z0-9-]{1,24}$/.test(item.variant || '') ? item.variant : '',
      color: /^#[0-9a-fA-F]{6}$/.test(item.color || '') ? item.color.toLowerCase() : '',
      // at: x/z は敷地内、y は3階建ての屋根まで。scale は壁の実寸まで許す
      at: [num(Array.isArray(item.at) ? item.at[0] : undefined, -11, 11, 0),
        num(Array.isArray(item.at) ? item.at[1] : undefined, -1, 16, 0),
        num(Array.isArray(item.at) ? item.at[2] : undefined, -11, 11, 0)],
      scale: [num(Array.isArray(item.scale) ? item.scale[0] : undefined, 0.1, 16, 1),
        num(Array.isArray(item.scale) ? item.scale[1] : undefined, 0.1, 4, 1),
        num(Array.isArray(item.scale) ? item.scale[2] : undefined, 0.1, 18, 1)],
      ry: num(item.ry, -Math.PI, Math.PI, 0),
    });
  }
  return parts.length ? parts : null;
}
export function sanitizeExterior(raw) {
  const e = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  return {
    v: 3,
    preset: BUILDING_PRESETS.includes(e.preset) ? e.preset : 'gallery',
    wallColor: cleanColor(e.wallColor, '#f7e3c3'),
    roofColor: cleanColor(e.roofColor, '#e07856'),
    roofStyle: ['gable', 'hip', 'flat'].includes(e.roofStyle) ? e.roofStyle : 'gable',
    wallMaterial: WALL_MATERIALS.includes(e.wallMaterial) ? e.wallMaterial : '',
    roofMaterial: ROOF_MATERIALS.includes(e.roofMaterial) ? e.roofMaterial : '',
    options: sanitizeExteriorOptions(e.options),
    // 形を知らない旧保存では null のままにし、マージで既存の形を保持する
    shape: (e.shape && typeof e.shape === 'object' && !Array.isArray(e.shape))
      ? sanitizeHouseShape(e.shape) : null,
    // 旧寸法の部品列は位置が合わないため保持せず、presetとoptionsから
    // 新寸法で生成し直す (選択・色・形は保持される)。
    parts: Number(e.v) >= 3 ? sanitizeBuildingParts(e.parts) : null,
  };
}
export const MAX_BUILDING_FLOORS = 3;
function sanitizeExteriorOptions(raw) {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
  // 送られてきた項目だけを返し、旧保存で新しい選択肢が消えないようにする
  const out = {};
  if (o.awning !== undefined) out.awning = pick(o.awning, ['standard', 'wide', 'striped', 'none'], 'standard');
  if (o.window !== undefined) out.window = pick(o.window, ['standard', 'large', 'round', 'small'], 'standard');
  if (o.fence !== undefined) out.fence = pick(o.fence, ['none', 'wood', 'hedge'], 'none');
  if (o.door !== undefined) out.door = pick(o.door, ['double', 'single'], '');
  if (o.balcony !== undefined) out.balcony = pick(o.balcony, ['none', 'wood', 'iron', 'glass'], '');
  if (o.balconyPosition !== undefined) out.balconyPosition = pick(o.balconyPosition, ['front', 'side', 'back'], '');
  if (o.balconySize !== undefined) out.balconySize = pick(o.balconySize, ['small', 'standard', 'wide'], '');
  if (o.balconyPlanter !== undefined) out.balconyPlanter = pick(o.balconyPlanter, ['none', 'standard'], '');
  if (o.roofTerrace !== undefined) out.roofTerrace = pick(o.roofTerrace, ['none', 'standard'], '');
  if (o.chimney !== undefined) out.chimney = pick(o.chimney, ['none', 'standard'], '');
  if (o.lamp !== undefined) out.lamp = pick(o.lamp, ['none', 'gas'], '');
  if (o.planter !== undefined) out.planter = pick(o.planter, ['none', 'standard'], '');
  return out;
}
function sanitizeFloorData(raw) {
  const f = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const bgm = (f.bgm && typeof f.bgm === 'object') ? f.bgm : {};
  const exhibits = Array.isArray(f.exhibits) ? f.exhibits : [];
  return {
    wallColor: cleanColor(f.wallColor, ''),
    // 階ごとの床材・壁材。無い場合は null (1階の内装を継承)
    interior: (f.interior && typeof f.interior === 'object' && !Array.isArray(f.interior))
      ? sanitizeInterior(f.interior) : null,
    bgm: {
      title: cleanText(bgm.title, 120),
      url: cleanUrl(bgm.url),
      dataUrl: cleanDataUrl(bgm.dataUrl, ['audio'], 9 * 1024 * 1024),
      hasDataUrl: bgm.hasDataUrl === true,
    },
    exhibits: emptyExhibits().map((d, i) => {
      const ex = (exhibits[i] && typeof exhibits[i] === 'object') ? exhibits[i] : {};
      return {
        title: cleanText(ex.title, 160),
        url: cleanUrl(ex.url),
        imageUrl: cleanUrl(ex.imageUrl),
        dataUrl: cleanDataUrl(ex.dataUrl, ['image'], 4 * 1024 * 1024),
        hasDataUrl: ex.hasDataUrl === true,
        color: cleanColor(ex.color, d.color),
      };
    }),
  };
}
// 増築データ。floors は1-3に丸める。upper (2F/3F) は floors より上の階も
// 保持する (減築で展示を消さない)。未知形式でも1階建てとして読める。
export function sanitizeBuilding(raw) {
  const b = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const upperRaw = (b.upper && typeof b.upper === 'object' && !Array.isArray(b.upper))
    ? b.upper : {};
  const upper = {};
  for (let f = 2; f <= MAX_BUILDING_FLOORS; f++) {
    if (upperRaw[String(f)] && typeof upperRaw[String(f)] === 'object') {
      upper[String(f)] = sanitizeFloorData(upperRaw[String(f)]);
    }
  }
  const floors = Math.trunc(Number(b.floors));
  return {
    v: 1,
    floors: floors >= 1 && floors <= MAX_BUILDING_FLOORS ? floors : 1,
    upper,
  };
}
// 旧クライアント (増築・外観を知らない) の保存で新フィールドが消えないよう、
// 既存値とマージする。incoming に無い building/exterior は既存を保持し、
// building.upper は階ごとに既存を下敷きにする (省略された階は消えない)。
export function mergePreservedSpace(existing, incoming) {
  if (!existing || typeof existing !== 'object') return incoming;
  const out = { ...incoming };
  // ブートストラップ取得 (本体なし・hasDataUrl のみ) のまま保存されても
  // アップロード素材を消さない。本体を読み込んで削除した場合は
  // hasDataUrl が落ちているので、その削除はそのまま通る。
  const restoreHeavy = (prevFd, nextFd) => {
    if (!prevFd || !nextFd) return;
    if (nextFd.bgm && !nextFd.bgm.dataUrl && nextFd.bgm.hasDataUrl &&
        prevFd.bgm && prevFd.bgm.dataUrl) {
      nextFd.bgm = { ...nextFd.bgm, dataUrl: prevFd.bgm.dataUrl };
    }
    if (Array.isArray(nextFd.exhibits) && Array.isArray(prevFd.exhibits)) {
      nextFd.exhibits = nextFd.exhibits.map((ex, i) => {
        const prev = prevFd.exhibits[i];
        return ex && !ex.dataUrl && ex.hasDataUrl && prev && prev.dataUrl
          ? { ...ex, dataUrl: prev.dataUrl } : ex;
      });
    }
  };
  restoreHeavy(existing, out);
  // 個別OGP画像は家の編集保存では送られてこない。未送信なら
  // 登録済みの画像を保持し、編集のたびに消えないようにする。
  // 撮影時ハッシュも対で保持する (配置が変わっても、ハッシュは
  // 「撮影時点の配置」を指したままにして、自動撮り直しの判定に使う)。
  if (!out.ogpImage && existing.ogpImage) out.ogpImage = existing.ogpImage;
  if (!out.ogpHash && existing.ogpHash) out.ogpHash = existing.ogpHash;
  if (out.building && out.building.upper && existing.building &&
      existing.building.upper) {
    out.building = { ...out.building, upper: { ...out.building.upper } };
    for (const [f, fd] of Object.entries(out.building.upper)) {
      const copy = { ...fd };
      restoreHeavy(existing.building.upper[f], copy);
      out.building.upper[f] = copy;
    }
  }
  if (!out.building && existing.building) out.building = clone(existing.building);
  else if (out.building && existing.building && existing.building.upper) {
    // 階ごとに既存を下敷きにし、内装質感を送らない旧保存でも消えないようにする
    const upper = clone(existing.building.upper);
    for (const [f, floorData] of Object.entries(out.building.upper || {})) {
      const prev = upper[f] || {};
      const prevInterior = prev.interior || {};
      const nextInterior = (floorData && floorData.interior) || null;
      upper[f] = {
        ...prev, ...floorData,
        interior: nextInterior ? {
          floorMaterial: nextInterior.floorMaterial || prevInterior.floorMaterial || '',
          wallMaterial: nextInterior.wallMaterial || prevInterior.wallMaterial || '',
          furniture: mergeFurniture(prevInterior.furniture,
            nextInterior.furniture),
        } : (prev.interior || null),
      };
    }
    out.building = { ...out.building, upper };
  }
  if (!out.exterior && existing.exterior) out.exterior = clone(existing.exterior);
  else if (out.exterior && existing.exterior) {
    out.exterior = { ...out.exterior };
    // 質感を知らない旧保存 (空文字) では既存の質感を保持する
    if (!out.exterior.wallMaterial && existing.exterior.wallMaterial) {
      out.exterior.wallMaterial = existing.exterior.wallMaterial;
    }
    if (!out.exterior.roofMaterial && existing.exterior.roofMaterial) {
      out.exterior.roofMaterial = existing.exterior.roofMaterial;
    }
    if (!out.exterior.parts && existing.exterior.parts &&
        Number(existing.exterior.v) >= 3 &&
        out.exterior.preset === existing.exterior.preset) {
      // 部品列を送らない旧保存では既存部品を保持する
      out.exterior.parts = clone(existing.exterior.parts);
    }
    // 家の形を知らない旧保存では既存の形を保持する
    if (!out.exterior.shape && existing.exterior.shape) {
      out.exterior.shape = clone(existing.exterior.shape);
    }
    // 部品選択は項目ごとに既存を下敷きにする
    out.exterior.options = {
      ...(existing.exterior.options || {}), ...(out.exterior.options || {}),
    };
  }
  if (!out.interior && existing.interior) out.interior = clone(existing.interior);
  else if (out.interior && existing.interior) {
    out.interior = {
      floorMaterial: out.interior.floorMaterial || existing.interior.floorMaterial || '',
      wallMaterial: out.interior.wallMaterial || existing.interior.wallMaterial || '',
      furniture: mergeFurniture(existing.interior.furniture,
        out.interior.furniture),
    };
  }
  return out;
}
// 家/屋台1件分をサーバー側で検証する。他人の家や全体設定は
// この形では受け付けないため、差分検証は構造的に行われる。
export function sanitizeSpace(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const bgm = (raw.bgm && typeof raw.bgm === 'object') ? raw.bgm : {};
  const hasExterior = raw.exterior && typeof raw.exterior === 'object' && !Array.isArray(raw.exterior);
  const hasBuilding = raw.building && typeof raw.building === 'object' && !Array.isArray(raw.building);
  const hasInterior = raw.interior && typeof raw.interior === 'object' && !Array.isArray(raw.interior);
  const exhibits = Array.isArray(raw.exhibits) ? raw.exhibits : [];
  const out = {
    name: cleanText(raw.name, 60),
    owner: cleanText(raw.owner, 40),
    occupied: raw.occupied === true,
    sign: cleanText(raw.sign, 60),
    wallColor: cleanColor(raw.wallColor, '#efe6d8'),
    // 無い場合は undefined のままにし、putSpace のマージで既存値を保持する
    exterior: hasExterior ? sanitizeExterior(raw.exterior) : undefined,
    building: hasBuilding ? sanitizeBuilding(raw.building) : undefined,
    interior: hasInterior ? sanitizeInterior(raw.interior) : undefined,
    bgm: {
      title: cleanText(bgm.title, 120),
      url: cleanUrl(bgm.url),
      dataUrl: cleanDataUrl(bgm.dataUrl, ['audio'], 9 * 1024 * 1024),
      hasDataUrl: bgm.hasDataUrl === true,
    },
    exhibits: emptyExhibits().map((d, i) => {
      const ex = (exhibits[i] && typeof exhibits[i] === 'object') ? exhibits[i] : {};
      return {
        title: cleanText(ex.title, 160),
        url: cleanUrl(ex.url),
        imageUrl: cleanUrl(ex.imageUrl),
        dataUrl: cleanDataUrl(ex.dataUrl, ['image'], 4 * 1024 * 1024),
        hasDataUrl: ex.hasDataUrl === true,
        color: cleanColor(ex.color, d.color),
      };
    }),
    // 家の個別OGP画像 (内観写真の dataURL)。登録・差し替えは
    // /api/ogp の専用経路だけ (撮影ステージの手作業か、通常アプリ
    // の自動撮影)。通常の家編集では送られてこないため、保持は
    // mergePreservedSpace 側でも行う。
    ogpImage: cleanDataUrl(raw.ogpImage, ['image'], 2 * 1024 * 1024),
    // その画像がどの配置から撮影されたかのハッシュ (自動撮影用)。
    // 小さい文字列なのでブートストラップにもそのまま載る。
    ogpHash: cleanOgpHash(raw.ogpHash),
  };
  if (!out.exterior) delete out.exterior;
  if (!out.building) delete out.building;
  if (!out.interior) delete out.interior;
  return out;
}

function accountFromRow(r, includeHash) {
  if (!r) return null;
  const out = {
    accountId: r.account_id, loginId: r.login_id, displayName: r.display_name,
    memo: r.memo || '', roomId: r.room_id || null,
    releasedRoomId: r.released_room_id || null, status: r.status,
    googleLinked: r.google_linked === true,
    facebookLinked: r.facebook_linked === true,
    banReason: r.ban_reason || '', bannedAt: r.banned_at || null,
    bannedBy: r.banned_by || '',
    createdAt: r.created_at || null, lastLoginAt: r.last_login_at || null,
    passwordChangedAt: r.password_changed_at || null,
  };
  if (includeHash) out.passwordHash = r.password_hash;
  return out;
}
function normalizeDatabaseUrl(raw) {
  let url = String(raw || '').trim();
  url = url.replace(/^psql\s+/, '').replace(/^['"]|['"]$/g, '').trim();
  try {
    const u = new URL(url);
    u.searchParams.delete('channel_binding');
    if (!u.searchParams.get('sslmode')) u.searchParams.set('sslmode', 'require');
    return u.toString();
  } catch { return url; }
}
export function sanitizeDbError(err) {
  let msg = String((err && err.message) || err || 'unknown');
  msg = msg.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, '[database-url]');
  msg = msg.replace(/password=[^\s&]+/gi, 'password=[redacted]');
  return msg.slice(0, 300);
}

/* ---------------- Neon 実装 ---------------- */
class NeonStore {
  constructor(sql) { this.sql = sql; this.kind = 'neon'; this.ready = null; }
  async ensure() {
    if (!this.ready) {
      this.ready = (async () => {
        const sql = this.sql;
        await sql`CREATE TABLE IF NOT EXISTS kv (key text PRIMARY KEY, value jsonb NOT NULL)`;
        await sql`CREATE TABLE IF NOT EXISTS user_profiles (
          user_key text PRIMARY KEY, profile jsonb NOT NULL,
          updated_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE TABLE IF NOT EXISTS user_sessions (
          token_hash text PRIMARY KEY, user_key text NOT NULL,
          expires_at timestamptz NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now())`;
        await sql`ALTER TABLE user_sessions
          ADD COLUMN IF NOT EXISTS is_superuser boolean NOT NULL DEFAULT false`;
        await sql`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS account_id text`;
        await sql`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS revoked_at timestamptz`;
        await sql`ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS revoke_reason text`;
        await sql`CREATE INDEX IF NOT EXISTS user_sessions_user_idx
          ON user_sessions (user_key) WHERE revoked_at IS NULL`;
        await sql`CREATE TABLE IF NOT EXISTS accounts (
          account_id text PRIMARY KEY,
          login_id text NOT NULL UNIQUE,
          display_name text NOT NULL,
          memo text NOT NULL DEFAULT '',
          password_hash text NOT NULL,
          room_id text UNIQUE,
          released_room_id text,
          status text NOT NULL DEFAULT 'active',
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now(),
          last_login_at timestamptz,
          password_changed_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE TABLE IF NOT EXISTS account_identities (
          provider text NOT NULL, subject text NOT NULL,
          account_id text NOT NULL REFERENCES accounts(account_id) ON DELETE CASCADE,
          created_at timestamptz NOT NULL DEFAULT now(),
          PRIMARY KEY (provider, subject),
          UNIQUE (account_id, provider))`;
        await sql`CREATE TABLE IF NOT EXISTS account_audit_log (
          id bigserial PRIMARY KEY,
          actor text NOT NULL DEFAULT 'superuser',
          actor_account_id text,
          action text NOT NULL,
          target_account_id text,
          target_login_id text,
          target_display_name text,
          detail jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE INDEX IF NOT EXISTS account_audit_created_idx
          ON account_audit_log (created_at DESC)`;
        await sql`CREATE INDEX IF NOT EXISTS account_audit_target_idx
          ON account_audit_log (target_account_id, created_at DESC)`;
        await sql`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS ban_reason text NOT NULL DEFAULT ''`;
        await sql`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS banned_at timestamptz`;
        await sql`ALTER TABLE accounts ADD COLUMN IF NOT EXISTS banned_by text NOT NULL DEFAULT ''`;
        await sql`CREATE TABLE IF NOT EXISTS data_deletion_requests (
          code text PRIMARY KEY, status text NOT NULL DEFAULT 'completed',
          created_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE TABLE IF NOT EXISTS mcp_tokens (
          token_id text PRIMARY KEY, token_hash text NOT NULL UNIQUE,
          account_id text, is_superuser boolean NOT NULL DEFAULT false,
          label text NOT NULL DEFAULT '', scope text NOT NULL DEFAULT 'read',
          expires_at timestamptz NOT NULL, revoked_at timestamptz,
          last_used_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE TABLE IF NOT EXISTS login_attempts (
          attempt_key text PRIMARY KEY, failures int NOT NULL DEFAULT 0,
          window_start timestamptz NOT NULL DEFAULT now(),
          locked_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE TABLE IF NOT EXISTS presence (
          session_id text PRIMARY KEY, name text NOT NULL, avatar jsonb NOT NULL,
          floor int NOT NULL, x double precision NOT NULL, z double precision NOT NULL,
          yaw double precision NOT NULL, moving boolean NOT NULL DEFAULT false,
          updated_at timestamptz NOT NULL DEFAULT now())`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS account_hash text`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS pitch double precision NOT NULL DEFAULT 0.32`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS cam_yaw double precision NOT NULL DEFAULT 0`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS cam_dist double precision NOT NULL DEFAULT 6.2`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS first_person boolean NOT NULL DEFAULT false`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS touring boolean NOT NULL DEFAULT false`;
        // 街の増築対応: y=高さ、zone=在室区画 (town / bld-...:階)。
        // 建物・階が違う相手とは在室・チャットを混ぜない。
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS y double precision NOT NULL DEFAULT 0`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS zone text NOT NULL DEFAULT ''`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS emote_id text`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS emote_started_at bigint`;
        await sql`ALTER TABLE presence ADD COLUMN IF NOT EXISTS seat_id text`;
        await sql`CREATE TABLE IF NOT EXISTS follow_tokens (
          token_hash text PRIMARY KEY, user_key text NOT NULL, account_id text,
          presence_session_id text, expires_at timestamptz NOT NULL,
          last_poll_at timestamptz, last_target_seen_at timestamptz,
          revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE INDEX IF NOT EXISTS follow_tokens_user_idx
          ON follow_tokens (user_key) WHERE revoked_at IS NULL`;
        await sql`CREATE INDEX IF NOT EXISTS presence_account_idx ON presence (account_hash)`;
        await sql`CREATE TABLE IF NOT EXISTS chat_messages (
          id bigserial PRIMARY KEY, session_id text NOT NULL, name text NOT NULL,
          text text NOT NULL, floor int NOT NULL,
          x double precision NOT NULL, z double precision NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE INDEX IF NOT EXISTS chat_messages_created_idx
          ON chat_messages (created_at)`;
        await sql`CREATE INDEX IF NOT EXISTS chat_messages_session_idx
          ON chat_messages (session_id, created_at)`;
        await sql`ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS zone text NOT NULL DEFAULT ''`;
        // 展示プレビュー画像のサーバー側キャッシュ (api/preview.js の SWR 用)。
        // キーは展示リンクURLのハッシュ。画像実物は base64 で持つ。
        await sql`CREATE TABLE IF NOT EXISTS preview_cache (
          url_hash text PRIMARY KEY, url text NOT NULL,
          content_type text NOT NULL, data_base64 text NOT NULL,
          fetched_at timestamptz NOT NULL DEFAULT now())`;
        await sql`CREATE INDEX IF NOT EXISTS preview_cache_fetched_idx
          ON preview_cache (fetched_at)`;
        await sql`INSERT INTO kv (key, value) VALUES (${STATE_KEY}, ${JSON.stringify(seedState())}::jsonb)
          ON CONFLICT (key) DO NOTHING`;
      })().catch((e) => { this.ready = null; throw e; });
    }
    return this.ready;
  }

  async getState() {
    await this.ensure();
    const rows = await this.sql`SELECT value FROM kv WHERE key = ${STATE_KEY}`;
    if (!rows.length) return { state: seedState(), source: 'neon-seed', database: true };
    return { state: stripPersonal(clone(rows[0].value)), source: 'neon', database: true };
  }
  async putSpace(kind, id, space) {
    await this.ensure();
    const section = kind === 'room' ? 'rooms' : 'booths';
    // 旧クライアント保存で増築・外観が消えないよう既存値とマージする
    const current = await this.getState();
    const existing = current.state[section] && current.state[section][id];
    space = mergePreservedSpace(existing, space);
    if (kind === 'room' && !space.building) space.building = { v: 1, floors: 1, upper: {} };
    if (kind === 'room' && !space.exterior) space.exterior = sanitizeExterior(null);
    if (!space.interior) space.interior = sanitizeInterior(null);
    const rows = await this.sql`
      UPDATE kv SET value = jsonb_set(
        jsonb_set(
          jsonb_set(value, ARRAY[${section}], COALESCE(value -> ${section}, '{}'::jsonb), true),
          ARRAY[${section}, ${id}], ${JSON.stringify(space)}::jsonb, true),
        ARRAY['rev'], to_jsonb(COALESCE((value ->> 'rev')::bigint, 0) + 1), true)
      WHERE key = ${STATE_KEY} RETURNING value`;
    return stripPersonal(clone(rows[0].value));
  }
  // 個別OGP画像だけを差し替える (/api/ogp からの登録専用)。
  // 家の他のデータには触らない。家が無い場合は null。
  // hash は撮影時点の配置ハッシュ (自動撮影が付ける)。省略時は
  // 空にして「どの配置で撮ったか不明」として扱い、通常アプリの
  // 自動撮影が次回入室時に標準視点で撮り直す。
  async setRoomOgpImage(id, dataUrl, hash) {
    await this.ensure();
    const rows = await this.sql`
      UPDATE kv SET value = jsonb_set(
        jsonb_set(
          jsonb_set(value, ARRAY['rooms', ${id}, 'ogpImage'],
            to_jsonb(${String(dataUrl || '')}::text), true),
          ARRAY['rooms', ${id}, 'ogpHash'],
          to_jsonb(${cleanOgpHash(hash)}::text), true),
        ARRAY['rev'], to_jsonb(COALESCE((value ->> 'rev')::bigint, 0) + 1), true)
      WHERE key = ${STATE_KEY} AND value -> 'rooms' -> ${id} IS NOT NULL
      RETURNING value`;
    if (!rows.length) return null;
    return stripPersonal(clone(rows[0].value));
  }
  // 展示プレビュー画像キャッシュの読み出し。無い場合は null。
  async getPreviewCache(urlHash) {
    await this.ensure();
    const rows = await this.sql`SELECT url, content_type, data_base64, fetched_at
      FROM preview_cache WHERE url_hash = ${urlHash}`;
    if (!rows.length) return null;
    const r = rows[0];
    return {
      url: r.url, contentType: r.content_type, dataBase64: r.data_base64,
      fetchedAt: new Date(r.fetched_at).getTime(),
    };
  }
  // 展示プレビュー画像キャッシュの保存 (URL単位で差し替え)。
  // 容量配慮: 30日より古いものと、最新300件を超えた古いものを一緒に掃除する。
  async putPreviewCache(entry) {
    await this.ensure();
    const fetchedAt = new Date(entry.fetchedAt || Date.now()).toISOString();
    await this.sql`INSERT INTO preview_cache (url_hash, url, content_type, data_base64, fetched_at)
      VALUES (${entry.urlHash}, ${entry.url}, ${entry.contentType}, ${entry.dataBase64},
        ${fetchedAt}::timestamptz)
      ON CONFLICT (url_hash) DO UPDATE SET url = EXCLUDED.url,
        content_type = EXCLUDED.content_type, data_base64 = EXCLUDED.data_base64,
        fetched_at = EXCLUDED.fetched_at`;
    await this.sql`DELETE FROM preview_cache
      WHERE fetched_at < now() - interval '30 days'`;
    await this.sql`DELETE FROM preview_cache WHERE url_hash IN (
      SELECT url_hash FROM preview_cache ORDER BY fetched_at DESC OFFSET 300)`;
  }
  async getStateRev() {
    await this.ensure();
    const rows = await this.sql`SELECT COALESCE((value ->> 'rev')::bigint, 0) AS rev
      FROM kv WHERE key = ${STATE_KEY}`;
    return rows.length ? Number(rows[0].rev) : 0;
  }
  async getProfile(userKey) {
    await this.ensure();
    const rows = await this.sql`SELECT profile FROM user_profiles WHERE user_key = ${userKey}`;
    return rows.length ? rows[0].profile : null;
  }
  async listProfiles() {
    await this.ensure();
    const rows = await this.sql`SELECT user_key, profile FROM user_profiles`;
    return new Map(rows.map((r) => [r.user_key, r.profile]));
  }
  async putProfile(userKey, profile) {
    await this.ensure();
    await this.sql`INSERT INTO user_profiles (user_key, profile, updated_at)
      VALUES (${userKey}, ${JSON.stringify(profile)}::jsonb, now())
      ON CONFLICT (user_key) DO UPDATE SET profile = EXCLUDED.profile, updated_at = now()`;
  }

  // 後勝ち1セッション: 同一アカウントの旧セッションを失効させてから新規を入れる。
  // アカウント単位の advisory lock で同時ログインでも最終的に1つだけ残る。
  async createSession({ userKey, superuser, accountId, token }) {
    await this.ensure();
    const sql = this.sql;
    const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000).toISOString();
    await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtext(${'session:' + userKey}))`,
      sql`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'replaced'
          WHERE user_key = ${userKey} AND revoked_at IS NULL AND expires_at > now()`,
      sql`DELETE FROM user_sessions
          WHERE expires_at <= now() - interval '7 days'
             OR revoked_at < now() - interval '7 days'`,
      sql`INSERT INTO user_sessions (token_hash, user_key, account_id, expires_at, is_superuser)
          VALUES (${hashToken(token)}, ${userKey}, ${accountId || null},
                  ${expires}::timestamptz, ${superuser === true})`,
      sql`DELETE FROM presence WHERE account_hash = ${accountHashOf(userKey)}`,
    ]);
    return token;
  }
  async getSession(token) {
    if (!token) return { status: 'invalid' };
    await this.ensure();
    const rows = await this.sql`
      SELECT s.user_key, s.is_superuser, s.expires_at, s.revoked_at, s.revoke_reason,
             a.account_id, a.login_id, a.display_name, a.memo, a.password_hash,
             a.room_id, a.released_room_id, a.status, a.created_at, a.last_login_at,
             a.password_changed_at, a.ban_reason, a.banned_at, a.banned_by,
             EXISTS (SELECT 1 FROM account_identities i
                     WHERE i.account_id = a.account_id AND i.provider = 'Google') AS google_linked,
             EXISTS (SELECT 1 FROM account_identities i2
                     WHERE i2.account_id = a.account_id AND i2.provider = 'Facebook') AS facebook_linked
      FROM user_sessions s
      LEFT JOIN accounts a ON a.account_id = s.account_id
      WHERE s.token_hash = ${hashToken(token)}`;
    if (!rows.length) return { status: 'invalid' };
    const r = rows[0];
    const base = {
      userKey: r.user_key, superuser: r.is_superuser === true,
      account: r.account_id ? accountFromRow(r, false) : null,
    };
    if (r.revoked_at) {
      const reason = ['replaced', 'credentials-changed', 'account-suspended'].includes(r.revoke_reason)
        ? r.revoke_reason : 'invalid';
      return { status: reason, ...base };
    }
    if (new Date(r.expires_at).getTime() <= Date.now()) return { status: 'expired', ...base };
    if (base.account && base.account.status === 'banned') {
      return { status: 'account-banned', ...base };
    }
    if (base.account && base.account.status !== 'active') {
      return { status: 'account-suspended', ...base };
    }
    await this.extendSessionExpiry(hashToken(token), r.expires_at);
    return { status: 'valid', ...base };
  }
  // スライディング延長: 残りが閾値を切った有効セッションだけ期限を延ばす。
  // 延長できなくても認証自体は失敗させない。
  async extendSessionExpiry(tokenHash, expiresAt) {
    const now = Date.now();
    if (new Date(expiresAt).getTime() - now >= SESSION_RENEW_WITHIN_MS) return false;
    try {
      const next = new Date(now + SESSION_DAYS * DAY_MS).toISOString();
      await this.sql`UPDATE user_sessions SET expires_at = ${next}::timestamptz
        WHERE token_hash = ${tokenHash} AND revoked_at IS NULL`;
      return true;
    } catch {
      return false;
    }
  }
  async revokeSession(token) {
    await this.ensure();
    if (token) await this.sql`DELETE FROM user_sessions WHERE token_hash = ${hashToken(token)}`;
  }
  async revokeUserSessions(userKey, { exceptToken, reason } = {}) {
    await this.ensure();
    const exceptHash = exceptToken ? hashToken(exceptToken) : '';
    await this.sql`UPDATE user_sessions
      SET revoked_at = now(), revoke_reason = ${reason || 'replaced'}
      WHERE user_key = ${userKey} AND revoked_at IS NULL AND expires_at > now()
        AND token_hash <> ${exceptHash}`;
    if (!exceptToken) {
      await this.sql`DELETE FROM presence WHERE account_hash = ${accountHashOf(userKey)}`;
    }
  }

  async getAccountByLoginId(loginId) {
    await this.ensure();
    const rows = await this.sql`SELECT a.account_id, a.login_id, a.display_name, a.memo, a.password_hash,
             a.room_id, a.released_room_id, a.status, a.created_at, a.last_login_at,
             a.password_changed_at, a.ban_reason, a.banned_at, a.banned_by,
             EXISTS (SELECT 1 FROM account_identities i
                     WHERE i.account_id = a.account_id AND i.provider = 'Google') AS google_linked,
             EXISTS (SELECT 1 FROM account_identities i2
                     WHERE i2.account_id = a.account_id AND i2.provider = 'Facebook') AS facebook_linked
      FROM accounts a WHERE a.login_id = ${loginId}`;
    return rows.length ? accountFromRow(rows[0], true) : null;
  }
  async getAccountById(accountId) {
    await this.ensure();
    const rows = await this.sql`SELECT a.account_id, a.login_id, a.display_name, a.memo, a.password_hash,
             a.room_id, a.released_room_id, a.status, a.created_at, a.last_login_at,
             a.password_changed_at, a.ban_reason, a.banned_at, a.banned_by,
             EXISTS (SELECT 1 FROM account_identities i
                     WHERE i.account_id = a.account_id AND i.provider = 'Google') AS google_linked,
             EXISTS (SELECT 1 FROM account_identities i2
                     WHERE i2.account_id = a.account_id AND i2.provider = 'Facebook') AS facebook_linked
      FROM accounts a WHERE a.account_id = ${accountId}`;
    return rows.length ? accountFromRow(rows[0], true) : null;
  }
  async listAccounts() {
    await this.ensure();
    const rows = await this.sql`SELECT a.account_id, a.login_id, a.display_name, a.memo, a.password_hash,
             a.room_id, a.released_room_id, a.status, a.created_at, a.last_login_at,
             a.password_changed_at, a.ban_reason, a.banned_at, a.banned_by,
             EXISTS (SELECT 1 FROM account_identities i
                     WHERE i.account_id = a.account_id AND i.provider = 'Google') AS google_linked,
             EXISTS (SELECT 1 FROM account_identities i2
                     WHERE i2.account_id = a.account_id AND i2.provider = 'Facebook') AS facebook_linked
      FROM accounts a ORDER BY a.created_at ASC`;
    return rows.map((r) => accountFromRow(r, false));
  }
  // 発行と空き部屋割り当てと共有状態への反映を1トランザクションで行う。
  async issueAccount({ displayName, memo, loginId, passwordHash }) {
    await this.ensure();
    const sql = this.sql;
    const accountId = randomUUID();
    const room = defaultSpace(displayName + 'の部屋', displayName, true);
    const results = await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtext('gallery-room-allocation'))`,
      sql`
        WITH free AS (
          SELECT lpad(n::text, 2, '0') AS room_id
          FROM generate_series(1, 75) AS n
          WHERE NOT EXISTS (
              SELECT 1 FROM accounts a
              WHERE a.room_id = lpad(n::text, 2, '0') AND a.status <> 'released')
            AND COALESCE((
              SELECT (kv.value -> 'rooms' -> lpad(n::text, 2, '0') ->> 'occupied')::boolean
              FROM kv WHERE kv.key = ${STATE_KEY}), false) = false
          ORDER BY n ASC LIMIT 1
        ), ins AS (
          INSERT INTO accounts (account_id, login_id, display_name, memo, password_hash, room_id)
          SELECT ${accountId}, ${loginId}, ${displayName}, ${memo}, ${passwordHash}, room_id
          FROM free RETURNING account_id, room_id
        ), upd AS (
          UPDATE kv SET value = jsonb_set(
            jsonb_set(value, ARRAY['rooms'], COALESCE(value -> 'rooms', '{}'::jsonb), true),
            ARRAY['rooms', (SELECT room_id FROM ins)], ${JSON.stringify(room)}::jsonb, true)
          WHERE key = ${STATE_KEY} AND EXISTS (SELECT 1 FROM ins)
          RETURNING value
        )
        SELECT account_id, room_id FROM ins`,
    ]);
    const rows = results[1];
    if (!rows.length) return { error: 'no-vacancy' };
    return { account: await this.getAccountById(rows[0].account_id) };
  }

  // Googleログイン用: 家なしアカウントを作る (家は地図で選んで取得)。
  // パスワードは使えないランダム値のハッシュ相当を入れ、ID/passでは入れない。
  async createAccountWithoutRoom({ displayName, loginId }) {
    await this.ensure();
    const accountId = randomUUID();
    await this.sql`INSERT INTO accounts
      (account_id, login_id, display_name, memo, password_hash, room_id)
      VALUES (${accountId}, ${loginId}, ${displayName}, 'Googleログイン',
        ${'disabled:' + hashToken(randomUUID())}, NULL)`;
    return { account: await this.getAccountById(accountId) };
  }
  // 空き家を1つ取得する。同時取得はロックで直列化し、後から確定した側へ
  // room-taken を返す。1アカウント1家。
  async claimRoom(accountId, roomId) {
    await this.ensure();
    const sql = this.sql;
    const account = await this.getAccountById(accountId);
    if (!account) return { error: 'account-not-found' };
    if (account.status !== 'active') return { error: 'account-not-active' };
    if (account.roomId) return { error: 'already-has-room', roomId: account.roomId };
    const state = (await this.getState()).state;
    const existing = (state.rooms || {})[roomId];
    const owner = houseOwnerName(account,
      await this.getProfile('account:' + accountId));
    const houseName = owner ? owner + 'の家' : '新しい家';
    const space = existing && !existing.occupied
      ? { ...clone(existing), occupied: true, owner,
          name: houseName, sign: houseName }
      : defaultSpace(houseName, owner, true);
    const results = await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtext('gallery-room-allocation'))`,
      sql`WITH free AS (
          SELECT 1 WHERE NOT EXISTS (
              SELECT 1 FROM accounts a
              WHERE a.room_id = ${roomId} AND a.status <> 'released')
            AND COALESCE((
              SELECT (kv.value -> 'rooms' -> ${roomId} ->> 'occupied')::boolean
              FROM kv WHERE kv.key = ${STATE_KEY}), false) = false
        ), upd AS (
          UPDATE accounts SET room_id = ${roomId}, updated_at = now()
          WHERE account_id = ${accountId} AND room_id IS NULL
            AND status = 'active' AND EXISTS (SELECT 1 FROM free)
          RETURNING account_id
        ), kvupd AS (
          UPDATE kv SET value = jsonb_set(
            jsonb_set(value, ARRAY['rooms'], COALESCE(value -> 'rooms', '{}'::jsonb), true),
            ARRAY['rooms', ${roomId}], ${JSON.stringify(space)}::jsonb, true)
          WHERE key = ${STATE_KEY} AND EXISTS (SELECT 1 FROM upd)
          RETURNING value
        )
        SELECT account_id FROM upd`,
    ]);
    if (!results[1].length) {
      const fresh = await this.getAccountById(accountId);
      if (fresh && fresh.roomId) {
        return { error: 'already-has-room', roomId: fresh.roomId };
      }
      return { error: 'room-taken' };
    }
    return { account: await this.getAccountById(accountId), roomId };
  }
  // BAN: 家を取り上げて空き家に戻し、設定をクリアする。解除しても戻らない。
  async setBan(accountId, banned, reason, actor) {
    await this.ensure();
    if (banned) {
      const before = await this.getAccountById(accountId);
      const roomId = before ? before.roomId : null;
      const cleared = roomId ? defaultSpace('部屋' + roomId, '', false) : null;
      const sql = this.sql;
      const queries = [
        sql`SELECT pg_advisory_xact_lock(hashtext('gallery-room-allocation'))`,
        sql`UPDATE accounts SET status = 'banned',
          ban_reason = ${String(reason || '').slice(0, 500)},
          banned_at = now(), banned_by = ${String(actor || '').slice(0, 120)},
          released_room_id = ${roomId}, room_id = NULL,
          updated_at = now() WHERE account_id = ${accountId}`,
      ];
      if (roomId) {
        queries.push(sql`UPDATE kv SET value = jsonb_set(
          jsonb_set(value, ARRAY['rooms'], COALESCE(value -> 'rooms', '{}'::jsonb), true),
          ARRAY['rooms', ${roomId}], ${JSON.stringify(cleared)}::jsonb, true)
          WHERE key = ${STATE_KEY}`);
      }
      await sql.transaction(queries);
      await this.revokeUserSessions('account:' + accountId,
        { reason: 'account-suspended' });
      const after = await this.getAccountById(accountId);
      if (after) after.takenRoomId = roomId;
      return after;
    } else {
      await this.sql`UPDATE accounts SET status = 'active', ban_reason = '',
        banned_at = NULL, banned_by = '', updated_at = now()
        WHERE account_id = ${accountId} AND status = 'banned'`;
    }
    return this.getAccountById(accountId);
  }

  // データ削除要求: 家を空き家に戻して設定クリア、プロフィール・
  // セッション・MCPトークン・連携・アカウントを削除する。
  async deleteAccountData(accountId) {
    await this.ensure();
    const account = await this.getAccountById(accountId);
    if (!account) return { deleted: false };
    const roomId = account.roomId;
    const cleared = roomId ? defaultSpace('部屋' + roomId, '', false) : null;
    const sql = this.sql;
    const queries = [
      sql`SELECT pg_advisory_xact_lock(hashtext('gallery-room-allocation'))`,
      sql`DELETE FROM mcp_tokens WHERE account_id = ${accountId}`,
      sql`DELETE FROM user_sessions WHERE account_id = ${accountId}`,
      sql`DELETE FROM user_profiles WHERE user_key = ${'account:' + accountId}`,
      sql`DELETE FROM presence WHERE account_hash = ${accountHashOf('account:' + accountId)}`,
      sql`DELETE FROM account_identities WHERE account_id = ${accountId}`,
      sql`DELETE FROM accounts WHERE account_id = ${accountId}`,
    ];
    if (roomId) {
      queries.push(sql`UPDATE kv SET value = jsonb_set(
        jsonb_set(value, ARRAY['rooms'], COALESCE(value -> 'rooms', '{}'::jsonb), true),
        ARRAY['rooms', ${roomId}], ${JSON.stringify(cleared)}::jsonb, true)
        WHERE key = ${STATE_KEY}`);
    }
    await sql.transaction(queries);
    return { deleted: true, roomId };
  }
  async recordDeletionRequest(code) {
    await this.ensure();
    await this.sql`INSERT INTO data_deletion_requests (code, status)
      VALUES (${code}, 'completed') ON CONFLICT (code) DO NOTHING`;
    return { code, status: 'completed' };
  }
  async getDeletionRequest(code) {
    await this.ensure();
    const rows = await this.sql`SELECT code, status, created_at
      FROM data_deletion_requests WHERE code = ${code}`;
    return rows.length
      ? { code: rows[0].code, status: rows[0].status, createdAt: rows[0].created_at }
      : null;
  }
  async updateAccountProfile(accountId, displayName, memo) {
    await this.ensure();
    const rows = await this.sql`UPDATE accounts
      SET display_name = ${displayName}, memo = ${memo}, updated_at = now()
      WHERE account_id = ${accountId} RETURNING account_id`;
    return rows.length ? this.getAccountById(accountId) : null;
  }
  async updateAccountPassword(accountId, passwordHash) {
    await this.ensure();
    await this.sql`UPDATE accounts SET password_hash = ${passwordHash},
      password_changed_at = now(), updated_at = now() WHERE account_id = ${accountId}`;
  }
  async touchLastLogin(accountId) {
    await this.ensure();
    await this.sql`UPDATE accounts SET last_login_at = now(), updated_at = now()
      WHERE account_id = ${accountId}`;
  }
  async setAccountStatus(accountId, status) {
    await this.ensure();
    const sql = this.sql;
    if (status === 'released') {
      const account = await this.getAccountById(accountId);
      if (!account) return null;
      const roomId = account.roomId;
      const cleared = roomId ? defaultSpace('部屋' + roomId, '', false) : null;
      const queries = [
        sql`SELECT pg_advisory_xact_lock(hashtext('gallery-room-allocation'))`,
        sql`UPDATE accounts SET status = 'released', released_room_id = ${roomId},
            room_id = NULL, updated_at = now() WHERE account_id = ${accountId}`,
        sql`DELETE FROM account_identities WHERE account_id = ${accountId}`,
        sql`UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'account-suspended'
            WHERE account_id = ${accountId} AND revoked_at IS NULL AND expires_at > now()`,
        sql`DELETE FROM presence WHERE account_hash = ${accountHashOf('account:' + accountId)}`,
      ];
      if (roomId) {
        queries.push(sql`UPDATE kv SET value = jsonb_set(
          jsonb_set(value, ARRAY['rooms'], COALESCE(value -> 'rooms', '{}'::jsonb), true),
          ARRAY['rooms', ${roomId}], ${JSON.stringify(cleared)}::jsonb, true)
          WHERE key = ${STATE_KEY}`);
      }
      await sql.transaction(queries);
      return this.getAccountById(accountId);
    }
    await this.sql`UPDATE accounts SET status = ${status}, updated_at = now()
      WHERE account_id = ${accountId}`;
    if (status === 'suspended') {
      await this.revokeUserSessions('account:' + accountId, { reason: 'account-suspended' });
    }
    return this.getAccountById(accountId);
  }
  async getIdentity(provider, subject) {
    await this.ensure();
    const rows = await this.sql`SELECT account_id, provider, subject
      FROM account_identities WHERE provider = ${provider} AND subject = ${subject}`;
    return rows.length
      ? { accountId: rows[0].account_id, provider: rows[0].provider, subject: rows[0].subject }
      : null;
  }
  async linkIdentity(accountId, provider, subject) {
    await this.ensure();
    try {
      const rows = await this.sql`INSERT INTO account_identities (provider, subject, account_id)
        VALUES (${provider}, ${subject}, ${accountId})
        ON CONFLICT DO NOTHING RETURNING account_id`;
      if (rows.length) return { ok: true };
    } catch (e) { /* 競合は下の確認で判定する */ }
    const existing = await this.getIdentity(provider, subject);
    if (existing && existing.accountId === accountId) return { ok: true, already: true };
    return { ok: false, error: 'identity-already-linked' };
  }
  async unlinkIdentity(accountId, provider) {
    await this.ensure();
    await this.sql`DELETE FROM account_identities
      WHERE account_id = ${accountId} AND provider = ${provider}`;
  }


  // 操作記録: 誰が・いつ・どのユーザーに何をしたか。スーパーユーザー専用画面用。
  // メールアドレスやパスワードは記録しない。
  async recordAudit({ actor, actorAccountId, action, account, detail, targetDisplayName }) {
    await this.ensure();
    await this.sql`INSERT INTO account_audit_log
      (actor, actor_account_id, action, target_account_id, target_login_id,
       target_display_name, detail)
      VALUES (${actor || 'superuser'}, ${actorAccountId || null}, ${action},
        ${account ? account.accountId : null},
        ${account ? account.loginId : null},
        ${targetDisplayName != null ? targetDisplayName : (account ? houseOwnerName(account, null) || null : null)},
        ${JSON.stringify(detail || {})}::jsonb)`;
  }
  async listAudit({ limit = 50, offset = 0, accountId = null } = {}) {
    await this.ensure();
    const lim = Math.min(200, Math.max(1, Math.trunc(limit) || 50));
    const off = Math.max(0, Math.trunc(offset) || 0);
    const rows = accountId
      ? await this.sql`SELECT id, actor, actor_account_id, action,
          target_account_id, target_login_id, target_display_name, detail, created_at
          FROM account_audit_log WHERE target_account_id = ${accountId}
          ORDER BY id DESC LIMIT ${lim} OFFSET ${off}`
      : await this.sql`SELECT id, actor, actor_account_id, action,
          target_account_id, target_login_id, target_display_name, detail, created_at
          FROM account_audit_log ORDER BY id DESC LIMIT ${lim} OFFSET ${off}`;
    const countRows = accountId
      ? await this.sql`SELECT count(*)::int AS n FROM account_audit_log
          WHERE target_account_id = ${accountId}`
      : await this.sql`SELECT count(*)::int AS n FROM account_audit_log`;
    return {
      total: countRows.length ? countRows[0].n : rows.length,
      entries: rows.map((r) => ({
        id: Number(r.id), actor: r.actor, actorAccountId: r.actor_account_id,
        action: r.action, targetAccountId: r.target_account_id,
        targetLoginId: r.target_login_id,
        targetDisplayName: r.target_display_name,
        detail: r.detail || {}, createdAt: r.created_at,
      })),
    };
  }
  // 部屋設定MCP用トークン。平文は保存せず sha256 ハッシュだけ持つ。
  // 有効期限はなし。失効させるまで使える。
  async createMcpToken({ accountId, superuser, label, scope }) {
    await this.ensure();
    const token = 'mcp_' + randomBytes(32).toString('base64url');
    const tokenId = randomUUID();
    const expires = '9999-12-31T00:00:00.000Z';
    // 常に有効なトークンは1つだけ。再発行で古いものは失効する。
    if (superuser === true) {
      await this.sql`UPDATE mcp_tokens SET revoked_at = now()
        WHERE is_superuser = true AND revoked_at IS NULL`;
    } else {
      await this.sql`UPDATE mcp_tokens SET revoked_at = now()
        WHERE account_id = ${accountId || null} AND revoked_at IS NULL`;
    }
    await this.sql`INSERT INTO mcp_tokens
      (token_id, token_hash, account_id, is_superuser, label, scope, expires_at)
      VALUES (${tokenId}, ${hashToken(token)}, ${accountId || null},
        ${superuser === true}, ${String(label || '').slice(0, 80)},
        ${scope === 'write' ? 'write' : 'read'}, ${expires}::timestamptz)`;
    return { token, tokenId, expiresAt: null,
      scope: scope === 'write' ? 'write' : 'read' };
  }
  async listMcpTokens() {
    await this.ensure();
    const rows = await this.sql`SELECT t.token_id, t.account_id, t.is_superuser,
        t.label, t.scope, t.expires_at, t.revoked_at, t.last_used_at, t.created_at,
        a.display_name, a.login_id
      FROM mcp_tokens t LEFT JOIN accounts a ON a.account_id = t.account_id
      ORDER BY t.created_at DESC LIMIT 200`;
    return rows.map((r) => ({
      tokenId: r.token_id, accountId: r.account_id,
      superuser: r.is_superuser === true, label: r.label, scope: r.scope,
      expiresAt: r.expires_at, revokedAt: r.revoked_at,
      lastUsedAt: r.last_used_at, createdAt: r.created_at,
      displayName: null, loginId: r.login_id || null, accountId: r.account_id,
    }));
  }
  async revokeMcpToken(tokenId) {
    await this.ensure();
    const rows = await this.sql`UPDATE mcp_tokens SET revoked_at = now()
      WHERE token_id = ${tokenId} AND revoked_at IS NULL RETURNING token_id`;
    return rows.length > 0;
  }
  async verifyMcpToken(token) {
    if (!token) return null;
    await this.ensure();
    const rows = await this.sql`SELECT token_id, account_id, is_superuser,
        label, scope, expires_at, revoked_at
      FROM mcp_tokens WHERE token_hash = ${hashToken(token)}`;
    if (!rows.length) return null;
    const r = rows[0];
    if (r.revoked_at) return null;
    // 既存トークンも期限切れで止めない
    await this.sql`UPDATE mcp_tokens SET last_used_at = now()
      WHERE token_id = ${r.token_id}`;
    return { tokenId: r.token_id, accountId: r.account_id,
      superuser: r.is_superuser === true, label: r.label, scope: r.scope,
      expiresAt: null };
  }
  // 家の再割り当て: 空き家へ移す。入居中の家は展示・BGMごと移し、旧家は空ける。
  // 解放済みアカウントは再割り当てで有効に戻る (家は新規)。
  async reassignAccountRoom(accountId, requestedRoomId) {
    await this.ensure();
    const sql = this.sql;
    const account = await this.getAccountById(accountId);
    if (!account) return { error: 'account-not-found' };
    const state = (await this.getState()).state;
    const accounts = await this.listAccounts();
    const taken = new Set(accounts
      .filter((a) => a.accountId !== accountId && a.roomId && a.status !== 'released')
      .map((a) => a.roomId));
    const isFree = (roomId) => roomId && roomId !== account.roomId &&
      !taken.has(roomId) &&
      !(state.rooms[roomId] && state.rooms[roomId].occupied);
    let roomId = requestedRoomId || null;
    if (roomId && !isFree(roomId)) return { error: 'room-not-vacant' };
    if (!roomId) {
      for (let n = 1; n <= 75; n++) {
        if (isFree(pad2(n))) { roomId = pad2(n); break; }
      }
    }
    if (!roomId) return { error: 'no-vacancy' };
    const fromRoomId = account.roomId;
    const owner = houseOwnerName(account,
      await this.getProfile('account:' + accountId));
    const moving = fromRoomId && state.rooms[fromRoomId]
      ? clone(state.rooms[fromRoomId])
      : defaultSpace(owner ? owner + 'の部屋' : '新しい家', owner, true);
    moving.occupied = true;
    moving.owner = owner;
    const queries = [
      sql`SELECT pg_advisory_xact_lock(hashtext('gallery-room-allocation'))`,
      sql`UPDATE accounts SET room_id = ${roomId}, released_room_id = NULL,
          status = CASE WHEN status = 'released' THEN 'active' ELSE status END,
          updated_at = now() WHERE account_id = ${accountId}`,
      sql`UPDATE kv SET value = jsonb_set(
        jsonb_set(value, ARRAY['rooms'], COALESCE(value -> 'rooms', '{}'::jsonb), true),
        ARRAY['rooms', ${roomId}], ${JSON.stringify(moving)}::jsonb, true)
        WHERE key = ${STATE_KEY}`,
    ];
    if (fromRoomId) {
      queries.push(sql`UPDATE kv SET value = jsonb_set(
        value, ARRAY['rooms', ${fromRoomId}],
        ${JSON.stringify(defaultSpace('部屋' + fromRoomId, '', false))}::jsonb, true)
        WHERE key = ${STATE_KEY}`);
    }
    await sql.transaction(queries);
    return { account: await this.getAccountById(accountId), fromRoomId, roomId };
  }

  async loginLocked(keys) {
    await this.ensure();
    const rows = await this.sql`SELECT attempt_key FROM login_attempts
      WHERE attempt_key = ANY(${keys}) AND locked_until > now()`;
    return rows.length > 0;
  }
  async recordLoginFailure(entries) {
    await this.ensure();
    const sql = this.sql;
    const queries = [sql`SELECT pg_advisory_xact_lock(hashtext(${'login:' + entries[0].key}))`];
    for (const e of entries) {
      queries.push(sql`
        INSERT INTO login_attempts (attempt_key, failures, window_start, locked_until, updated_at)
        VALUES (${e.key}, 1, now(), NULL, now())
        ON CONFLICT (attempt_key) DO UPDATE SET
          failures = CASE WHEN login_attempts.window_start < now() - interval '15 minutes'
                          THEN 1 ELSE login_attempts.failures + 1 END,
          window_start = CASE WHEN login_attempts.window_start < now() - interval '15 minutes'
                              THEN now() ELSE login_attempts.window_start END,
          locked_until = CASE
            WHEN (CASE WHEN login_attempts.window_start < now() - interval '15 minutes'
                       THEN 1 ELSE login_attempts.failures + 1 END) >= ${e.limit}
            THEN now() + interval '15 minutes' ELSE login_attempts.locked_until END,
          updated_at = now()`);
    }
    await sql.transaction(queries);
  }
  async clearLoginFailures(keys) {
    await this.ensure();
    await this.sql`DELETE FROM login_attempts WHERE attempt_key = ANY(${keys})`;
  }


  // 追従トークン: 置き換えられた旧セッション本人だけに発行する読み取り専用権限。
  // 操作・編集・プロフィール保存には使えない。期限12時間、同一アカウント最大3件。
  async issueFollowToken(userKey, accountId, presenceSessionId) {
    await this.ensure();
    const sql = this.sql;
    const token = randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + 12 * 3600 * 1000).toISOString();
    await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtext(${'follow:' + userKey}))`,
      sql`UPDATE follow_tokens SET revoked_at = now()
          WHERE user_key = ${userKey} AND revoked_at IS NULL
            AND presence_session_id = ${presenceSessionId || ''}`,
      sql`UPDATE follow_tokens SET revoked_at = now()
          WHERE token_hash IN (
            SELECT token_hash FROM follow_tokens
            WHERE user_key = ${userKey} AND revoked_at IS NULL AND expires_at > now()
            ORDER BY created_at DESC OFFSET 2)`,
      sql`INSERT INTO follow_tokens
          (token_hash, user_key, account_id, presence_session_id, expires_at, last_target_seen_at)
          VALUES (${hashToken(token)}, ${userKey}, ${accountId || null},
                  ${presenceSessionId || null}, ${expires}::timestamptz, now())`,
    ]);
    return token;
  }
  async revokeFollowToken(token) {
    await this.ensure();
    if (token) {
      await this.sql`UPDATE follow_tokens SET revoked_at = now()
        WHERE token_hash = ${hashToken(token)} AND revoked_at IS NULL`;
    }
  }
  async pollFollow(input, token) {
    await this.ensure();
    const sql = this.sql;
    const rows = await sql`SELECT user_key, account_id, expires_at, revoked_at,
        last_target_seen_at
      FROM follow_tokens WHERE token_hash = ${hashToken(token || '')}`;
    if (!rows.length || rows[0].revoked_at ||
        new Date(rows[0].expires_at).getTime() <= Date.now()) {
      return { ok: true, source: 'neon', follow: { status: 'invalid' },
        peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    const userKey = rows[0].user_key;
    const accountHash = accountHashOf(userKey);
    const sessions = await sql`SELECT 1 AS ok FROM user_sessions
      WHERE user_key = ${userKey} AND revoked_at IS NULL AND expires_at > now() LIMIT 1`;
    const targets = await sql`
      SELECT session_id, name, avatar, floor, x, z, yaw, moving,
             pitch, cam_yaw, cam_dist, first_person, touring, updated_at,
             emote_id, emote_started_at, seat_id,
             COALESCE(y, 0) AS y, COALESCE(zone, '') AS zone
      FROM presence WHERE account_hash = ${accountHash}
        AND updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')
      ORDER BY updated_at DESC LIMIT 1`;
    const targetRow = targets[0] || null;
    if (!sessions.length || (!targetRow && rows[0].last_target_seen_at &&
        Date.now() - new Date(rows[0].last_target_seen_at).getTime() > 20000)) {
      await this.revokeFollowToken(token);
      return { ok: true, source: 'neon',
        follow: { status: 'ended', reason: sessions.length ? 'disconnected' : 'logged-out' },
        peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    await sql`UPDATE follow_tokens SET last_poll_at = now(),
        last_target_seen_at = CASE WHEN ${targetRow !== null} THEN now()
                                   ELSE last_target_seen_at END
      WHERE token_hash = ${hashToken(token)}`;
    if (!targetRow) {
      return { ok: true, source: 'neon', follow: { status: 'waiting', target: null },
        peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    const target = {
      sessionId: targetRow.session_id, name: targetRow.name, avatar: targetRow.avatar,
      floor: targetRow.floor, x: targetRow.x, y: targetRow.y || 0, z: targetRow.z,
      zone: targetRow.zone || '', yaw: targetRow.yaw,
      moving: targetRow.moving, pitch: targetRow.pitch, camYaw: targetRow.cam_yaw,
      camDist: targetRow.cam_dist, firstPerson: targetRow.first_person,
      touring: targetRow.touring,
      emote: targetRow.emote_id ? {
        id: targetRow.emote_id,
        startedAt: Number(targetRow.emote_started_at) || 0,
        seatId: targetRow.seat_id || null,
      } : null,
    };
    const peers = await sql`
      SELECT session_id, name, avatar, floor, x, z, yaw, moving,
             emote_id, emote_started_at, seat_id,
             COALESCE(y, 0) AS y, COALESCE(zone, '') AS zone FROM presence
      WHERE session_id <> ${target.sessionId} AND floor = ${target.floor}
        AND COALESCE(zone, '') = ${target.zone || ''}
        AND updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')
        AND account_hash IS DISTINCT FROM ${accountHash}
      ORDER BY updated_at DESC LIMIT 100`;
    const online = await sql`SELECT count(*)::int AS n FROM presence
      WHERE updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')`;
    const latest = await sql`SELECT COALESCE(max(id), 0)::bigint AS id FROM chat_messages`;
    const chats = input.lastChatId < 0 ? [] : await sql`
      SELECT id, session_id, name, text FROM chat_messages
      WHERE id > ${input.lastChatId} AND session_id <> ${target.sessionId}
        AND floor = ${target.floor} AND COALESCE(zone, '') = ${target.zone || ''}
        AND (x - ${target.x}) * (x - ${target.x}) + (z - ${target.z}) * (z - ${target.z})
            <= ${CHAT_RADIUS * CHAT_RADIUS}
        AND created_at > now() - interval '20 seconds'
      ORDER BY id ASC LIMIT 50`;
    return {
      ok: true, source: 'neon', follow: { status: 'active', target },
      peers: peers.map((pp) => ({
        sessionId: pp.session_id, name: pp.name, avatar: pp.avatar, floor: pp.floor,
        x: pp.x, y: pp.y || 0, z: pp.z, zone: pp.zone || '', yaw: pp.yaw, moving: pp.moving,
        emote: pp.emote_id ? { id: pp.emote_id, startedAt: Number(pp.emote_started_at) || 0, seatId: pp.seat_id || null } : null,
      })),
      chats: chats.map((c) => ({
        id: Number(c.id), sessionId: c.session_id, name: c.name, text: c.text,
      })),
      latestChatId: Number(latest[0].id), online: online[0].n,
      chatAccepted: false, chatRejected: input.chatText ? 'follow-readonly' : '',
    };
  }
  async deletePresence(sessionId) {
    await this.ensure();
    await this.sql`DELETE FROM presence WHERE session_id = ${sessionId}`;
  }
  async pollPresence(input, auth) {
    await this.ensure();
    const accountHash = auth ? auth.accountHash : null;
    const userKey = auth ? auth.userKey : null;
    const sql = this.sql;
    if (input.leave) {
      await sql`DELETE FROM presence WHERE session_id = ${input.sessionId}`;
      return { ok: true, source: 'neon', peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    // 座席占有: 同じ椅子に他の人が座っていたら座位を外す (重ならない)
    if (input.emote && input.emote.seatId) {
      const holders = await sql`SELECT session_id FROM presence
        WHERE seat_id = ${input.emote.seatId}
          AND session_id <> ${input.sessionId}
          AND updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')
        LIMIT 1`;
      if (holders.length) input.emote = { ...input.emote, seatId: null };
    }
    const queries = [];
    if (accountHash) {
      // 同一アカウントの旧アバターを即消す (12秒残さない)
      queries.push(sql`DELETE FROM presence
        WHERE account_hash = ${accountHash} AND session_id <> ${input.sessionId}`);
    }
    queries.push(sql`INSERT INTO presence
      (session_id, name, avatar, floor, x, z, yaw, moving, account_hash,
       pitch, cam_yaw, cam_dist, first_person, touring, y, zone,
       emote_id, emote_started_at, seat_id, updated_at)
      VALUES (${input.sessionId}, ${input.name}, ${JSON.stringify(input.avatar)}::jsonb,
              ${input.floor}, ${input.x}, ${input.z}, ${input.yaw}, ${input.moving},
              ${accountHash || null}, ${input.pitch}, ${input.camYaw}, ${input.camDist},
              ${input.firstPerson}, ${input.touring}, ${input.y || 0}, ${input.zone || ''},
              ${input.emote ? input.emote.id : null},
              ${input.emote ? input.emote.startedAt : null},
              ${input.emote ? input.emote.seatId : null}, now())
      ON CONFLICT (session_id) DO UPDATE SET
        name = EXCLUDED.name, avatar = EXCLUDED.avatar, floor = EXCLUDED.floor,
        x = EXCLUDED.x, y = EXCLUDED.y, z = EXCLUDED.z, zone = EXCLUDED.zone,
        yaw = EXCLUDED.yaw,
        moving = EXCLUDED.moving, account_hash = EXCLUDED.account_hash,
        pitch = EXCLUDED.pitch, cam_yaw = EXCLUDED.cam_yaw, cam_dist = EXCLUDED.cam_dist,
        first_person = EXCLUDED.first_person, touring = EXCLUDED.touring,
        emote_id = EXCLUDED.emote_id,
        emote_started_at = EXCLUDED.emote_started_at,
        seat_id = EXCLUDED.seat_id,
        updated_at = now()`);
    if (Math.random() < 0.1) {
      queries.push(sql`DELETE FROM presence
        WHERE updated_at < now() - (${PRESENCE_DELETE_SEC} * interval '1 second')`);
      queries.push(sql`DELETE FROM chat_messages WHERE created_at < now() - interval '1 hour'`);
    }
    let chatIndex = -1;
    if (input.chatText) {
      chatIndex = queries.length;
      queries.push(sql`
        INSERT INTO chat_messages (session_id, name, text, floor, x, z, zone)
        SELECT ${input.sessionId}, ${input.name}, ${input.chatText},
               ${input.floor}, ${input.x}, ${input.z}, ${input.zone || ''}
        WHERE NOT EXISTS (
          SELECT 1 FROM chat_messages WHERE session_id = ${input.sessionId}
            AND created_at > now() - (${CHAT_MIN_INTERVAL_MS} * interval '1 millisecond'))
          AND (SELECT count(*) FROM chat_messages WHERE session_id = ${input.sessionId}
               AND created_at > now() - interval '60 seconds') < ${CHAT_MAX_PER_MINUTE}
        RETURNING id`);
    }
    const peersIndex = queries.length;
    queries.push(sql`
      SELECT session_id, name, avatar, floor, x, z, yaw, moving,
             emote_id, emote_started_at, seat_id,
             COALESCE(y, 0) AS y, COALESCE(zone, '') AS zone FROM presence
      WHERE session_id <> ${input.sessionId} AND floor = ${input.floor}
        AND COALESCE(zone, '') = ${input.zone || ''}
        AND updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')
        AND (${accountHash || null}::text IS NULL OR account_hash IS DISTINCT FROM ${accountHash || null})
      ORDER BY updated_at DESC LIMIT 100`);
    const onlineIndex = queries.length;
    queries.push(sql`SELECT count(*)::int AS n FROM presence
      WHERE updated_at > now() - (${PRESENCE_VISIBLE_SEC} * interval '1 second')`);
    const latestIndex = queries.length;
    queries.push(sql`SELECT COALESCE(max(id), 0)::bigint AS id FROM chat_messages`);
    let chatsIndex = -1;
    if (input.lastChatId >= 0) {
      chatsIndex = queries.length;
      queries.push(sql`
        SELECT id, session_id, name, text FROM chat_messages
        WHERE id > ${input.lastChatId} AND session_id <> ${input.sessionId}
          AND floor = ${input.floor} AND COALESCE(zone, '') = ${input.zone || ''}
          AND (x - ${input.x}) * (x - ${input.x}) + (z - ${input.z}) * (z - ${input.z})
              <= ${CHAT_RADIUS * CHAT_RADIUS}
          AND created_at > now() - interval '20 seconds'
        ORDER BY id ASC LIMIT 50`);
    }
    const followersIndex = queries.length;
    queries.push(sql`SELECT count(*)::int AS n FROM follow_tokens
      WHERE ${userKey || null}::text IS NOT NULL AND user_key = ${userKey || ''}
        AND revoked_at IS NULL AND expires_at > now()
        AND last_poll_at > now() - interval '10 seconds'`);
    const results = await sql.transaction(queries);
    const chatAccepted = chatIndex >= 0 && results[chatIndex].length > 0;
    return {
      ok: true, source: 'neon',
      followers: results[followersIndex][0].n,
      peers: results[peersIndex].map((p) => ({
        sessionId: p.session_id, name: p.name, avatar: p.avatar, floor: p.floor,
        x: p.x, y: p.y || 0, z: p.z, zone: p.zone || '', yaw: p.yaw, moving: p.moving,
        emote: p.emote_id ? { id: p.emote_id, startedAt: Number(p.emote_started_at) || 0, seatId: p.seat_id || null } : null,
      })),
      chats: (chatsIndex >= 0 ? results[chatsIndex] : []).map((c) => ({
        id: Number(c.id), sessionId: c.session_id, name: c.name, text: c.text,
      })),
      latestChatId: Number(results[latestIndex][0].id),
      online: results[onlineIndex][0].n,
      chatAccepted,
      chatRejected: input.chatText && !chatAccepted ? 'rate-limit' : '',
    };
  }
}

/* ---------------- メモリ実装 (ローカル確認・テスト専用) ---------------- */
class MemoryStore {
  constructor() {
    this.kind = 'memory';
    this.state = seedState();
    this.profiles = new Map();
    this.sessions = new Map(); // tokenHash -> session
    this.accounts = new Map();
    this.identities = new Map(); // provider:subject -> identity
    this.attempts = new Map();
    this.presence = new Map();
    this.chats = [];
    this.nextChatId = 1;
    this.followTokens = new Map();
    this.auditLog = [];
    this.nextAuditId = 1;
    this.mcpTokens = new Map(); // tokenHash -> record (平文なし)
    this.previewCache = new Map(); // urlHash -> {url, contentType, dataBase64, fetchedAt}
  }
  async ensure() {}
  async getState() {
    return { state: stripPersonal(clone(this.state)), source: 'memory', database: true };
  }
  async putSpace(kind, id, space) {
    const section = kind === 'room' ? 'rooms' : 'booths';
    if (!this.state[section]) this.state[section] = {};
    space = mergePreservedSpace(this.state[section][id], space);
    if (kind === 'room' && !space.building) space.building = { v: 1, floors: 1, upper: {} };
    if (kind === 'room' && !space.exterior) space.exterior = sanitizeExterior(null);
    if (!space.interior) space.interior = sanitizeInterior(null);
    this.state[section][id] = clone(space);
    this.state.rev = (Number(this.state.rev) || 0) + 1;
    return stripPersonal(clone(this.state));
  }
  // 個別OGP画像だけを差し替える (/api/ogp からの登録専用)。
  async setRoomOgpImage(id, dataUrl, hash) {
    if (!this.state.rooms || !this.state.rooms[id]) return null;
    this.state.rooms[id] = { ...this.state.rooms[id],
      ogpImage: String(dataUrl || ''), ogpHash: cleanOgpHash(hash) };
    this.state.rev = (Number(this.state.rev) || 0) + 1;
    return stripPersonal(clone(this.state));
  }
  // 展示プレビュー画像キャッシュ (NeonStore と同じ形・同じ掃除ルール)。
  async getPreviewCache(urlHash) {
    const e = this.previewCache.get(urlHash);
    return e ? { ...e } : null;
  }
  async putPreviewCache(entry) {
    this.previewCache.set(entry.urlHash, {
      url: entry.url, contentType: entry.contentType,
      dataBase64: entry.dataBase64, fetchedAt: entry.fetchedAt || Date.now(),
    });
    const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
    for (const [k, v] of this.previewCache) {
      if (v.fetchedAt < cutoff) this.previewCache.delete(k);
    }
    if (this.previewCache.size > 300) {
      const byAge = [...this.previewCache.entries()]
        .sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
      for (const [k] of byAge.slice(300)) this.previewCache.delete(k);
    }
  }
  async getStateRev() { return Number(this.state.rev) || 0; }
  async getProfile(userKey) {
    const p = this.profiles.get(userKey);
    return p ? clone(p) : null;
  }
  async listProfiles() {
    return new Map([...this.profiles].map(([k, v]) => [k, clone(v)]));
  }
  async putProfile(userKey, profile) { this.profiles.set(userKey, clone(profile)); }

  async createSession({ userKey, superuser, accountId, token }) {
    const now = Date.now();
    for (const s of this.sessions.values()) {
      if (s.userKey === userKey && !s.revokedAt && s.expiresAt > now) {
        s.revokedAt = now; s.revokeReason = 'replaced';
      }
    }
    for (const [k, s] of this.sessions) {
      if (s.expiresAt <= now - 7 * 24 * 3600 * 1000 ||
          (s.revokedAt && s.revokedAt < now - 7 * 24 * 3600 * 1000)) this.sessions.delete(k);
    }
    this.sessions.set(hashToken(token), {
      userKey, accountId: accountId || null, superuser: superuser === true,
      expiresAt: now + SESSION_DAYS * 24 * 3600 * 1000, revokedAt: null, revokeReason: null,
    });
    const hash = accountHashOf(userKey);
    for (const [id, p] of this.presence) if (p.accountHash === hash) this.presence.delete(id);
    return token;
  }
  accountView(a, includeHash) {
    if (!a) return null;
    const out = {
      accountId: a.accountId, loginId: a.loginId, displayName: a.displayName,
      memo: a.memo, roomId: a.roomId, releasedRoomId: a.releasedRoomId,
      status: a.status,
      googleLinked: [...this.identities.values()]
        .some((i) => i.accountId === a.accountId && i.provider === 'Google'),
      facebookLinked: [...this.identities.values()]
        .some((i) => i.accountId === a.accountId && i.provider === 'Facebook'),
      banReason: a.banReason || '', bannedAt: a.bannedAt || null,
      bannedBy: a.bannedBy || '',
      createdAt: a.createdAt, lastLoginAt: a.lastLoginAt,
      passwordChangedAt: a.passwordChangedAt,
    };
    if (includeHash) out.passwordHash = a.passwordHash;
    return out;
  }
  async getSession(token) {
    if (!token) return { status: 'invalid' };
    // ローカル確認専用のスーパーユーザー入口 (Vercel上では無効)
    if (!process.env.VERCEL && process.env.GALLERY_LOCAL_SUPERUSER_TOKEN &&
        token === process.env.GALLERY_LOCAL_SUPERUSER_TOKEN) {
      return { status: 'valid', userKey: 'local:superuser', superuser: true, account: null };
    }
    const s = this.sessions.get(hashToken(token));
    if (!s) return { status: 'invalid' };
    const account = s.accountId ? this.accountView(this.accounts.get(s.accountId), false) : null;
    const base = { userKey: s.userKey, superuser: s.superuser, account };
    if (s.revokedAt) {
      const reason = ['replaced', 'credentials-changed', 'account-suspended'].includes(s.revokeReason)
        ? s.revokeReason : 'invalid';
      return { status: reason, ...base };
    }
    if (s.expiresAt <= Date.now()) return { status: 'expired', ...base };
    if (account && account.status === 'banned') return { status: 'account-banned', ...base };
    if (account && account.status !== 'active') return { status: 'account-suspended', ...base };
    // スライディング延長 (NeonStore.extendSessionExpiry と同じ条件)
    const now = Date.now();
    if (s.expiresAt - now < SESSION_RENEW_WITHIN_MS) {
      s.expiresAt = now + SESSION_DAYS * DAY_MS;
    }
    return { status: 'valid', ...base };
  }
  async revokeSession(token) { if (token) this.sessions.delete(hashToken(token)); }
  async revokeUserSessions(userKey, { exceptToken, reason } = {}) {
    const now = Date.now();
    const exceptHash = exceptToken ? hashToken(exceptToken) : '';
    for (const [k, s] of this.sessions) {
      if (s.userKey === userKey && !s.revokedAt && s.expiresAt > now && k !== exceptHash) {
        s.revokedAt = now; s.revokeReason = reason || 'replaced';
      }
    }
    if (!exceptToken) {
      const hash = accountHashOf(userKey);
      for (const [id, p] of this.presence) if (p.accountHash === hash) this.presence.delete(id);
    }
  }

  async getAccountByLoginId(loginId) {
    for (const a of this.accounts.values()) {
      if (a.loginId === loginId) return this.accountView(a, true);
    }
    return null;
  }
  async getAccountById(accountId) {
    return this.accountView(this.accounts.get(accountId), true);
  }
  async listAccounts() {
    return [...this.accounts.values()].map((a) => this.accountView(a, false));
  }
  async issueAccount({ displayName, memo, loginId, passwordHash }) {
    // await を挟まないため同時発行でも同じ部屋を二重割り当てしない
    for (const a of this.accounts.values()) {
      if (a.loginId === loginId) {
        const e = new Error('login-id-taken'); e.code = '23505'; throw e;
      }
    }
    let roomId = null;
    for (let n = 1; n <= 75; n++) {
      const id = pad2(n);
      const taken = [...this.accounts.values()]
        .some((a) => a.roomId === id && a.status !== 'released');
      const occupied = this.state.rooms[id] && this.state.rooms[id].occupied;
      if (!taken && !occupied) { roomId = id; break; }
    }
    if (!roomId) return { error: 'no-vacancy' };
    const now = new Date().toISOString();
    const account = {
      accountId: randomUUID(), loginId, displayName, memo, passwordHash,
      roomId, releasedRoomId: null, status: 'active',
      createdAt: now, lastLoginAt: null, passwordChangedAt: now,
    };
    this.accounts.set(account.accountId, account);
    this.state.rooms[roomId] = defaultSpace(displayName + 'の部屋', displayName, true);
    return { account: this.accountView(account, false) };
  }

  async createAccountWithoutRoom({ displayName, loginId }) {
    for (const a of this.accounts.values()) {
      if (a.loginId === loginId) {
        const e = new Error('login-id-taken'); e.code = '23505'; throw e;
      }
    }
    const now = new Date().toISOString();
    const account = {
      accountId: randomUUID(), loginId, displayName, memo: 'Googleログイン',
      passwordHash: 'disabled:' + hashToken(randomUUID()),
      roomId: null, releasedRoomId: null, status: 'active',
      banReason: '', bannedAt: null, bannedBy: '',
      createdAt: now, lastLoginAt: null, passwordChangedAt: now,
    };
    this.accounts.set(account.accountId, account);
    return { account: this.accountView(account, false) };
  }
  async claimRoom(accountId, roomId) {
    // await を挟まないため同時取得でも二重割り当てしない
    const a = this.accounts.get(accountId);
    if (!a) return { error: 'account-not-found' };
    if (a.status !== 'active') return { error: 'account-not-active' };
    if (a.roomId) return { error: 'already-has-room', roomId: a.roomId };
    const taken = [...this.accounts.values()]
      .some((x) => x.roomId === roomId && x.status !== 'released');
    const existing = this.state.rooms[roomId];
    if (taken || (existing && existing.occupied)) return { error: 'room-taken' };
    const owner = houseOwnerName(a, this.profiles.get('account:' + accountId));
    const houseName = owner ? owner + 'の家' : '新しい家';
    a.roomId = roomId;
    this.state.rooms[roomId] = existing
      ? { ...clone(existing), occupied: true, owner,
          name: houseName, sign: houseName }
      : defaultSpace(houseName, owner, true);
    return { account: this.accountView(a, false), roomId };
  }
  async setBan(accountId, banned, reason, actor) {
    const a = this.accounts.get(accountId);
    if (!a) return null;
    if (banned) {
      const takenRoomId = a.roomId;
      a.status = 'banned';
      a.banReason = String(reason || '').slice(0, 500);
      a.bannedAt = new Date().toISOString();
      a.bannedBy = String(actor || '').slice(0, 120);
      a.releasedRoomId = takenRoomId;
      a.roomId = null;
      if (takenRoomId) {
        this.state.rooms[takenRoomId] =
          defaultSpace('部屋' + takenRoomId, '', false);
      }
      await this.revokeUserSessions('account:' + accountId,
        { reason: 'account-suspended' });
      const view = this.accountView(a, false);
      view.takenRoomId = takenRoomId;
      return view;
    } else if (a.status === 'banned') {
      a.status = 'active'; a.banReason = ''; a.bannedAt = null; a.bannedBy = '';
    }
    return this.accountView(a, false);
  }

  async deleteAccountData(accountId) {
    const a = this.accounts.get(accountId);
    if (!a) return { deleted: false };
    const roomId = a.roomId;
    if (roomId) {
      this.state.rooms[roomId] = defaultSpace('部屋' + roomId, '', false);
    }
    for (const [k, v] of this.mcpTokens) {
      if (v.accountId === accountId) this.mcpTokens.delete(k);
    }
    for (const [k, v] of this.sessions) {
      if (v.accountId === accountId) this.sessions.delete(k);
    }
    this.profiles.delete('account:' + accountId);
    for (const [k, v] of this.identities) {
      if (v.accountId === accountId) this.identities.delete(k);
    }
    this.accounts.delete(accountId);
    return { deleted: true, roomId };
  }
  async recordDeletionRequest(code) {
    if (!this.deletionRequests) this.deletionRequests = new Map();
    if (!this.deletionRequests.has(code)) {
      this.deletionRequests.set(code,
        { code, status: 'completed', createdAt: new Date().toISOString() });
    }
    return this.deletionRequests.get(code);
  }
  async getDeletionRequest(code) {
    return (this.deletionRequests && this.deletionRequests.get(code)) || null;
  }
  async updateAccountProfile(accountId, displayName, memo) {
    const a = this.accounts.get(accountId);
    if (!a) return null;
    a.displayName = displayName; a.memo = memo;
    return this.accountView(a, false);
  }
  async updateAccountPassword(accountId, passwordHash) {
    const a = this.accounts.get(accountId);
    if (a) { a.passwordHash = passwordHash; a.passwordChangedAt = new Date().toISOString(); }
  }
  async touchLastLogin(accountId) {
    const a = this.accounts.get(accountId);
    if (a) a.lastLoginAt = new Date().toISOString();
  }
  async setAccountStatus(accountId, status) {
    const a = this.accounts.get(accountId);
    if (!a) return null;
    if (status === 'released') {
      const roomId = a.roomId;
      a.status = 'released'; a.releasedRoomId = roomId; a.roomId = null;
      for (const [k, i] of this.identities) if (i.accountId === accountId) this.identities.delete(k);
      await this.revokeUserSessions('account:' + accountId, { reason: 'account-suspended' });
      if (roomId) this.state.rooms[roomId] = defaultSpace('部屋' + roomId, '', false);
      return this.accountView(a, false);
    }
    a.status = status;
    if (status === 'suspended') {
      await this.revokeUserSessions('account:' + accountId, { reason: 'account-suspended' });
    }
    return this.accountView(a, false);
  }
  async getIdentity(provider, subject) {
    return this.identities.get(provider + ':' + subject) || null;
  }
  async linkIdentity(accountId, provider, subject) {
    const key = provider + ':' + subject;
    const existing = this.identities.get(key);
    if (existing) {
      return existing.accountId === accountId
        ? { ok: true, already: true } : { ok: false, error: 'identity-already-linked' };
    }
    for (const i of this.identities.values()) {
      if (i.accountId === accountId && i.provider === provider) {
        return { ok: false, error: 'identity-already-linked' };
      }
    }
    this.identities.set(key, { accountId, provider, subject });
    return { ok: true };
  }
  async unlinkIdentity(accountId, provider) {
    for (const [k, i] of this.identities) {
      if (i.accountId === accountId && i.provider === provider) this.identities.delete(k);
    }
  }


  async recordAudit({ actor, actorAccountId, action, account, detail, targetDisplayName }) {
    this.auditLog.push({
      id: this.nextAuditId++, actor: actor || 'superuser',
      actorAccountId: actorAccountId || null, action,
      targetAccountId: account ? account.accountId : null,
      targetLoginId: account ? account.loginId : null,
      targetDisplayName: targetDisplayName != null ? targetDisplayName : (account ? houseOwnerName(account, null) || null : null),
      detail: detail || {}, createdAt: new Date().toISOString(),
    });
  }
  async listAudit({ limit = 50, offset = 0, accountId = null } = {}) {
    const lim = Math.min(200, Math.max(1, Math.trunc(limit) || 50));
    const off = Math.max(0, Math.trunc(offset) || 0);
    const all = this.auditLog
      .filter((e) => !accountId || e.targetAccountId === accountId)
      .slice().reverse();
    return { total: all.length, entries: clone(all.slice(off, off + lim)) };
  }
  async createMcpToken({ accountId, superuser, label, scope }) {
    const token = 'mcp_' + randomBytes(32).toString('base64url');
    const tokenId = randomUUID();
    const expiresAt = null;
    for (const old of this.mcpTokens.values()) {
      if (!old.revokedAt && (superuser === true
        ? old.superuser : old.accountId === (accountId || null))) {
        old.revokedAt = new Date().toISOString();
      }
    }
    const rec = { tokenId, accountId: accountId || null,
      superuser: superuser === true, label: String(label || '').slice(0, 80),
      scope: scope === 'write' ? 'write' : 'read', expiresAt,
      revokedAt: null, lastUsedAt: null, createdAt: new Date().toISOString() };
    this.mcpTokens.set(hashToken(token), rec);
    return { token, tokenId, expiresAt, scope: rec.scope };
  }
  async listMcpTokens() {
    return [...this.mcpTokens.values()].slice().reverse().map((r) => {
      const a = r.accountId ? this.accounts.get(r.accountId) : null;
      return { ...r, displayName: null,
        loginId: a ? a.loginId : null };
    });
  }
  async revokeMcpToken(tokenId) {
    for (const r of this.mcpTokens.values()) {
      if (r.tokenId === tokenId && !r.revokedAt) {
        r.revokedAt = new Date().toISOString();
        return true;
      }
    }
    return false;
  }
  async verifyMcpToken(token) {
    if (!token) return null;
    const r = this.mcpTokens.get(hashToken(token));
    if (!r || r.revokedAt) return null;
    r.lastUsedAt = new Date().toISOString();
    return { tokenId: r.tokenId, accountId: r.accountId,
      superuser: r.superuser, label: r.label, scope: r.scope,
      expiresAt: r.expiresAt };
  }
  async reassignAccountRoom(accountId, requestedRoomId) {
    const a = this.accounts.get(accountId);
    if (!a) return { error: 'account-not-found' };
    const taken = new Set([...this.accounts.values()]
      .filter((x) => x.accountId !== accountId && x.roomId && x.status !== 'released')
      .map((x) => x.roomId));
    const isFree = (roomId) => roomId && roomId !== a.roomId &&
      !taken.has(roomId) &&
      !(this.state.rooms[roomId] && this.state.rooms[roomId].occupied);
    let roomId = requestedRoomId || null;
    if (roomId && !isFree(roomId)) return { error: 'room-not-vacant' };
    if (!roomId) {
      for (let n = 1; n <= 75; n++) {
        if (isFree(pad2(n))) { roomId = pad2(n); break; }
      }
    }
    if (!roomId) return { error: 'no-vacancy' };
    const fromRoomId = a.roomId;
    const owner = houseOwnerName(a, this.profiles.get('account:' + accountId));
    const moving = fromRoomId && this.state.rooms[fromRoomId]
      ? clone(this.state.rooms[fromRoomId])
      : defaultSpace(owner ? owner + 'の部屋' : '新しい家', owner, true);
    moving.occupied = true;
    moving.owner = owner;
    this.state.rooms[roomId] = moving;
    if (fromRoomId) {
      this.state.rooms[fromRoomId] = defaultSpace('部屋' + fromRoomId, '', false);
    }
    a.roomId = roomId;
    a.releasedRoomId = null;
    if (a.status === 'released') a.status = 'active';
    return { account: this.accountView(a, false), fromRoomId, roomId };
  }

  async loginLocked(keys) {
    const now = Date.now();
    return keys.some((k) => {
      const a = this.attempts.get(k);
      return a && a.lockedUntil && a.lockedUntil > now;
    });
  }
  async recordLoginFailure(entries) {
    const now = Date.now();
    for (const e of entries) {
      let a = this.attempts.get(e.key);
      if (!a || a.windowStart < now - 15 * 60 * 1000) {
        a = { failures: 0, windowStart: now, lockedUntil: null };
      }
      a.failures += 1;
      if (a.failures >= e.limit) a.lockedUntil = now + 15 * 60 * 1000;
      this.attempts.set(e.key, a);
    }
  }
  async clearLoginFailures(keys) { keys.forEach((k) => this.attempts.delete(k)); }


  async issueFollowToken(userKey, accountId, presenceSessionId) {
    const now = Date.now();
    for (const f of this.followTokens.values()) {
      if (f.userKey === userKey && !f.revokedAt &&
          f.presenceSessionId === (presenceSessionId || null)) f.revokedAt = now;
    }
    const active = [...this.followTokens.values()]
      .filter((f) => f.userKey === userKey && !f.revokedAt && f.expiresAt > now)
      .sort((a, b) => b.createdAt - a.createdAt);
    active.slice(2).forEach((f) => { f.revokedAt = now; });
    const token = randomBytes(32).toString('base64url');
    this.followTokens.set(hashToken(token), {
      userKey, accountId: accountId || null,
      presenceSessionId: presenceSessionId || null,
      expiresAt: now + 12 * 3600 * 1000, lastPollAt: null,
      lastTargetSeenAt: now, revokedAt: null, createdAt: now,
    });
    return token;
  }
  async revokeFollowToken(token) {
    const f = token && this.followTokens.get(hashToken(token));
    if (f && !f.revokedAt) f.revokedAt = Date.now();
  }
  async pollFollow(input, token) {
    const now = Date.now();
    const f = token && this.followTokens.get(hashToken(token));
    if (!f || f.revokedAt || f.expiresAt <= now) {
      return { ok: true, source: 'memory', follow: { status: 'invalid' },
        peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    const accountHash = accountHashOf(f.userKey);
    const hasSession = [...this.sessions.values()]
      .some((x) => x.userKey === f.userKey && !x.revokedAt && x.expiresAt > now);
    const targetRow = [...this.presence.values()]
      .filter((pp) => pp.accountHash === accountHash &&
        now - pp.updatedAt <= PRESENCE_VISIBLE_SEC * 1000)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    if (!hasSession || (!targetRow && f.lastTargetSeenAt && now - f.lastTargetSeenAt > 20000)) {
      f.revokedAt = now;
      return { ok: true, source: 'memory',
        follow: { status: 'ended', reason: hasSession ? 'disconnected' : 'logged-out' },
        peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    f.lastPollAt = now;
    if (targetRow) f.lastTargetSeenAt = now;
    if (!targetRow) {
      return { ok: true, source: 'memory', follow: { status: 'waiting', target: null },
        peers: [], chats: [], latestChatId: input.lastChatId, online: 0 };
    }
    const target = {
      sessionId: targetRow.sessionId, name: targetRow.name, avatar: targetRow.avatar,
      floor: targetRow.floor, x: targetRow.x, y: targetRow.y || 0, z: targetRow.z,
      zone: targetRow.zone || '', yaw: targetRow.yaw,
      moving: targetRow.moving, pitch: targetRow.pitch, camYaw: targetRow.camYaw,
      camDist: targetRow.camDist, firstPerson: targetRow.firstPerson,
      touring: targetRow.touring, emote: targetRow.emote || null,
    };
    const visible = [...this.presence.values()]
      .filter((pp) => now - pp.updatedAt <= PRESENCE_VISIBLE_SEC * 1000);
    const peers = visible
      .filter((pp) => pp.sessionId !== target.sessionId && pp.floor === target.floor &&
        (pp.zone || '') === (target.zone || '') && pp.accountHash !== accountHash)
      .slice(0, 100)
      .map((pp) => ({
        sessionId: pp.sessionId, name: pp.name, avatar: pp.avatar, floor: pp.floor,
        x: pp.x, y: pp.y || 0, z: pp.z, zone: pp.zone || '', yaw: pp.yaw, moving: pp.moving,
        emote: pp.emote || null,
      }));
    const chats = input.lastChatId < 0 ? [] : this.chats
      .filter((c) => c.id > input.lastChatId && c.sessionId !== target.sessionId &&
        c.floor === target.floor && (c.zone || '') === (target.zone || '') &&
        now - c.createdAt < 20 * 1000 &&
        (c.x - target.x) ** 2 + (c.z - target.z) ** 2 <= CHAT_RADIUS * CHAT_RADIUS)
      .slice(0, 50)
      .map((c) => ({ id: c.id, sessionId: c.sessionId, name: c.name, text: c.text }));
    return {
      ok: true, source: 'memory', follow: { status: 'active', target },
      peers, chats,
      latestChatId: this.chats.length ? this.chats[this.chats.length - 1].id : 0,
      online: visible.length,
      chatAccepted: false, chatRejected: input.chatText ? 'follow-readonly' : '',
    };
  }
  async deletePresence(sessionId) { this.presence.delete(sessionId); }
  async pollPresence(input, auth) {
    const accountHash = auth ? auth.accountHash : null;
    const userKey = auth ? auth.userKey : null;
    const now = Date.now();
    if (input.leave) {
      this.presence.delete(input.sessionId);
      return { ok: true, source: 'memory', peers: [], chats: [], latestChatId: input.lastChatId, online: this.presence.size };
    }
    if (accountHash) {
      for (const [id, p] of this.presence) {
        if (p.accountHash === accountHash && id !== input.sessionId) this.presence.delete(id);
      }
    }
    if (input.emote && input.emote.seatId) {
      for (const [id, pp] of this.presence) {
        if (id !== input.sessionId && pp.emote && pp.emote.seatId === input.emote.seatId &&
            now - pp.updatedAt <= PRESENCE_VISIBLE_SEC * 1000) {
          input.emote = { ...input.emote, seatId: null };
          break;
        }
      }
    }
    this.presence.set(input.sessionId, { ...input, accountHash: accountHash || null, updatedAt: now });
    for (const [id, p] of this.presence) {
      if (now - p.updatedAt > PRESENCE_DELETE_SEC * 1000) this.presence.delete(id);
    }
    this.chats = this.chats.filter((c) => now - c.createdAt < 3600 * 1000);
    let chatAccepted = false;
    if (input.chatText) {
      const mine = this.chats.filter((c) => c.sessionId === input.sessionId);
      const last = mine.length ? mine[mine.length - 1].createdAt : 0;
      const recent = mine.filter((c) => now - c.createdAt < 60 * 1000).length;
      if (now - last >= CHAT_MIN_INTERVAL_MS && recent < CHAT_MAX_PER_MINUTE) {
        this.chats.push({
          id: this.nextChatId++, sessionId: input.sessionId, name: input.name,
          text: input.chatText, floor: input.floor, x: input.x, z: input.z,
          zone: input.zone || '', createdAt: now,
        });
        chatAccepted = true;
      }
    }
    const visible = [...this.presence.values()]
      .filter((p) => now - p.updatedAt <= PRESENCE_VISIBLE_SEC * 1000);
    const peers = visible
      .filter((p) => p.sessionId !== input.sessionId && p.floor === input.floor &&
        (p.zone || '') === (input.zone || '') &&
        (!accountHash || p.accountHash !== accountHash))
      .slice(0, 100)
      .map((p) => ({
        sessionId: p.sessionId, name: p.name, avatar: p.avatar, floor: p.floor,
        x: p.x, y: p.y || 0, z: p.z, zone: p.zone || '', yaw: p.yaw, moving: p.moving,
        emote: p.emote || null,
      }));
    const latestChatId = this.chats.length ? this.chats[this.chats.length - 1].id : 0;
    const chats = input.lastChatId < 0 ? [] : this.chats
      .filter((c) => c.id > input.lastChatId && c.sessionId !== input.sessionId &&
        c.floor === input.floor && (c.zone || '') === (input.zone || '') &&
        now - c.createdAt < 20 * 1000 &&
        (c.x - input.x) ** 2 + (c.z - input.z) ** 2 <= CHAT_RADIUS * CHAT_RADIUS)
      .slice(0, 50)
      .map((c) => ({ id: c.id, sessionId: c.sessionId, name: c.name, text: c.text }));
    const followers = userKey ? [...this.followTokens.values()]
      .filter((f) => f.userKey === userKey && !f.revokedAt && f.expiresAt > now &&
        f.lastPollAt && f.lastPollAt > now - 10000).length : 0;
    return {
      ok: true, source: 'memory', followers, peers, chats, latestChatId,
      online: visible.length, chatAccepted,
      chatRejected: input.chatText && !chatAccepted ? 'rate-limit' : '',
    };
  }
}

/* ---------------- ストア選択 ---------------- */
let cachedStore = null;
export async function getStore() {
  if (cachedStore) return cachedStore;
  const url = normalizeDatabaseUrl(process.env.DATABASE_URL);
  if (url) {
    const { neon } = await import('@neondatabase/serverless');
    cachedStore = new NeonStore(neon(url));
  } else if (process.env.VERCEL) {
    cachedStore = { kind: 'none' };
  } else {
    if (!globalThis.__galleryMemoryStore) globalThis.__galleryMemoryStore = new MemoryStore();
    cachedStore = globalThis.__galleryMemoryStore;
  }
  return cachedStore;
}
export function createMemoryStore() { return new MemoryStore(); }
