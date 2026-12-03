#!/usr/bin/env node
/**
 * CI & Ops health monitor for scheduled dividend synchronization runs.
 * Reads recent runs from public.dividend_sync_runs + unresolved gross=net review count
 * and exits 1 when healthStatus === 'CRITICAL'.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { evaluateDividendSyncHealth } from '../src/lib/dividendMonitor.mjs';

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

const [{ data: runs, error: runsErr }, { count: reviewCount, error: reviewErr }] = await Promise.all([
  supabase
    .from('dividend_sync_runs')
    .select('*')
    .order('completed_at', { ascending: false })
    .limit(10),
  supabase
    .from('dividends')
    .select('id', { count: 'exact', head: true })
    .eq('source', 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW'),
]);

if (runsErr) {
  console.error('Failed querying dividend_sync_runs:', runsErr.message);
  process.exit(1);
}
if (reviewErr) {
  console.warn('Warning querying review count:', reviewErr.message);
}

const summary = evaluateDividendSyncHealth({
  runs: runs || [],
  reviewCount: reviewCount || 0,
});

console.log(JSON.stringify({
  healthStatus: summary.healthStatus,
  lastSuccessAt: summary.lastSuccessAt,
  ageHours: summary.ageHours,
  consecutiveFailures: summary.consecutiveFailures,
  reviewQueueCount: summary.reviewQueueCount,
  alerts: summary.alerts,
}, null, 2));

if (summary.healthStatus === 'CRITICAL') {
  process.exit(1);
}
