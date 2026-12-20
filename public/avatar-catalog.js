// アバター部品カタログとエモーション定義 (純粋データ)。
// ブラウザ・サーバー・テストで共有し、未知IDは既定へ戻す。
export const AVATAR_CATALOG = {
  gender: [['female', '女性'], ['male', '男性']],
  hairStyle: [['short', 'ショート'], ['bob', 'ボブ'], ['long', 'ロング'],
    ['twin', 'ツインテール'], ['ponytail', 'ポニーテール'], ['mohawk', 'モヒカン'],
    ['bun', 'お団子'], ['sidetail', 'サイドテール'],
    // 前髪各種 (ボブの長さで、前髪の切り口だけを変える)
    ['pattsunStraight', 'パッツン・まっすぐ'], ['pattsunRound', 'パッツン・丸み'],
    ['pattsunShort', '中央短め・左右長め'], ['pattsunDiagonal', '短め直線前髪'],
    ['pattsunSplit', '分け目前髪'],
    ['pattsunStraightShort', 'パッツン・まっすぐ（短髪）'],
    ['pattsunDiagonalReverse', '短め直線前髪・反対斜め']],
  topStyle: [['tshirt', 'Tシャツ'], ['hoodie', 'パーカー'], ['sailor', 'セーラー'],
    ['dress', 'ワンピース'], ['gown', 'ロングドレス'], ['cardigan', 'カーディガン'],
    ['denim', 'デニムジャケット'], ['sweater', 'セーター'], ['blouse', 'ブラウス'],
    ['overalls', 'オーバーオール'], ['suit', 'スーツ'], ['leather', '革ジャン'],
    ['kimono', '着物']],
  bottomType: [['longPants', '長ズボン'], ['widePants', 'ワイドパンツ'],
    ['leggings', 'レギンス'], ['shorts', '半ズボン'], ['miniSkirt', 'ミニスカート'],
    ['pleatedSkirt', 'プリーツスカート'], ['longSkirt', 'ロングスカート']],
  // 装備は部位ごとに独立した枠。頭・眼鏡・耳・首・持ち物を併用できる。
  headAccessory: [['none', 'なし'], ['bunnyWhite', 'うさみみ (白)'], ['bunnyPink', 'うさみみ (ピンク)'],
    ['catEars', '猫耳'], ['crown', '王冠'], ['cap', 'キャップ'], ['strawHat', '麦わら帽子'],
    ['knitHat', 'ニット帽'], ['ribbon', 'リボン'], ['flower', '花飾り'],
    ['headphones', 'ヘッドホン']],
  eyewear: [['none', 'なし'], ['glasses', '眼鏡'], ['sunglasses', 'サングラス']],
  earAccessory: [['none', 'なし'], ['earrings', 'イヤリング']],
  neckAccessory: [['none', 'なし'], ['necklace', 'ネックレス']],
  carryAccessory: [['none', 'なし'], ['bag', 'バッグ']],
  shoeType: [['sneaker', 'スニーカー'], ['boots', 'ブーツ'], ['heels', 'ヒール'],
    ['sandals', 'サンダル'], ['loafers', 'ローファー']],
  bodyType: [['slim', 'すらっと'], ['standard', 'ふつう'], ['soft', 'やわらか']],
};
export const AVATAR_DEFAULTS = {
  gender: 'female', hairStyle: 'bob', topStyle: 'hoodie',
  bottomType: 'longPants', headAccessory: 'none', eyewear: 'none',
  earAccessory: 'none', neckAccessory: 'none', carryAccessory: 'none',
  shoeType: 'sneaker', shoeColor: '#5a4a6a', bodyType: 'standard',
};
// 旧1枠 accessory の移行先。保存済みデータで付けていたものが消えないようにする。
export const ACCESSORY_SLOT_OF = {
  bunnyWhite: 'headAccessory', bunnyPink: 'headAccessory', catEars: 'headAccessory',
  crown: 'headAccessory', cap: 'headAccessory', strawHat: 'headAccessory',
  knitHat: 'headAccessory', ribbon: 'headAccessory', flower: 'headAccessory',
  headphones: 'headAccessory', glasses: 'eyewear', sunglasses: 'eyewear',
  earrings: 'earAccessory', necklace: 'neckAccessory', bag: 'carryAccessory',
};
export const ACCESSORY_SLOTS = ['headAccessory', 'eyewear', 'earAccessory',
  'neckAccessory', 'carryAccessory'];
