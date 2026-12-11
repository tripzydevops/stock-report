import { test, expect } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

const MOCK_SCREENER_ROWS = [
  {
    asset_id: 'a-nvda',
    symbol: 'NVDA',
    name: 'NVIDIA Corp.',
    asset_class: 'stock',
    market: 'US',
    currency: 'USD',
    sector: 'Technology',
    latest_date: '2026-12-09',
    latest_price: 138.2,
    ema_200: 111.0,
    rsi_14: 63,
    atr_pct: 3.45,
    high_52w_dist_pct: -1.8,
    pe_ratio: 46.1,
    rev_growth_pct: 94.2,
    eps_growth_pct: 100.0,
    operating_margin_pct: 62.1,
    roe_pct: 85.0,
    debt_to_equity_ratio: 0.41,
    dividend_yield_pct: 0.03,
    expense_ratio_pct: null,
    growth_score: 10.0,
    strength_score: 9.32,
    value_score: 2.73,
    value_band: 'Pricey',
    composite_score: 7.9,
    active_signal_strategy: 'Breakout',
  },
  {
    asset_id: 'a-msft',
    symbol: 'MSFT',
    name: 'Microsoft Corp.',
    asset_class: 'stock',
    market: 'US',
    currency: 'USD',
    sector: 'Technology',
    latest_date: '2026-12-09',
    latest_price: 428.5,
    ema_200: 392.0,
    rsi_14: 54,
    atr_pct: 1.12,
    high_52w_dist_pct: -4.1,
    pe_ratio: 31.4,
    rev_growth_pct: 15.8,
    eps_growth_pct: 16.2,
    operating_margin_pct: 44.6,
    roe_pct: 35.0,
    debt_to_equity_ratio: 0.35,
    dividend_yield_pct: 0.72,
    expense_ratio_pct: null,
    growth_score: 5.14,
    strength_score: 9.42,
    value_score: 4.77,
    value_band: 'Fair',
    composite_score: 6.5,
    active_signal_strategy: null,
  },
  {
    asset_id: 'a-thyao',
    symbol: 'THYAO',
    name: 'Turk Hava Yollari',
    asset_class: 'stock',
    market: 'BIST',
    currency: 'TRY',
    sector: 'Industrials',
    latest_date: '2026-12-09',
    latest_price: 298.5,
    ema_200: 270.0,
    rsi_14: 32,
    atr_pct: 2.1,
    high_52w_dist_pct: -9.5,
    pe_ratio: 5.0,
    rev_growth_pct: 60.0,
    eps_growth_pct: 60.0,
    operating_margin_pct: 20.0,
    roe_pct: 24.0,
    debt_to_equity_ratio: 0.5,
    dividend_yield_pct: 1.5,
    expense_ratio_pct: null,
    growth_score: 5.0,
    strength_score: 6.83,
    value_score: 9.05,
    value_band: 'Undervalued',
    composite_score: 6.7,
    active_signal_strategy: 'Pullback',
  },
  {
    asset_id: 'a-qqq',
    symbol: 'QQQ',
    name: 'Invesco QQQ Trust',
    asset_class: 'etf',
    market: 'US',
    currency: 'USD',
    sector: null,
    latest_date: '2026-12-09',
    latest_price: 512.4,
    ema_200: 460.0,
    rsi_14: 58,
    atr_pct: 1.28,
    high_52w_dist_pct: -2.0,
    pe_ratio: null,
    rev_growth_pct: null,
    eps_growth_pct: null,
    operating_margin_pct: null,
    roe_pct: null,
    debt_to_equity_ratio: null,
    dividend_yield_pct: 0.58,
    expense_ratio_pct: 0.2,
    growth_score: null,
    strength_score: null,
    value_score: null,
    value_band: null,
    composite_score: null,
    active_signal_strategy: null,
  },
  {
    asset_id: 'a-tcd',
    symbol: 'TCD',
    name: 'Tacirler Hisse Fonu',
    asset_class: 'fund',
    market: 'TEFAS',
    currency: 'TRY',
    sector: null,
    latest_date: '2026-12-09',
    latest_price: 18.42,
    ema_200: 15.0,
    rsi_14: 61,
    atr_pct: 1.8,
    high_52w_dist_pct: -1.1,
    pe_ratio: null,
    rev_growth_pct: null,
    eps_growth_pct: null,
    operating_margin_pct: null,
    roe_pct: null,
    debt_to_equity_ratio: null,
    dividend_yield_pct: null,
    expense_ratio_pct: null,
    growth_score: null,
    strength_score: null,
    value_score: null,
    value_band: null,
    composite_score: null,
    active_signal_strategy: null,
  },
];

