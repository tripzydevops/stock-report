import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';
import { classifyPayoutFrequency12m, type PayoutFrequencyCategory } from '@/lib/dividendFilterHelpers';

export const dynamic = 'force-dynamic';

export interface DividendTtmMetric {
  ttmAmount: number;
  frequency12m: PayoutFrequencyCategory;
  paymentCount12m: number;
}

function normSymbol(raw: string): string {
  return String(raw || '').trim().toUpperCase().replace(/\.IS$/, '');
}

const PAGE_SIZE = 1000;

export async function GET() {
  const supabase = getAdminSupabase();
  try {
    const cutoff = new Date(Date.now() - 370 * 86_400_000).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);

    const rows: Array<{
      symbol: string;
      ex_date: string;
      amount: number | string | null;
      gross_amount: number | string | null;
    }> = [];

    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from('asset_dividends')
        .select('symbol, ex_date, amount, gross_amount')
        .gte('ex_date', cutoff)
        .lte('ex_date', today)
        .order('ex_date', { ascending: true })
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1);

      if (error) throw error;
      const batch = (data || []) as Array<{
        symbol: string;
        ex_date: string;
        amount: number | string | null;
        gross_amount: number | string | null;
      }>;
      rows.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }

    const bySymbol = new Map<string, Array<{ date: string; amount: number }>>();
    for (const r of rows) {
      const sym = normSymbol(r.symbol);
      if (!sym || !r.ex_date) continue;
      const amt = Number(r.gross_amount ?? r.amount ?? 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;
      const list = bySymbol.get(sym) ?? [];
      list.push({ date: String(r.ex_date).slice(0, 10), amount: amt });
      bySymbol.set(sym, list);
    }

    const asOfDate = new Date();
    const metrics: Record<string, DividendTtmMetric> = {};

    for (const [sym, payments] of bySymbol.entries()) {
      const ttmStartMs = asOfDate.getTime() - 365 * 86_400_000;
      const ttmSum = payments.reduce((sum, p) => {
        const ms = Date.parse(`${p.date}T00:00:00Z`);
        return Number.isFinite(ms) && ms >= ttmStartMs && ms <= asOfDate.getTime() ? sum + p.amount : sum;
      }, 0);
      const dates = payments.map((p) => p.date);
      const frequency12m = classifyPayoutFrequency12m(dates, { asOfDate });
      metrics[sym] = {
        ttmAmount: Math.round(ttmSum * 10000) / 10000,
        frequency12m,
        paymentCount12m: new Set(dates).size,
      };
    }

    return NextResponse.json(
      { metrics, symbolCount: Object.keys(metrics).length, asOf: today },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to compute TTM dividend metrics';
    return NextResponse.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
