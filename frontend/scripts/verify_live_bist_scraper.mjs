/**
 * Controlled Live Verification Harness: BIST Dividend Scraper, Precedence & UI Taxonomy
 *
 * Audits live Fintables (with virtual-scroll collection), TemettuHisseleri (with merge),
 * and Is Yatirim against an isolated DB boundary, validating 5-tier precedence rules,
 * gross===net review flagging, and zero positive-credit leakage.
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import {
  parseFintablesTableData,
  parseTemettuHisseleriHtml,
  parseDateToIso,
  mergeBistDividendSources,
  collectFintablesVirtualizedTableData,
  ingestAuditedDividends,
} from './scrape_bist_dividends_playwright.mjs';
import {
  evaluateDividendUpsert,
  isExactAuthoritativeSource,
  isYahooEstimateSource,
  normalizeBistSymbol,
} from '../src/lib/dividendPrecedence.mjs';
import {
  classifyDividendTier,
  computeCreditablePayout,
} from '../src/lib/dividendTaxonomy.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_DIR = process.env.AUDIT_OUTPUT_DIR || path.resolve(__dirname, '../.audit-artifacts');

const TARGET_SYMBOLS = [
  'FROTO', 'TCELL', 'TUPRS', 'BIMAS', 'THYAO', 'ISMEN',
  'DOAS', 'EREGL', 'TOASO', 'ASELS', 'GARAN', 'AKBNK', 'TTRAK',
];
const TARGET_SET = new Set(TARGET_SYMBOLS);

function detectChallenge(text) {
  const lower = String(text || '').toLowerCase();
  const hits = [];
  if (/cloudflare|cf-ray|just a moment/.test(lower)) hits.push('cloudflare');
  if (/turnstile/.test(lower)) hits.push('turnstile');
  if (/captcha|recaptcha|hcaptcha/.test(lower)) hits.push('captcha');
  if (/verify you are human|insan olduğunuzu doğrulayın/.test(lower)) hits.push('human_verification');
  return hits;
}

export async function runLiveBistScraperAudit() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const report = {
    executedAt: new Date().toISOString(),
    targetSymbols: TARGET_SYMBOLS,
    sources: {},
    precedenceAudit: {},
    uiTaxonomyAudit: {},
  };

  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'tr-TR',
    viewport: { width: 1280, height: 800 },
  });

  let fintablesRecords = [];
  let temettuHisseleriRecords = [];
  const isyatirimRecords = [];

  try {
    // 1. Fintables (Playwright headless Chromium + virtual-scroll expansion)
    const page1 = await context.newPage();
    try {
      const url = 'https://fintables.com/sermaye-artirimlari/temettuler';
      const resp = await page1.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const status = resp ? resp.status() : 0;
      const bodyText = await page1.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
      const challenges = detectChallenge(bodyText);

      let tableData = null;
      if (status < 400 && challenges.length === 0) {
        await page1.waitForSelector('table tbody tr a[href*="/sirketler/"]', { state: 'attached', timeout: 15000 }).catch(() => null);
        await page1.waitForTimeout(1500);
        tableData = await collectFintablesVirtualizedTableData(page1);
      }

      const snapshotPath = path.join(OUTPUT_DIR, 'dom_snapshot_fintables.json');
      if (tableData) {
        fintablesRecords = parseFintablesTableData(tableData);
        const targetRawRows = tableData.rows.filter(r =>
          r.some(c => {
            const sym = (c?.href || c?.text || '').toUpperCase();
            return TARGET_SYMBOLS.some(t => sym.includes(t));
          })
        );
        fs.writeFileSync(snapshotPath, JSON.stringify({
          url,
          finalUrl: page1.url(),
          httpStatus: status,
          headers: tableData.headers,
          totalDomRows: tableData.rows.length,
          first15Rows: tableData.rows.slice(0, 15),
          targetSymbolRawRows: targetRawRows,
        }, null, 2), 'utf8');
      }

      report.sources.fintables = {
        url,
        finalUrl: page1.url(),
        httpStatus: status,
        challenges,
        headers: tableData?.headers || [],
        rawRowsRendered: tableData?.rows?.length || 0,
        parsedCount: fintablesRecords.length,
        targetMatches: fintablesRecords.filter(r => TARGET_SET.has(r.symbol)),
        snapshotFile: tableData ? path.basename(snapshotPath) : null,
      };
    } catch (err) {
      report.sources.fintables = { error: err.message };
    } finally {
      await page1.close();
    }

    // 2. TemettuHisseleri (HTTP HTML)
    try {
      const thUrl = 'https://temettuhisseleri.com/temettutarihleri/';
      const res = await fetch(thUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8',
        },
        signal: AbortSignal.timeout(20000),
      });
      const html = res.ok ? await res.text() : '';
      const challenges = detectChallenge(html.slice(0, 5000));
      const thSnapshotPath = path.join(OUTPUT_DIR, 'dom_snapshot_temettuhisseleri.html');
      if (html && challenges.length === 0) {
        fs.writeFileSync(thSnapshotPath, html.slice(0, 45000), 'utf8');
        temettuHisseleriRecords = parseTemettuHisseleriHtml(html);
      }
      report.sources.temettuhisseleri = {
        url: thUrl,
        httpStatus: res.status,
        challenges,
        htmlBytes: html.length,
        parsedCount: temettuHisseleriRecords.length,
        targetMatches: temettuHisseleriRecords.filter(r => TARGET_SET.has(r.symbol)),
        snapshotFile: html ? path.basename(thSnapshotPath) : null,
      };
    } catch (err) {
      report.sources.temettuhisseleri = { error: err.message };
    }

    // 3. Is Yatirim (secondary coverage probe)
    const page3 = await context.newPage();
    try {
      const isUrl = 'https://arastirma.isyatirim.com.tr/sermaye-artirimlari/';
      const resp = await page3.goto(isUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      const status = resp ? resp.status() : 0;
      await page3.waitForTimeout(3000);
      const bodyText = await page3.evaluate(() => document.body?.innerText?.slice(0, 2000) || '');
      const challenges = detectChallenge(bodyText);

      const isTableData = (status < 400 && challenges.length === 0) ? await page3.evaluate(() => {
        const table = document.querySelector('table');
        if (!table) return null;
        const ths = Array.from(table.querySelectorAll('th')).map(th => th.innerText.trim().toLowerCase());
        const trs = Array.from(table.querySelectorAll('tbody tr')).map(tr =>
          Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim())
        );
        return { headers: ths, rows: trs };
      }) : null;

      const isSnapshotPath = path.join(OUTPUT_DIR, 'dom_snapshot_isyatirim.json');
      if (isTableData && isTableData.rows.length > 0) {
        const { headers, rows } = isTableData;
        const symIdx = headers.findIndex(h => /kod|hisse|şirket/i.test(h));
        const exIdx = headers.findIndex(h => /tarih|hak kullanım/i.test(h));
        const grossIdx = headers.findIndex(h => /temettü|brüt|nakit/i.test(h));
        for (const row of rows) {
          const sym = (row[symIdx !== -1 ? symIdx : 0] || '').replace('.IS', '').trim().toUpperCase();
          const exDate = parseDateToIso(row[exIdx !== -1 ? exIdx : 1] || '');
          const grossRaw = (row[grossIdx !== -1 ? grossIdx : 2] || '0').replace(/[^\d,.-]/g, '').replace(',', '.');
          const grossDps = parseFloat(grossRaw) || 0;
          if (sym && exDate && grossDps > 0) {
            isyatirimRecords.push({
              symbol: sym,
              exDate,
              grossDps,
              netDps: null,
              hasDeclaredNet: false,
              hasDeclaredPayDate: false,
              source: 'ISYATIRIM_CORPORATE_ACTIONS',
            });
          }
        }
        fs.writeFileSync(isSnapshotPath, JSON.stringify({
          url: isUrl,
          httpStatus: status,
          headers,
          rawRowsRendered: rows.length,
          first15Rows: rows.slice(0, 15),
        }, null, 2), 'utf8');
      }

      report.sources.isyatirim = {
        url: isUrl,
        httpStatus: status,
        challenges,
        headers: isTableData?.headers || [],
        rawRowsRendered: isTableData?.rows?.length || 0,
        parsedCount: isyatirimRecords.length,
        targetMatches: isyatirimRecords.filter(r => TARGET_SET.has(r.symbol)),
        snapshotFile: isTableData?.rows?.length ? path.basename(isSnapshotPath) : null,
      };
    } catch (err) {
      report.sources.isyatirim = { error: err.message };
    } finally {
      await page3.close();
    }
  } finally {
    await browser.close();
  }

  // Merge sources (prefer Fintables net+gross, fill gaps from TemettuHisseleri)
  const combinedLive = mergeBistDividendSources(fintablesRecords, temettuHisseleriRecords);
  report.mergedSummary = {
    totalMergedUnique: combinedLive.length,
    targetMergedMatches: combinedLive.filter(r => TARGET_SET.has(r.symbol)),
    grossEqualsNetReviewCandidates: combinedLive.filter(
      r => r.netDps !== null && r.grossDps !== null && r.grossDps > 0 && Math.abs(r.netDps - r.grossDps) < 1e-6
    ),
  };

  // Exact-source matching & controlled DB boundary precedence verification
  const exactSourceChecks = {
    FINTABLES_DIVIDEND_CALENDAR: isExactAuthoritativeSource('FINTABLES_DIVIDEND_CALENDAR'),
    FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED: isExactAuthoritativeSource('FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED'),
    FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED: isExactAuthoritativeSource('FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED'),
    FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW: isExactAuthoritativeSource('FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW'),
    TEMETTUHISSELERI_DIVIDEND_CALENDAR_PAY_DATE_INFERRED: isExactAuthoritativeSource('TEMETTUHISSELERI_DIVIDEND_CALENDAR_PAY_DATE_INFERRED'),
    FINTABLES_FAKE_FORGED: isExactAuthoritativeSource('FINTABLES_FAKE'),
    YAHOO_LIVE_IS_AUTHORITATIVE: isExactAuthoritativeSource('YAHOO_LIVE'),
    YAHOO_LIVE_IS_YAHOO: isYahooEstimateSource('YAHOO_LIVE'),
  };

  const prioritized = [
    ...combinedLive.filter(r => TARGET_SET.has(r.symbol)),
    ...combinedLive.filter(r => !TARGET_SET.has(r.symbol)),
  ];
  const dedupSample = prioritized.slice(0, 6);
  const reviewCandidate = report.mergedSummary.grossEqualsNetReviewCandidates[0];
  if (reviewCandidate && !dedupSample.some(r => r.symbol === reviewCandidate.symbol && r.exDate === reviewCandidate.exDate)) {
    dedupSample.push(reviewCandidate);
  }

  const sample0 = dedupSample[0];
  const seededSymbol = sample0 ? normalizeBistSymbol(sample0.symbol) : 'FROTO.IS';
  const seededExDate = sample0 ? sample0.exDate : '2026-11-26';
  const seededNetDps = sample0?.netDps || 2.6095;

  const mockStore = [
    {
      id: 'seed-gross-1',
      symbol: seededSymbol,
      ex_date: seededExDate,
      payment_date: null,
      amount: 0,
      currency: 'TRY',
      is_confirmed: false,
      source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
    },
  ];

  const confirmedUpgradeRecord = {
    symbol: seededSymbol.replace(/\.IS$/, ''),
    exDate: seededExDate,
    payDate: sample0?.payDate || '2026-12-30',
    hasDeclaredPayDate: true,
    grossDps: sample0?.grossDps || seededNetDps * 1.15,
    netDps: seededNetDps,
    hasDeclaredNet: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
  };

  const decisions = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let body = '';
    req.on('data', c => (body += c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET' && url.pathname.endsWith('/assets')) {
        res.statusCode = 200;
        res.end('[]');
        return;
      }
      if (req.method === 'GET' && url.pathname.endsWith('/asset_dividends')) {
        const sym = url.searchParams.get('symbol')?.replace(/^eq\./, '');
        const ex = url.searchParams.get('ex_date')?.replace(/^eq\./, '');
        const matches = mockStore.filter(r => (!sym || r.symbol === sym) && (!ex || r.ex_date === ex));
        const accept = req.headers['accept'] || '';
        if (accept.includes('application/vnd.pgrst.object+json')) {
          if (matches.length === 1) {
            res.statusCode = 200;
            res.end(JSON.stringify(matches[0]));
          } else {
            res.statusCode = 406;
            res.end(JSON.stringify({ message: matches.length === 0 ? '0 rows' : 'multiple rows' }));
          }
          return;
        }
        res.statusCode = 200;
        res.end(JSON.stringify(matches));
        return;
      }
      if ((req.method === 'POST' || req.method === 'PATCH') && url.pathname.endsWith('/asset_dividends')) {
        const incoming = JSON.parse(body || '{}');
        const idFilter = url.searchParams.get('id')?.replace(/^eq\./, '');
        const rows = Array.isArray(incoming) ? incoming : [incoming];
        for (const r of rows) {
          const idx = idFilter
            ? mockStore.findIndex(x => x.id === idFilter)
            : mockStore.findIndex(x => x.symbol === r.symbol && x.ex_date === r.ex_date);
          if (idx >= 0) {
            mockStore[idx] = { ...mockStore[idx], ...r };
            decisions.push({ op: 'UPDATE', symbol: mockStore[idx].symbol, ex_date: mockStore[idx].ex_date, payload: mockStore[idx] });
          } else {
            const inserted = { id: `row-${mockStore.length + 1}`, ...r };
            mockStore.push(inserted);
            decisions.push({ op: 'INSERT', symbol: inserted.symbol, ex_date: inserted.ex_date, payload: inserted });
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

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const mockDb = createClient(`http://127.0.0.1:${port}`, 'local-audit-boundary-key');

  try {
    const ingestBatch = [confirmedUpgradeRecord, ...dedupSample.slice(1)];
    const ingestSummary = await ingestAuditedDividends(ingestBatch, mockDb);

    const confirmedRow = mockStore.find(r => r.symbol === seededSymbol && r.ex_date === seededExDate);
    const unconfirmedDowngradeDecision = evaluateDividendUpsert(confirmedRow, {
      symbol: seededSymbol,
      ex_date: seededExDate,
      payment_date: confirmedRow.payment_date,
      amount: 99,
      currency: 'TRY',
      frequency: 'Annual',
      is_confirmed: false,
      source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
    });
    const yahooOverwriteDecision = evaluateDividendUpsert(confirmedRow, {
      symbol: seededSymbol,
      ex_date: seededExDate,
      payment_date: confirmedRow.payment_date,
      amount: 99,
      currency: 'TRY',
      frequency: 'Annual',
      is_confirmed: true,
      source: 'YAHOO_LIVE',
    });
    const yahooReplacementDecision = evaluateDividendUpsert(
      {
        id: 'seed-yahoo-legacy',
        symbol: seededSymbol,
        ex_date: seededExDate,
        is_confirmed: false,
        source: 'YAHOO_LIVE',
        amount: confirmedUpgradeRecord.grossDps,
      },
      {
        symbol: seededSymbol,
        ex_date: seededExDate,
        payment_date: confirmedUpgradeRecord.payDate,
        amount: 0,
        net_amount: confirmedUpgradeRecord.netDps,
        gross_amount: confirmedUpgradeRecord.grossDps,
        currency: 'TRY',
        frequency: 'Semi-Annual',
        is_confirmed: false,
        source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
      }
    );

    report.precedenceAudit = {
      exactSourceChecks,
      ingestBatchCount: ingestBatch.length,
      ingestSummary,
      upgradedSeedRow: confirmedRow,
      yahooReplacementDecision,
      unconfirmedDowngradeDecision,
      yahooOverwriteDecision,
      dbWritesRecorded: decisions,
    };
  } finally {
    server.close();
  }

  // UI taxonomy classification verification across all live records
  const uiCounts = { CONFIRMED: 0, ESTIMATED: 0, GROSS_ONLY: 0 };
  let unconfirmedPositiveCreditViolations = 0;

  for (const rec of combinedLive) {
    const isConfirmed = rec.hasDeclaredNet && rec.hasDeclaredPayDate;
    const uiAsset = {
      symbol: normalizeBistSymbol(rec.symbol),
      shares: 100,
      currency: 'TRY',
      isConfirmed,
      paymentStatus: isConfirmed ? 'Confirmed' : 'Estimated',
      nextPaymentDate: rec.payDate,
      netAmount: rec.netDps ?? 0,
      grossAmount: rec.grossDps ?? 0,
      estimatedNextDPS: rec.netDps ?? 0,
      estimatedNextPayout: isConfirmed ? (rec.netDps * 100) : 0,
      source: rec.source,
    };
    const tier = classifyDividendTier(uiAsset);
    uiCounts[tier] = (uiCounts[tier] || 0) + 1;
    const payout = computeCreditablePayout(uiAsset);
    if (!isConfirmed && tier === 'GROSS_ONLY' && payout !== 0) {
      unconfirmedPositiveCreditViolations++;
    }
  }

  report.uiTaxonomyAudit = {
    totalLiveRecordsClassified: combinedLive.length,
    tierCounts: uiCounts,
    unconfirmedPositiveCreditViolations,
  };

  const reportPath = path.join(OUTPUT_DIR, 'live_scraper_audit_report.json');
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify({
    fintables: {
      httpStatus: report.sources.fintables?.httpStatus,
      rawRows: report.sources.fintables?.rawRowsRendered,
      parsed: report.sources.fintables?.parsedCount,
      targetHits: report.sources.fintables?.targetMatches?.length || 0,
    },
    temettuhisseleri: {
      httpStatus: report.sources.temettuhisseleri?.httpStatus,
      parsed: report.sources.temettuhisseleri?.parsedCount,
      targetHits: report.sources.temettuhisseleri?.targetMatches?.length || 0,
    },
    mergedUniqueCount: report.mergedSummary.totalMergedUnique,
    precedenceAudit: {
      ingestSummary: report.precedenceAudit.ingestSummary,
      yahooReplacementReason: report.precedenceAudit.yahooReplacementDecision?.reason,
      downgradeSkipReason: report.precedenceAudit.unconfirmedDowngradeDecision?.reason,
      yahooSkipReason: report.precedenceAudit.yahooOverwriteDecision?.reason,
    },
    uiTaxonomyAudit: report.uiTaxonomyAudit,
  }, null, 2));

  return report;
}

if (process.argv[1]?.endsWith('verify_live_bist_scraper.mjs')) {
  runLiveBistScraperAudit()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('AUDIT_FATAL:', err);
      process.exit(1);
    });
}