export function normalizeAvatarCatalog(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const [field, options] of Object.entries(AVATAR_CATALOG)) {
    out[field] = options.some(([id]) => id === a[field])
      ? a[field] : AVATAR_DEFAULTS[field];
  }
  // 旧 accessory 1枠からの移行: 部位枠が未指定のときだけ該当部位へ移す。
  const legacySlot = ACCESSORY_SLOT_OF[a.accessory];
  if (legacySlot && a[legacySlot] === undefined) out[legacySlot] = a.accessory;
  // 旧クライアント互換: accessory には代表1件 (頭優先) を入れておく。
  out.accessory = ACCESSORY_SLOTS.map((f) => out[f]).find((v) => v !== 'none') || 'none';
  out.shoeColor = /^#[0-9a-fA-F]{6}$/.test(a.shoeColor || '')
    ? a.shoeColor.toLowerCase() : AVATAR_DEFAULTS.shoeColor;
  out.eyeColor = /^#[0-9a-fA-F]{6}$/.test(a.eyeColor || '')
    ? a.eyeColor.toLowerCase() : null;
  const hs = Number(a.heightScale);
  out.heightScale = Number.isFinite(hs) ? Math.min(1.08, Math.max(0.92, hs)) : 1;
  return out;
}

// エモーション: duration 秒、loop は持続系 (移動で解除)。
// mark は頭上表示 (記号+短い文字)。icon はボタン用SVGパス種別。
export const EMOTES = [
  { id: 'wave', label: '手を振る', mark: '♪', duration: 1.6 },
  { id: 'bow', label: 'おじぎ', mark: 'ぺこり', duration: 1.8 },
  { id: 'jump', label: 'ジャンプ', mark: '↑', duration: 0.8 },
  { id: 'clap', label: '拍手', mark: 'パチパチ', duration: 1.0 },
  { id: 'dance', label: 'ダンス', mark: '♪♪', duration: 4.0 },
  { id: 'laugh', label: '笑う', mark: 'ははは', duration: 2.2 },
  { id: 'surprise', label: '驚く', mark: '！', duration: 1.8 },
  { id: 'heart', label: 'ハート', mark: '♥', duration: 2.6 },
  { id: 'sleepy', label: '眠い', mark: 'Zzz', duration: 3.0 },
  { id: 'sit', label: '座る', mark: '…', duration: 0, loop: true },
  // 立ち上がりはボタンに出さない遷移用。座席IDを保ったまま
  // 他のユーザーへも腰を上げる動きを伝える。
  { id: 'stand', label: '立つ', mark: '', duration: 0.75, hidden: true },
];
export const EMOTE_IDS = EMOTES.filter((e) => !e.hidden).map((e) => e.id);
export const emoteById = (id) => EMOTES.find((e) => e.id === id) || null;
// 並び順の正規化: 未知ID除去・重複除去・不足分は既定順で補う
export function normalizeEmoteOrder(raw) {
  const out = [];
  for (const id of Array.isArray(raw) ? raw : []) {
    if (EMOTE_IDS.includes(id) && !out.includes(id)) out.push(id);
  }
  for (const id of EMOTE_IDS) if (!out.includes(id)) out.push(id);
  return out;
}
export const EMOTE_MIN_INTERVAL_MS = 900;

// presence 用エモーション検証: 未知ID・期限切れ・未来すぎる開始時刻を弾く
export function sanitizeEmote(raw, now) {
  if (!raw || typeof raw !== 'object') return null;
  const def = emoteById(raw.id);
  if (!def) return null;
  const startedAt = Math.trunc(Number(raw.startedAt));
  const t = typeof now === 'number' ? now : Date.now();
  if (!Number.isFinite(startedAt) || startedAt > t + 2000) return null;
  if (def.duration && t - startedAt > (def.duration + 1.5) * 1000) return null;
  if (def.loop && t - startedAt > 30 * 60 * 1000) return null;
  const seatId = typeof raw.seatId === 'string' &&
    /^[A-Za-z0-9:_.,-]{1,96}$/.test(raw.seatId) ? raw.seatId : null;
  return { id: def.id, startedAt,
    seatId: def.loop || def.id === 'stand' ? seatId : null };
}
