import { NextResponse } from 'next/server';

export const revalidate = 300; // Cache on edge/CDN for 5 minutes

export type HistoricalMarketRegime = 'Bullish' | 'Correction' | 'Bearish';

export interface HistoricalRegimePoint {
  regime: HistoricalMarketRegime;
  benchmark: string;
  drawdownPct: number;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          close?: Array<number | null>;
          high?: Array<number | null>;
        }>;
      };
    }>;
  };
}

function toIsoDate(unixSec: number): string {
  const d = new Date(unixSec * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeEmaSeries(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(0);
  if (values.length === 0) return out;
  const k = 2 / (period + 1);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    if (i < period) {
      // Running average warm-up until period bars are available
      let sum = 0;
      for (let j = 0; j <= i; j++) sum += values[j];
      ema = sum / (i + 1);
    } else {
      ema = values[i] * k + ema * (1 - k);
    }
    out[i] = ema;
  }
  return out;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawMarket = (searchParams.get('market') || 'US').toUpperCase();
  const market: 'BIST' | 'US' = rawMarket === 'BIST' ? 'BIST' : 'US';
  const benchmark = market === 'BIST' ? 'XU100.IS' : 'SPY';

  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(benchmark)}?interval=1d&range=2y`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
        Accept: 'application/json',
      },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { market, benchmark, regimes: {}, error: `Yahoo returned ${res.status}` },
        { status: 200 }
      );
    }

    const json = (await res.json()) as YahooChartResponse;
    const result = json.chart?.result?.[0];
    const timestamps = result?.timestamp || [];
    const quote = result?.indicators?.quote?.[0];
    const rawCloses = quote?.close || [];
    const rawHighs = quote?.high || [];

    const dates: string[] = [];
    const closes: number[] = [];
    const highs: number[] = [];

    for (let i = 0; i < timestamps.length; i++) {
      const c = rawCloses[i];
      if (typeof c === 'number' && !Number.isNaN(c) && c > 0) {
        dates.push(toIsoDate(timestamps[i]));
        closes.push(c);
        const h = rawHighs[i];
        highs.push(typeof h === 'number' && !Number.isNaN(h) && h > 0 ? Math.max(h, c) : c);
      }
    }

    const ema50 = computeEmaSeries(closes, 50);
    const ema200 = computeEmaSeries(closes, 200);

    const regimes: Record<string, HistoricalRegimePoint> = {};

    for (let i = 0; i < dates.length; i++) {
      const close = closes[i];
      const windowStart = Math.max(0, i - 251);
      let rollingHigh = highs[i];
      for (let j = windowStart; j <= i; j++) {
        if (highs[j] > rollingHigh) rollingHigh = highs[j];
      }
      const drawdownPct = rollingHigh > 0 ? ((close - rollingHigh) / rollingHigh) * 100 : 0;

      let regime: HistoricalMarketRegime;
      if (close < ema200[i]) {
        regime = 'Bearish';
      } else if (close < ema50[i] || drawdownPct <= -10) {
        regime = 'Correction';
      } else {
        regime = 'Bullish';
      }

      regimes[dates[i]] = {
        regime,
        benchmark,
        drawdownPct: Number(drawdownPct.toFixed(1)),
      };
    }

    return NextResponse.json({
      market,
      benchmark,
      regimes,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn(`[regime-history] Failed to fetch ${benchmark}:`, err);
    return NextResponse.json(
      { market, benchmark, regimes: {}, error: 'Failed to load benchmark history' },
      { status: 200 }
    );
  }
}
