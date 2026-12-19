// アプリ内時間と天候の決定計算。
// 実時間1時間 = アプリ内1日 (24時間)。サーバー時刻を基準にすれば
// 全ユーザーで同じ時刻・同じ天候になる (DB書き込みなし)。
// 空・光・天候はすべて連続量で返し、描画側で急な切り替えをしない。

export const APP_DAY_MS = 60 * 60 * 1000; // 実時間1時間でアプリ内1日
export const WEATHER_SEGMENT_MS = 7.5 * 60 * 1000; // 天候の区切り (アプリ内3時間)
export const WEATHER_TRANSITION_MS = 120 * 1000; // 移り変わり (アプリ内約48分)

export const WEATHER_DEFS = {
  clear: { label: '晴れ', cloud: 0.08, rain: 0, snow: 0, fog: 0, wet: 0, wind: 0.25 },
  cloudy: { label: '曇り', cloud: 0.82, rain: 0, snow: 0, fog: 0.08, wet: 0.05, wind: 0.45 },
  rain: { label: '雨', cloud: 0.95, rain: 1, snow: 0, fog: 0.22, wet: 1, wind: 0.65 },
  snow: { label: '雪', cloud: 0.78, rain: 0, snow: 1, fog: 0.18, wet: 0.35, wind: 0.4 },
  fog: { label: '霧', cloud: 0.55, rain: 0, snow: 0, fog: 1, wet: 0.45, wind: 0.12 },
};
export const WEATHER_IDS = Object.keys(WEATHER_DEFS);

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mod = (n, m) => ((n % m) + m) % m;

