import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabaseServer';
import { evaluateDividendSyncHealth } from '@/lib/dividendMonitor';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const supabase = getServerSupabase();

    const [{ data: runs, error: runsErr }, { count: reviewCount, error: reviewErr }] = await Promise.all([
      supabase
        .from('dividend_sync_runs')
        .select('*')
        .order('completed_at', { ascending: false })
        .limit(10),
      supabase
        .from('dividends')
        .select('id', { count: 'exact', head: true })
        .eq('source', 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW'),
    ]);

    if (runsErr) {
      console.warn('[API /api/sync/dividends/status] runs query warning:', runsErr.message);
    }
    if (reviewErr) {
      console.warn('[API /api/sync/dividends/status] review queue warning:', reviewErr.message);
    }

    const summary = evaluateDividendSyncHealth({
      runs: runs || [],
      reviewCount: reviewCount || 0,
    });

    return NextResponse.json(
      {
        ...summary,
        recentRuns: runs || [],
        checkedAt: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        healthStatus: 'DEGRADED',
        lastRun: null,
        lastSuccessAt: null,
        ageHours: null,
        consecutiveFailures: 0,
        reviewQueueCount: 0,
        alerts: [{ severity: 'warning', code: 'STATUS_CHECK_FAILED', message: msg }],
        recentRuns: [],
        checkedAt: new Date().toISOString(),
      },
      { status: 200 }
    );
  }
}
