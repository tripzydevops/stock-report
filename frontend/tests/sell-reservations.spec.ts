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

test.describe('SELL Share Reservations, 409 Oversell Protection & Delete Guard', () => {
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

  async function mockPortfolioRestBoundary(page: Page, getConfirmedShares: () => number = () => 20) {
    const seedTransfer = {
      id: 'e2e-seed-deposit-rsv-1',
      user_id: userId,
      transfer_type: 'DEPOSIT',
      amount: 10000,
      currency: 'TRY',
      transfer_date: '2026-01-01',
      notes: 'E2E reservation seed deposit',
      created_at: '2026-01-01T00:00:00.000Z',
    };
    const buildSeedPosition = () => ({
      id: SEED_POSITION_ID,
      user_id: userId,
      asset_id: 'e2e-asset-tcell',
      quantity: getConfirmedShares(),
      avg_entry_price: 90,
      is_open: getConfirmedShares() > 0,
      entry_date: '2026-10-15',
      notes: 'E2E reservation seed position',
      assets: {
        symbol: 'TCELL.IS',
        name: 'Turkcell',
        market: 'BIST',
      },
    });
    const seedOrder = {
      id: 'e2e-seed-order-rsv-1',
      user_id: userId,
      symbol: 'TCELL',
      side: 'BUY',
      quantity: 20,
      price: 90,
      order_date: '2026-10-15',
      status: 'Filled',
      order_type: 'Limit',
      notes: 'Seed BUY 20 TCELL',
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
          {
            asset_id: 'e2e-asset-tcell',
            symbol: 'TCELL.IS',
            name: 'Turkcell',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 95,
            latest_date: '2026-12-01',
          },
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
    await page.route(/\/rest\/v1\/portfolio_positions/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify(getConfirmedShares() > 0 ? [buildSeedPosition()] : []),
      });
    });
    await page.route(/\/rest\/v1\/portfolio_orders/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([seedOrder]),
      });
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
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 45000 });
    await expect(page.getByTestId('open-trade-modal-TCELL')).toBeVisible({ timeout: 20000 });
  }

  async function openPortfolio(page: Page, getConfirmedShares: () => number = () => 20) {
    await mockPortfolioRestBoundary(page, getConfirmedShares);
    await page.addInitScript(
      ({ authKey, session, keysToClear }) => {
        window.localStorage.setItem(authKey, JSON.stringify(session));
        window.localStorage.removeItem('marketpulse_explicit_logout');
        window.localStorage.setItem('market_pulse_active_tab', 'portfolio');
        if (!window.sessionStorage.getItem('__e2e_sell_rsv_seeded__')) {
          for (const k of keysToClear) {
            window.localStorage.removeItem(k);
          }
          window.sessionStorage.setItem('__e2e_sell_rsv_seeded__', '1');
        }
        if (window.sessionStorage.getItem('__e2e_rsv_offline__') === '1') {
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

  async function submitSell(page: Page, shares: number, price: number) {
    await page.getByTestId('open-trade-modal-TCELL').click();
    await expect(page.getByTestId('trade-holding-modal')).toBeVisible();
    await page.getByTestId('trade-tab-sell').click();
    await page.getByTestId('sell-shares-input').fill(String(shares));
    await page.getByTestId('sell-price-input').fill(String(price));
    await page.getByTestId('trade-submit-button').click();
  }

  test('1. Offline SELL reserves 10 shares, blocks oversell & DELETE, survives reload, and reconciles cleanly', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let postCount = 0;
    let deleteCount = 0;
    let confirmedShares = 20;

    await page.route('**/api/portfolio/positions**', async (route) => {
      const method = route.request().method();
      if (method === 'POST') {
        postCount++;
        const body = JSON.parse(route.request().postData() || '{}');
        confirmedShares = Math.max(0, confirmedShares - Number(body.shares || 0));
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, symbol: body.symbol, shares: body.shares }),
        });
        return;
      }
      if (method === 'DELETE') {
        deleteCount++;
        await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Blocked' }) });
        return;
      }
      await route.continue();
    });

    await openPortfolio(page, () => confirmedShares);

    await page.evaluate(() => {
      window.sessionStorage.setItem('__e2e_rsv_offline__', '1');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    // Sell 10 of 20 confirmed TCELL shares offline
    await submitSell(page, 10, 95);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(1);
    const visibleReserveBadge = page.locator('[data-testid="holding-reserved-shares-TCELL"]:visible');
    await expect(visibleReserveBadge).toBeVisible();
    await expect(visibleReserveBadge).toContainText('10');
    expect(postCount).toBe(0);

    // Open trade modal again: reservation banner shows 10 available; typing 12 warns & submit is blocked pre-network
    await page.getByTestId('open-trade-modal-TCELL').click();
    await page.getByTestId('trade-tab-sell').click();
    await expect(page.getByTestId('sell-reservation-banner')).toBeVisible();
    await expect(page.getByTestId('sell-available-shares')).toContainText('10');
    await page.getByTestId('sell-shares-input').fill('12');
    await expect(page.getByTestId('sell-oversell-warning')).toBeVisible();
    await page.getByTestId('trade-submit-button').click();

    await expect(page.getByTestId('sync-feedback-toast')).toContainText(/10/);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(1);
    expect(postCount).toBe(0);

    // DELETE_POSITION is blocked with guidance while pending sell reservation exists
    await page.getByTestId('remove-holding-TCELL').click();
    const deleteSheet = page.getByTestId('delete-confirm-sheet');
    await expect(deleteSheet).toBeVisible();
    await expect(page.getByTestId('delete-blocked-pending-sells')).toBeVisible();
    await expect(page.getByTestId('confirm-delete-btn')).toBeDisabled();
    expect(deleteCount).toBe(0);
    await page.keyboard.press('Escape');
    await expect(deleteSheet).toBeHidden();

    // Reload while offline -> reservation survives and still blocks oversell
    await page.goto(`${baseUrl}/?_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="holding-reserved-shares-TCELL"]:visible')).toBeVisible();
    await submitSell(page, 12, 95);
    await expect(page.getByTestId('sync-feedback-toast')).toContainText(/10/);
    expect(postCount).toBe(0);

    // Go online -> drains once and clears reservation completely
    await page.evaluate(() => {
      window.sessionStorage.removeItem('__e2e_rsv_offline__');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });

    await expect.poll(() => postCount, { timeout: 15000 }).toBe(1);
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('holding-reserved-shares-TCELL')).toHaveCount(0, { timeout: 15000 });

    await context.close();
  });

  test('2. Server 409 Conflict rolls back reservation immediately and retry preserves clientOrderId without duplicates', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const seenKeys: string[] = [];

    await page.route('**/api/portfolio/positions', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const key = route.request().headers()['idempotency-key'] || '';
      seenKeys.push(key);
      if (seenKeys.length === 1) {
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'Requested sell quantity (8) exceeds available shares (5).',
            code: 'OVERSELL_CONFLICT',
            positionId: SEED_POSITION_ID,
            availableQuantity: 5,
          }),
        });
      }
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true }),
      });
    });

    await openPortfolio(page);
    await submitSell(page, 8, 95);

    // Immediate 409 rollback: reservation cleared, failed card visible
    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0);
    await expect(page.getByTestId('holding-reserved-shares-TCELL')).toHaveCount(0);

    // Retry preserves original clientOrderId / Idempotency-Key and reconciles without duplicate reservations
    await page.getByTestId('action-retry-button').first().click();
    await expect.poll(() => seenKeys.length, { timeout: 15000 }).toBe(2);
    expect(seenKeys[0]).toBeTruthy();
    expect(seenKeys[1]).toBe(seenKeys[0]);
    await expect(page.getByTestId('failed-mutations-banner')).toHaveCount(0, { timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0);

    await context.close();
  });

  test('3. Two browser contexts cannot collectively oversell across stale confirmed balances', async ({ browser }) => {
    const contextA = await browser.newContext({ serviceWorkers: 'block' });
    const contextB = await browser.newContext({ serviceWorkers: 'block' });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    let serverConfirmedShares = 20;
    let totalAcceptedSoldShares = 0;
    const statusByContext: { a: number | null; b: number | null } = { a: null, b: null };

    const attachSharedServerRoute = async (page: Page, slot: 'a' | 'b') => {
      await page.route('**/api/portfolio/positions', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const body = JSON.parse(route.request().postData() || '{}');
        const qty = Number(body.shares || 0);
        if (qty > serverConfirmedShares) {
          statusByContext[slot] = 409;
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              error: `Requested sell quantity (${qty}) exceeds available shares (${serverConfirmedShares}) for position ${SEED_POSITION_ID}.`,
              code: 'OVERSELL_CONFLICT',
              positionId: SEED_POSITION_ID,
              availableQuantity: serverConfirmedShares,
              requestedQuantity: qty,
            }),
          });
        }
        serverConfirmedShares -= qty;
        totalAcceptedSoldShares += qty;
        statusByContext[slot] = 201;
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, symbol: body.symbol, shares: qty }),
        });
      });
    };

    await attachSharedServerRoute(pageA, 'a');
    await attachSharedServerRoute(pageB, 'b');

    await Promise.all([
      openPortfolio(pageA, () => serverConfirmedShares),
      openPortfolio(pageB, () => serverConfirmedShares),
    ]);

    // Context A sells 14 of 20 -> succeeds (6 left on server)
    await submitSell(pageA, 14, 95);
    await expect.poll(() => statusByContext.a, { timeout: 15000 }).toBe(201);

    // Context B (stale UI still shows 20) attempts to sell 10 -> 409 Conflict from server
    await submitSell(pageB, 10, 95);
    await expect.poll(() => statusByContext.b, { timeout: 15000 }).toBe(409);

    await expect(pageB.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(pageB.locator('[data-testid^="pending-sell-row-"]')).toHaveCount(0);
    expect(totalAcceptedSoldShares).toBe(14);
    expect(serverConfirmedShares).toBe(6);

    await contextA.close();
    await contextB.close();
  });
});
