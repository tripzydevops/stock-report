import { NextResponse } from 'next/server';
import { getAdminSupabase, getServerSupabase } from '@/lib/supabaseServer';
import {
  computeSupportResistanceLevels,
  type OhlcvBar,
} from '@/lib/supportResistanceEngine';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const rawSymbol = (searchParams.get('symbol') || '').trim().toUpperCase();
    if (!rawSymbol) {
      return NextResponse.json({ status: 'error', message: 'symbol is required' }, { status: 400 });
    }

    const db = getAdminSupabase() || getServerSupabase();
    const clean = rawSymbol.replace(/\.IS$/i, '');
    const candidates = rawSymbol.endsWith('.IS') ? [rawSymbol, clean] : [rawSymbol, `${clean}.IS`];

    const { data: assetRows, error: assetErr } = await db
      .from('assets')
      .select('id, symbol, market, currency')
      .in('symbol', candidates)
      .limit(1);

    if (assetErr || !assetRows || assetRows.length === 0) {
      return NextResponse.json({ status: 'error', message: 'Asset not found' }, { status: 404 });
    }

    const asset = assetRows[0];
    const { data: bars, error: phErr } = await db
      .from('price_history')
      .select('date, open, high, low, close, volume')
      .eq('asset_id', asset.id)
      .order('date', { ascending: false })
      .limit(260);

    if (phErr || !bars) {
      return NextResponse.json({ status: 'error', message: 'Failed to load price history' }, { status: 500 });
    }

    const ohlcv: OhlcvBar[] = (bars as any[]).map((b) => {
      const close = Number(b.close);
      const open = b.open != null ? Number(b.open) : close;
      const high = b.high != null ? Number(b.high) : Math.max(open, close);
      const low = b.low != null ? Number(b.low) : Math.min(open, close);
      return {
        date: String(b.date).slice(0, 10),
        open,
        high,
        low,
        close,
        volume: b.volume != null ? Number(b.volume) : null,
      };
    });

    const sr = computeSupportResistanceLevels(ohlcv);

    return NextResponse.json(
      {
        status: 'success',
        symbol: asset.symbol,
        market: asset.market,
        currency: asset.currency || (asset.market === 'BIST' ? 'TRY' : 'USD'),
        ...sr,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
        },
      }
    );
  } catch (error: any) {
    return NextResponse.json(
      { status: 'error', message: error?.message || 'Server error' },
      { status: 500 }
    );
  }
}
