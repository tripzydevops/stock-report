import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';

export interface HomeIndexCard {
  id: string;
  label: string;
  labelTr: string;
  symbol: string;
  isProxy: boolean;
  currency: 'TRY' | 'USD' | 'FX';
  price: number | null;
  changePct: number | null;
  asOfDate: string | null;
  sourceTimestamp: string | null;
  market: 'BIST' | 'US' | 'FX';
  sparkline: number[];
}

const ETF_PROXIES: ReadonlyArray<{
  id: string;
  symbol: string;
  label: string;
  labelTr: string;
  currency: 'USD';
}> = [
  { id: 'sp500', symbol: 'SPY', label: 'S&P 500 (SPY)', labelTr: 'S&P 500 (SPY)', currency: 'USD' },
  { id: 'nasdaq100', symbol: 'QQQ', label: 'Nasdaq 100 (QQQ)', labelTr: 'Nasdaq 100 (QQQ)', currency: 'USD' },
  { id: 'dow', symbol: 'DIA', label: 'Dow (DIA)', labelTr: 'Dow (DIA)', currency: 'USD' },
  { id: 'gold', symbol: 'GLD', label: 'Gold (GLD)', labelTr: 'Altın (GLD)', currency: 'USD' },
];

const SPARKLINE_LIMIT = 21;

async function fetchXu100FromYahoo(): Promise<HomeIndexCard> {
  const base: HomeIndexCard = {
    id: 'bist100',
    label: 'BIST 100',
    labelTr: 'BIST 100',
    symbol: 'XU100.IS',
    isProxy: false,
    currency: 'TRY',
    price: null,
    changePct: null,
    asOfDate: null,
    sourceTimestamp: null,
    market: 'BIST',
    sparkline: [],
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      'https://query1.finance.yahoo.com/v8/finance/chart/XU100.IS?range=1mo&interval=1d',
      {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
        cache: 'no-store',
      }
    );
    clearTimeout(timer);
    if (!res.ok) return base;

    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: { regularMarketPrice?: number; chartPreviousClose?: number; regularMarketTime?: number };
          timestamp?: number[];
          indicators?: { quote?: Array<{ close?: Array<number | null> }> };
        }>;
      };
    };

    const result = json.chart?.result?.[0];
    if (!result) return base;

    const meta = result.meta ?? {};
    const timestamps = result.timestamp ?? [];
    const closesRaw = result.indicators?.quote?.[0]?.close ?? [];
    const cleanCloses: number[] = [];
    for (const c of closesRaw) {
      if (typeof c === 'number' && Number.isFinite(c) && c > 0) cleanCloses.push(c);
    }

    const latestPrice =
      typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
        ? meta.regularMarketPrice
        : cleanCloses.length > 0
        ? cleanCloses[cleanCloses.length - 1]
        : null;

    const prevClose = cleanCloses.length >= 2 ? cleanCloses[cleanCloses.length - 2] : null;
    const changePct =
      latestPrice !== null && prevClose !== null && prevClose > 0
        ? ((latestPrice - prevClose) / prevClose) * 100
        : null;

    const lastEpoch =
      typeof meta.regularMarketTime === 'number' && Number.isFinite(meta.regularMarketTime)
        ? meta.regularMarketTime
        : timestamps.length > 0
        ? timestamps[timestamps.length - 1]
        : null;

    const sourceDate = lastEpoch ? new Date(lastEpoch * 1000) : null;
    const asOfDate = sourceDate
      ? sourceDate.toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' })
      : null;

    return {
      ...base,
      price: latestPrice !== null ? Number(latestPrice.toFixed(2)) : null,
      changePct: changePct !== null ? Number(changePct.toFixed(2)) : null,
      asOfDate,
      sourceTimestamp: sourceDate ? sourceDate.toISOString() : null,
      sparkline: cleanCloses.length >= 2 ? cleanCloses.slice(-SPARKLINE_LIMIT).map((v) => Number(v.toFixed(2))) : [],
    };
  } catch {
    return base;
  }
}

