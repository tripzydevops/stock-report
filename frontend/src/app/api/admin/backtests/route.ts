import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { resolveAdminActor } from '@/lib/adminAuth';

export const dynamic = 'force-dynamic';

export interface DripBacktestRow {
  symbol: string;
  market: string;
  currency: string;
  isBenchmark: boolean;
  bars: number;
  invested: number;
  finalVal: number;
  retPct: number;
  cagrPct: number;
  maxDdPct: number;
  netDivs: number;
  shares: number;
  splitFlags: number;
}

const US_BENCHMARK_SYMBOLS = ['MAIN', 'JEPQ', 'O', 'SCHD', 'AGNC'];

function simulateDrip(
  symbol: string,
  market: string,
  currency: string,
  isBenchmark: boolean,
  prices: Array<{ date: string; close: number }>,
  dividends: Array<{ ex_date: string; net_amount: number | null; amount: number | null }>,
  initialCapital: number,
  monthlyAdd: number
): DripBacktestRow {
  const isBist = market === 'BIST' || symbol.endsWith('.IS');
  const feeRate = isBist ? 0.0021 : 0.0;
  const slippage = isBist ? 0.0015 : 0.001;
  const fallbackTax = isBist ? 0.15 : 0.2;

  const sortedDivs = dividends
    .filter((d) => Boolean(d.ex_date))
    .map((d) => ({
      ex_date: d.ex_date,
      net:
        d.net_amount != null && Number(d.net_amount) > 0
          ? Number(d.net_amount)
          : Number(d.amount || 0) * (1 - fallbackTax),
    }))
    .filter((d) => d.net > 0)
    .sort((a, b) => a.ex_date.localeCompare(b.ex_date));

  let divIdx = 0;
  let shares = 0;
  let cash = initialCapital;
  let totalInvested = initialCapital;
  let totalNetDivs = 0;
  let lastMonth: string | null = null;
  let prevClose: number | null = null;
  let splitFlags = 0;
  let peak = 0;
  let maxDd = 0;
  let finalVal = 0;

  for (const row of prices) {
    const close = Number(row.close);
    if (!Number.isFinite(close) || close <= 0) continue;

    const month = row.date.slice(0, 7);
    if (prevClose && prevClose > 0) {
      const pct = (close - prevClose) / prevClose;
      if (pct > 0.4 || pct < -0.3) splitFlags += 1;
    }

    if (lastMonth !== null && month !== lastMonth && monthlyAdd > 0) {
      cash += monthlyAdd;
      totalInvested += monthlyAdd;
    }
    lastMonth = month;

    // Pay any dividends whose ex_date fell on or before this trading day (handles holidays/weekends)
    while (divIdx < sortedDivs.length && sortedDivs[divIdx].ex_date <= row.date) {
      if (shares > 0) {
        const payout = shares * sortedDivs[divIdx].net;
        cash += payout;
        totalNetDivs += payout;
      }
      divIdx += 1;
    }

    const isTaban = isBist && prevClose !== null && close <= prevClose * 0.905;
    if (!isTaban && cash > 0) {
      const effPrice = close * (1 + feeRate + slippage);
      const buyShares = isBist ? Math.floor(cash / effPrice) : cash / effPrice;
      if (buyShares > 0) {
        shares += buyShares;
        cash -= buyShares * effPrice;
      }
    }

    finalVal = shares * close + cash;
    if (finalVal > peak) peak = finalVal;
    if (peak > 0) {
      const dd = (finalVal / peak - 1) * 100;
      if (dd < maxDd) maxDd = dd;
    }
    prevClose = close;
  }

  const retPct = totalInvested > 0 ? (finalVal / totalInvested - 1) * 100 : 0;
  const years = Math.max(prices.length / 252, 0.1);
  const cagrPct =
    finalVal > 0 && totalInvested > 0
      ? (Math.pow(finalVal / totalInvested, 1 / years) - 1) * 100
      : -100;

  return {
    symbol,
    market,
    currency,
    isBenchmark,
    bars: prices.length,
    invested: Math.round(totalInvested),
    finalVal: Math.round(finalVal),
    retPct: Number(retPct.toFixed(1)),
    cagrPct: Number(cagrPct.toFixed(1)),
    maxDdPct: Number(maxDd.toFixed(1)),
    netDivs: Math.round(totalNetDivs),
    shares: Number(shares.toFixed(1)),
    splitFlags,
  };
}

