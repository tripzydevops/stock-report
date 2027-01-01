import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';
import {
  scoreFactorsPerMarket,
  type RawFactorInput,
  type ScoredFactorRow,
} from '@/lib/factorZScoreEngine';

export type FactorOutputItem = ScoredFactorRow;

export async function GET(request: Request) {
  try {
    const supabase = getAdminSupabase();
    const { searchParams } = new URL(request.url);
    const minPercentileStr = searchParams.get('min_percentile');
    const minPercentile = minPercentileStr ? parseFloat(minPercentileStr) : null;

    // Fetch pre-aggregated per-asset factor inputs from PostgreSQL in 1,000-row chunks
    // (get_quant_factor_inputs returns ~1,307 rows, so a single unpaged .rpc() truncates ~307 stocks like ISMEN).
    const PAGE_SIZE = 1000;
    const allRows: any[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data: batch, error: rpcErr } = await supabase
        .rpc('get_quant_factor_inputs')
        .order('symbol', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (rpcErr) {
        return NextResponse.json(
          { status: 'error', message: rpcErr.message || 'Failed to compute factor inputs' },
          { status: 500 }
        );
      }
      const rows = (batch || []) as any[];
      allRows.push(...rows);
      if (rows.length < PAGE_SIZE) break;
    }

    const rawMetrics: RawFactorInput[] = allRows.map((r) => ({
      symbol: String(r.symbol || ''),
      market: r.market === 'BIST' ? 'BIST' : 'US',
      as_of_date: String(r.as_of_date || '').slice(0, 10),
      history_bars: Number(r.history_bars || 0),
      median_turnover_20d: r.median_turnover_20d != null ? Number(r.median_turnover_20d) : null,
      ret_1m: Number(r.ret_1m || 0),
      ret_3m: Number(r.ret_3m || 0),
      vol_surge: Number(r.vol_surge || 1),
      trend_quality: Number(r.trend_quality || 0),
      bb_z_score: Number(r.bb_z_score || 0),
      rsi: Number(r.rsi || 50),
      realized_vol: Number(r.realized_vol || 0.25),
    }));

    if (rawMetrics.length === 0) {
      return NextResponse.json({ status: 'success', assets_evaluated: 0, rankings: [] });
    }

    // Score strictly per market (BIST vs US) with 5%–95% winsorization, >= 64 bars, and liquidity floors
    let rankings = scoreFactorsPerMarket(rawMetrics);

    if (minPercentile !== null && !isNaN(minPercentile)) {
      rankings = rankings.filter((r) => r.percentile_rank >= minPercentile);
    }

    return NextResponse.json(
      {
        status: 'success',
        assets_evaluated: rankings.length,
        rankings,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
        },
      }
    );
  } catch (error: any) {
    console.error('Error computing factors route:', error);
    return NextResponse.json(
      { status: 'error', message: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
