#!/usr/bin/env node
/**
 * Non-production scheduled source probe (zero Supabase credentials or DB writes).
 * Distinguishes Cloudflare/WAF challenge pages from HTTP 200 parser regressions across all BIST sources.
 */

import fs from 'node:fs';
import { chromium } from 'playwright';
import {
  fetchFintablesLive,
  fetchTemettuHisseleriLive,
  fetchIsYatirimLive,
} from './scrape_bist_dividends_playwright.mjs';
import { evaluateMultiSourceRun } from '../src/lib/dividendSourceResilience.mjs';

export async function runNonProductionSourceProbe({
  fetchFintables = null,
  fetchTemettuHisseleri = null,
  fetchIsYatirim = null,
  logger = console,
} = {}) {
  let finRes;
  let thRes;
  let isRes;

  if (fetchFintables || fetchTemettuHisseleri || fetchIsYatirim) {
    finRes = await fetchFintables();
    thRes = await fetchTemettuHisseleri();
    isRes = await fetchIsYatirim();
  } else {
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
      finRes = await fetchFintablesLive(page);
      thRes = await fetchTemettuHisseleriLive({ fallbackUsed: finRes.records.length === 0 });
      isRes = await fetchIsYatirimLive(page, { fallbackUsed: true });
    } finally {
      await browser.close();
    }
  }

  const evaluation = evaluateMultiSourceRun({
    fintables: finRes.telemetry,
    temettuhisseleri: thRes.telemetry,
    isyatirim: isRes.telemetry,
  });

  const hasParserRegression = evaluation.parserRegressionSources.length > 0;
  const passed = evaluation.passed && !hasParserRegression;

  logger.log(JSON.stringify({
    passed,
    sourceHealth: evaluation.sourceHealth,
    verdict: evaluation.verdict,
    hasParserRegression,
    parserRegressionSources: evaluation.parserRegressionSources,
    challengedSources: evaluation.challengedSources,
    succeededSources: evaluation.succeededSources,
    sources: evaluation.entries,
  }, null, 2));

  return { passed, hasParserRegression, evaluation };
}

if (process.argv[1]?.endsWith('probe_dividend_sources.mjs')) {
  runNonProductionSourceProbe()
    .then((res) => {
      if (process.env.GITHUB_STEP_SUMMARY) {
        const rows = Object.entries(res.evaluation.entries || {}).map(([k, v]) =>
          `| ${k} | ${v.httpStatus} | ${v.outcome} | ${v.challenged ? v.challengeReason || 'yes' : 'no'} | ${v.parsedCount} |`
        );
        const md = [
          `## Non-Production Dividend Source Probe (${res.evaluation.sourceHealth})`,
          '',
          '| Source | HTTP | Outcome | Challenged | Parsed |',
          '| --- | ---: | --- | --- | ---: |',
          ...rows,
          '',
          res.hasParserRegression
            ? `**Parser regression detected:** ${res.evaluation.parserRegressionSources.join(', ')}`
            : 'No parser regressions detected.',
          '',
        ].join('\n');
        fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, 'utf8');
      }
      process.exit(res.passed ? 0 : 1);
    })
    .catch((err) => {
      console.error('❌ Source probe failed:', err);
      process.exit(1);
    });
}