export async function GET(request: NextRequest) {
  const authClient = getAuthenticatedSupabase(request);
  const adminSupabase = getAdminSupabase();

  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole: 'SUPPORT',
  });
  if (!actor.ok) {
    return NextResponse.json({ error: actor.error || 'Forbidden' }, { status: actor.status || 403 });
  }
  if (!adminSupabase) {
    return NextResponse.json({ error: 'Admin Supabase client unavailable' }, { status: 500 });
  }

  const sp = request.nextUrl.searchParams;
  const initial = Math.max(100, Math.min(10_000_000, Number(sp.get('initial') || 2000)));
  const monthly = Math.max(0, Math.min(1_000_000, Number(sp.get('monthly') || 1000)));
  const years = Math.max(1, Math.min(10, Number(sp.get('years') || 5)));
  const includeUs = sp.get('includeUs') === 'true';

  const startDate = new Date();
  startDate.setFullYear(startDate.getFullYear() - years);
  const startIso = startDate.toISOString().slice(0, 10);

  // Load open positions for the admin user (fallback: all distinct open positions)
  let posQuery = adminSupabase
    .from('portfolio_positions')
    .select('asset_id, assets!inner(id, symbol, market, currency)')
    .eq('is_open', true);

  if (actor.actorUserId) {
    posQuery = posQuery.eq('user_id', actor.actorUserId);
  }

  const { data: positions, error: posErr } = await posQuery;
  if (posErr) {
    return NextResponse.json({ error: posErr.message }, { status: 500 });
  }

  const assetMap = new Map<
    string,
    { id: string; symbol: string; market: string; currency: string; isBenchmark: boolean }
  >();
  for (const row of positions || []) {
    const a = Array.isArray(row.assets) ? row.assets[0] : row.assets;
    if (a && a.market !== 'TEFAS') {
      assetMap.set(a.id, {
        id: a.id,
        symbol: a.symbol,
        market: a.market || 'BIST',
        currency: a.currency || 'TRY',
        isBenchmark: false,
      });
    }
  }

  if (includeUs) {
    const { data: usAssets } = await adminSupabase
      .from('assets')
      .select('id, symbol, market, currency')
      .in('symbol', US_BENCHMARK_SYMBOLS);
    for (const a of usAssets || []) {
      if (!assetMap.has(a.id)) {
        assetMap.set(a.id, {
          id: a.id,
          symbol: a.symbol,
          market: a.market || 'US',
          currency: a.currency || 'USD',
          isBenchmark: true,
        });
      }
    }
  }

  const assets = Array.from(assetMap.values());
  if (assets.length === 0) {
    return NextResponse.json({ initial, monthly, years, includeUs, results: [] });
  }

  const results: DripBacktestRow[] = [];

  await Promise.all(
    assets.map(async (asset) => {
      const [priceRes, divRes] = await Promise.all([
        adminSupabase
          .from('price_history')
          .select('date, close')
          .eq('asset_id', asset.id)
          .gte('date', startIso)
          .order('date', { ascending: true })
          .limit(3000),
        adminSupabase
          .from('asset_dividends')
          .select('ex_date, net_amount, amount')
          .eq('asset_id', asset.id)
          .gte('ex_date', startIso)
          .order('ex_date', { ascending: true }),
      ]);

      const prices = (priceRes.data || []) as Array<{ date: string; close: number }>;
      const divs = (divRes.data || []) as Array<{
        ex_date: string;
        net_amount: number | null;
        amount: number | null;
      }>;

      if (prices.length >= 20) {
        results.push(
          simulateDrip(
            asset.symbol,
            asset.market,
            asset.currency,
            asset.isBenchmark,
            prices,
            divs,
            initial,
            monthly
          )
        );
      }
    })
  );

  results.sort((a, b) => b.retPct - a.retPct);

  return NextResponse.json({
    initial,
    monthly,
    years,
    includeUs,
    startDate: startIso,
    results,
  });
}