export async function GET() {
  const supabase = getAdminSupabase();

  try {
    const symbols = ETF_PROXIES.map((p) => p.symbol);
    const cutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [xu100Card, assetsRes, fxRes] = await Promise.all([
      fetchXu100FromYahoo(),
      supabase.from('assets').select('id, symbol').in('symbol', symbols),
      supabase
        .from('fx_rates')
        .select('date, rate')
        .eq('pair', 'USDTRY')
        .order('date', { ascending: false })
        .limit(SPARKLINE_LIMIT),
    ]);

    const assetIdBySymbol = new Map<string, string>();
    const assetIds: string[] = [];
    for (const row of (assetsRes.data || []) as Array<{ id: string; symbol: string }>) {
      assetIdBySymbol.set(row.symbol, row.id);
      assetIds.push(row.id);
    }

    const barsByAssetId = new Map<string, Array<{ date: string; close: number }>>();
    if (assetIds.length > 0) {
      const { data: phRows } = await supabase
        .from('price_history')
        .select('asset_id, date, close')
        .in('asset_id', assetIds)
        .gte('date', cutoff)
        .order('date', { ascending: true });

      for (const r of (phRows || []) as Array<{ asset_id: string; date: string; close: number | string }>) {
        const closeNum = Number(r.close);
        if (!Number.isFinite(closeNum) || closeNum <= 0) continue;
        const list = barsByAssetId.get(r.asset_id) ?? [];
        list.push({ date: r.date, close: closeNum });
        barsByAssetId.set(r.asset_id, list);
      }
    }

    const etfCards: HomeIndexCard[] = ETF_PROXIES.map((proxy) => {
      const aid = assetIdBySymbol.get(proxy.symbol);
      const bars = (aid ? barsByAssetId.get(aid) : undefined) ?? [];
      const tail = bars.slice(-SPARKLINE_LIMIT);
      const latest = tail.length > 0 ? tail[tail.length - 1] : null;
      const prev = tail.length >= 2 ? tail[tail.length - 2] : null;
      const changePct =
        latest && prev && prev.close > 0 ? ((latest.close - prev.close) / prev.close) * 100 : null;

      return {
        id: proxy.id,
        label: proxy.label,
        labelTr: proxy.labelTr,
        symbol: proxy.symbol,
        isProxy: true,
        currency: proxy.currency,
        price: latest ? Number(latest.close.toFixed(2)) : null,
        changePct: changePct !== null ? Number(changePct.toFixed(2)) : null,
        asOfDate: latest ? latest.date : null,
        sourceTimestamp: latest ? `${latest.date}T21:00:00.000Z` : null,
        market: 'US',
        sparkline: tail.length >= 2 ? tail.map((b) => Number(b.close.toFixed(2))) : [],
      };
    });

    const fxRowsAsc = ((fxRes.data || []) as Array<{ date: string; rate: number | string }>)
      .map((r) => ({ date: r.date, rate: Number(r.rate) }))
      .filter((r) => Number.isFinite(r.rate) && r.rate > 0)
      .reverse();
    const fxLatest = fxRowsAsc.length > 0 ? fxRowsAsc[fxRowsAsc.length - 1] : null;
    const fxPrev = fxRowsAsc.length >= 2 ? fxRowsAsc[fxRowsAsc.length - 2] : null;
    const fxChangePct =
      fxLatest && fxPrev && fxPrev.rate > 0 ? ((fxLatest.rate - fxPrev.rate) / fxPrev.rate) * 100 : null;

    const fxCard: HomeIndexCard = {
      id: 'usdtry',
      label: 'USD/TRY',
      labelTr: 'USD/TRY',
      symbol: 'USDTRY',
      isProxy: false,
      currency: 'FX',
      price: fxLatest ? Number(fxLatest.rate.toFixed(4)) : null,
      changePct: fxChangePct !== null ? Number(fxChangePct.toFixed(2)) : null,
      asOfDate: fxLatest ? fxLatest.date : null,
      sourceTimestamp: fxLatest ? `${fxLatest.date}T12:00:00.000Z` : null,
      market: 'FX',
      sparkline: fxRowsAsc.length >= 2 ? fxRowsAsc.map((r) => Number(r.rate.toFixed(4))) : [],
    };

    const cards: HomeIndexCard[] = [xu100Card, ...etfCards, fxCard];

    return NextResponse.json(
      {
        cards,
        generatedAt: new Date().toISOString(),
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to load market indices';
    return NextResponse.json(
      { error: message },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
