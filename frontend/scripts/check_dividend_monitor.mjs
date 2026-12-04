#!/usr/bin/env node
/**
 * CI & Ops health monitor for scheduled dividend synchronization runs.
 * Reads recent runs from public.dividend_sync_runs + asset_dividends coverage/review queue
 * and exits 1 when healthStatus === 'CRITICAL'.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import {
  computeSourceCoverage,
  evaluateDividendSyncHealth,
  mergeYahooCoverageCounts,
} from '../src/lib/dividendMonitor.mjs';

function loadLocalEnv() {
  for (const fname of ['.env.local', '.env.e2e.local']) {
    const p = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(p)) continue;
    for (const raw of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const k = line.slice(0, idx).trim();
      const v = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (k && !(k in process.env)) process.env[k] = v;
    }
  }
}

loadLocalEnv();

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const key =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SERVICE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.error('Missing SUPABASE_URL or Supabase key in environment.');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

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
  console.error('Failed querying dividend_sync_runs:', runsErr.message);
  process.exit(1);
}
if (reviewErr) {
  console.warn('Warning querying asset_dividends review count:', reviewErr.message);
}
if (nonYahooErr || yahooConfErr || yahooUnconfErr) {
  console.warn(
    'Warning querying asset_dividends source coverage:',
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

console.log(JSON.stringify({
  healthStatus: summary.healthStatus,
  sourceHealth: summary.sourceHealth,
  fintablesConsecutiveBlocks: summary.fintablesConsecutiveBlocks,
  fintablesRepeatedlyBlocked: summary.fintablesRepeatedlyBlocked,
  latestSourceTelemetry: summary.latestSourceTelemetry,
  lastSuccessAt: summary.lastSuccessAt,
  ageHours: summary.ageHours,
  consecutiveFailures: summary.consecutiveFailures,
  failedRuns7d: summary.failedRuns7d,
  reviewQueueCount: summary.reviewQueueCount,
  sourceCoverage: {
    totalRows: sourceCoverage.totalRows,
    confirmedRows: sourceCoverage.confirmedRows,
    pendingReviewRows: sourceCoverage.pendingReviewRows,
    byFamily: sourceCoverage.byFamily,
  },
  alerts: summary.alerts,
}, null, 2));

if (process.env.GITHUB_OUTPUT) {
  try {
    fs.appendFileSync(
      process.env.GITHUB_OUTPUT,
      [
        `health_status=${summary.healthStatus}`,
        `source_health=${summary.sourceHealth}`,
        `fintables_repeatedly_blocked=${summary.fintablesRepeatedlyBlocked ? 'true' : 'false'}`,
      ].join('\n') + '\n',
      'utf8'
    );
  } catch (outErr) {
    console.warn('Warning writing GITHUB_OUTPUT:', outErr instanceof Error ? outErr.message : String(outErr));
  }
}

if (summary.healthStatus === 'CRITICAL') {
  process.exit(1);
}
