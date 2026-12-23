import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { resolveAdminActor } from '@/lib/adminAuth';

export const dynamic = 'force-dynamic';

export interface CompletedExperimentalSignal {
  symbol: string;
  name: string;
  market: 'BIST' | 'US';
  currency: string;
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  initialStop: number;
  returnPct: number;
  rMultiple: number;
  holdBars: number;
  outcome: 'SUCCESS' | 'FAILURE';
  exitReason: 'TRAIL_EXIT' | 'STOP_LOSS';
  marketBreadthPct: number;
  breadthPassed: boolean;
}

export interface ExperimentalSignalItem {
  symbol: string;
  name: string;
  market: 'BIST' | 'US';
  currency: string;
  signalDate: string;
  latestDate: string;
  entryPrice: number;
  latestPrice: number;
  initialStop: number;
  trailStop: number;
  ema20Hi: number;
  ema20Lo: number;
  ema200: number;
  atr14: number;
  riskPct: number;
  unrealizedPct: number;
  marketBreadthPct: number;
  breadthPassed: boolean;
  status: 'FRESH' | 'ACTIVE' | 'BREADTH_GATED';
  barsSinceSignal: number;
}

interface OhlcBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

function computeEma(values: number[], span: number): number[] {
  const out = new Array<number>(values.length);
  const alpha = 2 / (span + 1);
  let prev = values[0];
  out[0] = prev;
  for (let i = 1; i < values.length; i++) {
    prev = alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

function computeAtr14(bars: OhlcBar[]): number[] {
  const n = bars.length;
  const tr = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const hl = bars[i].high - bars[i].low;
    if (i === 0) {
      tr[i] = hl;
    } else {
      const prevClose = bars[i - 1].close;
      tr[i] = Math.max(hl, Math.abs(bars[i].high - prevClose), Math.abs(bars[i].low - prevClose));
    }
  }
  const atr = new Array<number>(n).fill(NaN);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += tr[i];
    if (i >= 14) sum -= tr[i - 14];
    if (i >= 13) atr[i] = sum / 14;
  }
  return atr;
}

