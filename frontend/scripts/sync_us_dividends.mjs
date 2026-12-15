#!/usr/bin/env node
/**
 * Syncs trailing 1Y & declared upcoming US dividend events from Yahoo Finance v8
 * chart API into Supabase `asset_dividends` (idempotent upsert on asset_id,ex_date).
 *
 * Usage:
 *   node scripts/sync_us_dividends.mjs                         # sync all active US assets
 *   node scripts/sync_us_dividends.mjs --symbols=TRIN,JEPI     # sync specific symbols
 *   node scripts/sync_us_dividends.mjs --dry-run --limit=20    # preview without writing
 */

import { createClient } from '@supabase/supabase-js';
import { fileURLToPath } from 'node:url';

export function parseYahooDividendEvents(symbol, assetId, chartJson, now = new Date()) {
  const result = chartJson?.chart?.result?.[0];
  if (!result) return [];

  const price = Number(result?.meta?.regularMarketPrice || 0);
  const currency = String(result?.meta?.currency || 'USD').toUpperCase();
  const rawDivs = Object.values(result?.events?.dividends || {});
  if (rawDivs.length === 0) return [];

  const byDate = new Map();
  for (const d of rawDivs) {
    const ts = Number(d?.date);
    const amount = Number(d?.amount);
    if (!Number.isFinite(ts) || !Number.isFinite(amount) || amount <= 0) continue;
    const exDate = new Date(ts * 1000).toISOString().slice(0, 10);
    const prev = byDate.get(exDate);
    if (prev) {
      // Combine same-day regular + special dividends so total cash payout on ex_date is never dropped
      const combined = Number((prev.amount + amount).toFixed(6));
      prev.amount = combined;
      prev.gross_amount = combined;
    } else {
      // Omit payment_date (rather than sending null) so existing known pay dates are never clobbered on upsert
      byDate.set(exDate, {
        asset_id: assetId,
        symbol,
        ex_date: exDate,
        amount: Number(amount.toFixed(6)),
        net_amount: null,
        gross_amount: Number(amount.toFixed(6)),
        currency,
        yield_pct: null,
        is_confirmed: true,
        source: 'YAHOO_LIVE',
      });
    }
  }

  const rows = Array.from(byDate.values()).sort((a, b) => a.ex_date.localeCompare(b.ex_date));

  // Attach trailing 365-day yield_pct strictly over ex_dates within (refMs - 365d, refMs]
  if (price > 0 && rows.length > 0) {
    const refMs = now.getTime();
    const cutoffMs = refMs - 365 * 86400000;
    const ttmSum = rows
      .filter((r) => {
        const ms = Date.parse(`${r.ex_date}T00:00:00Z`);
        return Number.isFinite(ms) && ms > cutoffMs && ms <= refMs;
      })
      .reduce((acc, r) => acc + r.amount, 0);
    const ttmYield = Number(((ttmSum / price) * 100).toFixed(2));
    if (ttmYield > 0 && ttmYield <= 25) {
      rows[rows.length - 1].yield_pct = ttmYield;
    }
  }

  return rows;
}

async function fetchYahooChartDivs(symbol, fetchImpl = fetch, maxRetries = 2) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=1y&interval=1d&events=div`;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetchImpl(url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MarketPulseBot/1.0)' },
        signal: controller.signal,
      });
      if (res.ok) {
        return await res.json();
      }
      if ((res.status === 429 || res.status >= 500) && attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return null;
    } catch {
      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export async function runUsDividendSync({
  supabase,
  symbolsFilter = null,
  limit = null,
  dryRun = false,
  concurrency = 6,
  fetchImpl = fetch,
} = {}) {
  let query = supabase
    .from('assets')
    .select('id, symbol')
    .eq('market', 'US')
    .eq('is_active', true)
    .order('symbol', { ascending: true });

  if (symbolsFilter && symbolsFilter.length > 0) {
    query = query.in('symbol', symbolsFilter);
  }
  if (limit && Number.isFinite(limit) && limit > 0) {
    query = query.limit(Math.round(limit));
  }

  const { data: assets, error } = await query;
  if (error) {
    throw new Error(`Failed to load US assets: ${error.message}`);
  }

  const list = assets || [];
  let fetchedAssets = 0;
  let assetsWithDivs = 0;
  const allRows = [];

  for (let i = 0; i < list.length; i += concurrency) {
    const batch = list.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map(async (asset) => {
        const json = await fetchYahooChartDivs(asset.symbol, fetchImpl);
        if (!json) return [];
        fetchedAssets++;
        const rows = parseYahooDividendEvents(asset.symbol, asset.id, json);
        if (rows.length > 0) assetsWithDivs++;
        return rows;
      })
    );
    for (const rows of results) {
      allRows.push(...rows);
    }
    if (i + concurrency < list.length) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  let upserted = 0;
  let errors = 0;
  if (!dryRun) {
    const chunkSize = 100;
    for (let i = 0; i < allRows.length; i += chunkSize) {
      const chunk = allRows.slice(i, i + chunkSize);
      const { error: upErr } = await supabase
        .from('asset_dividends')
        .upsert(chunk, { onConflict: 'asset_id,ex_date' });
      if (upErr) {
        errors++;
        console.error(`[sync_us_dividends] Upsert chunk ${i} failed:`, upErr.message);
      } else {
        upserted += chunk.length;
      }
    }
  }

  return {
    dryRun,
    totalAssets: list.length,
    fetchedAssets,
    assetsWithDivs,
    rowsCollected: allRows.length,
    upserted,
    errors,
  };
}

function parseCliFlag(argv, name) {
  const eqPrefix = `--${name}=`;
  const eqArg = argv.find((a) => a.startsWith(eqPrefix));
  if (eqArg) return eqArg.slice(eqPrefix.length);
  const idx = argv.indexOf(`--${name}`);
  if (idx !== -1 && argv[idx + 1] && !argv[idx + 1].startsWith('--')) {
    return argv[idx + 1];
  }
  return null;
}

async function main() {
  const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!supabaseUrl || !serviceKey) {
    console.error('[sync_us_dividends] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    process.exit(1);
  }

  const rawSymbols = parseCliFlag(process.argv, 'symbols');
  const symbolsFilter = rawSymbols
    ? rawSymbols
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean)
    : null;
  const rawLimit = parseCliFlag(process.argv, 'limit');
  const limit = rawLimit ? Number(rawLimit) : null;
  const dryRun = process.argv.includes('--dry-run');

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const summary = await runUsDividendSync({ supabase, symbolsFilter, limit, dryRun });
  console.log('[sync_us_dividends] Complete:', JSON.stringify(summary));
  if (!dryRun && summary.errors > 0 && summary.upserted === 0) {
    process.exit(1);
  }
}

const isDirectRun =
  process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase();
if (isDirectRun) {
  main().catch((err) => {
    console.error('[sync_us_dividends] Fatal:', err);
    process.exit(1);
  });
}
