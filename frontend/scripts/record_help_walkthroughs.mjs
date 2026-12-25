import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.HELP_TOUR_URL || 'https://stock-report-tan.vercel.app';
const OUT_DIR = path.resolve(process.cwd(), 'public', 'help-media');

async function recordTour(name, urlPath, stepsFn) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const tempVideoDir = path.join(OUT_DIR, `_tmp_${name}`);
  fs.mkdirSync(tempVideoDir, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: tempVideoDir, size: { width: 1280, height: 720 } },
    serviceWorkers: 'block',
  });

  const page = await context.newPage();

  try {
    console.log(`[${name}] Opening ${BASE_URL}${urlPath} ...`);
    await page.goto(`${BASE_URL}${urlPath}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(4500);

    const posterPath = path.join(OUT_DIR, `${name}.png`);
    await page.screenshot({ path: posterPath, fullPage: false });
    console.log(`[${name}] Saved poster: ${posterPath}`);

    await stepsFn(page);
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();

    if (video) {
      const rawPath = await video.path();
      const targetVideoPath = path.join(OUT_DIR, `${name}.webm`);
      if (fs.existsSync(targetVideoPath)) fs.unlinkSync(targetVideoPath);
      fs.renameSync(rawPath, targetVideoPath);
      console.log(`[${name}] Saved video: ${targetVideoPath}`);
    }
    fs.rmSync(tempVideoDir, { recursive: true, force: true });
  }
}

async function main() {
  const only = process.argv[2]; // optional filter e.g. "portfolio-tour"

  const tours = [
    {
      name: 'signals-tour',
      urlPath: '/?tab=signals',
      steps: async (page) => {
        const bistBtn = page.getByRole('button', { name: 'BIST', exact: true }).first();
        if (await bistBtn.isVisible().catch(() => false)) {
          await bistBtn.click();
          await page.waitForTimeout(1800);
        }
        await page.mouse.wheel(0, 320);
        await page.waitForTimeout(1800);
        const usBtn = page.getByRole('button', { name: 'US', exact: true }).first();
        if (await usBtn.isVisible().catch(() => false)) {
          await usBtn.click();
          await page.waitForTimeout(1800);
        }
        await page.mouse.wheel(0, -320);
        await page.waitForTimeout(1200);
      },
    },
    {
      name: 'portfolio-tour',
      urlPath: '/?tab=portfolio',
      steps: async (page) => {
        await page.mouse.wheel(0, 280);
        await page.waitForTimeout(2000);
        await page.mouse.wheel(0, 320);
        await page.waitForTimeout(2000);
        await page.mouse.wheel(0, -600);
        await page.waitForTimeout(1500);
      },
    },
    {
      name: 'dividends-tour',
      urlPath: '/?tab=dividends',
      steps: async (page) => {
        const bracketBtn = page.getByRole('button', { name: '5–10%', exact: true }).first();
        if (await bracketBtn.isVisible().catch(() => false)) {
          await bracketBtn.click();
          await page.waitForTimeout(1800);
        }
        const monthlyBtn = page.getByRole('button', { name: /Aylık|Monthly/i }).first();
        if (await monthlyBtn.isVisible().catch(() => false)) {
          await monthlyBtn.click();
          await page.waitForTimeout(1800);
        }
        const allBtn = page.getByRole('button', { name: /Tüm Verimler|All Yields/i }).first();
        if (await allBtn.isVisible().catch(() => false)) {
          await allBtn.click();
          await page.waitForTimeout(1200);
        }
        await page.mouse.wheel(0, 350);
        await page.waitForTimeout(1800);
      },
    },
    {
      name: 'quant-copilot-tour',
      urlPath: '/?tab=quant',
      steps: async (page) => {
        await page.mouse.wheel(0, 300);
        await page.waitForTimeout(2000);
        await page.mouse.wheel(0, 350);
        await page.waitForTimeout(2000);
        await page.mouse.wheel(0, -650);
        await page.waitForTimeout(1500);
      },
    },
  ];

  for (const t of tours) {
    if (only && t.name !== only) continue;
    await recordTour(t.name, t.urlPath, t.steps);
  }
}

main().catch((err) => {
  console.error('Tour recording failed:', err);
  process.exit(1);
});
