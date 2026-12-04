import fs from 'fs';
import path from 'path';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

function loadLocalEnvFiles() {
  const candidates = [
    path.resolve(__dirname, '..', '.env.e2e.local'),
    path.resolve(__dirname, '..', '.env.local'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

loadLocalEnvFiles();

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required E2E environment variable "${name}".`);
  }
  return value;
}

const SUPABASE_URL = requireEnv('NEXT_PUBLIC_SUPABASE_URL');
const SUPABASE_ANON_KEY = requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY');
const E2E_ADMIN_EMAIL = requireEnv('E2E_ADMIN_EMAIL');
const E2E_ADMIN_PASSWORD = requireEnv('E2E_ADMIN_PASSWORD');
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

const MOCK_STATUS_PAYLOAD = {
  healthStatus: 'HEALTHY',
  lastSuccessAt: new Date(Date.now() - 3_600_000).toISOString(),
  ageHours: 1.0,
  consecutiveFailures: 0,
  failedRuns7d: 1,
  reviewQueueCount: 1,
  alerts: [
    {
      severity: 'warning',
      code: 'GROSS_EQUALS_NET_REVIEW_PENDING',
      message: '1 unverified gross=net dividend record(s) awaiting KAP net verification.',
    },
  ],
  sourceCoverage: {
    totalRows: 100,
    confirmedRows: 75,
    unconfirmedRows: 25,
    pendingReviewRows: 1,
    byFamily: [
      { family: 'KAP_OFFICIAL', label: 'KAP Official', count: 20, confirmedCount: 20, unconfirmedCount: 0, sharePct: 20.0 },
      { family: 'FINTABLES_CONFIRMED', label: 'Fintables Verified', count: 35, confirmedCount: 35, unconfirmedCount: 0, sharePct: 35.0 },
      { family: 'FINTABLES_NET_INFERRED', label: 'Fintables / Inferred', count: 15, confirmedCount: 0, unconfirmedCount: 15, sharePct: 15.0 },
      { family: 'REVIEW_FLAGGED', label: 'Gross=Net Review Flagged', count: 1, confirmedCount: 0, unconfirmedCount: 1, sharePct: 1.0 },
      { family: 'YAHOO_PROXY', label: 'Yahoo Legacy Proxy', count: 29, confirmedCount: 20, unconfirmedCount: 9, sharePct: 29.0 },
    ],
    bySource: {},
  },
  recentRuns: [
    {
      id: 'run-ops-2',
      trigger_source: 'github_actions',
      status: 'SUCCESS',
      records_processed: 46,
      records_upserted: 15,
      records_skipped: 31,
      records_failed: 0,
      attempt_number: 2,
      max_attempts: 3,
      duration_ms: 4800,
      started_at: new Date(Date.now() - 3_600_000).toISOString(),
      completed_at: new Date(Date.now() - 3_595_000).toISOString(),
    },
    {
      id: 'run-ops-1',
      trigger_source: 'github_actions',
      status: 'RETRYING',
      records_processed: 0,
      records_upserted: 0,
      records_skipped: 0,
      records_failed: 1,
      attempt_number: 1,
      max_attempts: 3,
      duration_ms: 2100,
      started_at: new Date(Date.now() - 3_610_000).toISOString(),
      completed_at: new Date(Date.now() - 3_608_000).toISOString(),
    },
  ],
};

test.describe('Dividend Operations v1.1 Dashboard & Admin Review Queue', () => {
  test.setTimeout(120000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3009';
  let adminSession: any = null;

  test.beforeAll(async () => {
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await sb.auth.signInWithPassword({
      email: E2E_ADMIN_EMAIL,
      password: E2E_ADMIN_PASSWORD,
    });
    if (error || !data?.session) {
      throw new Error(`E2E admin auth failed: ${error?.message || 'no session returned'}`);
    }
    adminSession = data.session;
  });

  test('non-admin sees source coverage & recent runs in Ops Dashboard but not review mutation controls', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.route('**/api/sync/dividends/status**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(MOCK_STATUS_PAYLOAD) });
    });

    await page.route(/\/rest\/v1\/v_dividend_summary/, async (route) => {
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('marketpulse_explicit_logout', 'true');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const navBtn = page.locator('nav').getByRole('button', { name: /Temettü|Dividend/i }).first();
    await expect(navBtn).toBeVisible({ timeout: 25000 });
    await expect(async () => {
      await navBtn.click();
      await expect(page.getByTestId('dividend-sync-health-strip')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25000 });

    await page.getByTestId('toggle-dividend-ops-panel').click();

    await expect(page.getByTestId('dividend-ops-dashboard')).toBeVisible();
    await expect(page.getByTestId('ops-failed-runs-7d')).toHaveText('1');
    await expect(page.getByTestId('ops-source-coverage')).toContainText('KAP Official');
    await expect(page.getByTestId('ops-recent-runs')).toContainText('RETRYING');
    await expect(page.getByTestId('dividend-review-admin-only')).toBeVisible();
    await expect(page.getByTestId('dividend-review-queue')).toHaveCount(0);

    await context.close();
  });

  test('admin completes full review drawer lifecycle (details, note validation, RESOLVED & IGNORED tabs)', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const patchCalls: Array<Record<string, any>> = [];
    let queueItems: Array<Record<string, any>> = [
      {
        id: 'rev-srvgy-1',
        symbol: 'SRVGY.IS',
        ex_date: '2026-12-25',
        payment_date: '2026-12-29',
        amount: 0,
        net_amount: 0.0769,
        gross_amount: 0.0769,
        currency: 'TRY',
        is_confirmed: false,
        source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
        review_status: 'PENDING',
        review_reason: 'GROSS_EQUALS_NET_REVIEW',
        reviewed_by: null,
        reviewed_at: null,
        resolution_notes: null,
      },
      {
        id: 'rev-aksa-2',
        symbol: 'AKSA.IS',
        ex_date: '2026-12-15',
        payment_date: '2026-12-17',
        amount: 0,
        net_amount: 1.2,
        gross_amount: 1.2,
        currency: 'TRY',
        is_confirmed: false,
        source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
        review_status: 'PENDING',
        review_reason: 'GROSS_EQUALS_NET_REVIEW',
        reviewed_by: null,
        reviewed_at: null,
        resolution_notes: null,
      },
    ];

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.route('**/api/sync/dividends/status**', async (route) => {
      const pendingCount = queueItems.filter((i) => i.review_status === 'PENDING').length;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ...MOCK_STATUS_PAYLOAD, reviewQueueCount: pendingCount }),
      });
    });

    await page.route('**/api/dividends/review**', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        const url = new URL(route.request().url());
        const statusFilter = url.searchParams.get('status') || 'PENDING';
        const filtered = statusFilter === 'ALL' ? queueItems : queueItems.filter((i) => i.review_status === statusFilter);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: filtered,
            counts: {
              pending: queueItems.filter((i) => i.review_status === 'PENDING').length,
              resolved: queueItems.filter((i) => i.review_status === 'RESOLVED').length,
              ignored: queueItems.filter((i) => i.review_status === 'IGNORED').length,
            },
            filter: statusFilter,
          }),
        });
        return;
      }

      if (method === 'PATCH') {
        const patchPayload = route.request().postDataJSON();
        patchCalls.push(patchPayload);
        let updatedItem: Record<string, any> | null = null;
        queueItems = queueItems.map((it) => {
          if (it.id !== patchPayload.id) return it;
          updatedItem = {
            ...it,
            review_status: patchPayload.review_status,
            net_amount: patchPayload.net_amount ?? it.net_amount,
            amount: patchPayload.review_status === 'RESOLVED' ? (patchPayload.net_amount ?? it.amount) : 0,
            is_confirmed: patchPayload.review_status === 'RESOLVED' ? Boolean(patchPayload.is_confirmed) : false,
            source: patchPayload.review_status === 'RESOLVED' ? 'KAP_OFFICIAL' : it.source,
            reviewed_by: E2E_ADMIN_EMAIL,
            reviewed_at: new Date().toISOString(),
            resolution_notes: patchPayload.resolution_notes || null,
          };
          return updatedItem;
        });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, item: updatedItem }),
        });
        return;
      }

      await route.continue();
    });

    await page.route(/\/rest\/v1\/v_dividend_summary/, async (route) => {
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.addInitScript(
      ({ key, sessionObj }) => {
        window.localStorage.setItem(key, JSON.stringify(sessionObj));
      },
      { key: AUTH_STORAGE_KEY, sessionObj: adminSession }
    );

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const navBtn = page.locator('nav').getByRole('button', { name: /Temettü|Dividend/i }).first();
    await expect(navBtn).toBeVisible({ timeout: 25000 });
    await expect(async () => {
      await navBtn.click();
      await expect(page.getByTestId('dividend-sync-health-strip')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25000 });

    await page.getByTestId('toggle-dividend-ops-panel').click();

    const queue = page.getByTestId('dividend-review-queue');
    await expect(queue).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('review-item-SRVGY.IS')).toBeVisible();
    await expect(page.getByTestId('review-item-AKSA.IS')).toBeVisible();

    // 1. Open drawer for SRVGY.IS and inspect all detail fields
    await page.getByTestId('review-open-drawer-rev-srvgy-1').click();
    const drawer = page.getByTestId('dividend-review-drawer');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('drawer-gross-dps')).toHaveText('0.0769');
    await expect(page.getByTestId('drawer-net-dps')).toHaveText('0.0769');
    await expect(page.getByTestId('drawer-source')).toHaveText('FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW');
    await expect(page.getByTestId('drawer-ex-date')).toHaveText('2026-12-25');
    await expect(page.getByTestId('drawer-payment-date')).toHaveText('2026-12-29');
    await expect(page.getByTestId('drawer-review-reason')).toHaveText('GROSS_EQUALS_NET_REVIEW');

    // 2. Attempting RESOLVED without resolution note must fail validation and NOT dispatch PATCH
    await page.getByTestId('drawer-resolve-btn').click();
    await expect(page.getByTestId('drawer-validation-error')).toBeVisible();
    expect(patchCalls.length).toBe(0);

    // 3. Fill verified Net DPS + required resolution note and Confirm & Resolve
    await page.getByTestId('drawer-net-input').fill('0.0654');
    await page.getByTestId('drawer-notes-input').fill('KAP disclosure #9912 verified');
    await page.getByTestId('drawer-resolve-btn').click();

    await expect.poll(() => patchCalls.length).toBe(1);
    expect(patchCalls[0].review_status).toBe('RESOLVED');
    expect(patchCalls[0].net_amount).toBe(0.0654);
    expect(patchCalls[0].is_confirmed).toBe(true);
    expect(patchCalls[0].resolution_notes).toBe('KAP disclosure #9912 verified');
    await expect(drawer).toHaveCount(0);
    await expect(page.getByTestId('dividend-sync-review-count')).toContainText('1');

    // 4. Verify RESOLVED tab contains SRVGY.IS with reviewer & note
    await page.getByTestId('review-filter-RESOLVED').click();
    await expect(page.getByTestId('review-item-SRVGY.IS')).toBeVisible();
    await expect(page.getByTestId('review-item-SRVGY.IS')).toContainText('KAP disclosure #9912 verified');

    // 5. Return to PENDING, open AKSA.IS drawer and mark IGNORED
    await page.getByTestId('review-filter-PENDING').click();
    await page.getByTestId('review-open-drawer-rev-aksa-2').click();
    await expect(page.getByTestId('dividend-review-drawer')).toBeVisible();
    await page.getByTestId('drawer-notes-input').fill('Duplicate corporate action');
    await page.getByTestId('drawer-ignore-btn').click();

    await expect.poll(() => patchCalls.length).toBe(2);
    expect(patchCalls[1].review_status).toBe('IGNORED');
    await expect(page.getByTestId('dividend-sync-review-count')).toContainText('0');

    // 6. Verify IGNORED tab contains AKSA.IS
    await page.getByTestId('review-filter-IGNORED').click();
    await expect(page.getByTestId('review-item-AKSA.IS')).toBeVisible();

    await context.close();
  });

  test('displays fallback source-health DEGRADED badge and FINTABLES_REPEATEDLY_BLOCKED alert while pipeline stays HEALTHY', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const fallbackPayload = {
      ...MOCK_STATUS_PAYLOAD,
      healthStatus: 'HEALTHY',
      sourceHealth: 'DEGRADED',
      fintablesConsecutiveBlocks: 3,
      fintablesRepeatedlyBlocked: true,
      latestSourceTelemetry: {
        fintables: {
          source: 'fintables',
          httpStatus: 403,
          challenged: true,
          challengeReason: 'url_marker:__cf_chl_rt_tk',
          parsedCount: 0,
          outcome: 'CHALLENGED',
          fallbackUsed: false,
        },
        temettuhisseleri: {
          source: 'temettuhisseleri',
          httpStatus: 200,
          challenged: false,
          parsedCount: 220,
          outcome: 'SUCCESS',
          fallbackUsed: true,
        },
        isyatirim: {
          source: 'isyatirim',
          httpStatus: 0,
          challenged: false,
          parsedCount: 0,
          outcome: 'SKIPPED',
          fallbackUsed: false,
        },
      },
      alerts: [
        {
          severity: 'warning',
          code: 'FINTABLES_REPEATEDLY_BLOCKED',
          message: 'Primary source Fintables was blocked/challenged for 3 consecutive sync runs (threshold: 3); fallback kept pipeline operational.',
        },
      ],
    };

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.route('**/api/sync/dividends/status**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fallbackPayload) });
    });

    await page.route(/\/rest\/v1\/v_dividend_summary/, async (route) => {
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('marketpulse_explicit_logout', 'true');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const navBtn = page.locator('nav').getByRole('button', { name: /Temettü|Dividend/i }).first();
    await expect(navBtn).toBeVisible({ timeout: 25000 });
    await expect(async () => {
      await navBtn.click();
      await expect(page.getByTestId('dividend-sync-health-strip')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25000 });

    await expect(page.getByTestId('dividend-sync-health-badge')).toHaveText('HEALTHY');
    await expect(page.getByTestId('dividend-source-health-badge')).toHaveText('Source: DEGRADED');

    await page.getByTestId('toggle-dividend-ops-panel').click();
    await expect(page.getByTestId('ops-source-health')).toHaveText('DEGRADED');
    await expect(page.getByTestId('ops-active-alerts')).toContainText('FINTABLES_REPEATEDLY_BLOCKED');
    await expect(page.getByTestId('ops-source-health-fintables')).toHaveText('BLOCKED');
    await expect(page.getByTestId('ops-source-health-temettuhisseleri')).toHaveText('HEALTHY');
    await expect(page.getByTestId('ops-source-card-fintables')).toContainText('WAF Challenged');
    await expect(page.getByTestId('ops-source-card-temettuhisseleri')).toContainText('Fallback active');

    await context.close();
  });

  test('displays CRITICAL pipeline and BLOCKED source health when all dividend sources fail', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const blockedPayload = {
      ...MOCK_STATUS_PAYLOAD,
      healthStatus: 'CRITICAL',
      sourceHealth: 'BLOCKED',
      fintablesConsecutiveBlocks: 2,
      fintablesRepeatedlyBlocked: false,
      consecutiveFailures: 2,
      latestSourceTelemetry: {
        fintables: {
          source: 'fintables',
          httpStatus: 403,
          challenged: true,
          parsedCount: 0,
          outcome: 'CHALLENGED',
          fallbackUsed: false,
        },
        temettuhisseleri: {
          source: 'temettuhisseleri',
          httpStatus: 503,
          challenged: false,
          parsedCount: 0,
          outcome: 'ERROR',
          fallbackUsed: true,
        },
        isyatirim: {
          source: 'isyatirim',
          httpStatus: 403,
          challenged: true,
          parsedCount: 0,
          outcome: 'CHALLENGED',
          fallbackUsed: true,
        },
      },
      alerts: [
        {
          severity: 'critical',
          code: 'CONSECUTIVE_SYNC_FAILURES',
          message: '2 consecutive dividend sync runs failed (threshold: 2).',
        },
        {
          severity: 'critical',
          code: 'ALL_SOURCES_BLOCKED',
          message: 'All configured BIST dividend sources failed or returned challenge responses on the latest sync.',
        },
      ],
    };

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.route('**/api/sync/dividends/status**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(blockedPayload) });
    });

    await page.route(/\/rest\/v1\/v_dividend_summary/, async (route) => {
      await route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify([]) });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('marketpulse_explicit_logout', 'true');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const navBtn = page.locator('nav').getByRole('button', { name: /Temettü|Dividend/i }).first();
    await expect(navBtn).toBeVisible({ timeout: 25000 });
    await expect(async () => {
      await navBtn.click();
      await expect(page.getByTestId('dividend-sync-health-strip')).toBeVisible({ timeout: 3000 });
    }).toPass({ timeout: 25000 });

    await expect(page.getByTestId('dividend-sync-health-badge')).toHaveText('CRITICAL');
    await expect(page.getByTestId('dividend-source-health-badge')).toHaveText('Source: BLOCKED');

    await page.getByTestId('toggle-dividend-ops-panel').click();
    await expect(page.getByTestId('ops-source-health')).toHaveText('BLOCKED');
    await expect(page.getByTestId('ops-active-alerts')).toContainText('ALL_SOURCES_BLOCKED');

    await context.close();
  });
});
