/**
 * Multi-Source Smoke Guard: Live BIST Dividend Scraper & Controlled Ingestion Boundary
 *
 * Verifies against live BIST dividend sources:
 * 1. Primary (Fintables) + fallback sources (TemettüHisseleri, İş Yatırım) are probed honestly.
 * 2. Passes when at least one live source returns valid parsed records (with warning if Fintables was challenged/blocked).
 * 3. Fails ONLY when all live sources fail, return challenge pages, or parse 0 records.
 * 4. Extracted records reach the controlled ingestion boundary (ingestAuditedDividends) with VARCHAR(128) enforcement.
 */

import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import {
  fetchFintablesLive,
  fetchTemettuHisseleriLive,
  fetchIsYatirimLive,
  mergeBistDividendSources,
  ingestAuditedDividends,
} from './scrape_bist_dividends_playwright.mjs';
import { evaluateMultiSourceRun } from '../src/lib/dividendSourceResilience.mjs';

function createControlledMockBoundary() {
  const testStore = [];
  let insertCount = 0;
  let updateCount = 0;

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && url.pathname.endsWith('/asset_dividends')) {
        const sym = url.searchParams.get('symbol')?.replace(/^eq\./, '');
        const ex = url.searchParams.get('ex_date')?.replace(/^eq\./, '');
        const matches = testStore.filter((r) => (!sym || r.symbol === sym) && (!ex || r.ex_date === ex));
        const accept = req.headers['accept'] || '';
        if (accept.includes('application/vnd.pgrst.object+json')) {
          if (matches.length === 0) {
            res.statusCode = 406;
            res.end(JSON.stringify({ message: '0 rows' }));
          } else if (matches.length > 1) {
            res.statusCode = 406;
            res.end(JSON.stringify({ code: 'PGRST116', message: 'multiple rows returned' }));
          } else {
            res.statusCode = 200;
            res.end(JSON.stringify(matches[0]));
          }
          return;
        }
        res.statusCode = 200;
        res.end(JSON.stringify(matches));
        return;
      }

      if ((req.method === 'POST' || req.method === 'PATCH') && url.pathname.endsWith('/asset_dividends')) {
        const incoming = JSON.parse(body || '{}');
        const rows = Array.isArray(incoming) ? incoming : [incoming];
        for (const r of rows) {
          if (String(r.source || '').length > 128) {
            res.statusCode = 400;
            res.end(JSON.stringify({
              code: '22001',
              message: 'value too long for type character varying(128)',
            }));
            return;
          }
        }
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '');
        for (const r of rows) {
          const idx = idFilter
            ? testStore.findIndex((x) => x.id === idFilter)
            : testStore.findIndex((x) => x.symbol === r.symbol && x.ex_date === r.ex_date);
          if (idx >= 0) {
            testStore[idx] = { ...testStore[idx], ...r };
            updateCount++;
          } else {
            testStore.push({ id: `row-${testStore.length + 1}`, ...r });
            insertCount++;
          }
        }
        res.statusCode = req.method === 'PATCH' ? 200 : 201;
        res.end(JSON.stringify(rows));
        return;
      }

      res.statusCode = 200;
      res.end('[]');
    });
  });

  return {
    server,
    testStore,
    getCounts: () => ({ insertCount, updateCount }),
  };
}

async function defaultLiveFetchers() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'tr-TR',
    viewport: { width: 1280, height: 800 },
  });

  const page = await context.newPage();

  try {
    const finRes = await fetchFintablesLive(page);
    const thRes = await fetchTemettuHisseleriLive({
      fallbackUsed: finRes.records.length === 0,
    });

    let isRes = {
      records: [],
      telemetry: {
        source: 'isyatirim',
        httpStatus: 0,
        finalUrl: 'https://arastirma.isyatirim.com.tr/sermaye-artirimlari/',
        challenged: false,
        challengeReason: null,
        parsedCount: 0,
        outcome: 'SKIPPED',
        fallbackUsed: false,
        error: null,
      },
    };

    if (finRes.records.length === 0 && thRes.records.length === 0) {
      isRes = await fetchIsYatirimLive(page, { fallbackUsed: true });
    }

    return { finRes, thRes, isRes };
  } finally {
    await browser.close();
  }
}

/**
 * Multi-source smoke guard entry point (unit-testable with custom fetchers or live Playwright).
 */
