export interface DailyOhlcvBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LatestDailyIndicators {
  date: string;
  ema_20: number | null;
  ema_50: number | null;
  ema_200: number | null;
  rsi_14: number | null;
  atr_14: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_histogram: number | null;
  bb_upper: number | null;
  bb_middle: number | null;
  bb_lower: number | null;
  kc_upper: number | null;
  kc_lower: number | null;
  volume_ratio: number | null;
  high_52w: number | null;
  low_52w: number | null;
}

function round(val: number | null, decimals: number = 4): number | null {
  if (val === null || !Number.isFinite(val)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function computeEmaSeries(values: number[], span: number): number[] {
  if (values.length === 0) return [];
  const alpha = 2 / (span + 1);
  const out: number[] = new Array(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i++) {
    out[i] = alpha * values[i] + (1 - alpha) * out[i - 1];
  }
  return out;
}

function computeRsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  const alpha = 1 / 14;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= 14; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) avgGain += diff;
    else avgLoss += -diff;
  }
  avgGain /= 14;
  avgLoss /= 14;
  for (let i = 15; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = alpha * gain + (1 - alpha) * avgGain;
    avgLoss = alpha * loss + (1 - alpha) * avgLoss;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function computeAtr14(bars: DailyOhlcvBar[]): number | null {
  if (bars.length < 15) return null;
  const trs: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const h = bars[i].high;
    const l = bars[i].low;
    if (i === 0) {
      trs.push(h - l);
    } else {
      const prevClose = bars[i - 1].close;
      trs.push(Math.max(h - l, Math.abs(h - prevClose), Math.abs(l - prevClose)));
    }
  }
  let atr = trs.slice(0, 14).reduce((s, v) => s + v, 0) / 14;
  for (let i = 14; i < trs.length; i++) {
    atr = (atr * 13 + trs[i]) / 14;
  }
  return atr;
}

/**
 * Computes the latest day's daily_indicators row from chronologically sorted daily OHLCV bars.
 */
export function computeLatestIndicators(bars: DailyOhlcvBar[]): LatestDailyIndicators | null {
  if (!bars || bars.length === 0) return null;

  const sorted = [...bars].sort((a, b) => a.date.localeCompare(b.date));
  const closes = sorted.map((b) => b.close);
  const lastIdx = sorted.length - 1;
  const lastBar = sorted[lastIdx];

  const ema12 = computeEmaSeries(closes, 12);
  const ema20 = computeEmaSeries(closes, 20);
  const ema26 = computeEmaSeries(closes, 26);
  const ema50 = computeEmaSeries(closes, 50);
  const ema200 = computeEmaSeries(closes, 200);

  const macdLine = ema12.map((v, i) => v - ema26[i]);
  const macdSignalSeries = computeEmaSeries(macdLine, 9);
  const macdVal = sorted.length >= 26 ? macdLine[lastIdx] : null;
  const macdSig = sorted.length >= 26 ? macdSignalSeries[lastIdx] : null;
  const macdHist = macdVal !== null && macdSig !== null ? macdVal - macdSig : null;

  const rsi14 = computeRsi14(closes);
  const atr14 = computeAtr14(sorted);

  // Bollinger Bands (20, 2)
  let bbMiddle: number | null = null;
  let bbUpper: number | null = null;
  let bbLower: number | null = null;
  if (sorted.length >= 20) {
    const slice20 = closes.slice(-20);
    const mean = slice20.reduce((s, v) => s + v, 0) / 20;
    const variance = slice20.reduce((s, v) => s + (v - mean) * (v - mean), 0) / 20;
    const std = Math.sqrt(variance);
    bbMiddle = mean;
    bbUpper = mean + 2 * std;
    bbLower = mean - 2 * std;
  }

  // Keltner Channels (EMA20 +/- 1.5 * ATR14)
  const ema20Val = sorted.length >= 20 ? ema20[lastIdx] : null;
  const kcUpper = ema20Val !== null && atr14 !== null ? ema20Val + 1.5 * atr14 : null;
  const kcLower = ema20Val !== null && atr14 !== null ? ema20Val - 1.5 * atr14 : null;

  // Volume Ratio vs 20-day average (require full 20-bar window)
  let volumeRatio: number | null = null;
  if (sorted.length >= 20) {
    const volSlice = sorted.slice(-20).map((b) => b.volume).filter((v) => v > 0);
    if (volSlice.length >= 20 && lastBar.volume > 0) {
      const avgVol = volSlice.reduce((s, v) => s + v, 0) / volSlice.length;
      if (avgVol > 0) volumeRatio = lastBar.volume / avgVol;
    }
  }

  // 52-week High / Low (up to last 252 trading bars)
  const window52w = sorted.slice(-252);
  let high52w: number | null = null;
  let low52w: number | null = null;
  for (const b of window52w) {
    if (high52w === null || b.high > high52w) high52w = b.high;
    if (low52w === null || b.low < low52w) low52w = b.low;
  }

  return {
    date: lastBar.date,
    ema_20: round(ema20Val, 4),
    ema_50: round(sorted.length >= 50 ? ema50[lastIdx] : null, 4),
    ema_200: round(sorted.length >= 200 ? ema200[lastIdx] : null, 4),
    rsi_14: round(rsi14, 2),
    atr_14: round(atr14, 4),
    macd: round(macdVal, 4),
    macd_signal: round(macdSig, 4),
    macd_histogram: round(macdHist, 4),
    bb_upper: round(bbUpper, 4),
    bb_middle: round(bbMiddle, 4),
    bb_lower: round(bbLower, 4),
    kc_upper: round(kcUpper, 4),
    kc_lower: round(kcLower, 4),
    volume_ratio: round(volumeRatio, 2),
    high_52w: round(high52w, 4),
    low_52w: round(low52w, 4),
  };
}
