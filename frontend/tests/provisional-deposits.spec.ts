import { test, expect, Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

const PENDING_KEY = 'portfolio.pendingDeposits.v1';
const QUEUE_KEY = 'portfolio.mutations.v1';
const FAILED_KEY = 'portfolio.mutations.failed.v1';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://erzxltcalghadzfevfjx.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVyenhsdGNhbGdoYWR6ZmV2Zmp4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAwODQxMzEsImV4cCI6MjEwNTY2MDEzMX0.dEQ91ShlS9PBWUwF9U6hDuTqZBwlF3_nZNsjqfIifrI';
const ADMIN_EMAIL = 'successofmentors@gmail.com';
const ADMIN_PASSWORD = process.env.NEXT_PUBLIC_TRIAL_ADMIN_PASSWORD || 'PulseA_e4cbcd473c3e54b5ac2c62170eff3adc!';
const ADMIN_USER_ID = 'b509e10d-863a-4d3a-9b1d-c1ec13e49dcb';
const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

function parseCurr(text: string): number {
  const num = Number(text.replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : NaN;
}

test.describe('Provisional Deposits (PENDING_SERVER_CONFIRMATION) & Sync State', () => {
  test.setTimeout(150000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3001';
  let authSession: any = null;
  let userId = ADMIN_USER_ID;

  test.beforeAll(async () => {
    const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await sb.auth.signInWithPassword({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    if (error || !data?.session) throw new Error(`Trial admin auth failed: ${error?.message}`);
    authSession = data.session;
    userId = data.user.id;
  });

  async function ensurePortfolioLedgerVisible(page: Page) {
    const portfolioView = page.getByTestId('portfolio-view');
    const isPortfolioVisible = await portfolioView.isVisible().catch(() => false);
    if (!isPortfolioVisible) {
      // Wait briefly for initial hash/localStorage tab hydration, else click sidebar nav
      try {
        await expect(portfolioView).toBeVisible({ timeout: 5000 });
      } catch {
        const navBtn = page.getByRole('button', { name: /Varlıklarım & Kasa|My Assets/i }).first();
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

  /**
   * Inject the pre-authenticated session on every navigation via addInitScript so
   * `supabase.auth.getSession()` resolves immediately from localStorage without a network call.
   * Seeded queue/failed keys are written ONCE via page.evaluate (so a later reload preserves
   * whatever the app wrote to localStorage during the test).
   */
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
    // Wait for server transfers + positions hydration so spendable-cash reflects live DB state
    const transfersRes = page
      .waitForResponse((res) => res.url().includes('/rest/v1/portfolio_transfers') && res.status() < 400, {
        timeout: 25000,
      })
      .catch(() => null);
    const positionsRes = page
      .waitForResponse((res) => res.url().includes('/rest/v1/portfolio_positions') && res.status() < 400, {
        timeout: 25000,
      })
      .catch(() => null);
    // Cache-busted query so Playwright performs a real reload that re-runs the ?section=ledger effect
    await page.goto(`${baseUrl}/?section=ledger&_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioLedgerVisible(page);
    await Promise.all([transfersRes, positionsRes]);
    await page.waitForTimeout(500);
  }

  async function reloadLedger(page: Page) {
    const transfersRes = page
      .waitForResponse((res) => res.url().includes('/rest/v1/portfolio_transfers') && res.status() < 400, {
        timeout: 25000,
      })
      .catch(() => null);
    const positionsRes = page
      .waitForResponse((res) => res.url().includes('/rest/v1/portfolio_positions') && res.status() < 400, {
        timeout: 25000,
      })
      .catch(() => null);
    await page.goto(`${baseUrl}/?section=ledger&_t=${Date.now()}#portfolio`, { waitUntil: 'domcontentloaded' });
    await ensurePortfolioLedgerVisible(page);
    await Promise.all([transfersRes, positionsRes]);
    await page.waitForTimeout(500);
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

    // When loadData queries Supabase for portfolio_transfers after confirmation, include the confirmed record
    let lastServerTransfers: any[] = [];
    await page.route(/\/rest\/v1\/portfolio_transfers/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      if (!confirmedRecord) {
        const res = await route.fetch();
        const rows = await res.json().catch(() => []);
        if (Array.isArray(rows)) lastServerTransfers = rows;
        const headers = { ...res.headers() };
        delete headers['content-encoding'];
        delete headers['content-length'];
        return route.fulfill({
          status: res.status(),
          headers,
          contentType: 'application/json',
          body: JSON.stringify(rows),
        });
      }
      const merged = [confirmedRecord, ...lastServerTransfers];
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify(merged),
      });
    });

    await openLedger(page);
    const cashEl = page.getByTestId('spendable-cash');
    await expect(cashEl).toBeVisible();
    const initialCashText = (await cashEl.textContent())!.trim();
    const initialCash = parseCurr(initialCashText);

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
    await expect(cashEl).toHaveText(initialCashText);
    expect(postCount).toBe(0);

    // (5) Survives reload while still offline, still non-spendable
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    });
    await reloadLedger(page);
    await expect(page.locator('[data-testid^="pending-deposit-row-"]').first()).toContainText(note);
    await expect(cashEl).toHaveText(initialCashText);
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
      initialCash + depositAmount,
      1
    );
    expect(postCount).toBe(1); // still 1 — no duplicate send

    await context.close();
  });

  test('4 & 5. Deterministic 4xx rejection keeps a REJECTED non-spendable row across reload; card links to it and Discard removes both', async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();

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
    const initialCashText = (await cashEl.textContent())!.trim();

    const note = `E2E-REJECT-${Date.now()}`;
    await recordDepositViaModal(page, 9999, note);

    const row = page.locator('[data-testid^="pending-deposit-row-"]').first();
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('data-status', 'REJECTED');
    await expect(row).toContainText(note);
    await expect(cashEl).toHaveText(initialCashText); // non-spendable
    await expect(page.getByTestId('failed-mutations-banner')).toBeVisible();

    // Survives reload (loadData from server does not wipe it)
    await reloadLedger(page);
    await expect(page.locator('[data-testid^="pending-deposit-row-"]').first()).toHaveAttribute('data-status', 'REJECTED');
    await expect(cashEl).toHaveText(initialCashText);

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
    const context = await browser.newContext();
    const page = await context.newPage();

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
    const context = await browser.newContext();
    const page = await context.newPage();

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
