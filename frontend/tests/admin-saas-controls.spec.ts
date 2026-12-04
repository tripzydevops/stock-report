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

test.describe('Admin Panel Phase 2 & 2.5 SaaS Controls (Users, Plans, AI Quotas & Feature Flags)', () => {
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

  test('admin can manage Users, reset AI usage, inspect invoices, edit Plans, and update Feature Flags on /admin', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let usersList = [
      {
        user_id: adminSession.user.id,
        email: E2E_ADMIN_EMAIL,
        display_name: null,
        role: 'SUPER_ADMIN',
        plan_tier: 'PRO_PLUS',
        account_status: 'ACTIVE',
        billing_provider: null,
        billing_asset: null,
        plan_expires_at: null,
        last_seen_at: '2026-12-04T11:00:00Z',
        created_at: '2026-12-01T00:00:00Z',
        aiCallsToday: 3,
        aiCalls7d: 14,
        aiCallsMonth: 14,
        recentInvoices: [],
      },
      {
        user_id: 'u-trader-2',
        email: 'trader2@example.com',
        display_name: null,
        role: 'USER',
        plan_tier: 'FREE',
        account_status: 'ACTIVE',
        billing_provider: null,
        billing_asset: null,
        plan_expires_at: null,
        last_seen_at: '2026-12-04T10:30:00Z',
        created_at: '2026-12-02T00:00:00Z',
        aiCallsToday: 5,
        aiCalls7d: 9,
        aiCallsMonth: 9,
        recentInvoices: [
          {
            id: 'inv-u2-1',
            plan_tier: 'PRO',
            billing_cycle: 'MONTHLY',
            expected_amount: 19.0231,
            coin: 'USDC',
            network: 'POLYGON',
            status: 'VERIFIED',
            tx_hash: '0x1234',
            created_at: '2026-12-03T12:00:00Z',
          },
        ],
      },
    ];

    let systemSettings = {
      maintenance_mode: false,
      maintenance_message: '',
      signups_enabled: true,
      ai_copilot_enabled: true,
      ai_daily_limit_free: 15,
      ai_daily_limit_pro: 150,
      ai_daily_limit_pro_plus: 500,
      crypto_checkout_enabled: true,
      dividend_sync_enabled: true,
      new_feature_cashflow_strategy: true,
    };

    let plansList = [
      { tier: 'FREE', display_name: 'Free', portfolio_limit: 5, watchlist_limit: 10, ai_monthly_limit: 10, ai_daily_limit: 15, data_refresh_cadence: 'Daily', support_tier: 'Community', monthly_price_usd: 0, yearly_price_usd: 0, features: [] },
      { tier: 'PRO', display_name: 'Pro', portfolio_limit: 50, watchlist_limit: 100, ai_monthly_limit: 300, ai_daily_limit: 150, data_refresh_cadence: 'Hourly', support_tier: 'Email', monthly_price_usd: 19, yearly_price_usd: 190, features: [] },
      { tier: 'PRO_PLUS', display_name: 'Premium (Pro+)', portfolio_limit: null, watchlist_limit: null, ai_monthly_limit: 1000, ai_daily_limit: 500, data_refresh_cadence: 'Near-real-time', support_tier: 'Priority', monthly_price_usd: 39, yearly_price_usd: 390, features: [] },
    ];

    let capturedUserPatch: any = null;
    let capturedResetPatch: any = null;
    let capturedSystemPatch: any = null;
    let capturedPlanPatch: any = null;

    await page.route('**/api/admin/overview**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          actor: { email: E2E_ADMIN_EMAIL, role: 'SUPER_ADMIN' },
          syncHealth: { healthStatus: 'HEALTHY', sourceHealth: 'HEALTHY', ageHours: 0.1, reviewQueueCount: 0, consecutiveFailures: 0, failedRuns7d: 0, alerts: [], sourceCoverage: { totalRows: 0, confirmedRows: 0, unconfirmedRows: 0, pendingReviewRows: 0, byFamily: [], bySource: {} }, recentRuns: [] },
          catalog: { totalAssets: 10, activeAssets: 10, missingSectorCount: 0, byMarket: { BIST: 10, US: 0, TEFAS: 0 } },
          platform: { totalUsers: usersList.length, paidUsers: usersList.filter((u) => u.plan_tier !== 'FREE').length, openPositionsCount: 0, openSignalsCount: 0, reportsCount: 0 },
          freshness: { latestPriceDate: '2026-12-04', latestFxDate: '2026-12-04', latestReportAt: null, latestReportType: null },
          checkedAt: new Date().toISOString(),
        }),
      });
    });

    await page.route('**/api/admin/users**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: usersList,
            count: usersList.length,
            summary: {
              totalUsers: usersList.length,
              activeUsers: usersList.filter((u) => u.account_status === 'ACTIVE').length,
              suspendedUsers: usersList.filter((u) => u.account_status === 'SUSPENDED').length,
              paidUsers: usersList.filter((u) => u.plan_tier !== 'FREE').length,
              byTier: {
                FREE: usersList.filter((u) => u.plan_tier === 'FREE').length,
                PRO: usersList.filter((u) => u.plan_tier === 'PRO').length,
                PRO_PLUS: usersList.filter((u) => u.plan_tier === 'PRO_PLUS').length,
              },
            },
          }),
        });
        return;
      }
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON();
        if (body.action === 'RESET_AI_USAGE') {
          capturedResetPatch = body;
          usersList = usersList.map((u) =>
            u.user_id === body.user_id ? { ...u, aiCallsToday: 0, aiCallsMonth: 0 } : u
          );
        } else {
          capturedUserPatch = body;
          usersList = usersList.map((u) =>
            u.user_id === body.user_id ? { ...u, ...body } : u
          );
        }
        const updated = usersList.find((u) => u.user_id === body.user_id);
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: updated }) });
        return;
      }
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{}' });
    });

    await page.route('**/api/admin/plans**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ plans: plansList }) });
        return;
      }
      if (route.request().method() === 'PATCH') {
        capturedPlanPatch = route.request().postDataJSON();
        plansList = plansList.map((p) => (p.tier === capturedPlanPatch.tier ? { ...p, ...capturedPlanPatch } : p));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ plan: plansList.find((p) => p.tier === capturedPlanPatch.tier) }),
        });
        return;
      }
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{}' });
    });

    await page.route('**/api/admin/system**', async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            settings: systemSettings,
            plans: plansList,
            aiUsage: {
              callsToday: 8,
              calls7d: 32,
              blocked7d: 2,
              activeUsers7d: 2,
              byEndpoint: { '/api/assistant/chat': 25 },
              byPlan: { FREE: 18, PRO_PLUS: 14 },
              recentLogs: [],
            },
          }),
        });
        return;
      }
      if (route.request().method() === 'PATCH') {
        capturedSystemPatch = route.request().postDataJSON();
        systemSettings = { ...systemSettings, ...capturedSystemPatch };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ settings: systemSettings }),
        });
        return;
      }
      await route.fulfill({ status: 405, contentType: 'application/json', body: '{}' });
    });

    await page.addInitScript(
      ({ key, sess }) => {
        window.localStorage.setItem(key, JSON.stringify(sess));
      },
      { key: AUTH_STORAGE_KEY, sess: adminSession }
    );

    await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });

    // Tab: Users & Plans -> Expand Invoices, Reset AI, Save plan & suspension
    await page.getByTestId('admin-nav-users').click();
    await expect(page.getByTestId('admin-tab-users')).toBeVisible({ timeout: 20000 });

    await page.getByTestId('admin-user-invoices-toggle-u-trader-2').click();
    await expect(page.getByTestId('admin-user-invoices-panel-u-trader-2')).toBeVisible();
    await expect(page.getByTestId('admin-user-invoices-panel-u-trader-2')).toContainText('19.0231 USDC');

    await page.getByTestId('admin-user-reset-ai-u-trader-2').click();
    await expect(page.getByText('Reset AI usage counter for trader2@example.com.')).toBeVisible({ timeout: 10000 });
    expect(capturedResetPatch.action).toBe('RESET_AI_USAGE');

    await page.getByTestId('admin-user-plan-u-trader-2').selectOption('PRO');
    await page.getByTestId('admin-user-status-u-trader-2').selectOption('SUSPENDED');
    await page.getByTestId('admin-user-save-u-trader-2').click();
    await expect(page.getByTestId('admin-users-paid')).toHaveText('2', { timeout: 15000 });
    expect(capturedUserPatch.plan_tier).toBe('PRO');

    // Tab: AI & Feature Flags -> Edit Plan Entitlement + Toggle Checkout Flag
    await page.getByTestId('admin-nav-system').click();
    await expect(page.getByTestId('admin-tab-system')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('admin-plans-editor')).toBeVisible();

    await page.getByTestId('admin-plan-portfolio-FREE').fill('8');
    await page.getByTestId('admin-plan-ai-monthly-FREE').fill('25');
    await page.getByTestId('admin-save-plan-FREE').click();
    await expect(page.getByText('Saved entitlements for Free (FREE).')).toBeVisible({ timeout: 10000 });
    expect(capturedPlanPatch.portfolio_limit).toBe(8);
    expect(capturedPlanPatch.ai_monthly_limit).toBe(25);

    await page.getByTestId('flag-maintenance-mode').check();
    await page.getByTestId('flag-crypto-checkout').uncheck();
    await page.getByTestId('admin-save-system-btn').click();
    await expect(page.getByText('System feature flags & AI quotas saved.')).toBeVisible({ timeout: 15000 });
    expect(capturedSystemPatch.crypto_checkout_enabled).toBe(false);

    await context.close();
  });

  test('main app renders maintenance banner and /billing shows paused banner when flags are active', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }) });
    });

    await page.route('**/api/system/status**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          maintenance_mode: true,
          maintenance_message: 'Planned dividend database maintenance in progress.',
          signups_enabled: false,
          ai_copilot_enabled: true,
          crypto_checkout_enabled: false,
          dividend_sync_enabled: true,
          new_feature_cashflow_strategy: true,
          ai_daily_limit_free: 15,
          ai_daily_limit_pro: 150,
          ai_daily_limit_pro_plus: 500,
        }),
      });
    });

    await page.route('**/api/billing/config**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          rails: [],
          cryptoCheckoutEnabled: false,
          profile: null,
          invoices: [],
        }),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('marketpulse_explicit_logout', 'true');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    const banner = page.getByTestId('system-maintenance-banner');
    await expect(banner).toBeVisible({ timeout: 20000 });
    await expect(banner).toContainText('Planned dividend database maintenance in progress.');

    await page.goto(`${baseUrl}/billing`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('billing-checkout-paused')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('billing-generate-invoice-btn')).toBeDisabled();

    await context.close();
  });
});
