import { NextRequest, NextResponse } from 'next/server';
import { getAdminSupabase, getAuthenticatedSupabase, getServerSupabase } from '@/lib/supabaseServer';
import { handleUserEntitlementsRequest } from '@/lib/saasControls';
import {
  evaluateSuperinvestorStrategies,
  resolveSuperinvestorAccess,
  applyStrategyTierGate,
  type RawFundamentalAsset,
} from '@/lib/superinvestorStrategies';

export const dynamic = 'force-dynamic';

const FREE_VISIBLE_ROWS = 5;
const CACHE_TTL_MS = 15 * 60 * 1000;
const strategyCache = new Map<string, { expiresAt: number; payload: Record<string, unknown> }>();

export async function GET(request: NextRequest) {
  try {
    const url = new URL(request.url);
    const rawMarket = (url.searchParams.get('market') || 'ALL').toUpperCase();
    const marketFilter: 'ALL' | 'US' | 'BIST' =
      rawMarket === 'US' ? 'US' : rawMarket === 'BIST' ? 'BIST' : 'ALL';

    // 1. Resolve user tier & admin status via canonical SaaS entitlements (`body.plan.tier` & `body.plan.isAdmin`)
    let planTier = 'FREE';
    let isProUnlocked = false;
    try {
      const ent = await handleUserEntitlementsRequest({
        authClient: getAuthenticatedSupabase(request),
        adminSupabase: getAdminSupabase(),
      });
      if (ent.status === 200 && ent.body) {
        const access = resolveSuperinvestorAccess(ent.body as Record<string, any>);
        planTier = access.planTier;
        isProUnlocked = access.isProUnlocked;
      }
    } catch {
      planTier = 'FREE';
      isProUnlocked = false;
    }

    const forceRefresh = url.searchParams.get('refresh') === '1';
    const cacheKey = `${marketFilter}|${isProUnlocked ? 'pro' : 'free'}`;
    if (!forceRefresh) {
      const cached = strategyCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return NextResponse.json(cached.payload, {
          headers: { 'X-Strategy-Cache': 'HIT' },
        });
      }
    }

    const db = getAdminSupabase() || getServerSupabase();

    // 2. Fetch fundamentals joined with active assets (paginated up to 2,000)
    const buildFundQuery = () => {
      let qb = db
        .from('asset_fundamentals')
        .select('asset_id, data, assets!inner(id, symbol, name, market, currency, sector, is_active, asset_class)')
        .eq('assets.asset_class', 'stock')
        .eq('assets.is_active', true);
      if (marketFilter === 'US' || marketFilter === 'BIST') {
        qb = qb.eq('assets.market', marketFilter);
      } else {
        qb = qb.in('assets.market', ['US', 'BIST']);
      }
      return qb;
    };

    const cutoff365dIso = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
    const todayIso = new Date().toISOString().slice(0, 10);

    const fetchAllBistDividends = async (): Promise<any[]> => {
      if (marketFilter === 'US') return [];
      const rows: any[] = [];
      const pageSize = 1000;
      for (let page = 0; page < 10; page++) {
        const from = page * pageSize;
        const { data, error } = await db
          .from('asset_dividends')
          .select('asset_id, amount, net_amount, currency, ex_date')
          .eq('currency', 'TRY')
          .gte('ex_date', cutoff365dIso)
          .lte('ex_date', todayIso)
          .order('ex_date', { ascending: false })
          .order('asset_id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          console.error(`[superinvestor] BIST dividend fallback page ${page} failed:`, error.message);
          break;
        }
        const batch = data || [];
        rows.push(...batch);
        if (batch.length < pageSize) break;
      }
      return rows;
    };

    // Full dividend history (10y) for streak / growth metrics, aggregated per asset per calendar year
    const cutoff10yIso = `${new Date().getFullYear() - 10}-01-01`;
    const fetchDividendHistory = async (): Promise<Map<string, Record<number, number>>> => {
      const out = new Map<string, Record<number, number>>();
      const pageSize = 1000;
      for (let page = 0; page < 40; page++) {
        const from = page * pageSize;
        const { data, error } = await db
          .from('asset_dividends')
          .select('asset_id, amount, net_amount, ex_date')
          .gte('ex_date', cutoff10yIso)
          .lte('ex_date', todayIso)
          .order('ex_date', { ascending: false })
          .order('asset_id', { ascending: true })
          .range(from, from + pageSize - 1);
        if (error) {
          console.error(`[superinvestor] dividend history page ${page} failed:`, error.message);
          break;
        }
        const batch = data || [];
        for (const d of batch) {
          const amt = Number(d.amount) > 0 ? Number(d.amount) : (Number(d.net_amount) || 0);
          if (!d.asset_id || amt <= 0 || !d.ex_date) continue;
          const y = Number(String(d.ex_date).slice(0, 4));
          const rec = out.get(String(d.asset_id)) || {};
          rec[y] = (rec[y] || 0) + amt;
          out.set(String(d.asset_id), rec);
        }
        if (batch.length < pageSize) break;
      }
      return out;
    };

    const [fPage1, fPage2, sPage1, sPage2, bistDivRows, divHistory] = await Promise.all([
      buildFundQuery().range(0, 999),
      buildFundQuery().range(1000, 1999),
      db.from('v_asset_screener').select('asset_id, latest_price, composite_score').range(0, 999),
      db.from('v_asset_screener').select('asset_id, latest_price, composite_score').range(1000, 1999),
      fetchAllBistDividends(),
      fetchDividendHistory(),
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

    // Trailing 12M BIST dividend sum per asset_id (fully paginated with stable tiebreaker)
    const bistTtmDivSum = new Map<string, number>();
    for (const d of bistDivRows) {
      if (!d?.asset_id) continue;
      const amt = d.net_amount != null && Number(d.net_amount) > 0 ? Number(d.net_amount) : Number(d.amount) || 0;
      if (amt <= 0) continue;
      const aid = String(d.asset_id);
      bistTtmDivSum.set(aid, (bistTtmDivSum.get(aid) || 0) + amt);
    }

    const rawAssets: RawFundamentalAsset[] = [];
    for (const row of [...(fPage1.data || []), ...(fPage2.data || [])]) {
      const a = Array.isArray((row as any).assets) ? (row as any).assets[0] : (row as any).assets;
      if (!a || !a.id || !row.data) continue;
      const sc = screenerMap.get(String(a.id));
      const latestPrice = sc?.latestPrice ?? null;
      const ttmDiv = bistTtmDivSum.get(String(a.id)) || 0;
      const fallbackYield =
        String(a.market || '').toUpperCase() === 'BIST' && ttmDiv > 0 && latestPrice && latestPrice > 0
          ? Number(((ttmDiv / latestPrice) * 100).toFixed(2))
          : null;
      rawAssets.push({
        assetId: String(a.id),
        symbol: String(a.symbol || ''),
        name: String(a.name || a.symbol || ''),
        market: String(a.market || 'US'),
        currency: String(a.currency || (a.market === 'BIST' ? 'TRY' : 'USD')),
        sector: a.sector ? String(a.sector) : null,
        compositeScore: sc?.compositeScore ?? null,
        latestPrice,
        dividendYieldFallbackPct: fallbackYield && fallbackYield <= 25 ? fallbackYield : null,
        dividendHistory: divHistory.get(String(a.id)) ?? null,
        fundamentalsData: row.data as Record<string, any>,
      });
    }

    const evaluated = evaluateSuperinvestorStrategies(rawAssets, marketFilter);

    // 3. Apply server-side tier gating so FREE users never receive unlocked Pro scores or hidden rows
    const gatedStrategies = applyStrategyTierGate(evaluated, isProUnlocked, FREE_VISIBLE_ROWS);

    const payload = {
      market: marketFilter,
      planTier,
      isProUnlocked,
      freeVisibleLimit: FREE_VISIBLE_ROWS,
      evaluatedAssetCount: rawAssets.length,
      strategies: gatedStrategies,
    };
    strategyCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });

    return NextResponse.json(payload, {
      headers: { 'X-Strategy-Cache': 'MISS' },
    });
  } catch (err: unknown) {
    console.error('Superinvestor strategies route exception:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Internal Server Error' },
      { status: 500 }
    );
  }
}