export async function GET(request: NextRequest) {
  try {
    const authClient = getAuthenticatedSupabase(request);
    const adminDb = getAdminSupabase();
    const actor = await resolveAdminActor({
      authClient,
      adminSupabase: adminDb,
      minRole: 'SUPPORT',
    });
    if (!actor.ok) {
      return NextResponse.json({ error: actor.error || 'Forbidden' }, { status: actor.status || 403 });
    }

    if (!adminDb) {
      return NextResponse.json({ error: 'Admin database client unavailable' }, { status: 500 });
    }

    const marketFilter = (request.nextUrl.searchParams.get('market') || 'ALL').toUpperCase();

    // 1. Load active BIST & US stocks
    let assetsQuery = adminDb
      .from('assets')
      .select('id, symbol, name, market, currency')
      .eq('is_active', true)
      .eq('asset_class', 'stock')
      .in('market', ['BIST', 'US']);

    if (marketFilter === 'BIST' || marketFilter === 'US') {
      assetsQuery = assetsQuery.eq('market', marketFilter);
    }

    const { data: assets, error: assetsErr } = await assetsQuery;
    if (assetsErr) {
      return NextResponse.json({ error: assetsErr.message }, { status: 500 });
    }
    if (!assets || assets.length === 0) {
      return NextResponse.json({
        strategy: {
          id: 'ema20_hilo_variant_d',
          name: '20 EMA High/Low Channel Trend Follower (Variant D)',
          rules: 'Long-Only · Breakout > EMA20 High + Bullish Confirm · Close > EMA200 · Market Breadth ≥ 50% · Trail Exit < EMA20 Low',
        },
        breadth: { BIST: null, US: null },
        scannedAssets: 0,
        signals: [],
        generatedAt: new Date().toISOString(),
      });
    }

    // 2. Fetch ~400 calendar days of daily OHLC bars (guarantees >= 250 trading bars for EMA200)
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 400);
    const cutoffIso = cutoffDate.toISOString().slice(0, 10);

    const barsByAsset = new Map<string, OhlcBar[]>();
    const assetIds = assets.map((a) => a.id);

    // Fetch in chunks of 3 assets (3 * ~280 bars = ~840 rows < PostgREST 1000-row cap)
    // in parallel batches of 10 for fast execution
    const chunks: string[][] = [];
    for (let c = 0; c < assetIds.length; c += 3) {
      chunks.push(assetIds.slice(c, c + 3));
    }

    for (let b = 0; b < chunks.length; b += 10) {
      const batch = chunks.slice(b, b + 10);
      const batchResults = await Promise.all(
        batch.map((chunkIds) =>
          adminDb
            .from('price_history')
            .select('asset_id, date, open, high, low, close')
            .in('asset_id', chunkIds)
            .gte('date', cutoffIso)
            .order('date', { ascending: true })
            .limit(1000)
        )
      );

      for (const res of batchResults) {
        for (const r of res.data || []) {
          const o = Number(r.open);
          const h = Number(r.high);
          const l = Number(r.low);
          const cl = Number(r.close);
          if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l) || !Number.isFinite(cl) || cl <= 0) {
            continue;
          }
          let arr = barsByAsset.get(r.asset_id);
          if (!arr) {
            arr = [];
            barsByAsset.set(r.asset_id, arr);
          }
          arr.push({ date: String(r.date).slice(0, 10), open: o, high: h, low: l, close: cl });
        }
      }
    }

    // 3. Compute indicators per asset & causal daily market breadth
    interface PreparedAsset {
      asset: { id: string; symbol: string; name: string; market: 'BIST' | 'US'; currency: string };
      bars: OhlcBar[];
      ema20Hi: number[];
      ema20Lo: number[];
      ema200: number[];
      atr14: number[];
    }

    const prepared: PreparedAsset[] = [];
    const breadthCounts = new Map<string, [number, number]>(); // `${market}|${date}` -> [above, total]
    const latestBreadthDate: Record<'BIST' | 'US', string> = { BIST: '', US: '' };

    for (const a of assets) {
      const bars = barsByAsset.get(a.id);
      if (!bars || bars.length < 210) continue;

      const highs = bars.map((b) => b.high);
      const lows = bars.map((b) => b.low);
      const closes = bars.map((b) => b.close);

      const ema20Hi = computeEma(highs, 20);
      const ema20Lo = computeEma(lows, 20);
      const ema200 = computeEma(closes, 200);
      const atr14 = computeAtr14(bars);

      const mkt = a.market === 'BIST' ? 'BIST' : 'US';
      for (let i = 200; i < bars.length; i++) {
        const d = bars[i].date;
        const key = `${mkt}|${d}`;
        const rec = breadthCounts.get(key) || [0, 0];
        rec[1] += 1;
        if (bars[i].close > ema200[i]) rec[0] += 1;
        breadthCounts.set(key, rec);
        if (d > latestBreadthDate[mkt]) latestBreadthDate[mkt] = d;
      }

      prepared.push({
        asset: {
          id: a.id,
          symbol: a.symbol,
          name: a.name || a.symbol,
          market: mkt,
          currency: a.currency || (mkt === 'BIST' ? 'TRY' : 'USD'),
        },
        bars,
        ema20Hi,
        ema20Lo,
        ema200,
        atr14,
      });
    }

    const getBreadthPct = (mkt: 'BIST' | 'US', date: string): number | null => {
      const rec = breadthCounts.get(`${mkt}|${date}`);
      if (!rec || rec[1] < 5) return null;
      return Number(((rec[0] / rec[1]) * 100).toFixed(1));
    };

    const getLatestValidBreadth = (mkt: 'BIST' | 'US'): number | null => {
      let bestDate = '';
      let bestPct: number | null = null;
      for (const [key, rec] of breadthCounts.entries()) {
        if (!key.startsWith(`${mkt}|`) || rec[1] < 5) continue;
        const d = key.slice(mkt.length + 1);
        if (d > bestDate) {
          bestDate = d;
          bestPct = Number(((rec[0] / rec[1]) * 100).toFixed(1));
        }
      }
      return bestPct;
    };

    const latestBreadth = {
      BIST: getLatestValidBreadth('BIST'),
      US: getLatestValidBreadth('US'),
    };

    // 4. Scan last 10 trading bars for live/active signals AND last 60 bars for completed (Success/Failure) signals
    const signals: ExperimentalSignalItem[] = [];
    const completedSignals: CompletedExperimentalSignal[] = [];
    const MIN_BREADTH_PCT = 50.0;

    for (const p of prepared) {
      const { asset, bars, ema20Hi, ema20Lo, ema200, atr14 } = p;
      const n = bars.length;
      const lastIdx = n - 1;
      const scanStart = Math.max(205, n - 10);

      // 4a. Live / Active signals (last 10 bars still holding above EMA20 Low)
      for (let i = lastIdx; i >= scanStart; i--) {
        const atr = atr14[i];
        if (!Number.isFinite(atr) || atr <= 0) continue;

        const prevClose = bars[i - 1].close;
        const ret1d = prevClose > 0 ? (bars[i].close - prevClose) / prevClose : 0;
        if (asset.market === 'BIST' && ret1d <= -0.095) continue;

        const isVariantDEntry =
          bars[i - 2].close <= ema20Hi[i - 2] &&
          bars[i - 1].close > ema20Hi[i - 1] &&
          bars[i].close > bars[i].open &&
          bars[i].close > ema20Hi[i] &&
          bars[i].close > ema200[i];

        if (!isVariantDEntry) continue;

        // Check if trade is still alive (no bar after i closed below ema20Lo)
        let exited = false;
        for (let k = i + 1; k <= lastIdx; k++) {
          if (bars[k].close < ema20Lo[k]) {
            exited = true;
            break;
          }
        }
        if (exited) break;

        const breadthAtSignal = getBreadthPct(asset.market, bars[i].date) ?? 0;
        const breadthPassed = breadthAtSignal >= MIN_BREADTH_PCT;
        const entryPrice = bars[i].close;
        const latestPrice = bars[lastIdx].close;
        const initialStop = Math.min(ema20Lo[i], entryPrice - atr);
        const riskPct = entryPrice > 0 ? ((entryPrice - initialStop) / entryPrice) * 100 : 0;
        const unrealizedPct = entryPrice > 0 ? ((latestPrice - entryPrice) / entryPrice) * 100 : 0;
        const barsSinceSignal = lastIdx - i;

        signals.push({
          symbol: asset.symbol,
          name: asset.name,
          market: asset.market,
          currency: asset.currency,
          signalDate: bars[i].date,
          latestDate: bars[lastIdx].date,
          entryPrice: Number(entryPrice.toFixed(2)),
          latestPrice: Number(latestPrice.toFixed(2)),
          initialStop: Number(initialStop.toFixed(2)),
          trailStop: Number(ema20Lo[lastIdx].toFixed(2)),
          ema20Hi: Number(ema20Hi[lastIdx].toFixed(2)),
          ema20Lo: Number(ema20Lo[lastIdx].toFixed(2)),
          ema200: Number(ema200[lastIdx].toFixed(2)),
          atr14: Number(atr.toFixed(2)),
          riskPct: Number(riskPct.toFixed(2)),
          unrealizedPct: Number(unrealizedPct.toFixed(2)),
          marketBreadthPct: breadthAtSignal,
          breadthPassed,
          status: !breadthPassed ? 'BREADTH_GATED' : barsSinceSignal === 0 ? 'FRESH' : 'ACTIVE',
          barsSinceSignal,
        });
        break;
      }

      // 4b. Completed signals (Success / Failure) over the last ~60 trading bars (non-overlapping per symbol)
      const histStart = Math.max(205, n - 65);
      let idx = histStart;
      while (idx < lastIdx) {
        const atr = atr14[idx];
        if (!Number.isFinite(atr) || atr <= 0) {
          idx++;
          continue;
        }
        const prevClose = bars[idx - 1].close;
        const ret1d = prevClose > 0 ? (bars[idx].close - prevClose) / prevClose : 0;
        if (asset.market === 'BIST' && ret1d <= -0.095) {
          idx++;
          continue;
        }
        const isEntry =
          bars[idx - 2].close <= ema20Hi[idx - 2] &&
          bars[idx - 1].close > ema20Hi[idx - 1] &&
          bars[idx].close > bars[idx].open &&
          bars[idx].close > ema20Hi[idx] &&
          bars[idx].close > ema200[idx];

        if (!isEntry) {
          idx++;
          continue;
        }

        const entryPrice = bars[idx].close;
        const initialStop = Math.min(ema20Lo[idx], entryPrice - atr);
        const risk = Math.max(0.0001, entryPrice - initialStop);
        const breadthAtEntry = getBreadthPct(asset.market, bars[idx].date) ?? 0;

        let exitIdx = -1;
        let exitPrice = 0;
        let exitReason: 'TRAIL_EXIT' | 'STOP_LOSS' = 'TRAIL_EXIT';

        for (let k = idx + 1; k <= lastIdx; k++) {
          if (bars[k].low <= initialStop) {
            exitIdx = k;
            exitPrice = Math.min(bars[k].open, initialStop);
            exitReason = 'STOP_LOSS';
            break;
          }
          if (bars[k].close < ema20Lo[k]) {
            exitIdx = k;
            exitPrice = bars[k].close;
            exitReason = 'TRAIL_EXIT';
            break;
          }
        }

        if (exitIdx === -1) {
          // Still open — handled by live/active signals above
          break;
        }

        const returnPct = entryPrice > 0 ? ((exitPrice - entryPrice) / entryPrice) * 100 : 0;
        const rMultiple = (exitPrice - entryPrice) / risk;

        completedSignals.push({
          symbol: asset.symbol,
          name: asset.name,
          market: asset.market,
          currency: asset.currency,
          entryDate: bars[idx].date,
          exitDate: bars[exitIdx].date,
          entryPrice: Number(entryPrice.toFixed(2)),
          exitPrice: Number(exitPrice.toFixed(2)),
          initialStop: Number(initialStop.toFixed(2)),
          returnPct: Number(returnPct.toFixed(2)),
          rMultiple: Number(rMultiple.toFixed(2)),
          holdBars: exitIdx - idx,
          outcome: returnPct > 0 ? 'SUCCESS' : 'FAILURE',
          exitReason,
          marketBreadthPct: breadthAtEntry,
          breadthPassed: breadthAtEntry >= MIN_BREADTH_PCT,
        });

        idx = exitIdx + 1;
      }
    }

    // Sort: FRESH first, then ACTIVE, then BREADTH_GATED, then newest date
    const rank = { FRESH: 0, ACTIVE: 1, BREADTH_GATED: 2 };
    signals.sort((a, b) => rank[a.status] - rank[b.status] || b.signalDate.localeCompare(a.signalDate));
    completedSignals.sort((a, b) => b.exitDate.localeCompare(a.exitDate));

    const wins = completedSignals.filter((c) => c.outcome === 'SUCCESS').length;
    const losses = completedSignals.length - wins;
    const avgReturnPct =
      completedSignals.length > 0
        ? Number((completedSignals.reduce((s, c) => s + c.returnPct, 0) / completedSignals.length).toFixed(2))
        : 0;
    const avgR =
      completedSignals.length > 0
        ? Number((completedSignals.reduce((s, c) => s + c.rMultiple, 0) / completedSignals.length).toFixed(2))
        : 0;

    // Persist active & completed Variant D signals to `public.experimental_signals`
    // so track-record audits and SQL analytics work directly without recomputing in memory.
    const STRATEGY_ID = 'ema20_hilo_variant_d';
    const nowIso = new Date().toISOString();
    const rowsToPersist = [
      ...completedSignals.map((c) => ({
        strategy_id: STRATEGY_ID,
        symbol: c.symbol,
        name: c.name,
        market: c.market,
        currency: c.currency,
        entry_date: c.entryDate,
        exit_date: c.exitDate,
        entry_price: c.entryPrice,
        exit_price: c.exitPrice,
        initial_stop: c.initialStop,
        trail_stop: null,
        return_pct: c.returnPct,
        r_multiple: c.rMultiple,
        hold_bars: c.holdBars,
        status: 'COMPLETED',
        outcome: c.outcome,
        exit_reason: c.exitReason,
        market_breadth_pct: c.marketBreadthPct,
        breadth_passed: c.breadthPassed,
        synced_at: nowIso,
      })),
      ...signals.map((s) => ({
        strategy_id: STRATEGY_ID,
        symbol: s.symbol,
        name: s.name,
        market: s.market,
        currency: s.currency,
        entry_date: s.signalDate,
        exit_date: null,
        entry_price: s.entryPrice,
        exit_price: s.latestPrice,
        initial_stop: s.initialStop,
        trail_stop: s.trailStop,
        return_pct: s.unrealizedPct,
        r_multiple: null,
        hold_bars: s.barsSinceSignal,
        status: s.status,
        outcome: null,
        exit_reason: null,
        market_breadth_pct: s.marketBreadthPct,
        breadth_passed: s.breadthPassed,
        synced_at: nowIso,
      })),
    ];

    if (rowsToPersist.length > 0) {
      try {
        for (let i = 0; i < rowsToPersist.length; i += 200) {
          const chunk = rowsToPersist.slice(i, i + 200);
          const { error: upsertErr } = await adminDb
            .from('experimental_signals')
            .upsert(chunk, { onConflict: 'strategy_id,symbol,entry_date' });
          if (upsertErr) {
            console.warn('experimental_signals upsert warning:', upsertErr.message);
          }
        }
      } catch (persistErr) {
        console.warn('experimental_signals persist exception:', persistErr);
      }
    }

    return NextResponse.json({
      strategy: {
        id: STRATEGY_ID,
        name: '20 EMA High/Low Channel Trend Follower (Variant D)',
        rules: 'Long-Only · Breakout > EMA20 High + Bullish Confirm · Close > EMA200 · Market Breadth ≥ 50% · Trail Exit < EMA20 Low',
      },
      breadth: latestBreadth,
      scannedAssets: prepared.length,
      signals,
      completedSignals,
      completedStats: {
        total: completedSignals.length,
        wins,
        losses,
        winRatePct: completedSignals.length > 0 ? Number(((wins / completedSignals.length) * 100).toFixed(1)) : 0,
        avgReturnPct,
        avgR,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
