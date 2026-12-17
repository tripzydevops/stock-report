import type { Page } from '@playwright/test';

/**
 * Unauthenticated visitors briefly render the SSR shell while isAuthLoading=true,
 * then switch to the public SaaS LandingPage once Supabase auth resolves to null.
 * Wait for the LandingPage demo button to appear (if unauthenticated), click it,
 * and confirm the interactive dashboard shell is mounted.
 */
export async function enterDemoDashboard(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');

  const demoBtn = page
    .locator(
      'button:has-text("Tek Tıkla Gir"), button:has-text("One-Click"), button:has-text("Try Demo")'
    )
    .first();
  const dashboardShell = page
    .locator('aside:visible button[data-tab], nav:visible button, button[data-tab]:visible')
    .first();

  // Give client-side auth hydration a window to transition from loading -> LandingPage
  try {
    await demoBtn.waitFor({ state: 'visible', timeout: 6000 });
    await demoBtn.click();
    await demoBtn.waitFor({ state: 'hidden', timeout: 10000 }).catch(() => {});
  } catch {
    // Already authenticated or dashboard directly visible
  }

  await dashboardShell.waitFor({ state: 'visible', timeout: 15000 });
}
