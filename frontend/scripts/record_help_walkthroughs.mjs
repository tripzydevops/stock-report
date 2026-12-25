import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.HELP_TOUR_URL || 'https://stock-report-tan.vercel.app';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'help-media');

async function recordSignalsTour() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tempVideoDir = path.join(OUT_DIR, '_tmp_videos');
  fs.mkdirSync(tempVideoDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: tempVideoDir, size: { width: 1280, height: 720 } },
    serviceWorkers: 'block',
  });

  const page = await context.newPage();

  try {
    console.log(`Opening ${BASE_URL}/?tab=signals ...`);
    await page.goto(`${BASE_URL}/?tab=signals`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(4500);

    // Capture crisp high-DPI poster screenshot of the Signals workspace
    const posterPath = path.join(OUT_DIR, 'signals-tour.png');
    await page.screenshot({ path: posterPath, fullPage: false });
    console.log(`Saved poster screenshot: ${posterPath}`);

    // Demonstrate clicking BIST filter chip if visible
    const bistBtn = page.getByRole('button', { name: 'BIST', exact: true }).first();
    if (await bistBtn.isVisible().catch(() => false)) {
      await bistBtn.click();
      await page.waitForTimeout(2000);
    }

    // Smooth scroll down to show signal cards & badges
    await page.mouse.wheel(0, 320);
    await page.waitForTimeout(2000);

    // Click US filter chip to demonstrate composable market switching
    const usBtn = page.getByRole('button', { name: 'US', exact: true }).first();
    if (await usBtn.isVisible().catch(() => false)) {
      await usBtn.click();
      await page.waitForTimeout(2000);
    }

    // Scroll back up to Günlük Özet / Daily Briefing
    await page.mouse.wheel(0, -320);
    await page.waitForTimeout(1500);
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();

    if (video) {
      const rawPath = await video.path();
      const targetVideoPath = path.join(OUT_DIR, 'signals-tour.webm');
      if (fs.existsSync(targetVideoPath)) fs.unlinkSync(targetVideoPath);
      fs.renameSync(rawPath, targetVideoPath);
      console.log(`Saved walkthrough video: ${targetVideoPath}`);
    }
    fs.rmSync(tempVideoDir, { recursive: true, force: true });
  }
}

recordSignalsTour().catch((err) => {
  console.error('Tour recording failed:', err);
  process.exit(1);
});
