import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';

// Public market data only (no user-specific columns). Served server-side with the
// service role behind the CDN so browsers never hit the slow view directly and
// the anon 3s statement_timeout can't 500 the screener.
export const dynamic = 'force-dynamic';

const PAGE_SIZE = 1000;

export async function GET() {
  const supabase = getAdminSupabase();
  try {
    const rows: Record<string, unknown>[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('v_asset_screener')
        .select('*')
        .order('asset_id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      const batch = (data || []) as Record<string, unknown>[];
      rows.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }

    const { data: multiYear } = await supabase
      .from('v_multi_year_fundamentals')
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