// 区切り番号から天候を決定的に選ぶ (同じ番号なら誰でも同じ天候)。
// 晴れ多め、雪は少なめ。連続で同じ天候が続くこともある。
function weatherForSegment(segment) {
  let x = ((segment | 0) + 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  const r = (x >>> 0) / 4294967296;
  if (r < 0.42) return 'clear';
  if (r < 0.68) return 'cloudy';
  if (r < 0.84) return 'rain';
  if (r < 0.93) return 'fog';
  return 'snow';
}

// 天候: 区切りの終わり WEATHER_TRANSITION_MS の間で次の天候へ
// なめらかに移る。weights は各天候の割合 (合計1)。
export function weatherAt(nowMs, forcedId = '') {
  const now = Number(nowMs) || 0;
  // クリスマスステージでは常に雪。表示・雲・降雪量・霧・濡れ具合を
  // すべて雪の定義に揃え、通常天候の移り変わりを持ち込まない。
  if (WEATHER_DEFS[forcedId]) {
    const def = WEATHER_DEFS[forcedId];
    const weights = {};
    for (const id of WEATHER_IDS) weights[id] = id === forcedId ? 1 : 0;
    return {
      id: forcedId, dominant: forcedId, label: def.label,
      from: forcedId, to: forcedId, blend: 0, transitioning: false,
      forced: true, weights,
      cloud: def.cloud, rain: def.rain, snow: def.snow,
      fog: def.fog, wet: def.wet, wind: def.wind,
    };
  }
  const segment = Math.floor(now / WEATHER_SEGMENT_MS);
  const inSegment = mod(now, WEATHER_SEGMENT_MS);
  const current = weatherForSegment(segment);
  const next = weatherForSegment(segment + 1);
  const blendStart = WEATHER_SEGMENT_MS - WEATHER_TRANSITION_MS;
  const blend = current === next ? 0
    : smooth(blendStart, WEATHER_SEGMENT_MS, inSegment);
  const weights = {};
  for (const id of WEATHER_IDS) weights[id] = 0;
  weights[current] += 1 - blend;
  weights[next] += blend;
  const mix = (key) => WEATHER_IDS.reduce(
    (sum, id) => sum + weights[id] * WEATHER_DEFS[id][key], 0);
  const dominant = blend < 0.5 ? current : next;
  // 移り変わりの途中は、表示も「雪→晴れ」のように両方を出す。
  // dominant だけを表示すると、まだ雪が降っているのに晴れ表示、
  // 逆に雪表示なのに降り始めが見えない、という食い違いになる。
  const transitioning = current !== next && blend > 0.02 && blend < 0.98;
  return {
    id: dominant,
    dominant,
    label: transitioning
      ? WEATHER_DEFS[current].label + '→' + WEATHER_DEFS[next].label
      : WEATHER_DEFS[dominant].label,
    from: current,
    to: next,
    blend,
    transitioning,
    weights,
    cloud: mix('cloud'),
    rain: mix('rain'),
    snow: mix('snow'),
    fog: mix('fog'),
    wet: mix('wet'),
    wind: mix('wind'),
  };
}

// アプリ内時刻。hour は 0-24 の連続値。
export function appTimeAt(nowMs) {
  const now = Number(nowMs) || 0;
  const dayFraction = mod(now, APP_DAY_MS) / APP_DAY_MS;
  const hour = dayFraction * 24;
  const totalMinutes = Math.floor(hour * 60) % (24 * 60);
  return {
    dayFraction,
    hour,
    minute: totalMinutes % 60,
    clockHour: Math.floor(totalMinutes / 60),
    label: String(Math.floor(totalMinutes / 60)).padStart(2, '0') + ':' +
      String(totalMinutes % 60).padStart(2, '0'),
  };
}

// 空と光の状態。太陽は6時に東から昇り18時に西へ沈む想定で、
// 高度・明るさ・夕焼け・夜・街灯の点灯量を連続量で返す。
export function skyStateAt(nowMs, forcedWeatherId = '') {
  const time = appTimeAt(nowMs);
  const weather = weatherAt(nowMs, forcedWeatherId);
  const h = time.hour;
  // 太陽の角度: 6時=地平線(東), 12時=天頂寄り, 18時=地平線(西)
  const sunAngle = ((h - 6) / 12) * Math.PI;
  const sunAltitude = Math.sin(sunAngle); // -1..1 (夜は負)
  const sunAzimuth = Math.cos(sunAngle); // 東(+1) -> 西(-1)
  // 月は太陽とほぼ反対側を回る
  const moonAngle = sunAngle + Math.PI;
  const moonAltitude = Math.sin(moonAngle);
  const moonAzimuth = Math.cos(moonAngle);

  const daylight = smooth(-0.08, 0.32, sunAltitude);
  const night = 1 - smooth(-0.32, 0.02, sunAltitude);
  // 夕焼け・朝焼け: 太陽が地平線付近にあるとき強い
  const dusk = clamp01(1 - Math.abs(sunAltitude) / 0.34) *
    smooth(-0.42, -0.05, sunAltitude);
  // 街灯・窓明かり: 夕方から徐々に点き、朝に消える
  const lamp = smooth(0.24, -0.14, sunAltitude) *
    (0.9 + 0.1 * weather.cloud);
  const cloudDim = 1 - weather.cloud * 0.45 - weather.rain * 0.18;
  return {
    time,
    weather,
    sunAltitude,
    sunAzimuth,
    moonAltitude,
    moonAzimuth,
    daylight: clamp01(daylight * cloudDim + daylight * 0.12),
    rawDaylight: daylight,
    night: clamp01(night),
    dusk: clamp01(dusk * (1 - weather.cloud * 0.55)),
    lamp: clamp01(lamp),
    lampLevel: clamp01(lamp),
    // 星の見え方: 夜で、雲が少ないほどよく見える
    stars: clamp01(night * (1 - weather.cloud * 0.92) *
      (1 - weather.fog * 0.9)),
    starVisibility: clamp01(night * (1 - weather.cloud * 0.92) *
      (1 - weather.fog * 0.9)),
  };
}


// 表示と見た目を一致させるための天候表現の要否。
// 雨・雪・雲は星空詳細の後回し生成に含めず、この要否が出た
// フレームで用意する。霧は場面の霧そのもので即時に効く。
export function weatherVisualState(weather) {
  const w = weather || {};
  const weights = w.weights || {};
  const weight = (id) => Number(weights[id]) || 0;
  return {
    dominant: w.dominant || w.id || 'clear',
    label: w.label || '',
    from: w.from || w.dominant || 'clear',
    to: w.to || w.dominant || 'clear',
    blend: Number(w.blend) || 0,
    transitioning: !!w.transitioning,
    forced: !!w.forced,
    cloud: Number(w.cloud) || 0,
    rain: Number(w.rain) || 0,
    snow: Number(w.snow) || 0,
    fog: Number(w.fog) || 0,
    wet: Number(w.wet) || 0,
    wind: Number(w.wind) || 0,
    needsClouds: (Number(w.cloud) || 0) > 0.12 ||
      weight('cloudy') > 0.01 || weight('rain') > 0.01 ||
      weight('snow') > 0.01 || weight('fog') > 0.01,
    needsRain: (Number(w.rain) || 0) > 0.005 || weight('rain') > 0.005,
    needsSnow: (Number(w.snow) || 0) > 0.005 || weight('snow') > 0.005,
  };
}
