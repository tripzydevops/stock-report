import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';

// Public market data only (no user-specific columns). Served server-side with the
// service role behind the CDN so browsers never hit the slow view directly and
// the anon 3s statement_timeout can't 500 the screener.
export const dynamic = 'force-dynamic';

// PostgREST caps each response at 1,000 rows by default; keep PAGE_SIZE <= 1000 so paging never truncates.
const PAGE_SIZE = 1000;

// Only the columns useScreenerData maps (trims payload vs select('*')).
const SCREENER_COLUMNS = [
  'asset_id', 'symbol', 'name', 'asset_class', 'market', 'currency', 'sector',
  'latest_date', 'latest_price', 'volume', 'volume_ratio', 'ema_20', 'ema_50', 'ema_200',
  'rsi_14', 'atr_14', 'atr_pct', 'high_52w', 'low_52w', 'high_52w_dist_pct',
  'pe_ratio', 'rev_growth_pct', 'eps_growth_pct', 'operating_margin_pct', 'roe_pct',
  'debt_to_equity_ratio', 'dividend_yield_pct', 'expense_ratio_pct', 'aum', 'market_cap',
  'analyst_upside_pct', 'fundamentals_updated_at', 'active_signal_strategy',
  'active_signal_confidence', 'active_signal_rr', 'growth_score', 'strength_score',
  'value_score', 'value_band', 'composite_score',
].join(',');

export async function GET() {
  const supabase = getAdminSupabase();
  try {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('mv_asset_screener')
        .select(SCREENER_COLUMNS)
        .order('asset_id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      const batch = (data || []) as unknown as Record<string, unknown>[];
      rows.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }

    const { data: multiYear } = await supabase
      .from('mv_multi_year_fundamentals')
      .select('*')
      .limit(2000);

    return NextResponse.json(
      { rows, multiYear: multiYear || [], generatedAt: new Date().toISOString() },
      { headers: { 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String((err as { message?: unknown })?.message ?? err);
    return NextResponse.json(
      { error: message || 'Failed to load screener' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
