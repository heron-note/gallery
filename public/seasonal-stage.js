// 季節ステージの切り替え判定。
//
// 通常ステージはそのまま残し、季節ステージは別レイヤーとして
// 重ねる。表示期間はすべて日本時間で、端末のタイムゾーンには
// 依存させず、サーバー時刻を基準にした現在時刻を Asia/Tokyo で読む。
// - クリスマス: 12月1日0時から12月25日いっぱいまで。
//   12月26日0時からは通常ステージへ戻る。
// - お正月: 1月1日0時から1月7日いっぱいまで (松の内)。
//   12月26日〜31日は通常ステージのまま。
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
  if (jst.month === 1 && jst.day >= 1 && jst.day <= 7) {
    return SEASONAL_STAGE_NEWYEAR;
  }
  return SEASONAL_STAGE_NORMAL;
}

export function seasonalStageInfo(ms, override = '') {
  const jst = jstParts(ms);
  const stage = seasonalStageAt(ms, override);
  return {
    stage,
    christmas: stage === SEASONAL_STAGE_CHRISTMAS,
    newyear: stage === SEASONAL_STAGE_NEWYEAR,
    override: override === SEASONAL_STAGE_CHRISTMAS ||
        override === SEASONAL_STAGE_NEWYEAR ||
        override === SEASONAL_STAGE_NORMAL ? override : '',
    jst,
    // 12月25日いっぱいまで。26日0時 (日本時間) から通常へ戻る。
    christmasThrough: jst ? jst.year + '-12-25 23:59:59 JST' : '',
    normalFrom: jst ? jst.year + '-12-26 00:00:00 JST' : '',
    // お正月は1月1日0時から1月7日いっぱいまで。
    newyearFrom: jst ? jst.year + '-01-01 00:00:00 JST' : '',
    newyearThrough: jst ? jst.year + '-01-07 23:59:59 JST' : '',
  };
}
