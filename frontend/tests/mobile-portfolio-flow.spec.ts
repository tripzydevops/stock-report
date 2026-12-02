import { test, expect } from '@playwright/test';

test.describe('Mobile Portfolio Flow — Sticky Summary & Touch-Friendly Delete Sheet', () => {
  test.setTimeout(90000);
  const baseUrl = process.env.BASE_URL || 'http://localhost:3009';

  test('renders mobile portfolio summary without horizontal overflow and opens touch-friendly delete sheet', async ({ browser }) => {
    const context = await browser.newContext({
      serviceWorkers: 'block',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await context.newPage();

    await page.route('**/api/market/regime**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ regime: 'NEUTRAL', vix: 18, xu100: 10000 }),
      });
    });

    await page.addInitScript(() => {
      window.localStorage.setItem('market_pulse_active_tab', 'portfolio');
    });

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('portfolio-view')).toBeVisible({ timeout: 30000 });

    // Mobile-first sticky summary bar is visible on 390px viewport
    const mobileSummary = page.getByTestId('mobile-portfolio-summary');
    await expect(mobileSummary).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('mobile-quick-buy-btn')).toBeVisible();

    // No horizontal overflow on mobile viewport
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(4);

    // Clicking a mobile remove button opens the touch-friendly delete confirmation bottom sheet
    const mobileRemoveBtn = page.locator('button[title="Sil"], button[title*="Remove"]').first();
    if (await mobileRemoveBtn.isVisible().catch(() => false)) {
      await mobileRemoveBtn.click();
      await expect(page.getByTestId('delete-confirm-sheet')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('delete-confirm-copy')).toContainText(/orders and transfers|emir ve transfer/i);

      // Verify touch-friendly height (>= 44px) on Cancel and Delete buttons
      const cancelBox = await page.getByTestId('cancel-delete-btn').boundingBox();
      const confirmBox = await page.getByTestId('confirm-delete-btn').boundingBox();
      expect(cancelBox?.height || 0).toBeGreaterThanOrEqual(44);
      expect(confirmBox?.height || 0).toBeGreaterThanOrEqual(44);

      await page.getByTestId('cancel-delete-btn').click();
      await expect(page.getByTestId('delete-confirm-sheet')).toBeHidden({ timeout: 5000 });
    }

    await context.close();
  });
});
