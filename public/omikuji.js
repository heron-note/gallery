// おみくじの抽選ロジック (お正月ステージの社で引く)。
// three に依存しない純粋なモジュールにして、テストから直接読める
// ようにする。結果は6段階。重みは合計100。
// ゲスト・ログイン済みのどちらでも引ける (画面表示は共通)。
// チャットへの共有は呼び出し側が既存のチャット経路で行う。

export const OMIKUJI_RESULTS = [
  {
    id: 'daikichi', label: '大吉', weight: 15,
    message: '今年は大きな運が開けそうです。思い切って進んで吉。',
    detail: '願い事: 叶いやすい / 待ち人: 来る / 失せ物: 出る',
  },
  {
    id: 'chukichi', label: '中吉', weight: 20,
    message: '穏やかに良い流れです。焦らず積み重ねると実ります。',
    detail: '願い事: 時間をかければ叶う / 待ち人: 遅れて来る / 失せ物: 近くにある',
  },
  {
    id: 'shokichi', label: '小吉', weight: 20,
    message: '小さな幸運が続きます。身近なことを大切に。',
    detail: '願い事: 少しずつ進む / 待ち人: 来る / 失せ物: 手間取って出る',
  },
  {
    id: 'kichi', label: '吉', weight: 20,
    message: '平穏で安定した運勢です。いつも通りが一番の近道。',
    detail: '願い事: 叶うが油断は禁物 / 待ち人: 来る / 失せ物: 出る',
  },
  {
    id: 'suekichi', label: '末吉', weight: 15,
    message: '後半に運が上向きます。今は準備の時期です。',
    detail: '願い事: 後になって叶う / 待ち人: 遅い / 失せ物: 出にくい',
  },
  {
    id: 'kyo', label: '凶', weight: 10,
    message: '慎重に過ごす時期です。無理をせず、足元を固めましょう。',
    detail: '願い事: 控えめに / 待ち人: 来ない / 失せ物: 出ない',
  },
];

export function drawOmikuji(rng = Math.random) {
  const total = OMIKUJI_RESULTS.reduce((a, r) => a + r.weight, 0);
  let roll = rng() * total;
  for (const result of OMIKUJI_RESULTS) {
    roll -= result.weight;
    if (roll < 0) return result;
  }
  return OMIKUJI_RESULTS[OMIKUJI_RESULTS.length - 1];
}

export function omikujiShareText(result) {
  return 'おみくじを引きました【' + result.label + '】' + result.message;
}
