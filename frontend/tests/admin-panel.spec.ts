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

test.describe('Dedicated /admin SaaS Console (Phase 1)', () => {
  test.setTimeout(120000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3005';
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

  test('non-admin does not see sidebar admin link and gets 403 gate on /admin', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('marketpulse_explicit_logout', 'true');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('nav', { timeout: 25000 });
    await expect(page.getByTestId('sidebar-admin-link')).toHaveCount(0);

    await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('admin-access-denied')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('admin-workspace')).toHaveCount(0);

    await context.close();
  });

  test('admin sees sidebar link and can navigate Overview, Catalog sector edit, Audit Logs, and Data Ops on /admin', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let catalogItems = [
      {
        id: 'ast-froto-1',
        symbol: 'FROTO.IS',
        name: 'Ford Otosan',
        asset_class: 'stock',
        market: 'BIST',
        currency: 'TRY',
        sector: null,
        is_active: true,
      },
    ];

    const auditLogs: Array<Record<string, any>> = [];

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.route('**/api/admin/overview**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          actor: { email: E2E_ADMIN_EMAIL, role: 'SUPER_ADMIN' },
          syncHealth: {
            healthStatus: 'HEALTHY',
            sourceHealth: 'DEGRADED',
            ageHours: 0.2,
            reviewQueueCount: 1,
            consecutiveFailures: 0,
            failedRuns7d: 0,
            alerts: [],
            sourceCoverage: {
              totalRows: 100,
              confirmedRows: 80,
              unconfirmedRows: 20,
              pendingReviewRows: 1,
              byFamily: [
                { family: 'KAP_OFFICIAL', label: 'KAP Official', count: 10, confirmedCount: 10, unconfirmedCount: 0, sharePct: 10 },
              ],
              bySource: {},
            },
            recentRuns: [],
          },
          catalog: {
            totalAssets: 120,
            activeAssets: 118,
            missingSectorCount: catalogItems.filter((i) => !i.sector).length,
            byMarket: { BIST: 100, US: 15, TEFAS: 5 },
          },
          platform: {
            totalUsers: 4,
            paidUsers: 1,
            openPositionsCount: 9,
            openSignalsCount: 6,
            reportsCount: 12,
          },
          freshness: {
            latestPriceDate: '2026-12-04',
            latestFxDate: '2026-12-04',
            latestReportAt: '2026-12-04T07:00:00Z',
            latestReportType: 'DAILY',
          },
          checkedAt: new Date().toISOString(),
        }),
      });
    });

    await page.route('**/api/admin/catalog**', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: catalogItems, count: catalogItems.length }),
        });
        return;
      }
      if (method === 'PATCH') {
        const body = route.request().postDataJSON();
        catalogItems = catalogItems.map((it) =>
          it.id === body.id ? { ...it, sector: body.sector, is_active: body.is_active } : it
        );
        auditLogs.unshift({
          id: `audit-${auditLogs.length + 1}`,
          actor_user_id: 'admin-1',
          actor_email: E2E_ADMIN_EMAIL,
          actor_role: 'SUPER_ADMIN',
          action: 'ASSET_CATALOG_UPDATED',
          target_type: 'assets',
          target_id: body.id,
          before_state: { sector: null },
          after_state: { sector: body.sector },
          reason: body.reason || 'Catalog update',
          created_at: new Date().toISOString(),
        });
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, item: catalogItems[0] }),
        });
        return;
      }
      await route.continue();
    });

    await page.route('**/api/admin/audit-logs**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: auditLogs, count: auditLogs.length }),
      });
    });

    await page.route('**/api/dividends/review**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], counts: { pending: 0, resolved: 0, ignored: 0 }, filter: 'PENDING' }),
      });
    });

    await page.addInitScript(
      ({ key, sessionObj }) => {
        window.localStorage.setItem(key, JSON.stringify(sessionObj));
      },
      { key: AUTH_STORAGE_KEY, sessionObj: adminSession }
    );

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const adminLink = page.getByTestId('sidebar-admin-link');
    await expect(adminLink).toBeVisible({ timeout: 25000 });
    await adminLink.click();

    await expect(page.getByTestId('admin-workspace')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('admin-overview-pipeline-health')).toHaveText('HEALTHY');
    await expect(page.getByTestId('admin-overview-active-assets')).toContainText('118 / 120');

    // Edit Asset Catalog sector
    await page.getByTestId('admin-nav-catalog').click();
    await expect(page.getByTestId('admin-tab-catalog')).toBeVisible();
    await page.getByTestId('catalog-sector-input-ast-froto-1').fill('Automotive');
    await page.getByTestId('catalog-save-ast-froto-1').click();

    // Verify Audit Logs shows the mutation
    await page.getByTestId('admin-nav-audit-logs').click();
    await expect(page.getByTestId('admin-audit-table')).toContainText('ASSET_CATALOG_UPDATED');

    // Switch to Data Ops & Review Queue
    await page.getByTestId('admin-nav-data-ops').click();
    await expect(page.getByTestId('admin-tab-data-ops')).toBeVisible();
    await expect(page.getByTestId('dividend-ops-dashboard')).toBeVisible();

    await context.close();
  });
});
