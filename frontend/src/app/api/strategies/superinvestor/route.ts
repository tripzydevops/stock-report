import { NextRequest, NextResponse } from 'next/server';
import { getAdminSupabase, getAuthenticatedSupabase, getServerSupabase } from '@/lib/supabaseServer';
import { handleUserEntitlementsRequest } from '@/lib/saasControls';
import {
  evaluateSuperinvestorStrategies,
  type RawFundamentalAsset,
} from '@/lib/superinvestorStrategies';

export const dynamic = 'force-dynamic';

const FREE_VISIBLE_ROWS = 5;

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const rawMarket = (url.searchParams.get('market') || 'ALL').toUpperCase();
    const marketFilter: 'ALL' | 'US' | 'BIST' =
      rawMarket === 'US' ? 'US' : rawMarket === 'BIST' ? 'BIST' : 'ALL';

    // 1. Resolve user tier & admin status via canonical SaaS entitlements
    let planTier = 'FREE';
    let isProUnlocked = false;
    try {
      const ent = await handleUserEntitlementsRequest({
        authClient: getAuthenticatedSupabase(request),
        adminSupabase: getAdminSupabase(),
      });
      if (ent.status === 200 && ent.body) {
        const body = ent.body as Record<string, any>;
        planTier = String(body.planTier || 'FREE').toUpperCase();
        const isAdmin = Boolean(body.isAdmin);
        isProUnlocked = isAdmin || planTier === 'PRO' || planTier === 'PRO_PLUS';
      }
    } catch (e) {
      // Unauthenticated or fallback -> treat as FREE
      planTier = 'FREE';
      isProUnlocked = false;
    }

    const db = getAdminSupabase() || getServerSupabase();

    // 2. Fetch fundamentals joined with active assets (paginated up to 2,000)
    const buildFundQuery = () => {
      let qb = db
        .from('asset_fundamentals')
        .select('asset_id, data, assets!inner(id, symbol, name, market, currency, sector, is_active)')
        .eq('assets.is_active', true);
      if (marketFilter === 'US' || marketFilter === 'BIST') {
        qb = qb.eq('assets.market', marketFilter);
      } else {
        qb = qb.in('assets.market', ['US', 'BIST']);
      }
      return qb;
    };

    const [fPage1, fPage2, sPage1, sPage2] = await Promise.all([
      buildFundQuery().range(0, 999),
      buildFundQuery().range(1000, 1999),
      db.from('v_asset_screener').select('asset_id, latest_price, composite_score').range(0, 999),
      db.from('v_asset_screener').select('asset_id, latest_price, composite_score').range(1000, 1999),
    ]);

    if (fPage1.error) {
      console.error('Superinvestor fundamentals query error:', fPage1.error);
      return NextResponse.json({ error: fPage1.error.message }, { status: 500 });
    }

    const screenerMap = new Map<string, { latestPrice: number | null; compositeScore: number | null }>();
    for (const s of [...(sPage1.data || []), ...(sPage2.data || [])]) {
      if (!s?.asset_id) continue;
      screenerMap.set(String(s.asset_id), {
        latestPrice: s.latest_price != null ? Number(s.latest_price) : null,
        compositeScore: s.composite_score != null ? Number(s.composite_score) : null,
      });
    }

    const rawAssets: RawFundamentalAsset[] = [];
    for (const row of [...(fPage1.data || []), ...(fPage2.data || [])]) {
      const a = Array.isArray((row as any).assets) ? (row as any).assets[0] : (row as any).assets;
      if (!a || !a.id || !row.data) continue;
      const sc = screenerMap.get(String(a.id));
      rawAssets.push({
        assetId: String(a.id),
        symbol: String(a.symbol || ''),
        name: String(a.name || a.symbol || ''),
        market: String(a.market || 'US'),
        currency: String(a.currency || (a.market === 'BIST' ? 'TRY' : 'USD')),
        sector: a.sector ? String(a.sector) : null,
        compositeScore: sc?.compositeScore ?? null,
        latestPrice: sc?.latestPrice ?? null,
        fundamentalsData: row.data as Record<string, any>,
      });
    }

    const evaluated = evaluateSuperinvestorStrategies(rawAssets, marketFilter);

    // 3. Apply server-side tier gating so FREE users never receive unlocked Pro scores or hidden rows
    const gatedStrategies = evaluated.map((group) => {
      if (isProUnlocked) {
        return {
          ...group,
          scoreLocked: false,
          lockedRowCount: 0,
        };
      }
      const visibleRows = group.rows.slice(0, FREE_VISIBLE_ROWS).map((r) => ({
        ...r,
        compositeScore: null,
      }));
      return {
        ...group,
        rows: visibleRows,
        scoreLocked: true,
        lockedRowCount: Math.max(0, group.totalCount - visibleRows.length),
      };
    });

    return NextResponse.json({
      market: marketFilter,
      planTier,
      isProUnlocked,
      freeVisibleLimit: FREE_VISIBLE_ROWS,
      evaluatedAssetCount: rawAssets.length,
      strategies: gatedStrategies,
    });
  } catch (err: unknown) {
    console.error('Superinvestor strategies route exception:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}