export async function runMultiSourceSmokeGuard({
  fetchFintables = null,
  fetchTemettuHisseleri = null,
  fetchIsYatirim = null,
  ingestFn = ingestAuditedDividends,
  sampleSize = 5,
  logger = console,
} = {}) {
  logger.log('🏁 Starting Multi-Source Live BIST Scraper Smoke Guard...');

  let finRes;
  let thRes;
  let isRes;

  if (fetchFintables || fetchTemettuHisseleri || fetchIsYatirim) {
    finRes = fetchFintables
      ? await fetchFintables()
      : { records: [], telemetry: { source: 'fintables', httpStatus: 0, challenged: false, parsedCount: 0, outcome: 'SKIPPED' } };

    thRes = fetchTemettuHisseleri
      ? await fetchTemettuHisseleri({ fallbackUsed: finRes.records.length === 0 })
      : { records: [], telemetry: { source: 'temettuhisseleri', httpStatus: 0, challenged: false, parsedCount: 0, outcome: 'SKIPPED' } };

    if (finRes.records.length === 0 && thRes.records.length === 0 && fetchIsYatirim) {
      isRes = await fetchIsYatirim({ fallbackUsed: true });
    } else {
      isRes = {
        records: [],
        telemetry: {
          source: 'isyatirim',
          httpStatus: 0,
          challenged: false,
          parsedCount: 0,
          outcome: 'SKIPPED',
          fallbackUsed: false,
        },
      };
    }
  } else {
    const live = await defaultLiveFetchers();
    finRes = live.finRes;
    thRes = live.thRes;
    isRes = live.isRes;
  }

  const evaluation = evaluateMultiSourceRun({
    fintables: finRes.telemetry,
    temettuhisseleri: thRes.telemetry,
    isyatirim: isRes.telemetry,
  });

  const mergedRecords =
    finRes.records.length > 0 || thRes.records.length > 0
      ? mergeBistDividendSources(finRes.records, thRes.records)
      : [...isRes.records];

  if (!evaluation.passed || mergedRecords.length === 0) {
    logger.error('❌ Multi-source smoke guard FAILED: all configured sources failed, returned challenges, or parsed 0 records.');
    logger.error(JSON.stringify({ evaluation }, null, 2));
    return {
      passed: false,
      verdict: 'FAIL',
      evaluation,
      extractedCount: mergedRecords.length,
      summary: null,
    };
  }

  const boundary = createControlledMockBoundary();
  await new Promise((resolve) => boundary.server.listen(0, '127.0.0.1', resolve));
  const { port } = boundary.server.address();
  const mockDb = createClient(`http://127.0.0.1:${port}`, 'smoke-test-key');

  try {
    const batch = mergedRecords.slice(0, Math.max(1, sampleSize));
    const summary = await ingestFn(batch, mockDb);

    if (summary.audited < 1) {
      throw new Error(`Controlled boundary failed: expected audited >= 1, got ${summary.audited}`);
    }
    if (summary.failed !== 0) {
      throw new Error(`Controlled boundary failure: expected failed === 0, got ${summary.failed}`);
    }
    if (boundary.testStore.length !== batch.length) {
      throw new Error(`Isolated DB record mismatch: expected ${batch.length} stored rows, got ${boundary.testStore.length}`);
    }

    const { insertCount, updateCount } = boundary.getCounts();
    const skippedCount = batch.length - (insertCount + updateCount);

    if (evaluation.verdict === 'PASS_WITH_WARNING') {
      logger.warn(`⚠️ PASS WITH WARNING: ${evaluation.warning}`);
    } else {
      logger.log('✅ PASS: Primary source Fintables succeeded.');
    }

    logger.log(
      `\n🏁 Smoke guard result (${evaluation.verdict} / sourceHealth=${evaluation.sourceHealth}): extracted ${mergedRecords.length} | ingested sample ${batch.length} | inserted ${insertCount} | updated ${updateCount} | skipped ${skippedCount} | failed ${summary.failed}`
    );

    return {
      passed: true,
      verdict: evaluation.verdict,
      evaluation,
      extractedCount: mergedRecords.length,
      summary,
    };
  } finally {
    boundary.server.close();
  }
}

if (process.argv[1]?.endsWith('smoke_live_scraper.mjs')) {
  runMultiSourceSmokeGuard()
    .then((res) => {
      if (process.env.GITHUB_STEP_SUMMARY) {
        const badge = res.verdict === 'PASS'
          ? 'PASS'
          : res.verdict === 'PASS_WITH_WARNING'
          ? 'PASS WITH WARNING'
          : 'FAIL';
        const md = [
          `### Dividend Smoke Guard (${badge})`,
          `- **Source Health:** ${res.evaluation?.sourceHealth || 'UNKNOWN'}`,
          `- **Succeeded Sources:** ${(res.evaluation?.succeededSources || []).join(', ') || 'none'}`,
          `- **Challenged Sources:** ${(res.evaluation?.challengedSources || []).join(', ') || 'none'}`,
          res.evaluation?.warning ? `- **Warning:** ${res.evaluation.warning}` : '',
          '',
        ].filter(Boolean).join('\n');
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, 'utf8');
      }
      process.exit(res.passed ? 0 : 1);
    })
    .catch((err) => {
      console.error('❌ Live scraper smoke guard failed:', err);
      process.exit(1);
    });
}
