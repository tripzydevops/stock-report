import { test, expect } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('Portfolio Risk Desk renders mixed BIST + US risk, warnings, benchmarks, and breakdown drawer', async ({ page }) => {
  // Seed a mixed BIST + US guest portfolio so the Risk Desk computes live currency-normalized exposure
  await page.addInitScript(() => {
    const mixedPortfolio = [
      {
        symbol: 'TUPRS.IS',
        name: 'Tüpraş',
        market: 'BIST',
        currency: 'TRY',
        shares: 40,
        entryPrice: 320,
        currentPrice: 325, // 13,000 TRY (>20% concentration)
        stopLoss: 300, // 1,000 TRY risk
        strategyType: 'SWING',
        isDividend: false,
        entryDate: '2026-11-05',
      },
      {
        symbol: 'NVDA',
        name: 'NVIDIA Corp',
        market: 'US',
        currency: 'USD',
        shares: 2,
        entryPrice: 120,
        currentPrice: 130, // $260 -> ~13,112 TRY at 50.43
        stopLoss: 115, // $30 risk
        strategyType: 'SWING',
        isDividend: false,
        entryDate: '2026-11-10',
      },
      {
        symbol: 'KCHOL.IS',
        name: 'Koç Holding',
        market: 'BIST',
        currency: 'TRY',
        shares: 5,
        entryPrice: 200,
        currentPrice: 180,
        stopLoss: 190, // Breached stop
        strategyType: 'SWING',
        isDividend: false,
        entryDate: '2026-10-01',
      },
      {
        symbol: 'TRGYO.IS',
        name: 'Torunlar GYO',
        market: 'BIST',
        currency: 'TRY',
        shares: 10,
        entryPrice: 80,
        currentPrice: 78,
        stopLoss: 0, // Unprotected swing
        strategyType: 'SWING',
        isDividend: false,
        entryDate: '2026-11-19',
      },
    ];
    localStorage.setItem('market_pulse_guest_portfolio_v1', JSON.stringify(mixedPortfolio));
    localStorage.setItem('market_pulse_guest_customized', 'true');
  });

  await page.goto('/#portfolio', { waitUntil: 'domcontentloaded' });

  // Dismiss landing / guest entry if present
  const guestBtn = page.getByRole('button', { name: /Tek Tıkla Gir|Enter Guest|Demo/i }).first();
  if (await guestBtn.isVisible({ timeout: 4000 }).catch(() => false)) {
    await guestBtn.click();
  }

  // Navigate to Portfolio tab if not already active
  const portfolioNav = page.getByRole('button', { name: /Portföy|Portfolio/i }).first();
  if (await portfolioNav.isVisible({ timeout: 3000 }).catch(() => false)) {
    await portfolioNav.click();
  }

  const desk = page.getByTestId('portfolio-risk-desk');
  await expect(desk).toBeVisible({ timeout: 15000 });

  // Verify 4 core tiles + breached/unprotected badges render
  await expect(page.getByTestId('risk-tile-stops')).toBeVisible();
  await expect(page.getByTestId('risk-breached-badge')).toContainText('1');
  await expect(page.getByTestId('risk-unprotected-badge')).toContainText('1');
  await expect(page.getByTestId('risk-tile-largest')).toBeVisible();
  await expect(page.getByTestId('risk-tile-currency')).toBeVisible();
  await expect(page.getByTestId('risk-tile-benchmarks')).toBeVisible();

  // Verify currency mix displays both TRY and USD
  await expect(page.getByTestId('risk-tile-currency')).toContainText('TRY');
  await expect(page.getByTestId('risk-tile-currency')).toContainText('USD');

  // Verify expandable breakdown drawer toggles open
  await page.getByTestId('risk-desk-drawer-toggle').click();
  await expect(page.getByTestId('risk-desk-drawer')).toBeVisible();
});