const MOCK_HISTORY = [
  { asset_id: 'a-nvda', date: '2026-01-02', close: 60.0 },
  { asset_id: 'a-nvda', date: '2026-12-09', close: 138.2 },
  { asset_id: 'a-msft', date: '2026-01-02', close: 350.0 },
  { asset_id: 'a-msft', date: '2026-12-09', close: 428.5 },
  { asset_id: 'a-qqq', date: '2026-01-02', close: 400.0 },
  { asset_id: 'a-qqq', date: '2026-12-09', close: 512.4 },
];

test.describe('Screener & Compare Tab', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/rest/v1/v_asset_screener*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_SCREENER_ROWS),
      });
    });
    await page.route('**/rest/v1/price_history*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_HISTORY),
      });
    });
  });

  async function openScreener(page: import('@playwright/test').Page) {
    await page.goto('/?tab=screener', { waitUntil: 'domcontentloaded' });
    const enterBtn = page.getByRole('button', { name: /Tek Tıkla Gir|Enter Workspace/i }).first();
    const hasLanding = await enterBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);
    if (hasLanding) {
      await enterBtn.click();
      await expect(enterBtn).toBeHidden({ timeout: 10000 });
    }
    const screenerTab = page.getByRole('button', { name: /Tarayıcı & Karşılaştır|Screener & Compare/i }).first();
    const hasTab = await screenerTab.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false);
    if (hasTab) {
      await screenerTab.click();
    }
  }

  test('Score/Raw toggle, presets, 4-item cap, and mixed Compare modal', async ({ page }) => {
    await openScreener(page);
    await expect(page.getByText('NVDA').first()).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('7.9').first()).toBeVisible();
    await expect(page.getByText('6.5').first()).toBeVisible();

    // Toggle to Raw mode
    await page.getByRole('button', { name: 'Raw', exact: true }).click();
    await expect(page.getByText('46.1x').first()).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'Score', exact: true }).click();

    // Preset: Oversold (only THYAO has RSI < 35 & Price > 200 EMA)
    await page.getByRole('button', { name: 'Oversold' }).click();
    await expect(page.getByText('THYAO', { exact: true })).toBeVisible();
    await expect(page.getByText('NVDA', { exact: true })).not.toBeVisible();
    await page.getByRole('button', { name: 'Oversold' }).click(); // unselect

    // 4-item selection cap
    await page.getByLabel('Select NVDA').check();
    await page.getByLabel('Select MSFT').check();
    await page.getByLabel('Select THYAO').check();
    await page.getByLabel('Select QQQ').check();
    await expect(page.getByLabel('Select TCD')).toBeDisabled();

    // Open Compare Modal (mixed 3 stocks + 1 ETF)
    await page.getByRole('button', { name: 'Compare' }).click();
    const dialog = page.getByRole('dialog', { name: 'Compare Assets' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Normalized Return (0%-indexed)')).toBeVisible();
    await expect(dialog.getByText('QQQ Expense Ratio:')).toBeVisible();
  });

  test('Mobile viewport renders pinned Ticker and Compare bar cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openScreener(page);
    await expect(page.getByText('NVDA').first()).toBeVisible({ timeout: 10000 });
    await page.getByLabel('Select NVDA').check();
    await page.getByLabel('Select MSFT').check();
    await expect(page.getByText('2 / 4 selected')).toBeVisible();
  });
});
