import fs from 'fs';
import path from 'path';
import { test, expect, Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const PENDING_WITHDRAWALS_KEY = 'portfolio.pendingWithdrawals.v1';
const PENDING_DEPOSITS_KEY = 'portfolio.pendingDeposits.v1';
const PENDING_SELLS_KEY = 'portfolio.pendingSells.v1';
const PENDING_BUYS_KEY = 'portfolio.pendingBuys.v1';
const PENDING_DELETES_KEY = 'portfolio.pendingDeletes.v1';
const QUEUE_KEY = 'portfolio.mutations.v1';
const FAILED_KEY = 'portfolio.mutations.failed.v1';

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

test.describe('Withdrawal Solvency Reservation & 409 Race-Condition Hardening', () => {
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

  async function mockPortfolioRestBoundary(
    page: Page,
    getTransfers: () => any[] = () => [
      {
        id: 'e2e-seed-deposit-w1',
        user_id: userId,
        transfer_type: 'DEPOSIT',
        amount: 10000,
        currency: 'TRY',
        transfer_date: '2026-01-01',
        notes: 'E2E withdrawal solvency seed',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ]
  ) {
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
        body: JSON.stringify([]),
      });
    });
    await page.route(/\/rest\/v1\/portfolio_transfers/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify(getTransfers()),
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
    await page.route(/\/rest\/v1\/portfolio_orders/, async (route) => {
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
        await expect(portfolioView).toBeVisible({ timeout: 15000 });
      } catch {
        const navBtn = page.getByRole('button', { name: /Portföy|Portfolio|My Assets/i }).first();
        await navBtn.click();
        await expect(portfolioView).toBeVisible({ timeout: 20000 });
      }
    }
    const openTransferBtn = page.getByTestId('open-transfer-modal');
    if (!(await openTransferBtn.isVisible().catch(() => false))) {
      try {
        await expect(openTransferBtn).toBeVisible({ timeout: 5000 });
      } catch {
        const ledgerTab = portfolioView.getByRole('button', { name: /Nakit|Kasa|Ledger|Transfers/i }).first();
        await ledgerTab.click();
        await expect(openTransferBtn).toBeVisible({ timeout: 20000 });
      }
    }
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 60000 });
    await expect(openTransferBtn).toBeVisible({ timeout: 20000 });
  }

  async function openPortfolio(page: Page, getTransfers?: () => any[]) {
    await mockPortfolioRestBoundary(page, getTransfers);
    await page.addInitScript(
      ({ authKey, session, keysToClear }) => {
        window.localStorage.setItem(authKey, JSON.stringify(session));
        window.localStorage.removeItem('marketpulse_explicit_logout');
        window.localStorage.setItem('market_pulse_active_tab', 'portfolio');
        if (!window.sessionStorage.getItem('__e2e_withdraw_seeded__')) {
          for (const k of keysToClear) {
            window.localStorage.removeItem(k);
          }
          window.sessionStorage.setItem('__e2e_withdraw_seeded__', '1');
        }
        if (window.sessionStorage.getItem('__e2e_withdraw_offline__') === '1') {
          Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
        }
      },
      {
        authKey: AUTH_STORAGE_KEY,
        session: authSession,
        keysToClear: [
          PENDING_WITHDRAWALS_KEY,
          PENDING_DEPOSITS_KEY,
          PENDING_SELLS_KEY,
          PENDING_BUYS_KEY,
          PENDING_DELETES_KEY,
          QUEUE_KEY,
          FAILED_KEY,
        ],
      }
    );

    await page.goto(`${baseUrl}/?section=ledger&_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
  }

  async function submitWithdrawal(page: Page, amount: number, note: string) {
    await page.getByTestId('open-transfer-modal').click();
    await page.getByTestId('transfer-type-withdrawal').click();
    await page.getByTestId('transfer-amount-input').fill(String(amount));
    await page.getByTestId('transfer-notes-input').fill(note);
    await page.getByTestId('save-transfer-submit').click();
  }

  test('1. Offline withdrawal reserves cash, blocks second over-withdrawal pre-network, survives reload, and reconciles', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let postCount = 0;
    const transfersLedger: any[] = [
      {
        id: 'e2e-seed-deposit-w1',
        user_id: userId,
        transfer_type: 'DEPOSIT',
        amount: 10000,
        currency: 'TRY',
        transfer_date: '2026-01-01',
        notes: 'Initial TRY balance',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ];

    await page.route('**/api/portfolio/transfers', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postCount++;
      const body = JSON.parse(route.request().postData() || '{}');
      const rec = {
        id: `e2e-w-${postCount}`,
        user_id: userId,
        transfer_type: 'WITHDRAWAL',
        amount: Number(body.amount),
        currency: body.currency || 'TRY',
        transfer_date: body.transferDate,
        notes: body.notes,
      };
      transfersLedger.push(rec);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, transfer: rec }),
      });
    });

    await openPortfolio(page, () => transfersLedger);

    await page.evaluate(() => {
      window.sessionStorage.setItem('__e2e_withdraw_offline__', '1');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    // Queue withdrawal of 6,000 TRY offline -> spendable cash stays 10,000 TRY until confirmed
    await submitWithdrawal(page, 6000, 'Offline reserve 6000');
    await expect(page.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(1);
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED);
    expect(postCount).toBe(0);

    // Second withdrawal of 5,000 TRY (> 4,000 TRY remaining) warns and blocks before network
    await page.getByTestId('open-transfer-modal').click();
    await page.getByTestId('transfer-type-withdrawal').click();
    await expect(page.getByTestId('withdrawal-available-cash')).toContainText('4,000.00');
    await page.getByTestId('transfer-amount-input').fill('5000');
    await expect(page.getByTestId('withdrawal-insolvency-warning')).toBeVisible();
    await page.getByTestId('save-transfer-submit').click();

    await expect(page.getByTestId('sync-feedback-toast')).toContainText(/4,?000/);
    await expect(page.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(1);
    expect(postCount).toBe(0);

    // Reload offline -> reservation survives and continues blocking 5,000 TRY withdrawal
    await page.goto(`${baseUrl}/?section=ledger&_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioVisible(page);
    await expect(page.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(1);
    await submitWithdrawal(page, 5000, 'Blocked after reload');
    await expect(page.getByTestId('sync-feedback-toast')).toContainText(/4,?000/);
    expect(postCount).toBe(0);

    // Go online -> drains once and updates confirmed cash to ₺4,000.00
    await page.evaluate(() => {
      window.sessionStorage.removeItem('__e2e_withdraw_offline__');
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });

    await expect.poll(() => postCount, { timeout: 15000 }).toBe(1);
    await expect(page.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByTestId('spendable-cash')).toHaveText('₺4,000.00', { timeout: 15000 });

    await context.close();
  });

  test('2. Server 409 INSUFFICIENT_CASH rolls back reservation immediately and retry preserves Idempotency-Key', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    const seenKeys: string[] = [];
    const transfersLedger: any[] = [
      {
        id: 'e2e-seed-deposit-w2',
        user_id: userId,
        transfer_type: 'DEPOSIT',
        amount: 10000,
        currency: 'TRY',
        transfer_date: '2026-01-01',
        notes: 'Initial TRY balance',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ];

    await page.route('**/api/portfolio/transfers', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const body = JSON.parse(route.request().postData() || '{}');
      const key = route.request().headers()['idempotency-key'] || '';
      seenKeys.push(key);
      if (seenKeys.length === 1) {
        return route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: 'INSUFFICIENT_CASH: Available balance 3000.00 TRY is insufficient.',
            code: 'INSUFFICIENT_CASH',
            currency: 'TRY',
            availableCash: 3000,
          }),
        });
      }
      const rec = {
        id: 'e2e-w-retry-1',
        user_id: userId,
        transfer_type: 'WITHDRAWAL',
        amount: Number(body.amount),
        currency: 'TRY',
        transfer_date: body.transferDate,
        notes: body.notes,
      };
      transfersLedger.push(rec);
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, transfer: rec }),
      });
    });

    await openPortfolio(page, () => transfersLedger);
    await submitWithdrawal(page, 4000, 'Retryable 409 withdrawal');

    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(0);

    await page.getByTestId('action-retry-button').first().click();
    await expect.poll(() => seenKeys.length, { timeout: 15000 }).toBe(2);
    expect(seenKeys[0]).toBeTruthy();
    expect(seenKeys[1]).toBe(seenKeys[0]);
    await expect(page.getByTestId('failed-mutations-banner')).toHaveCount(0, { timeout: 15000 });
    await expect(page.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(0);

    await context.close();
  });

  test('3. Two independent browser contexts cannot collectively overdraw confirmed TRY balance', async ({ browser }) => {
    const contextA = await browser.newContext({ serviceWorkers: 'block' });
    const contextB = await browser.newContext({ serviceWorkers: 'block' });
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    let serverBalanceTRY = 10000;
    let totalAcceptedWithdrawn = 0;
    const statusByContext: { a: number | null; b: number | null } = { a: null, b: null };
    const transfersLedger: any[] = [
      {
        id: 'e2e-seed-deposit-race',
        user_id: userId,
        transfer_type: 'DEPOSIT',
        amount: 10000,
        currency: 'TRY',
        transfer_date: '2026-01-01',
        notes: 'Initial TRY balance',
        created_at: '2026-01-01T00:00:00.000Z',
      },
    ];

    const attachSharedServer = async (page: Page, slot: 'a' | 'b') => {
      await page.route('**/api/portfolio/transfers', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const body = JSON.parse(route.request().postData() || '{}');
        const amt = Number(body.amount || 0);
        if (amt > serverBalanceTRY) {
          statusByContext[slot] = 409;
          return route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              error: `INSUFFICIENT_CASH: Available balance ${serverBalanceTRY.toFixed(2)} TRY is insufficient for withdrawal of ${amt.toFixed(2)} TRY.`,
              code: 'INSUFFICIENT_CASH',
              currency: 'TRY',
              availableCash: serverBalanceTRY,
              requestedAmount: amt,
            }),
          });
        }
        serverBalanceTRY -= amt;
        totalAcceptedWithdrawn += amt;
        statusByContext[slot] = 201;
        const rec = {
          id: `e2e-w-race-${slot}`,
          user_id: userId,
          transfer_type: 'WITHDRAWAL',
          amount: amt,
          currency: 'TRY',
          transfer_date: body.transferDate,
          notes: body.notes,
        };
        transfersLedger.push(rec);
        return route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ success: true, transfer: rec }),
        });
      });
    };

    await attachSharedServer(pageA, 'a');
    await attachSharedServer(pageB, 'b');

    await Promise.all([
      openPortfolio(pageA, () => transfersLedger),
      openPortfolio(pageB, () => transfersLedger),
    ]);

    // Context A withdraws 7,000 TRY -> succeeds (3,000 TRY left on server)
    await submitWithdrawal(pageA, 7000, 'Context A withdrawal 7000');
    await expect.poll(() => statusByContext.a, { timeout: 15000 }).toBe(201);

    // Context B (stale UI still shows ₺10,000.00) attempts 6,000 TRY -> 409 Conflict
    await submitWithdrawal(pageB, 6000, 'Context B overdraw 6000');
    await expect.poll(() => statusByContext.b, { timeout: 15000 }).toBe(409);

    await expect(pageB.getByTestId('failed-mutations-banner')).toBeVisible({ timeout: 15000 });
    await expect(pageB.locator('[data-testid^="pending-withdrawal-row-"]')).toHaveCount(0);
    expect(totalAcceptedWithdrawn).toBe(7000);
    expect(serverBalanceTRY).toBe(3000);

    await contextA.close();
    await contextB.close();
  });
});
