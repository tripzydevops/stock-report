import fs from 'fs';
import path from 'path';
import { test, expect, Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const PENDING_SELLS_KEY = 'portfolio.pendingSells.v1';
const PENDING_BUYS_KEY = 'portfolio.pendingBuys.v1';
const PENDING_DEPOSITS_KEY = 'portfolio.pendingDeposits.v1';
const QUEUE_KEY = 'portfolio.mutations.v1';
const FAILED_KEY = 'portfolio.mutations.failed.v1';

const SEED_DEPOSIT_AMOUNT = 10000;
const SEED_CASH_FORMATTED = '₺10,000.00';
const SEED_POSITION_ID = 'e2e-pos-tcell-1';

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
    throw new Error(
      `Missing required E2E environment variable "${name}". ` +
        `Set it in your environment or in gitignored frontend/.env.e2e.local.`
    );
  }
  return value;
}

const SUPABASE_URL = requireEnv('NEXT_PUBLIC_SUPABASE_URL');
const SUPABASE_ANON_KEY = requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY');
const E2E_ADMIN_EMAIL = requireEnv('E2E_ADMIN_EMAIL');
const E2E_ADMIN_PASSWORD = requireEnv('E2E_ADMIN_PASSWORD');
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

test.describe('Provisional SELL Orders (PENDING_SERVER_CONFIRMATION), Oversell Guard & Rollback', () => {
  test.setTimeout(150000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3001';
  let authSession: any = null;
  let userId = '';

  test.beforeAll(async () => {
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await sb.auth.signInWithPassword({
      email: E2E_ADMIN_EMAIL,
      password: E2E_ADMIN_PASSWORD,
    });
    if (error || !data?.session || !data.user?.id) {
      throw new Error(`E2E admin auth failed: ${error?.message || 'no session returned'}`);
    }
    authSession = data.session;
    userId = data.user.id;
  });

  async function mockPortfolioRestBoundary(page: Page) {
    const seedTransfer = {
      id: 'e2e-seed-deposit-sell-1',
      user_id: userId,
      transfer_type: 'DEPOSIT',
      amount: SEED_DEPOSIT_AMOUNT,
      currency: 'TRY',
      transfer_date: '2026-01-15',
      notes: 'E2E Seed Deposit',
    };

    const seedPosition = {
      id: SEED_POSITION_ID,
      user_id: userId,
      asset_id: 'e2e-asset-tcell',
      quantity: 20,
      avg_entry_price: 90,
      is_open: true,
      entry_date: '2026-01-15',
      notes: 'E2E Seed Position',
      assets: { symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST' },
    };

    await page.route('**/api/market/regime', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      });
    });

    await page.route(/\/rest\/v1\/v_latest_prices/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([
          { asset_id: 'e2e-asset-tcell', symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST', currency: 'TRY', latest_price: 95, latest_date: '2026-12-01' },
        ]),
      });
    });

    await page.route(/\/rest\/v1\/portfolio_transfers/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([seedTransfer]),
      });
    });

    await page.route(/\/rest\/v1\/portfolio_orders/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
    });

    await page.route(/\/rest\/v1\/portfolio_positions/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([seedPosition]),
      });
    });
  }

  async function ensurePortfolioWithTcellVisible(page: Page) {
    const portfolioView = page.getByTestId('portfolio-view');
    if (!(await portfolioView.isVisible().catch(() => false))) {
      try {
        await expect(portfolioView).toBeVisible({ timeout: 5000 });
      } catch {
        const navBtn = page.getByRole('button', { name: /Varlıklarım & Kasa|My Assets/i }).first();
        await navBtn.click();
        await expect(portfolioView).toBeVisible({ timeout: 20000 });
      }
    }
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 45000 });
    await expect(page.getByTestId('open-trade-modal-TCELL')).toBeVisible({ timeout: 20000 });
  }

  async function openPortfolio(page: Page) {
    await page.addInitScript(
      ({ session, key }) => {
        localStorage.setItem(key, JSON.stringify(session));
        localStorage.removeItem('marketpulse_explicit_logout');
        localStorage.setItem('market_pulse_active_tab', 'portfolio');
      },
      { session: authSession, key: AUTH_STORAGE_KEY }
    );
    await page.goto(`${baseUrl}/#portfolio`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(
      (keys) => {
        for (const k of keys) localStorage.removeItem(k);
      },
      [PENDING_SELLS_KEY, PENDING_BUYS_KEY, PENDING_DEPOSITS_KEY, QUEUE_KEY, FAILED_KEY]
    );
    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioWithTcellVisible(page);
  }

  async function reloadPortfolio(page: Page) {
    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioWithTcellVisible(page);
  }

  async function submitSellViaModal(page: Page, shares: number, price: number) {
    await page.getByTestId('open-trade-modal-TCELL').click();
    await page.getByTestId('trade-tab-sell').click();
    await page.getByTestId('sell-shares-input').fill(String(shares));
    await page.getByTestId('sell-price-input').fill(String(price));
    await page.getByTestId('trade-submit-button').click();
  }

  test('1. Offline SELL is provisional, blocks overselling while pending, survives reload, drains once with positionId & Idempotency-Key', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let postCount = 0;
    let lastBody: any = null;
    let lastIdempotencyHeader = '';

    await mockPortfolioRestBoundary(page);

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postCount++;
      lastBody = JSON.parse(route.request().postData() || '{}');
      lastIdempotencyHeader = route.request().headers()['idempotency-key'] || '';
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, symbol: lastBody.symbol, shares: lastBody.shares }),
      });
    });

    await openPortfolio(page);

    // Go offline
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    // Sell 12 of 20 confirmed TCELL shares
    await submitSellViaModal(page, 12, 95);

    const pendingRow = page.locator('[data-testid^="pending-sell-row-"]').first();
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toHaveAttribute('data-status', 'PENDING_SERVER_CONFIRMATION');
    await expect(pendingRow).toContainText('TCELL');
    expect(postCount).toBe(0);

    // Oversell guard: trying to sell 10 more (only 8 remaining) is blocked
    await submitSellViaModal(page, 10, 95);
    await expect(page.getByTestId('sync-feedback-toast')).toContainText(/8/);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(1);

    // Survives reload while offline
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    });
    await reloadPortfolio(page);
    await expect(page.locator('[data-testid^="pending-sell-row-"]').first()).toContainText('TCELL');
    expect(postCount).toBe(0);

    // Reconnect drains once with positionId + client_order_id + Idempotency-Key
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });
    await expect.poll(() => postCount, { timeout: 15000 }).toBe(1);
    expect(lastBody?.positionId).toBe(SEED_POSITION_ID);
    expect(lastBody?.client_order_id).toBeTruthy();
    expect(lastIdempotencyHeader).toBe(lastBody.client_order_id);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0, { timeout: 15000 });
    expect(postCount).toBe(1);

    await context.close();
  });

  test('2. Deterministic 4xx SELL rolls back immediately; Retry preserves original clientOrderId and succeeds', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const seenKeys: string[] = [];
    await mockPortfolioRestBoundary(page);

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const key = route.request().headers()['idempotency-key'] || '';
      seenKeys.push(key);
      if (seenKeys.length === 1) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Market closed for SELL' }),
        });
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await openPortfolio(page);
    await submitSellViaModal(page, 5, 95);

    // Immediate rollback on 400
    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0);
    await expect(page.getByTestId('rollback-badge-rolled-back')).toBeVisible();

    // Retry preserves original Idempotency-Key / clientOrderId and clears failed banner
    await page.getByTestId('action-retry-button').first().click();
    await expect.poll(() => seenKeys.length, { timeout: 15000 }).toBe(2);
    expect(seenKeys[0]).toBeTruthy();
    expect(seenKeys[1]).toBe(seenKeys[0]);
    await expect(page.getByTestId('failed-mutations-banner')).toHaveCount(0, { timeout: 15000 });

    await context.close();
  });
});
