import { NextResponse } from 'next/server';
import { getServerSupabase } from '@/lib/supabaseServer';
import {
  computeSourceCoverage,
  evaluateDividendSyncHealth,
  mergeYahooCoverageCounts,
} from '@/lib/dividendMonitor';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const supabase = getServerSupabase();

    const [
      { data: runs, error: runsErr },
      { count: reviewCount, error: reviewErr },
      { data: nonYahooRows, error: nonYahooErr },
      { count: yahooConfirmedCount, error: yahooConfErr },
      { count: yahooUnconfirmedCount, error: yahooUnconfErr },
    ] = await Promise.all([
      supabase
        .from('dividend_sync_runs')
        .select('*')
        .order('completed_at', { ascending: false })
        .limit(30),
      supabase
        .from('asset_dividends')
        .select('id', { count: 'exact', head: true })
        .eq('review_status', 'PENDING'),
      supabase
        .from('asset_dividends')
        .select('source, is_confirmed, review_status')
        .not('source', 'ilike', 'YAHOO%')
        .limit(2000),
      supabase
        .from('asset_dividends')
        .select('id', { count: 'exact', head: true })
        .ilike('source', 'YAHOO%')
        .eq('is_confirmed', true),
      supabase
        .from('asset_dividends')
        .select('id', { count: 'exact', head: true })
        .ilike('source', 'YAHOO%')
        .eq('is_confirmed', false),
    ]);

    if (runsErr) {
      console.warn('[API /api/sync/dividends/status] runs query warning:', runsErr.message);
    }
    if (reviewErr) {
      console.warn('[API /api/sync/dividends/status] review queue warning:', reviewErr.message);
    }
    if (nonYahooErr || yahooConfErr || yahooUnconfErr) {
      console.warn(
        '[API /api/sync/dividends/status] source coverage warning:',
        nonYahooErr?.message || yahooConfErr?.message || yahooUnconfErr?.message
      );
    }

    const baseCoverage = computeSourceCoverage(nonYahooRows || []);
    const sourceCoverage = mergeYahooCoverageCounts(
      baseCoverage,
      yahooConfirmedCount || 0,
      yahooUnconfirmedCount || 0
    );

    const resolvedReviewCount =
      typeof reviewCount === 'number' ? reviewCount : sourceCoverage.pendingReviewRows;

    const summary = evaluateDividendSyncHealth({
      runs: runs || [],
      reviewCount: resolvedReviewCount,
    });

    return NextResponse.json(
      {
        ...summary,
        sourceCoverage,
        recentRuns: (runs || []).slice(0, 15),
        checkedAt: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        healthStatus: 'DEGRADED',
        sourceHealth: 'DEGRADED',
        fintablesConsecutiveBlocks: 0,
        fintablesRepeatedlyBlocked: false,
        latestSourceTelemetry: null,
        lastRun: null,
        lastSuccessAt: null,
        ageHours: null,
        consecutiveFailures: 0,
        failedRuns7d: 0,
        reviewQueueCount: 0,
        sourceCoverage: computeSourceCoverage([]),
        alerts: [{ severity: 'warning', code: 'STATUS_CHECK_FAILED', message: msg }],
        recentRuns: [],
        checkedAt: new Date().toISOString(),
      },
      { status: 200 }
    );
  }
}
