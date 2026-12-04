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

test.describe('Configurable Crypto Billing (/admin Billing & /billing checkout)', () => {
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

  test('admin can edit receiving wallet address, network, and coin in /admin Billing & Crypto tab', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let rails = [
      {
        id: 'rail-polygon-usdc',
        label: 'Polygon USDC (Primary)',
        network: 'POLYGON',
        network_type: 'EVM',
        chain_id: 137,
        coin: 'USDC',
        wallet_address: '0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D',
        token_contract: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
        token_decimals: 6,
        rpc_url: 'https://polygon-bor-rpc.publicnode.com',
        explorer_tx_url_template: 'https://polygonscan.com/tx/{tx}',
        min_confirmations: 5,
        verification_mode: 'AUTO_EVM_RPC',
        warning_note: 'Do not forget to select the "Polygon Network" and send native USDC.',
        is_active: true,
        is_default: true,
      },
    ];

    let capturedPatchBody: any = null;

    await page.route('**/api/admin/overview**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          actor: { email: E2E_ADMIN_EMAIL, role: 'SUPER_ADMIN' },
          syncHealth: { healthStatus: 'HEALTHY', sourceHealth: 'HEALTHY', ageHours: 0.1, reviewQueueCount: 0, consecutiveFailures: 0, failedRuns7d: 0, alerts: [], sourceCoverage: { totalRows: 0, confirmedRows: 0, unconfirmedRows: 0, pendingReviewRows: 0, byFamily: [], bySource: {} }, recentRuns: [] },
          catalog: { totalAssets: 10, activeAssets: 10, missingSectorCount: 0, byMarket: { BIST: 10, US: 0, TEFAS: 0 } },
          platform: { totalUsers: 2, paidUsers: 1, openPositionsCount: 0, openSignalsCount: 0, reportsCount: 0 },
          freshness: { latestPriceDate: '2026-12-04', latestFxDate: '2026-12-04', latestReportAt: null, latestReportType: null },
          checkedAt: new Date().toISOString(),
        }),
      });
    });

    await page.route('**/api/admin/billing/rails**', async (route) => {
      const method = route.request().method();
      if (method === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rails }) });
        return;
      }
      if (method === 'PATCH') {
        capturedPatchBody = route.request().postDataJSON();
        rails = rails.map((r) => (r.id === capturedPatchBody.id ? { ...r, ...capturedPatchBody } : r));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ rail: rails[0] }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({}) });
    });

    await page.route('**/api/admin/billing/invoices**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [],
          summary: { totalCount: 0, pendingCount: 0, manualReviewCount: 0, verifiedCount: 0, verifiedVolumeUsd: 0 },
        }),
      });
    });

    await page.addInitScript(
      ({ key, sess }) => {
        window.localStorage.setItem(key, JSON.stringify(sess));
      },
      { key: AUTH_STORAGE_KEY, sess: adminSession }
    );

    await page.goto(`${baseUrl}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('admin-nav-billing').click();
    await expect(page.getByTestId('admin-tab-billing')).toBeVisible({ timeout: 20000 });
    await expect(page.getByText('0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D')).toBeVisible();

    await page.getByTestId('admin-edit-rail-rail-polygon-usdc').click();
    await expect(page.getByTestId('admin-billing-rail-form')).toBeVisible();

    await page.getByTestId('admin-rail-preset-select').selectOption('base-usdc');
    await page.getByTestId('admin-rail-address-input').fill('0x9999999999999999999999999999999999999999');
    await page.getByTestId('admin-save-rail-btn').click();

    await expect(page.getByText('0x9999999999999999999999999999999999999999')).toBeVisible({ timeout: 15000 });
    expect(capturedPatchBody).not.toBeNull();
    expect(capturedPatchBody.network).toBe('BASE');
    expect(capturedPatchBody.coin).toBe('USDC');
    expect(capturedPatchBody.wallet_address).toBe('0x9999999999999999999999999999999999999999');

    await context.close();
  });

  test('user can generate invoice on /billing and verify tx hash to activate subscription', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const activeRail = {
      id: 'rail-polygon-usdc',
      label: 'Polygon USDC (Primary)',
      network: 'POLYGON',
      network_type: 'EVM',
      chain_id: 137,
      coin: 'USDC',
      wallet_address: '0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D',
      token_contract: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
      token_decimals: 6,
      explorer_tx_url_template: 'https://polygonscan.com/tx/{tx}',
      min_confirmations: 5,
      verification_mode: 'AUTO_EVM_RPC',
      warning_note: 'Do not forget to select the "Polygon Network" and send native USDC.',
      is_active: true,
      is_default: true,
    };

    let currentProfile: {
      user_id: string;
      email: string;
      role: string;
      plan_tier: string;
      account_status: string;
      billing_provider: string | null;
      billing_asset: string | null;
      plan_expires_at: string | null;
    } = {
      user_id: adminSession.user.id,
      email: E2E_ADMIN_EMAIL,
      role: 'SUPER_ADMIN',
      plan_tier: 'FREE',
      account_status: 'ACTIVE',
      billing_provider: null,
      billing_asset: null,
      plan_expires_at: null,
    };
    let invoices: any[] = [];

    await page.route('**/api/billing/config**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ rails: [activeRail], cryptoCheckoutEnabled: true, profile: currentProfile, invoices }),
      });
    });

    await page.route('**/api/me/entitlements**', async (route) => {
      const isPro = currentProfile.plan_tier === 'PRO';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          authenticated: true,
          plan: {
            tier: currentProfile.plan_tier,
            assignedTier: currentProfile.plan_tier,
            displayName: isPro ? 'Pro' : 'Free',
            expiresAt: currentProfile.plan_expires_at,
            isExpired: false,
            isAdmin: false,
            billingProvider: currentProfile.billing_provider,
            billingAsset: currentProfile.billing_asset,
            accountStatus: 'ACTIVE',
          },
          usage: {
            portfolio: { used: 5, limit: isPro ? 50 : 5 },
            watchlist: { used: 4, limit: isPro ? 100 : 10 },
            ai: { used: 10, limit: isPro ? 300 : 10, remaining: isPro ? 290 : 0, resetAt: '2027-01-01T00:00:00.000Z' },
          },
          flags: {
            maintenance_mode: false,
            maintenance_message: '',
            ai_copilot_enabled: true,
            crypto_checkout_enabled: true,
          },
        }),
      });
    });

    await page.route('**/api/billing/invoices', async (route) => {
      const inv = {
        id: 'inv-e2e-1',
        user_id: adminSession.user.id,
        user_email: E2E_ADMIN_EMAIL,
        rail_id: activeRail.id,
        plan_tier: 'PRO',
        billing_cycle: 'MONTHLY',
        duration_days: 30,
        base_amount_usd: 19,
        expected_amount: 19.0421,
        coin: 'USDC',
        network: 'POLYGON',
        network_type: 'EVM',
        chain_id: 137,
        wallet_address: activeRail.wallet_address,
        token_contract: activeRail.token_contract,
        token_decimals: 6,
        status: 'PENDING',
        tx_hash: null,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
        created_at: new Date().toISOString(),
      };
      invoices = [inv];
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ invoice: inv, rail: activeRail }),
      });
    });

    await page.route('**/api/billing/invoices/verify', async (route) => {
      const body = route.request().postDataJSON();
      const verifiedInv = {
        ...invoices[0],
        status: 'VERIFIED',
        tx_hash: body.tx_hash,
      };
      invoices = [verifiedInv];
      currentProfile = {
        ...currentProfile,
        plan_tier: 'PRO',
        billing_provider: 'direct_crypto',
        billing_asset: 'USDC_POLYGON',
        plan_expires_at: '2027-01-04T00:00:00.000Z',
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          outcome: 'VERIFIED',
          message: 'Payment verified on-chain! PRO is now active.',
          invoice: verifiedInv,
          profile: currentProfile,
        }),
      });
    });

    await page.addInitScript(
      ({ key, sess }) => {
        window.localStorage.setItem(key, JSON.stringify(sess));
      },
      { key: AUTH_STORAGE_KEY, sess: adminSession }
    );

    await page.goto(`${baseUrl}/billing`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('billing-checkout-page')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('billing-usage-meters')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('usage-meter-portfolio')).toContainText('5 / 5');
    await expect(page.getByTestId('usage-meter-ai')).toContainText('10 / 10');

    await page.getByTestId('billing-generate-invoice-btn').click();

    await expect(page.getByTestId('billing-transfer-details')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('invoice-wallet-address')).toHaveText('0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D');
    await expect(page.getByTestId('invoice-expected-amount')).toContainText('19.0421 USDC');

    const txHash = `0x${'d'.repeat(64)}`;
    await page.getByTestId('billing-tx-hash-input').fill(txHash);
    await page.getByTestId('billing-verify-payment-btn').click();

    await expect(page.getByTestId('billing-current-plan')).toHaveText('PRO', { timeout: 15000 });
    await expect(page.getByTestId('usage-meter-portfolio')).toContainText('5 / 50', { timeout: 15000 });
    await expect(page.getByTestId('usage-meter-ai')).toContainText('10 / 300');
    await context.close();
  });
});
