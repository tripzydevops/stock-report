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

test.describe('Provisional DELETE_POSITION (PENDING_SERVER_CONFIRMATION) & Rollback', () => {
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

  async function mockPortfolioRestBoundary(page: Page, state: { positionDeleted: boolean }) {
    const seedTransfer = {
      id: 'e2e-seed-deposit-del-1',
      user_id: userId,
      transfer_type: 'DEPOSIT',
      amount: 10000,
      currency: 'TRY',
      transfer_date: '2026-01-01',
      notes: 'E2E seed deposit',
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
      notes: 'E2E seed position',
      assets: {
        symbol: 'TCELL.IS',
        name: 'Turkcell',
        market: 'BIST',
      },
    };
    const seedOrder = {
      id: 'e2e-seed-order-del-1',
      user_id: userId,
      symbol: 'TCELL',
      side: 'BUY',
      quantity: 22,
      price: 93.53,
      order_date: '2026-10-15',
      status: 'Filled',
      order_type: 'Limit',
      notes: 'Historical order preserved on delete',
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
          { asset_id: 'e2e-asset-tcell', symbol: 'TCELL.IS', name: 'Turkcell', market: 'BIST', currency: 'TRY', latest_price: 89.65, latest_date: '2026-12-01' },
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
          body: JSON.stringify(state.positionDeleted ? [] : [seedPosition]),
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

  async function openAuthenticatedPortfolio(page: Page, state: { positionDeleted: boolean }) {
    await mockPortfolioRestBoundary(page, state);
    await page.addInitScript(
      ({ authKey, session, keysToClear }) => {
        window.localStorage.setItem(authKey, JSON.stringify(session));
        window.localStorage.removeItem('marketpulse_explicit_logout');
        window.localStorage.setItem('market_pulse_active_tab', 'portfolio');
        if (!window.sessionStorage.getItem('__e2e_delete_seeded__')) {
          for (const k of keysToClear) {
            window.localStorage.removeItem(k);
          }
          window.sessionStorage.setItem('__e2e_delete_seeded__', '1');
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

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('portfolio-view')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('spendable-cash')).toHaveText('₺10,000.00', { timeout: 45000 });
    await expect(page.getByTestId('open-trade-modal-TCELL')).toBeVisible({ timeout: 25000 });
  }

  test('1. Offline DELETE_POSITION stays provisional across reload and drains once with explicit positionId on reconnect', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const state = { positionDeleted: false };

    let deleteAttempts = 0;
    const seenPositionIds: string[] = [];
    const seenIdempotencyKeys: string[] = [];

    await page.route(/\/api\/portfolio\/positions/, async (route) => {
      if (route.request().method() !== 'DELETE') {
        await route.continue();
        return;
      }
      deleteAttempts += 1;
      const url = new URL(route.request().url());
      seenPositionIds.push(url.searchParams.get('positionId') || '');
      seenIdempotencyKeys.push(route.request().headers()['idempotency-key'] || '');

      state.positionDeleted = true;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          deletedPositionId: SEED_POSITION_ID,
          message: 'Position removed successfully; order and cash transfer history preserved.',
        }),
      });
    });

    await openAuthenticatedPortfolio(page, state);

    // Go offline before submitting DELETE_POSITION
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    const removeBtn = page.getByTestId('remove-holding-TCELL');
    await removeBtn.click();

    await expect(page.getByTestId('delete-confirm-sheet')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('delete-confirm-copy')).toContainText(/orders and transfers|emir ve transfer/i);
    await page.getByTestId('confirm-delete-btn').click();
    expect(deleteAttempts).toBe(0);

    // Confirmed position is NOT optimistically removed; pending-deletes-panel is shown
    const pendingPanel = page.getByTestId('pending-deletes-panel');
    await expect(pendingPanel).toBeVisible({ timeout: 10000 });
    await expect(pendingPanel).toContainText('TCELL');
    await expect(page.getByTestId('open-trade-modal-TCELL')).toBeVisible();

    // Duplicate-delete guard: clicking remove again while pending does not enqueue a second delete
    await removeBtn.click();
    await expect(page.getByTestId('delete-confirm-sheet')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('confirm-delete-btn').click();
    await expect(page.locator('[data-testid^="pending-delete-row-"]')).toHaveCount(1);
    const queuedCount = await page.evaluate(
      (k) => JSON.parse(window.localStorage.getItem(k) || '[]').length,
      QUEUE_KEY
    );
    expect(queuedCount).toBe(1);

    // Survives reload while offline
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('portfolio-view')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('pending-deletes-panel')).toBeVisible({ timeout: 25000 });
    expect(deleteAttempts).toBe(0);

    // Reconnect -> drains once with explicit positionId and Idempotency-Key -> server confirms 200
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });

    await expect.poll(() => deleteAttempts, { timeout: 20000 }).toBe(1);
    expect(seenPositionIds[0]).toBe(SEED_POSITION_ID);
    expect(seenIdempotencyKeys[0]).toBeTruthy();
    await expect(page.getByTestId('pending-deletes-panel')).toBeHidden({ timeout: 15000 });
    // Ledger preserved: position is removed on server refresh while spendable cash (from preserved transfer/order) stays intact
    await expect(page.getByTestId('open-trade-modal-TCELL')).toBeHidden({ timeout: 15000 });
    await expect(page.getByTestId('spendable-cash')).toHaveText('₺10,000.00', { timeout: 10000 });

    await context.close();
  });

  test('2. Deterministic 404 rolls back provisional DELETE_POSITION immediately', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();
    const state = { positionDeleted: false };

    let deleteAttempts = 0;
    await page.route(/\/api\/portfolio\/positions/, async (route) => {
      if (route.request().method() !== 'DELETE') {
        await route.continue();
        return;
      }
      deleteAttempts += 1;
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: `Position '${SEED_POSITION_ID}' not found or belongs to another user.` }),
      });
    });

    await openAuthenticatedPortfolio(page, state);

    const removeBtn = page.getByTestId('remove-holding-TCELL');
    await removeBtn.click();
    await expect(page.getByTestId('delete-confirm-sheet')).toBeVisible({ timeout: 10000 });
    await page.getByTestId('confirm-delete-btn').click();

    await expect.poll(() => deleteAttempts, { timeout: 15000 }).toBe(1);

    // Provisional delete is rolled back immediately on 404
    await expect(page.getByTestId('pending-deletes-panel')).toBeHidden({ timeout: 10000 });
    const storedPending = await page.evaluate((k) => window.localStorage.getItem(k), PENDING_DELETES_KEY);
    expect(JSON.parse(storedPending || '[]')).toHaveLength(0);

    // Confirmed position remains visible
    await expect(page.getByText('TCELL').first()).toBeVisible();

    await context.close();
  });
});
