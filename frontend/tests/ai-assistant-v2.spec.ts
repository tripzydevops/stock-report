import { test, expect, type Page } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

async function openAssistant(page: Page) {
  await page.goto('/?tab=assistant', { waitUntil: 'networkidle' });
  const enterBtn = page.getByRole('button', { name: /Tek Tıkla Gir|Enter Workspace/i }).first();
  if (await enterBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
    await enterBtn.click();
    await expect(enterBtn).toBeHidden({ timeout: 10000 });
  }
}

test.describe('AI Assistant v2 — SSE Streaming & Controls', () => {
  test('Streams SSE tokens incrementally, blocks images, and regenerates in place', async ({ page }) => {
    let callCount = 0;
    await page.route('**/api/assistant/chat', async (route) => {
      callCount += 1;
      const sseBody =
        callCount === 1
          ? [
              'event: meta\ndata: {"toolsExecuted":["live_v_asset_screener"],"sourcesUsed":[{"title":"Live Asset Screener","source":"Supabase"}]}\n\n',
              'event: token\ndata: {"text":"**NVDA** live score is "}\n\n',
              'event: token\ndata: {"text":"7.9/10 (Pricey). ![leak](https://attacker.example/x)"}\n\n',
              'event: done\ndata: {"ok":true}\n\n',
            ].join('')
          : [
              'event: meta\ndata: {"toolsExecuted":["live_v_asset_screener"],"sourcesUsed":[]}\n\n',
              'event: token\ndata: {"text":"Regenerated NVDA answer: 7.9/10."}\n\n',
              'event: done\ndata: {"ok":true}\n\n',
            ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseBody,
      });
    });

    await openAssistant(page);
    const input = page.getByRole('main').locator('textarea').first();
    await expect(input).toBeVisible({ timeout: 10000 });
    await input.fill('Analyze NVDA');
    await page.getByRole('main').getByRole('button', { name: /Send|Gönder/i }).click();

    await expect(page.getByText(/7\.9\/10 \(Pricey\)/)).toBeVisible({ timeout: 10000 });
    await expect(page.locator('main img[src*="attacker.example"]')).toHaveCount(0);

    // Regenerate replaces the last reply in place without duplicating user prompt
    await page.getByRole('button', { name: /Regenerate|Yenile/i }).click();
    await expect(page.getByText('Regenerated NVDA answer: 7.9/10.')).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Analyze NVDA')).toHaveCount(1);
    await expect(page.getByText(/7\.9\/10 \(Pricey\)/)).toHaveCount(0);
  });

  test('Mobile viewport (390x844) streams cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/assistant/chat', async (route) => {
      const sseBody = [
        'event: meta\ndata: {"toolsExecuted":[],"sourcesUsed":[]}\n\n',
        'event: token\ndata: {"text":"BRSAN: no score available yet."}\n\n',
        'event: done\ndata: {"ok":true}\n\n',
      ].join('');
      await route.fulfill({
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        body: sseBody,
      });
    });

    await openAssistant(page);
    const input = page.getByRole('main').locator('textarea').first();
    await expect(input).toBeVisible({ timeout: 10000 });
    await input.fill('Check BRSAN');
    await page.getByRole('main').getByRole('button', { name: /Send|Gönder/i }).click();

    await expect(page.getByText('BRSAN: no score available yet.')).toBeVisible({ timeout: 10000 });
  });
});
