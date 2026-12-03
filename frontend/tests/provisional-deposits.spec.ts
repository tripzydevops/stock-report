import fs from 'fs';
import path from 'path';
import { test, expect, Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const PENDING_KEY = 'portfolio.pendingDeposits.v1';
const QUEUE_KEY = 'portfolio.mutations.v1';
const FAILED_KEY = 'portfolio.mutations.failed.v1';

const SEED_DEPOSIT_AMOUNT = 10000;
const SEED_CASH_FORMATTED = '₺10,000.00';

/** Load local gitignored env files (.env.e2e.local, .env.local) without overriding explicit process.env values. */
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

function parseCurr(text: string): number {
  const num = Number(text.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : NaN;
}

test.describe('Provisional Deposits (PENDING_SERVER_CONFIRMATION) & Sync State', () => {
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

  /**
   * Fully mock Supabase portfolio REST GET endpoints so tests never depend on live DB balances
   * or expose real account state.
   */
  async function mockPortfolioRestBoundary(page: Page, getConfirmedRecord?: () => any) {
    const seedTransfer = {
      id: 'e2e-seed-deposit-1',
      user_id: userId,
      transfer_type: 'DEPOSIT',
      amount: SEED_DEPOSIT_AMOUNT,
      currency: 'TRY',
      transfer_date: '2026-01-15',
      notes: 'E2E Seed Deposit',
    };

    await page.route(/\/rest\/v1\/portfolio_transfers/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const confirmed = getConfirmedRecord?.();
      const rows = confirmed ? [confirmed, seedTransfer] : [seedTransfer];
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify(rows),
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

  async function ensurePortfolioLedgerVisible(page: Page) {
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
        if (await ledgerTab.isVisible().catch(() => false)) {
          await ledgerTab.click();
        }
        await expect(openTransferBtn).toBeVisible({ timeout: 20000 });
      }
    }
  }

  async function openLedger(page: Page, seed?: Record<string, string>) {
    await page.addInitScript(
      ({ session, key }) => {
        localStorage.setItem(key, JSON.stringify(session));
        localStorage.removeItem('marketpulse_explicit_logout');
        localStorage.setItem('market_pulse_active_tab', 'portfolio');
      },
      { session: authSession, key: AUTH_STORAGE_KEY }
    );
    await page.goto(`${baseUrl}/?section=ledger#portfolio`, { waitUntil: 'domcontentloaded' });
    await page.evaluate(
      ({ keys, init }) => {
        for (const k of keys) localStorage.removeItem(k);
        if (init) for (const [k, v] of Object.entries(init)) localStorage.setItem(k, v);
      },
      { keys: [PENDING_KEY, QUEUE_KEY, FAILED_KEY], init: seed }
    );
    await page.goto(`${baseUrl}/?section=ledger&_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioLedgerVisible(page);
    // Wait for deterministic mocked ledger hydration rather than an arbitrary timeout
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 25000 });
  }

  async function reloadLedger(page: Page) {
    await page.goto(`${baseUrl}/?section=ledger&_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioLedgerVisible(page);
    await expect(page.getByTestId('spendable-cash')).toHaveText(SEED_CASH_FORMATTED, { timeout: 25000 });
  }

  async function recordDepositViaModal(page: Page, amount: number, note: string) {
    await page.getByTestId('open-transfer-modal').click();
    await page.getByTestId('transfer-amount-input').fill(String(amount));
    await page.getByTestId('transfer-notes-input').fill(note);
    await page.getByTestId('save-transfer-submit').click();
  }

  test('1–3 & 5. Offline deposit is non-spendable, survives reload, drains once on reconnect, then reconciles into spendable cash', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    let postCount = 0;
    let confirmedRecord: any = null;

    await mockPortfolioRestBoundary(page, () => confirmedRecord);

    // Intercept transfer POST: never writes to real DB
    await page.route('**/api/portfolio/transfers', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      postCount++;
      const body = JSON.parse(route.request().postData() || '{}');
      confirmedRecord = {
        id: `srv-${body.client_order_id}`,
        user_id: userId,
        transfer_type: 'DEPOSIT',
        amount: Number(body.amount),
        currency: body.currency || 'TRY',
        transfer_date: body.transferDate,
        notes: body.notes,
        client_order_id: body.client_order_id,
      };
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, transfer: confirmedRecord }),
      });
    });

    await openLedger(page);
    const cashEl = page.getByTestId('spendable-cash');
    await expect(cashEl).toHaveText(SEED_CASH_FORMATTED);

    // Go offline (in-page state, so reload still reaches localhost)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
      window.dispatchEvent(new Event('offline'));
    });

    const depositAmount = 4321;
    const note = `E2E-PROVISIONAL-${Date.now()}`;
    await recordDepositViaModal(page, depositAmount, note);

    // (1) Provisional row exists, amber badge, NOT counted in spendable cash, nothing sent to server
    const pendingRow = page.locator('[data-testid^="pending-deposit-row-"]').first();
    await expect(pendingRow).toBeVisible();
    await expect(pendingRow).toHaveAttribute('data-status', 'PENDING_SERVER_CONFIRMATION');
    await expect(pendingRow).toContainText(note);
    const badge = page.locator('[data-testid^="pending-deposit-badge-"]').first();
    await expect(badge).toHaveAttribute('title', /not yet available for trading|işlem için kullanılamaz/);
    await expect(cashEl).toHaveText(SEED_CASH_FORMATTED);
    expect(postCount).toBe(0);

    // (5) Survives reload while still offline, still non-spendable
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    });
    await reloadLedger(page);
    await expect(page.locator('[data-testid^="pending-deposit-row-"]').first()).toContainText(note);
    await expect(cashEl).toHaveText(SEED_CASH_FORMATTED);
    expect(postCount).toBe(0);

    // (2) Reconnect drains the queue exactly once
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
      window.dispatchEvent(new Event('online'));
    });
    await expect.poll(() => postCount, { timeout: 15000 }).toBe(1);

    // (3) Reconciliation removes the provisional row/badge and updates spendable cash
    await expect(page.locator('[data-testid^="pending-deposit-row-"]')).toHaveCount(0, { timeout: 15000 });
    await expect.poll(async () => parseCurr((await cashEl.textContent()) || ''), { timeout: 30000 }).toBeCloseTo(
      SEED_DEPOSIT_AMOUNT + depositAmount,
      1
    );
    expect(postCount).toBe(1); // still 1 — no duplicate send

    await context.close();
  });

  test('4 & 5. Deterministic 4xx rejection keeps a REJECTED non-spendable row across reload; card links to it and Discard removes both', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await mockPortfolioRestBoundary(page);

    await page.route('**/api/portfolio/transfers', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      await route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Rejected by test policy' }),
      });
    });

    await openLedger(page);
    const cashEl = page.getByTestId('spendable-cash');
    await expect(cashEl).toHaveText(SEED_CASH_FORMATTED);

    const note = `E2E-REJECT-${Date.now()}`;
    await recordDepositViaModal(page, 9999, note);

    const row = page.locator('[data-testid^="pending-deposit-row-"]').first();
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('data-status', 'REJECTED');
    await expect(row).toContainText(note);
    await expect(cashEl).toHaveText(SEED_CASH_FORMATTED); // non-spendable
    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible();

    // Survives reload (loadData from server does not wipe it)
    await reloadLedger(page);
    await expect(page.locator('[data-testid^="pending-deposit-row-"]').first()).toHaveAttribute('data-status', 'REJECTED');
    await expect(cashEl).toHaveText(SEED_CASH_FORMATTED);

    // Failed card links to the exact row by clientOrderId
    const showLink = page.locator('[data-testid^="show-pending-deposit-"]').first();
    await expect(showLink).toBeVisible();
    const linkTestId = (await showLink.getAttribute('data-testid'))!;
    const clientOrderId = linkTestId.replace('show-pending-deposit-', '');
    await expect(page.getByTestId(`pending-deposit-row-${clientOrderId}`)).toBeVisible();

    // Discard removes both the failed card and the provisional ledger row
    await page.getByTestId(`action-error-card-${clientOrderId}`).getByTestId('action-discard-button').click();
    await expect(page.getByTestId(`pending-deposit-row-${clientOrderId}`)).toHaveCount(0);
    await expect(page.getByTestId('failed-mutations-banner')).toHaveCount(0);

    await context.close();
  });

  test('6. Banner precedence: failed actions take precedence over queued offline actions', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await mockPortfolioRestBoundary(page);

    const now = new Date().toISOString();
    const future = Date.now() + 3600_000; // deferred in backoff so auto-drain leaves it queued
    await openLedger(page, {
      [QUEUE_KEY]: JSON.stringify([
        { id: 'q1', clientOrderId: 'cl-q-prec', type: 'DEPOSIT', body: { amount: 100 }, createdAt: now, status: 'RETRYABLE', nextRetryAt: future },
      ]),
      [FAILED_KEY]: JSON.stringify([
        { id: 'f1', clientOrderId: 'cl-f-prec', type: 'DEPOSIT', body: { amount: 200 }, createdAt: now, status: 'FAILED', lastError: 'Bad request' },
      ]),
    });

    await expect(page.getByTestId('sync-state-banner-failed')).toBeVisible();
    await expect(page.getByTestId('sync-state-banner-offline')).toHaveCount(0);

    await context.close();
  });

  test('7. Toast timer: a newer feedback message is not cleared by an older message timer', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await mockPortfolioRestBoundary(page);

    await openLedger(page, {
      [FAILED_KEY]: JSON.stringify([
        { id: 'f-t1', clientOrderId: 'cl-toast-1', type: 'DEPOSIT', body: { amount: 10 }, createdAt: new Date().toISOString(), status: 'FAILED', lastError: 'e1' },
        { id: 'f-t2', clientOrderId: 'cl-toast-2', type: 'DEPOSIT', body: { amount: 20 }, createdAt: new Date().toISOString(), status: 'FAILED', lastError: 'e2' },
      ]),
    });

    const toast = page.getByTestId('sync-feedback-toast');

    // t = 0s: first discard triggers a 5s timer
    await page.getByTestId('action-error-card-cl-toast-1').getByTestId('action-discard-button').click();
    await expect(toast).toBeVisible();

    // t ≈ 3s: a second event sets a NEW message
    await page.waitForTimeout(3000);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await expect(toast).toContainText(/offline|kesildi/i);

    // t ≈ 5.6s: past the first message's 5s deadline, but only ~2.6s into the second message's 5s window
    await page.waitForTimeout(2600);
    await expect(toast).toBeVisible();
    await expect(toast).toContainText(/offline|kesildi/i);

    await context.close();
  });
});
