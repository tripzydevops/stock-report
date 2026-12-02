import { test, expect } from '@playwright/test';

test.describe('Dividend UI Taxonomy — Confirmed vs Projected Pipeline & Empty States', () => {
  test.setTimeout(90000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3009';

  test('renders split Confirmed vs Projected totals, three-tier status badges, and actionable empty state', async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('market_pulse_active_tab', 'dividends');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('header, nav, aside', { timeout: 25000 });
    await page.getByRole('button', { name: /Yağmur Takvimi|Dividend Calendar|Raindrop/i }).first().click();

    // Verify split Confirmed Cash Flow and Projected / Inferred Pipeline cards are both rendered
    await expect(page.getByTestId('dividend-confirmed-total')).toBeVisible({ timeout: 30000 });
    await expect(page.getByTestId('dividend-projected-total')).toBeVisible({ timeout: 15000 });

    // Verify at least one three-tier DividendStatusBadge is rendered
    const firstBadge = page.getByTestId('dividend-status-badge').first();
    await expect(firstBadge).toBeVisible({ timeout: 15000 });
    const tier = await firstBadge.getAttribute('data-tier');
    expect(['CONFIRMED', 'ESTIMATED', 'GROSS_ONLY']).toContain(tier);

    // Search for a non-existent ticker to trigger the actionable empty state
    const searchInput = page.locator('input[type="text"], input[type="search"]').first();
    await searchInput.fill('ZZZZNONEXISTENT999');
    await expect(page.getByTestId('dividend-empty-state')).toBeVisible({ timeout: 10000 });

    // Clicking the reset button restores the dividend list
    await page.getByTestId('dividend-empty-reset-btn').click();
    await expect(page.getByTestId('dividend-empty-state')).toBeHidden({ timeout: 10000 });

    await context.close();
  });
});
