import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabaseServer';
import {
  scoreFactorsPerMarket,
  type RawFactorInput,
  type ScoredFactorRow,
} from '@/lib/factorZScoreEngine';

const supabase = getServerSupabase();

export type FactorOutputItem = ScoredFactorRow;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const minPercentileStr = searchParams.get('min_percentile');
    const minPercentile = minPercentileStr ? parseFloat(minPercentileStr) : null;

    // 1. Fetch all active assets from Supabase (with market for per-market scoring)
    const { data: assets, error: assetErr } = await supabase
      .from('assets')
      .select('id, symbol, name, market')
      .eq('is_active', true);

    if (assetErr || !assets || assets.length === 0) {
      return NextResponse.json({ status: 'error', message: 'No active assets found' }, { status: 500 });
    }

    const idToAsset: Record<string, { symbol: string; market: 'BIST' | 'US' }> = {};
    assets.forEach((a: any) => {
      const sym = String(a.symbol || '');
      const mkt: 'BIST' | 'US' = a.market === 'BIST' || sym.endsWith('.IS') ? 'BIST' : 'US';
      idToAsset[a.id] = { symbol: sym, market: mkt };
    });

    // 2. Fetch price history bars for active assets
    const { data: priceHistory, error: phErr } = await supabase
      .from('price_history')
      .select('asset_id, close, volume, date')
      .order('date', { ascending: true });

    if (phErr || !priceHistory) {
      return NextResponse.json({ status: 'error', message: 'Failed to fetch price history' }, { status: 500 });
    }

    // Group price bars by symbol
    const barsBySym: Record<string, { market: 'BIST' | 'US'; bars: { close: number; volume: number; date: string }[] }> = {};
    priceHistory.forEach((bar: any) => {
      const info = idToAsset[bar.asset_id];
      if (!info) return;
      if (!barsBySym[info.symbol]) barsBySym[info.symbol] = { market: info.market, bars: [] };
      barsBySym[info.symbol].bars.push({
        close: Number(bar.close),
        volume: Number(bar.volume || 0),
        date: String(bar.date).slice(0, 10),
      });
    });

    // 3. Compute raw factors for each symbol
    const rawMetrics: RawFactorInput[] = [];

    for (const [sym, entry] of Object.entries(barsBySym)) {
      const bars = entry.bars;
      if (bars.length < 2) continue;

      const closes = bars.map(b => b.close);
      const volumes = bars.map(b => b.volume);
      const lastClose = closes[closes.length - 1];
      const asOfDate = bars[bars.length - 1].date;

      // 20-session median currency turnover for liquidity filtering
      const turnovers = bars
        .slice(-20)
        .map((b) => b.close * b.volume)
        .filter((t) => Number.isFinite(t) && t > 0)
        .sort((a, b) => a - b);
      const medianTurnover20d =
        turnovers.length > 0 ? turnovers[Math.floor(turnovers.length / 2)] : null;

      // 1-month momentum (~21 bars or max available)
      const p1mIdx = Math.max(0, closes.length - 22);
      const ret_1m = (lastClose / closes[p1mIdx]) - 1.0;

      // 3-month momentum (~63 bars or max available)
      const p3mIdx = Math.max(0, closes.length - 64);
      const ret_3m = (lastClose / closes[p3mIdx]) - 1.0;

      // Volume surge (last vs 20-day mean)
      const recentVols = volumes.slice(-20);
      const avgVol = recentVols.length > 0 ? recentVols.reduce((a, b) => a + b, 0) / recentVols.length : 1;
      const lastVol = volumes[volumes.length - 1] || avgVol;
      const vol_surge = avgVol > 0 ? lastVol / avgVol : 1.0;

      // Realized volatility (20-day daily return standard deviation * sqrt(252))
      const dailyRets: number[] = [];
      for (let i = 1; i < closes.length; i++) {
        if (closes[i - 1] > 0) {
          dailyRets.push((closes[i] - closes[i - 1]) / closes[i - 1]);
        }
      }
      const recentRets = dailyRets.slice(-20);
      let realized_vol = 0.25;
      if (recentRets.length >= 2) {
        const meanRet = recentRets.reduce((a, b) => a + b, 0) / recentRets.length;
        const variance = recentRets.reduce((acc, r) => acc + Math.pow(r - meanRet, 2), 0) / (recentRets.length - 1);
        realized_vol = Math.sqrt(variance) * Math.sqrt(252);
      }
      if (realized_vol < 0.05) realized_vol = 0.05;

      const trend_quality = realized_vol > 0 ? ret_1m / realized_vol : 0;

      // Bollinger / SMA dislocation
      const recentCloses = closes.slice(-20);
      const meanClose = recentCloses.reduce((a, b) => a + b, 0) / recentCloses.length;
      let bb_z_score = 0;
      if (recentCloses.length >= 2) {
        const varClose = recentCloses.reduce((acc, c) => acc + Math.pow(c - meanClose, 2), 0) / (recentCloses.length - 1);
        const stdClose = Math.sqrt(varClose);
        if (stdClose > 0) bb_z_score = (lastClose - meanClose) / stdClose;
      }

      // Synthetic/approx RSI
      let rsi = 50.0;
      if (dailyRets.length >= 14) {
        const rsiRets = dailyRets.slice(-14);
        let gains = 0;
        let losses = 0;
        rsiRets.forEach(r => {
          if (r > 0) gains += r;
          else losses += Math.abs(r);
        });
        if (losses === 0) rsi = 100.0;
        else {
          const rs = gains / losses;
          rsi = 100.0 - (100.0 / (1.0 + rs));
        }
      }

      rawMetrics.push({
        symbol: sym.replace('.IS', ''),
        market: entry.market,
        as_of_date: asOfDate,
        history_bars: bars.length,
        median_turnover_20d: medianTurnover20d,
        ret_1m,
        ret_3m,
        vol_surge,
        trend_quality,
        bb_z_score,
        rsi,
        realized_vol
      });
    }

    if (rawMetrics.length === 0) {
      return NextResponse.json({ status: 'success', assets_evaluated: 0, rankings: [] });
    }

    // Score strictly per market (BIST vs US) with 5%–95% winsorization, min 20 bars, and liquidity floors
    let rankings = scoreFactorsPerMarket(rawMetrics);

    if (minPercentile !== null && !isNaN(minPercentile)) {
      rankings = rankings.filter(r => r.percentile_rank >= minPercentile);
    }

    return NextResponse.json({
      status: 'success',
      assets_evaluated: rankings.length,
      rankings
    });
  } catch (error: any) {
    console.error('Error computing factors route:', error);
    return NextResponse.json({ status: 'error', message: error?.message || 'Server error' }, { status: 500 });
  }
}
