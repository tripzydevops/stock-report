import fs from 'fs';
import path from 'path';
import { test, expect, Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const PENDING_DELETES_KEY = 'portfolio.pendingDeletes.v1';
const PENDING_SELLS_KEY = 'portfolio.pendingSells.v1';
const PENDING_BUYS_KEY = 'portfolio.pendingBuys.v1';
const PENDING_DEPOSITS_KEY = 'portfolio.pendingDeposits.v1';
const QUEUE_KEY = 'portfolio.mutations.v1';
const FAILED_KEY = 'portfolio.mutations.failed.v1';

const SEED_POSITION_ID = '11111111-1111-4111-8111-111111111111';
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

test.use({ serviceWorkers: 'block' });

test.describe('Mobile BUY/SELL Offline Queue, Retry Reconciliation & Modal A11y', () => {
  test.setTimeout(150000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3009';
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
      id: 'e2e-seed-deposit-mob-1',
      user_id: userId,
      transfer_type: 'DEPOSIT',
      amount: 10000,
      currency: 'TRY',
      transfer_date: '2026-01-01',
      notes: 'E2E mobile seed deposit',
      created_at: '2026-01-01T00:00:00.000Z',
    };
    const seedPosition = {
      id: SEED_POSITION_ID,
      user_id: userId,
      asset_id: 'e2e-asset-tcell',
      quantity: 22,
      avg_entry_price: 93.53,
      is_open: true,
      entry_date: '2026-10-15',
      notes: 'E2E mobile seed position',
      assets: {
        symbol: 'TCELL.IS',
        name: 'Turkcell',
        market: 'BIST',
      },
    };
    const seedOrder = {
      id: 'e2e-seed-order-mob-1',
      user_id: userId,
      symbol: 'TCELL',
      side: 'BUY',
      quantity: 22,
      price: 93.53,
      order_date: '2026-10-15',
      status: 'Filled',
      order_type: 'Limit',
      notes: 'Seed mobile BUY',
    };

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }),
      });
    });
    await page.route(/\/rest\/v1\/v_latest_prices/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([
          { asset_id: 'e2e-asset-tcell', symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST', currency: 'TRY', latest_price: 95.0, latest_date: '2026-12-01' },
        ]),
      });
    });
    await page.route(/\/rest\/v1\/portfolio_transfers/, async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify([seedTransfer]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(/\/rest\/v1\/portfolio_positions/, async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify([seedPosition]),
        });
        return;
      }
      await route.continue();
    });
    await page.route(/\/rest\/v1\/portfolio_orders/, async (route) => {
      if (route.request().method() === 'GET') {
        await route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify([seedOrder]),
        });
        return;
      }
      await route.continue();
    });
  }

  async function ensurePortfolioVisible(page: Page) {
    const portfolioView = page.getByTestId('portfolio-view');
    if (!(await portfolioView.isVisible().catch(() => false))) {
      try {
        await expect(portfolioView).toBeVisible({ timeout: 15000 });
      } catch {
        const navBtn = page.getByRole('button', { name: /Portföy|Portfolio|My Assets/i }).first();
        await navBtn.click();
        await expect(portfolioView).toBeVisible({ timeout: 20000 });
      }
    }
    await expect(page.getByTestId('mobile-portfolio-summary')).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 45000 });
    await expect(page.getByTestId('mobile-trade-holding-TCELL')).toBeVisible({ timeout: 20000 });
  }

  async function openPortfolio(page: Page) {
    await mockPortfolioRestBoundary(page);
    await page.addInitScript(
      ({ authKey, session, keysToClear }) => {
        window.localStorage.setItem(authKey, JSON.stringify(session));
        window.localStorage.removeItem('marketpulse_explicit_logout');
        window.localStorage.setItem('market_pulse_active_tab', 'portfolio');
        if (!window.sessionStorage.getItem('__e2e_mobile_seeded__')) {
          for (const k of keysToClear) {
            window.localStorage.removeItem(k);
          }
          window.sessionStorage.setItem('__e2e_mobile_seeded__', '1');
        }
        if (window.sessionStorage.getItem('__e2e_force_offline__') === '1') {
          Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
        }
      },
      {
        authKey: AUTH_STORAGE_KEY,
        session: authSession,
        keysToClear: [
          PENDING_DELETES_KEY,
          PENDING_SELLS_KEY,
          PENDING_BUYS_KEY,
          PENDING_DEPOSITS_KEY,
          QUEUE_KEY,
          FAILED_KEY,
        ],
      }
    );

    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
  }

  test('1. Offline mobile BUY & SELL queue survives reload and reconciles via Sync Now drawer with distinct Idempotency-Keys', async ({ page }) => {
    const requests: Array<{ side: string; clientOrderId: string; idempotencyKey: string }> = [];

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = JSON.parse(route.request().postData() || '{}');
      const idempotencyKey = route.request().headers()['idempotency-key'] || '';
      requests.push({
        side: body.action || 'BUY',
        clientOrderId: body.client_order_id || '',
        idempotencyKey,
      });
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, symbol: body.symbol, shares: body.shares }),
      });
    });

    await openPortfolio(page);

    // Switch browser into deterministic offline mode
    await page.evaluate(() => {
      window.sessionStorage.setItem('__e2e_force_offline__', '1');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    // Queue mobile BUY (+5 TCELL @ 95)
    await page.getByTestId('mobile-trade-holding-TCELL').click();
    await expect(page.getByTestId('trade-holding-modal')).toBeVisible();
    await page.getByTestId('trade-tab-buy').click();
    await page.getByTestId('buy-shares-input').fill('5');
    await page.getByTestId('buy-price-input').fill('95');
    await page.getByTestId('trade-submit-button').click();
    await expect(page.getByTestId('trade-holding-modal')).toBeHidden();

    // Queue mobile SELL (-6 TCELL @ 95)
    await page.getByTestId('mobile-sell-holding-TCELL').click();
    await expect(page.getByTestId('trade-holding-modal')).toBeVisible();
    await page.getByTestId('trade-tab-sell').click();
    await page.getByTestId('sell-shares-input').fill('6');
    await page.getByTestId('sell-price-input').fill('95');
    await page.getByTestId('trade-submit-button').click();
    await expect(page.getByTestId('trade-holding-modal')).toBeHidden();

    // Verify zero network writes occurred and badge reports 2 pending actions
    expect(requests.length).toBe(0);
    const badge = page.getByTestId('mobile-pending-actions-badge');
    await expect(badge).toBeVisible({ timeout: 10000 });
    await expect(badge).toContainText('2');

    // Open mobile pending drawer, verify both queues, then dismiss via Escape (useModalFocusTrap)
    await badge.click();
    const drawer = page.getByTestId('mobile-pending-drawer');
    await expect(drawer).toBeVisible();
    await expect(page.getByTestId('drawer-pending-buys')).toContainText('TCELL +5');
    await expect(page.getByTestId('drawer-pending-sells')).toContainText('TCELL -6');
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();

    // Reload while still offline and confirm queued state persists
    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
    await expect(page.getByTestId('mobile-pending-actions-badge')).toContainText('2');
    await expect(page.locator('[data-testid^="pending-buy-row-"]')).toHaveCount(1);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(1);
    expect(requests.length).toBe(0);

    // Restore connectivity without dispatching auto-drain yet so Sync Now button drives reconciliation
    await page.evaluate(() => {
      window.sessionStorage.removeItem('__e2e_force_offline__');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
    });

    await page.getByTestId('mobile-pending-actions-badge').click();
    await expect(drawer).toBeVisible();
    await page.getByTestId('drawer-sync-now-btn').click();

    await expect.poll(() => requests.length, { timeout: 15000 }).toBe(2);
    expect(requests[0].clientOrderId).toBeTruthy();
    expect(requests[1].clientOrderId).toBeTruthy();
    expect(requests[0].idempotencyKey).toBe(requests[0].clientOrderId);
    expect(requests[1].idempotencyKey).toBe(requests[1].clientOrderId);
    expect(requests[0].idempotencyKey).not.toBe(requests[1].idempotencyKey);

    await expect(page.getByTestId('drawer-sync-status')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('close-pending-drawer-btn').click();
    await expect(drawer).toBeHidden();
    await expect(page.getByTestId('mobile-pending-actions-badge')).toHaveCount(0, { timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-buy-row-"]')).toHaveCount(0);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0);
    expect(requests.length).toBe(2);
  });

  test('2. Mobile 503 retryable queue & 4xx ActionErrorCard retry preserve Idempotency-Key and reconcile', async ({ page }) => {
    let scenario: '503-then-201' | '400-then-201' = '503-then-201';
    let attempt503 = 0;
    const seen400Keys: string[] = [];

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const key = route.request().headers()['idempotency-key'] || '';
      if (scenario === '503-then-201') {
        attempt503++;
        if (attempt503 === 1) {
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Temporary mobile gateway outage' }),
          });
        }
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ success: true }),
        });
      }

      seen400Keys.push(key);
      if (seen400Keys.length === 1) {
        return route.fulfill({
          status: 400,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Market closed for mobile SELL' }),
        });
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await openPortfolio(page);

    // Part A: 503 on mobile BUY -> queued as retryable -> drawer Sync Now succeeds on retry
    await page.getByTestId('mobile-trade-holding-TCELL').click();
    await page.getByTestId('trade-tab-buy').click();
    await page.getByTestId('buy-shares-input').fill('4');
    await page.getByTestId('buy-price-input').fill('95');
    await page.getByTestId('trade-submit-button').click();

    await expect.poll(() => attempt503, { timeout: 10000 }).toBe(1);
    await expect(page.getByTestId('mobile-pending-actions-badge')).toContainText('1');
    await expect(page.locator('[data-testid^="pending-buy-row-"]').first()).toBeVisible();

    await page.evaluate((qKey) => {
      const q = JSON.parse(localStorage.getItem(qKey) || '[]');
      for (const item of q) item.nextRetryAt = Date.now() - 1000;
      localStorage.setItem(qKey, JSON.stringify(q));
    }, QUEUE_KEY);

    await page.getByTestId('mobile-pending-actions-badge').click();
    await page.getByTestId('drawer-sync-now-btn').click();
    await expect.poll(() => attempt503, { timeout: 15000 }).toBe(2);
    await expect(page.getByTestId('drawer-sync-status')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('close-pending-drawer-btn').click();
    await expect(page.getByTestId('mobile-pending-drawer')).toBeHidden();
    await expect(page.getByTestId('mobile-pending-actions-badge')).toHaveCount(0, { timeout: 15000 });

    // Part B: 400 on mobile SELL -> failed-mutations-banner + ActionErrorCard -> Retry preserves Idempotency-Key
    scenario = '400-then-201';
    await page.getByTestId('mobile-sell-holding-TCELL').click();
    await page.getByTestId('trade-tab-sell').click();
    await page.getByTestId('sell-shares-input').fill('3');
    await page.getByTestId('sell-price-input').fill('95');
    await page.getByTestId('trade-submit-button').click();

    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('rollback-badge-rolled-back')).toBeVisible();
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0);

    await page.getByTestId('action-retry-button').first().click();
    await expect.poll(() => seen400Keys.length, { timeout: 15000 }).toBe(2);
    expect(seen400Keys[0]).toBeTruthy();
    expect(seen400Keys[1]).toBe(seen400Keys[0]);
    await expect(page.getByTestId('failed-mutations-banner')).toHaveCount(0, { timeout: 15000 });
  });

  test('3. Mobile AddHoldingModal and TradeHoldingModal enforce focus containment and Escape dismissal', async ({ page }) => {
    await openPortfolio(page);

    // Test AddHoldingModal dialog a11y + Tab trap + Escape close
    await page.getByTestId('mobile-quick-add-btn').click();
    const addDialog = page.locator('[role="dialog"][aria-modal="true"]').first();
    await expect(addDialog).toBeVisible();

    const addFocusedInside = await addDialog.evaluate((el) => el.contains(document.activeElement));
    expect(addFocusedInside).toBe(true);

    await page.keyboard.press('Tab');
    const addStillInside = await addDialog.evaluate((el) => el.contains(document.activeElement));
    expect(addStillInside).toBe(true);

    await page.keyboard.press('Escape');
    await expect(addDialog).toBeHidden();

    // Test TradeHoldingModal dialog a11y + Tab trap + Escape close
    await page.getByTestId('mobile-trade-holding-TCELL').click();
    const tradeDialog = page.getByTestId('trade-holding-modal');
    await expect(tradeDialog).toBeVisible();
    await expect(tradeDialog).toHaveAttribute('role', 'dialog');
    await expect(tradeDialog).toHaveAttribute('aria-modal', 'true');

    const tradeFocusedInside = await tradeDialog.evaluate((el) => el.contains(document.activeElement));
    expect(tradeFocusedInside).toBe(true);

    await page.keyboard.press('Tab');
    const tradeStillInside = await tradeDialog.evaluate((el) => el.contains(document.activeElement));
    expect(tradeStillInside).toBe(true);

    await page.keyboard.press('Escape');
    await expect(tradeDialog).toBeHidden();
  });
});
