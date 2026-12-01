import fs from 'fs';
import path from 'path';
import { test, expect, Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const PENDING_BUYS_KEY = 'portfolio.pendingBuys.v1';
const PENDING_DEPOSITS_KEY = 'portfolio.pendingDeposits.v1';
const QUEUE_KEY = 'portfolio.mutations.v1';
const FAILED_KEY = 'portfolio.mutations.failed.v1';

const SEED_DEPOSIT_AMOUNT = 10000;
const SEED_CASH_FORMATTED = '₺10,000.00';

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

test.describe('Provisional BUY Orders (PENDING_SERVER_CONFIRMATION) & Rollback', () => {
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
      id: 'e2e-seed-deposit-buy-1',
      user_id: userId,
      transfer_type: 'DEPOSIT',
      amount: SEED_DEPOSIT_AMOUNT,
      currency: 'TRY',
      transfer_date: '2026-01-15',
      notes: 'E2E Seed Deposit',
    };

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
        body: JSON.stringify([]),
      });
    });
  }

  async function ensurePortfolioVisible(page: Page) {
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
    await expect(page.getByTestId('open-add-holding-modal')).toBeVisible({ timeout: 20000 });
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
      [PENDING_BUYS_KEY, PENDING_DEPOSITS_KEY, QUEUE_KEY, FAILED_KEY]
    );
    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 25000 });
  }

  async function reloadPortfolio(page: Page) {
    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 25000 });
  }

  async function submitBuyViaModal(page: Page, symbol: string, shares: number, price: number) {
    await page.getByTestId('open-add-holding-modal').click();
    await page.getByTestId('buy-symbol-input').fill(symbol);
    await page.getByTestId('buy-shares-input').fill(String(shares));
    await page.getByTestId('buy-price-input').fill(String(price));
    await page.getByTestId('buy-submit-button').click();
  }

  test('1. Offline BUY is provisional & non-tradable, survives reload, drains once on reconnect with Idempotency-Key, then reconciles', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let postCount = 0;
    let lastClientOrderId = '';
    let lastIdempotencyHeader = '';

    await mockPortfolioRestBoundary(page);

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postCount++;
      const body = JSON.parse(route.request().postData() || '{}');
      lastClientOrderId = body.client_order_id || '';
      lastIdempotencyHeader = route.request().headers()['idempotency-key'] || '';
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, symbol: body.symbol, shares: body.shares }),
      });
    });

    await openPortfolio(page);

    // Go offline
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    await submitBuyViaModal(page, 'THYAO', 10, 300);

    // Provisional BUY panel shows the non-tradable row; nothing sent to server
    const pendingRow = page.locator('[data-testid^="pending-buy-row-"]').first();
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toHaveAttribute('data-status', 'PENDING_SERVER_CONFIRMATION');
    await expect(pendingRow).toContainText('THYAO');
    expect(postCount).toBe(0);

    // Survives reload while offline
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    });
    await reloadPortfolio(page);
    await expect(page.locator('[data-testid^="pending-buy-row-"]').first()).toContainText('THYAO');
    expect(postCount).toBe(0);

    // Reconnect drains once with client_order_id + Idempotency-Key and reconciles provisional row
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });
    await expect.poll(() => postCount, { timeout: 15000 }).toBe(1);
    expect(lastClientOrderId).toBeTruthy();
    expect(lastIdempotencyHeader).toBe(lastClientOrderId);
    await expect(page.locator('[data-testid^="pending-buy-row-"]')).toHaveCount(0, { timeout: 15000 });
    expect(postCount).toBe(1);

    await context.close();
  });

  test('2. Retryable 5xx BUY retains provisional row and reconciles when server recovers', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let attempt = 0;
    await mockPortfolioRestBoundary(page);

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      attempt++;
      if (attempt === 1) {
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Temporary DB outage' }),
        });
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await openPortfolio(page);
    await submitBuyViaModal(page, 'ASELS', 5, 80);

    // 503 -> queued as retryable, provisional BUY remains visible
    const pendingRow = page.locator('[data-testid^="pending-buy-row-"]').first();
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toHaveAttribute('data-status', 'PENDING_SERVER_CONFIRMATION');
    await expect(pendingRow).toContainText('ASELS');
    expect(attempt).toBe(1);

    // Make queued item immediately due and trigger Sync Now
    await page.evaluate((qKey) => {
      const q = JSON.parse(localStorage.getItem(qKey) || '[]');
      for (const item of q) item.nextRetryAt = Date.now() - 1000;
      localStorage.setItem(qKey, JSON.stringify(q));
    }, QUEUE_KEY);
    await page.locator('[data-testid^="sync-state-banner-"] button').first().click();

    await expect.poll(() => attempt, { timeout: 15000 }).toBe(2);
    await expect(page.locator('[data-testid^="pending-buy-row-"]')).toHaveCount(0, { timeout: 15000 });

    await context.close();
  });

  test('3. Deterministic 4xx BUY rolls back provisional position immediately, shows failed card, and Discard clears it', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await mockPortfolioRestBoundary(page);

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Insufficient cash for BUY order' }),
      });
    });

    await openPortfolio(page);
    await submitBuyViaModal(page, 'GARAN', 50, 120);

    // Immediate rollback: provisional BUY row must NOT remain
    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-buy-row-"]')).toHaveCount(0);
    await expect(page.getByTestId('rollback-badge-rolled-back')).toBeVisible();

    // Discard removes the failed card
    await page.getByTestId('action-discard-button').first().click();
    await expect(page.getByTestId('failed-mutations-banner')).toHaveCount(0);

    await context.close();
  });
});
