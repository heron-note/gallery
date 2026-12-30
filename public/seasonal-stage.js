// 季節ステージの切り替え判定。
//
// 通常ステージはそのまま残し、季節ステージは別レイヤーとして
// 重ねる。表示期間はすべて日本時間で、端末のタイムゾーンには
// 依存させず、サーバー時刻を基準にした現在時刻を Asia/Tokyo で読む。
// - クリスマス: 12月1日0時から12月25日いっぱいまで。
// - お正月: 12月26日0時から翌年1月7日いっぱいまで (松の内)。
//   クリスマス明けすぐにお正月へ切り替わる (年をまたぐ期間)。
//   年間スケジュールとして固定 (2026-12-30 決定)。
//
// override は実画面確認用 (?stage=christmas / ?stage=newyear /
// ?stage=normal)。通常の利用では付けない。

export const SEASONAL_STAGE_NORMAL = 'normal';
export const SEASONAL_STAGE_CHRISTMAS = 'christmas';
export const SEASONAL_STAGE_NEWYEAR = 'newyear';

const JST_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tokyo',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

export function jstParts(ms) {
  const date = new Date(Number(ms));
  if (!Number.isFinite(date.getTime())) return null;
  const out = {};
  for (const part of JST_FORMAT.formatToParts(date)) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return {
    year: out.year, month: out.month, day: out.day,
    hour: out.hour % 24, minute: out.minute, second: out.second,
  };
}

export function seasonalStageAt(ms, override = '') {
  if (override === SEASONAL_STAGE_CHRISTMAS) {
    return SEASONAL_STAGE_CHRISTMAS;
  }
  if (override === SEASONAL_STAGE_NEWYEAR) {
    return SEASONAL_STAGE_NEWYEAR;
  }
  if (override === SEASONAL_STAGE_NORMAL) return SEASONAL_STAGE_NORMAL;
  const jst = jstParts(ms);
  if (!jst) return SEASONAL_STAGE_NORMAL;
  if (jst.month === 12 && jst.day >= 1 && jst.day <= 25) {
    return SEASONAL_STAGE_CHRISTMAS;
  }
  // お正月は年をまたぐ: 12月26日〜31日と1月1日〜7日の両方で有効。
  if (jst.month === 12 && jst.day >= 26) {
    return SEASONAL_STAGE_NEWYEAR;
  }
  if (jst.month === 1 && jst.day >= 1 && jst.day <= 7) {
    return SEASONAL_STAGE_NEWYEAR;
  }
  return SEASONAL_STAGE_NORMAL;
}

export function seasonalStageInfo(ms, override = '') {
  const jst = jstParts(ms);
  const stage = seasonalStageAt(ms, override);
  // お正月は年をまたぐため、属するシーズンの開始年でそろえる。
  // 1月の日付は前年12月26日開始のシーズンに属する。
  const seasonStartYear = jst
    ? (jst.month === 1 ? jst.year - 1 : jst.year) : 0;
  return {
    stage,
    christmas: stage === SEASONAL_STAGE_CHRISTMAS,
    newyear: stage === SEASONAL_STAGE_NEWYEAR,
    override: override === SEASONAL_STAGE_CHRISTMAS ||
        override === SEASONAL_STAGE_NEWYEAR ||
        override === SEASONAL_STAGE_NORMAL ? override : '',
    jst,
    // クリスマスは12月25日いっぱいまで。26日0時 (日本時間) から
    // お正月ステージへ切り替わる。
    christmasThrough: jst ? jst.year + '-12-25 23:59:59 JST' : '',
    // お正月は12月26日0時から翌年1月7日いっぱいまで。
    newyearFrom: jst ? seasonStartYear + '-12-26 00:00:00 JST' : '',
    newyearThrough: jst ? (seasonStartYear + 1) + '-01-07 23:59:59 JST' : '',
    // 通常ステージへ戻るのは1月8日0時から。
    normalFrom: jst ? (seasonStartYear + 1) + '-01-08 00:00:00 JST' : '',
  };
}
