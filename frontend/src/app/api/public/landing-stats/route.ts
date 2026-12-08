import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';

export async function GET() {
  const sb = getAdminSupabase();
  if (!sb) {
    return NextResponse.json({ error: 'Supabase unavailable' }, { status: 503 });
  }

  const [plansRes, assetsRes, signalsRes] = await Promise.all([
    sb
      .from('plans')
      .select('tier, display_name, monthly_price_usd, yearly_price_usd, portfolio_limit, watchlist_limit, ai_monthly_limit, features')
      .order('monthly_price_usd', { ascending: true }),
    sb.from('assets').select('id', { count: 'exact', head: true }).eq('is_active', true),
    sb
      .from('trade_signals')
      .select('status, outcome_pnl_pct')
      .in('status', ['target_hit', 'stopped_out', 'expired'])
      .limit(5000),
  ]);

  const closed = signalsRes.data || [];
  const closedCount = closed.length;
  const wins = closed.filter((s) => s.status === 'target_hit').length;
  const winRatePct = closedCount > 0 ? Number(((wins / closedCount) * 100).toFixed(1)) : 0;

  const pnls = closed
    .filter((s) => (s.status === 'target_hit' || s.status === 'stopped_out') && s.outcome_pnl_pct != null)
    .map((s) => Number(s.outcome_pnl_pct))
    .filter((n) => Number.isFinite(n));
  const avgPnlPct =
    pnls.length > 0 ? Number((pnls.reduce((a, b) => a + b, 0) / pnls.length).toFixed(2)) : 0;

  return NextResponse.json({
    trackedAssets: assetsRes.count ?? 1320,
    closedSignals: closedCount,
    winRatePct,
    avgPnlPct,
    plans: plansRes.data || [],
  });
}
