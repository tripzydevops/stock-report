import { NextResponse } from 'next/server';

export const revalidate = 120; // Cache on edge/CDN for 2 minutes, then revalidate dynamically

interface MarketRegimeEvaluation {
  symbol: string;
  name: string;
  market: 'US' | 'BIST';
  close: number;
  prevClose: number;
  changePct: number;
  return5d: number;
  high20: number;
  low20: number;
  high52w: number;
  drawdownFromPeakPct: number;
  status: 'Bullish' | 'Neutral' | 'Bearish';
  trend: 'up' | 'down' | 'flat';
  descriptionTr: string;
  descriptionEn: string;
  isCorrection: boolean;
  recommendedEquityPct: number;
  recommendedCashPct: number;
  strategyTiltTr: string;
  strategyTiltEn: string;
  updatedAt: string;
}

function computeEMA(prices: number[], period: number): number {
  if (prices.length === 0) return 0;
  if (prices.length < period) {
    return prices.reduce((a, b) => a + b, 0) / prices.length;
  }
  const k = 2 / (period + 1);
  let ema = prices.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return ema;
}

async function fetchTickerSeries(symbol: string): Promise<{ closes: number[]; highs: number[] }> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1y`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
        Accept: 'application/json',
      },
      next: { revalidate: 120 },
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new Error(`Yahoo returned ${res.status}`);
    }

    const data = await res.json();
    const quote = data.chart?.result?.[0]?.indicators?.quote?.[0];
    const rawCloses: (number | null)[] = quote?.close || [];
    const rawHighs: (number | null)[] = quote?.high || [];

    const closes: number[] = [];
    const highs: number[] = [];
    for (let i = 0; i < rawCloses.length; i++) {
      const c = rawCloses[i];
      if (c !== null && !isNaN(c) && c > 0) {
        closes.push(c);
        const h = rawHighs[i];
        highs.push(h !== null && h !== undefined && !isNaN(h) && h > 0 ? Math.max(h, c) : c);
      }
    }

    return { closes, highs };
  } catch (err) {
    console.warn(`Live fetch failed for ${symbol}:`, err);
    return { closes: [], highs: [] };
  }
}

function evaluateDynamicRegime(
  symbol: string,
  name: string,
  market: 'US' | 'BIST',
  closes: number[],
  highs: number[] = [],
  fallbackClose: number = 0,
  fallbackStatus: 'Bullish' | 'Neutral' | 'Bearish' = 'Neutral',
  fallbackTrend: 'up' | 'down' | 'flat' = 'flat'
): MarketRegimeEvaluation | null {
  if (closes.length < 5) {
    if (!fallbackClose || fallbackClose <= 0) {
      return null;
    }
    const isBear = fallbackStatus === 'Bearish';
    const isBull = fallbackStatus === 'Bullish';
    return {
      symbol,
      name,
      market,
      close: fallbackClose,
      prevClose: fallbackClose,
      changePct: 0,
      return5d: 0,
      high20: fallbackClose,
      low20: fallbackClose,
      high52w: fallbackClose,
      drawdownFromPeakPct: 0,
      status: fallbackStatus,
      trend: fallbackTrend,
      descriptionTr: isBear ? 'Düzeltme Modu' : isBull ? 'Yükseliş Trendi' : 'Dengeleme & Tepki',
      descriptionEn: isBear ? 'Correction Mode' : isBull ? 'Bullish Trend' : 'Consolidation',
      isCorrection: isBear,
      recommendedEquityPct: isBull ? 85 : isBear ? 40 : 65,
      recommendedCashPct: isBull ? 15 : isBear ? 60 : 35,
      strategyTiltTr: isBull
        ? 'Momentum Kırılımları & Trend Düzeltme Dönüşleri (Yüksek Beta)'
        : isBear
        ? 'Sermaye Koruma & Kaliteli Temettü Hisselerinde Kademeli Alım (DCA)'
        : 'Destek Dönüşleri, Yatay Bant İşlemleri & Temettü Nakit Akışı',
      strategyTiltEn: isBull
        ? 'Momentum Breakouts & Trend Pullback Reclaims (High Beta)'
        : isBear
        ? 'Defensive Cash Preservation & High-Quality Dividend DCA on Dips'
        : 'Support Reversals, Range-Trading & High-Yield Dividend Cashflow',
      updatedAt: new Date().toISOString(),
    };
  }

  const close = closes[closes.length - 1];
  const prevClose = closes[closes.length - 2] || close;
  const changePct = ((close - prevClose) / prevClose) * 100;

  const slice20 = closes.slice(-20);
  const high20 = Math.max(...slice20);
  const low20 = Math.min(...slice20);
  const drawdown20dPct = ((close - high20) / high20) * 100;

  const peakSeries = highs.length === closes.length ? highs : closes;
  const high52w = Math.max(...peakSeries);
  const drawdownFromPeakPct = ((close - high52w) / high52w) * 100;

  const idx5d = Math.max(0, closes.length - 6);
  const close5d = closes[idx5d];
  const return5d = ((close - close5d) / close5d) * 100;

  const ema20 = computeEMA(closes, 20);
  const ema50 = computeEMA(closes, Math.min(50, closes.length));
  const ema200 = computeEMA(closes, Math.min(200, closes.length));
  const aboveEma200 = close >= ema200;
  const ema200NoteTr = aboveEma200 ? '200 günlük EMA üzerinde' : '200 günlük EMA altında';
  const ema200NoteEn = aboveEma200 ? 'Above 200-day EMA' : 'Below 200-day EMA';

  let status: 'Bullish' | 'Neutral' | 'Bearish' = 'Neutral';
  let trend: 'up' | 'down' | 'flat' = 'flat';
  let isCorrection = false;
  let descTr = '';
  let descEn = '';
  let equityPct = 65;
  let cashPct = 35;
  let tiltTr = 'Destek Dönüşleri, Yatay Bant İşlemleri & Temettü Nakit Akışı';
  let tiltEn = 'Support Reversals, Range-Trading & High-Yield Dividend Cashflow';

  // Quantitative Market Regime Classification:
  // 1. Correction: 52w drawdown >= 5.0%, or 20-day drawdown >= 2.2%, or (5d return < -1.0% and price below 20 EMA)
  if (drawdownFromPeakPct <= -5.0 || drawdown20dPct <= -2.2 || (return5d < -1.0 && close < ema20)) {
    status = 'Bearish';
    trend = return5d < 0 ? 'down' : 'flat';
    isCorrection = true;
    equityPct = 40;
    cashPct = 60;
    tiltTr = 'Sermaye Koruma & Kaliteli Temettü Hisselerinde Kademeli Alım (DCA)';
    tiltEn = 'Defensive Cash Preservation & High-Quality Dividend DCA on Dips';
    descTr = `52 haftalık zirveden %${Math.abs(drawdownFromPeakPct).toFixed(1)} düzeltme (${ema200NoteTr}); 5 günlük getiri: %${return5d.toFixed(1)}`;
    descEn = `Down ${Math.abs(drawdownFromPeakPct).toFixed(1)}% from 52-week peak (${ema200NoteEn}); 5-day return: ${return5d.toFixed(1)}%`;
  }
  // 2. Bullish: Strong upward momentum, above 20 EMA and near peak
  else if (close > ema20 && return5d >= 1.0 && drawdown20dPct > -1.5) {
    status = 'Bullish';
    trend = 'up';
    isCorrection = false;
    equityPct = 85;
    cashPct = 15;
    tiltTr = 'Momentum Kırılımları & Trend Düzeltme Dönüşleri (Yüksek Beta)';
    tiltEn = 'Momentum Breakouts & Trend Pullback Reclaims (High Beta)';
    descTr = `20 günlük EMA üzerinde güçlü yükseliş; 5 günlük getiri: +%${return5d.toFixed(1)}`;
    descEn = `Bullish trend above 20-day EMA; 5-day return: +${return5d.toFixed(1)}%`;
  }
  // 3. Neutral / Rebound: Consolidating, finding floor, or relief bouncing
  else {
    status = 'Neutral';
    trend = return5d > 0.5 ? 'up' : return5d < -0.5 ? 'down' : 'flat';
    isCorrection = false;
    equityPct = 65;
    cashPct = 35;
    tiltTr = 'Destek Dönüşleri, Yatay Bant İşlemleri & Temettü Nakit Akışı';
    tiltEn = 'Support Reversals, Range-Trading & High-Yield Dividend Cashflow';
    descTr = `Destek seviyesinde dengeleme & taban arayışı; 5 günlük getiri: %${return5d.toFixed(1)}`;
    descEn = `Consolidation & floor defense; 5-day return: ${return5d.toFixed(1)}%`;
  }

  return {
    symbol,
    name,
    market,
    close: Number(close.toFixed(2)),
    prevClose: Number(prevClose.toFixed(2)),
    changePct: Number(changePct.toFixed(2)),
    return5d: Number(return5d.toFixed(2)),
    high20: Number(high20.toFixed(2)),
    low20: Number(low20.toFixed(2)),
    high52w: Number(high52w.toFixed(2)),
    drawdownFromPeakPct: Number(drawdownFromPeakPct.toFixed(2)),
    status,
    trend,
    descriptionTr: descTr,
    descriptionEn: descEn,
    isCorrection,
    recommendedEquityPct: equityPct,
    recommendedCashPct: cashPct,
    strategyTiltTr: tiltTr,
    strategyTiltEn: tiltEn,
    updatedAt: new Date().toISOString(),
  };
}

export async function GET() {
  try {
    // Concurrently fetch SPY (US) and XU100.IS (BIST)
    const [usSeries, bistSeries] = await Promise.all([
      fetchTickerSeries('SPY'),
      fetchTickerSeries('XU100.IS'),
    ]);

    const usFallback = usSeries.closes.length > 0 ? usSeries.closes[usSeries.closes.length - 1] : 0;
    const bistFallback = bistSeries.closes.length > 0 ? bistSeries.closes[bistSeries.closes.length - 1] : 0;

    const usRegime = evaluateDynamicRegime(
      'SPY',
      'S&P 500 ETF (US Benchmark)',
      'US',
      usSeries.closes,
      usSeries.highs,
      usFallback,
      'Neutral',
      'flat'
    );

    const bistRegime = evaluateDynamicRegime(
      'XU100',
      'BIST 100 Endeksi',
      'BIST',
      bistSeries.closes,
      bistSeries.highs,
      bistFallback,
      'Neutral',
      'flat'
    );

    let activeCorrectionMarket: 'US' | 'BIST' | 'BOTH' | 'NONE' = 'NONE';
    if (usRegime?.isCorrection && bistRegime?.isCorrection) {
      activeCorrectionMarket = 'BOTH';
    } else if (usRegime?.isCorrection) {
      activeCorrectionMarket = 'US';
    } else if (bistRegime?.isCorrection) {
      activeCorrectionMarket = 'BIST';
    }

    return NextResponse.json({
      us: usRegime,
      bist: bistRegime,
      isAnyCorrection: (usRegime?.isCorrection || bistRegime?.isCorrection) ?? false,
      activeCorrectionMarket,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('Market regime API exception:', error);
    return NextResponse.json(
      {
        us: null,
        bist: null,
        isAnyCorrection: false,
        activeCorrectionMarket: 'NONE',
        error: error?.message || 'Market regime data currently unavailable',
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  }
}
