import { test, expect } from '@playwright/test';

test.describe('Dividend Sync Monitor & Cash-Flow Strategy v1', () => {
  test.setTimeout(90000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3009';

  test('displays operational sync health strip, monthly cash-flow separation, and reactive DRIP goal simulator', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }),
      });
    });

    await page.route('**/api/sync/dividends/status**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          healthStatus: 'HEALTHY',
          lastSuccessAt: new Date(Date.now() - 5_400_000).toISOString(),
          ageHours: 1.5,
          consecutiveFailures: 0,
          reviewQueueCount: 2,
          alerts: [],
          recentRuns: [],
        }),
      });
    });

    await page.route(/\/rest\/v1\/v_dividend_summary/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([
          {
            symbol: 'FROTO.IS',
            name: 'Ford Otosan',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 950,
            trailing_yield_pct: 6.2,
            latest_ex_date: '2026-12-18',
            amount: 10,
            net_amount: 10,
            gross_amount: 11.76,
            is_confirmed: true,
            source: 'KAP_OFFICIAL',
          },
          {
            symbol: 'BIMAS.IS',
            name: 'BIM Birlesik Magazalar',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 510,
            trailing_yield_pct: 4.5,
            latest_ex_date: '2027-02-10',
            amount: 2.125,
            net_amount: 2.125,
            gross_amount: 2.5,
            is_confirmed: false,
            source: 'FINTABLES_DIVIDEND_CALENDAR',
          },
          {
            symbol: 'ISMEN.IS',
            name: 'Is Yatirim',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 29.5,
            trailing_yield_pct: 8.5,
            latest_ex_date: '2027-03-20',
            amount: 2.5,
            net_amount: 2.5,
            gross_amount: 2.94,
            is_confirmed: true,
            source: 'KAP_OFFICIAL',
          },
          {
            symbol: 'SRVGY.IS',
            name: 'Servet GYO',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 25,
            trailing_yield_pct: 0,
            latest_ex_date: '2026-12-25',
            amount: 0,
            net_amount: 0,
            gross_amount: 0.5,
            is_confirmed: false,
            source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
          },
        ]),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('market_pulse_active_tab', 'dividends');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('header, nav, aside', { timeout: 25000 });

    const divNavBtn = page.getByRole('button', { name: /Temettü|Dividend/i }).first();
    await divNavBtn.click();

    // 1. Operational sync health strip renders mocked telemetry
    const healthStrip = page.getByTestId('dividend-sync-health-strip');
    await expect(healthStrip).toBeVisible({ timeout: 20000 });
    await expect(page.getByTestId('dividend-sync-health-badge')).toHaveText('HEALTHY');
    await expect(page.getByTestId('dividend-sync-review-count')).toContainText('2');

    // 2. Open Cash-Flow Strategy v1 tab
    await page.getByTestId('dividend-tab-strategy').click();
    await expect(page.getByTestId('dividend-strategy-v1')).toBeVisible({ timeout: 10000 });
    await expect(page.getByTestId('strategy-confirmed-annual')).toBeVisible();
    await expect(page.getByTestId('strategy-estimated-annual')).toBeVisible();
    await expect(page.getByTestId('strategy-coverage-months')).toContainText('/ 12');
    await expect(page.getByTestId('strategy-excluded-gross-only')).toBeVisible();
    await expect(page.getByTestId('strategy-monthly-cashflow')).toBeVisible();
    await expect(page.getByTestId('strategy-gap-candidates')).toBeVisible();

    // 3. Reactive DRIP Goal Simulator recalculates when target changes
    const targetInput = page.getByTestId('strategy-target-income-input');
    const yearsEl = page.getByTestId('strategy-years-to-goal');
    await targetInput.fill('2000');
    const lowTargetYears = await yearsEl.textContent();
    await targetInput.fill('500000');
    const highTargetYears = await yearsEl.textContent();
    expect(lowTargetYears).not.toEqual(highTargetYears);

    // 4. Toggle DRIP reinvestment control cleanly
    const dripToggle = page.getByTestId('strategy-drip-toggle');
    await expect(dripToggle).toBeChecked();
    await dripToggle.uncheck();
    await expect(dripToggle).not.toBeChecked();

    await context.close();
  });

  test('displays Strategy v1.1 portfolio income profile, guardrails, risk-adjusted reinvestment recommendations, and decision export', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }),
      });
    });

    await page.route('**/api/sync/dividends/status**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          healthStatus: 'HEALTHY',
          sourceHealth: 'HEALTHY',
          lastSuccessAt: new Date(Date.now() - 1_800_000).toISOString(),
          ageHours: 0.5,
          consecutiveFailures: 0,
          failedRuns7d: 0,
          reviewQueueCount: 0,
          alerts: [],
          recentRuns: [],
        }),
      });
    });

    await page.route(/\/rest\/v1\/v_dividend_summary/, async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*' },
        contentType: 'application/json',
        body: JSON.stringify([
          {
            symbol: 'FROTO.IS',
            name: 'Ford Otosan',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 950,
            trailing_yield_pct: 6.2,
            latest_ex_date: '2026-12-18',
            amount: 10,
            net_amount: 10,
            gross_amount: 11.76,
            is_confirmed: true,
            source: 'KAP_OFFICIAL',
          },
          {
            symbol: 'ISMEN.IS',
            name: 'Is Yatirim',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 30,
            trailing_yield_pct: 8.5,
            latest_ex_date: '2027-02-20',
            amount: 2.5,
            net_amount: 2.5,
            gross_amount: 2.94,
            is_confirmed: true,
            source: 'KAP_OFFICIAL',
          },
          {
            symbol: 'BIMAS.IS',
            name: 'BIM Birlesik Magazalar',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 500,
            trailing_yield_pct: 4.5,
            latest_ex_date: '2027-03-10',
            amount: 2.125,
            net_amount: 2.125,
            gross_amount: 2.5,
            is_confirmed: false,
            source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
          },
          {
            symbol: 'SRVGY.IS',
            name: 'Servet GYO',
            market: 'BIST',
            currency: 'TRY',
            latest_price: 25,
            trailing_yield_pct: 0,
            latest_ex_date: '2026-12-25',
            amount: 0,
            net_amount: 0,
            gross_amount: 0.5,
            is_confirmed: false,
            source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
          },
        ]),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('market_pulse_active_tab', 'dividends');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('header, nav, aside', { timeout: 25000 });

    const divNavBtn = page.getByRole('button', { name: /Temettü|Dividend/i }).first();
    await divNavBtn.click();

    await expect(page.getByTestId('dividend-sync-health-strip')).toBeVisible({ timeout: 20000 });
    await page.getByTestId('dividend-tab-strategy').click();
    await expect(page.getByTestId('dividend-strategy-v1')).toBeVisible({ timeout: 10000 });

    // 1. Portfolio Income Profile & Lowest-Risk Next Addition
    await expect(page.getByTestId('strategy-v1-1-income-profile')).toBeVisible();
    await expect(page.getByTestId('strategy-yield-on-cost')).toContainText('%');
    await expect(page.getByTestId('strategy-top-issuer-concentration')).toContainText('%');
    await expect(page.getByTestId('strategy-lowest-risk-pick')).toBeVisible();

    // 2. Risk & Concentration Guardrails
    await expect(page.getByTestId('strategy-guardrails')).toBeVisible();

    // 3. Reinvestment Recommendations & reactive position sizing
    const recsPanel = page.getByTestId('strategy-reinvestment-recs');
    await expect(recsPanel).toBeVisible();
    await expect(recsPanel).toContainText(/ADD NEW|ADD TO EXISTING/);
    await expect(page.getByTestId('rec-card-SRVGY')).toHaveCount(0);

    const firstRecCard = recsPanel.locator('[data-testid^="rec-card-"]').first();
    await expect(firstRecCard).toBeVisible();
    const beforeCostText = await firstRecCard.textContent();
    await page.getByTestId('strategy-min-position-input').fill('15000');
    const afterCostText = await firstRecCard.textContent();
    expect(afterCostText).not.toEqual(beforeCostText);

    // 4. Decision Export: Confirmed Actions vs Model-Based Suggestions + CSV/JSON actions
    await expect(page.getByTestId('strategy-decision-export')).toBeVisible();
    await expect(page.getByTestId('export-confirmed-actions')).toBeVisible();
    await expect(page.getByTestId('export-model-suggestions')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('strategy-export-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('dividend-strategy-plan.csv');

    await page.getByTestId('strategy-copy-json-btn').click();
    await expect(page.getByTestId('strategy-copy-json-btn')).toContainText(/Copied JSON|Kopyalandı/);

    await context.close();
  });
});
