/**
 * MarketPulse: Automated BIST Dividend Scraper & Ingestor via Playwright
 *
 * Runs headless Chromium with genuine browser headers to bypass Cloudflare/WAF,
 * extracts announced BIST dividend payments using header-based dynamic table resolution,
 * audits them via mathematical & Turkish holiday rules, and upserts them into Supabase `asset_dividends`.
 *
 * Strict provenance:
 * - Fintables scrape: 'FINTABLES_DIVIDEND_CALENDAR'
 * - İş Yatırım scrape: 'ISYATIRIM_CORPORATE_ACTIONS'
 */

import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateDividendUpsert, normalizeBistSymbol } from '../src/lib/dividendPrecedence.mjs';
import { runSyncWithRetry } from '../src/lib/dividendSyncRunner.mjs';
import {
  classifySourceOutcome,
  detectChallengePage,
  evaluateMultiSourceRun,
} from '../src/lib/dividendSourceResilience.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const calendarPath = path.resolve(__dirname, '../src/data/bist_calendar.json');

function loadLocalEnvIfNeeded() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  for (const fname of ['.env.local', '.env.e2e.local']) {
    const candidate = path.resolve(__dirname, '..', fname);
    if (!fs.existsSync(candidate)) continue;
    for (const raw of fs.readFileSync(candidate, 'utf8').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf('=');
      if (idx <= 0) continue;
      const key = line.slice(0, idx).trim();
      const val = line.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

// Priority 5: Require explicit SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SERVICE_KEY) for automated ingestion writes
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

export function getSupabaseClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be provided for automated dividend ingestion.');
  }
  return createClient(url, key);
}

const defaultSupabase = (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY)
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  : null;

// Official BIST Market Holidays from bist_calendar.json (including religious holidays: Ramazan and Kurban Bayramı)
let bistHolidays = new Set();
try {
  const calData = JSON.parse(fs.readFileSync(calendarPath, 'utf8'));
  bistHolidays = new Set(Object.keys(calData.full_holidays || {}));
} catch (e) {
  console.error(`❌ Fatal: BIST authoritative calendar could not be loaded from ${calendarPath}: ${e.message}`);
}

// Priority 3: Fail closed if BIST calendar cannot be loaded in unattended production cron
if (!bistHolidays.size) {
  console.error('❌ Fatal: BIST authoritative calendar contains 0 holidays. Failing closed to prevent incorrect holiday settlement in cron.');
  process.exit(1);
}

// Official Turkish Public Holidays (Fixed annual fallback dates: MM-DD)
const TURKISH_FIXED_HOLIDAYS = new Set([
  '01-01', // Yılbaşı
  '04-23', // Ulusal Egemenlik ve Çocuk Bayramı
  '05-01', // Emek ve Dayanışma Günü
  '05-19', // Atatürk'ü Anma, Gençlik ve Spor Bayramı
  '07-15', // Demokrasi ve Milli Birlik Günü
  '08-30', // Zafer Bayramı
  '10-29'  // Cumhuriyet Bayramı
]);

/**
 * Checks if a date falls on an official BIST closed holiday
 */
function isBistHoliday(dateObj) {
  const y = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const dateStr = `${y}-${mm}-${dd}`;
  return bistHolidays.has(dateStr) || TURKISH_FIXED_HOLIDAYS.has(`${mm}-${dd}`);
}

/**
 * Calendar-aware date helper: checks if a date falls on a weekend or BIST holiday.
 */
function isTurkishBusinessDay(dateObj) {
  const day = dateObj.getDay();
  if (day === 0 || day === 6) return false; // 0=Sunday, 6=Saturday
  if (isBistHoliday(dateObj)) return false;
  return true;
}

/**
 * Calculates BIST T+2 business-day settlement date (skipping weekends and official BIST market holidays).
 */
function calculateBistTPlus2Settlement(exDateStr) {
  const parts = exDateStr.split('-');
  if (parts.length !== 3) return null;
  const cur = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  if (isNaN(cur.getTime())) return null;

  let added = 0;
  while (added < 2) {
    cur.setDate(cur.getDate() + 1);
    if (isTurkishBusinessDay(cur)) {
      added++;
    }
  }
  const resY = cur.getFullYear();
  const resM = String(cur.getMonth() + 1).padStart(2, '0');
  const resD = String(cur.getDate()).padStart(2, '0');
  return `${resY}-${resM}-${resD}`;
}

/**
 * Shifts a date string (YYYY-MM-DD) forward to the next valid Turkish business day if on weekend/holiday.
 */
function rollToNextBusinessDay(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const cur = new Date(y, m - 1, d);

  while (!isTurkishBusinessDay(cur)) {
    cur.setDate(cur.getDate() + 1);
  }

  const resY = cur.getFullYear();
  const resM = String(cur.getMonth() + 1).padStart(2, '0');
  const resD = String(cur.getDate()).padStart(2, '0');
  return `${resY}-${resM}-${resD}`;
}

function parseTurkishNumber(str) {
  if (!str) return 0;
  const cleaned = String(str).replace(/[^\d,.-]/g, '').replace(',', '.');
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

const TURKISH_MONTHS = {
  oca: '01', ocak: '01',
  sub: '02', şub: '02', subat: '02', şubat: '02',
  mar: '03', mart: '03',
  nis: '04', nisan: '04',
  may: '05', mayis: '05', mayıs: '05',
  haz: '06', haziran: '06',
  tem: '07', temmuz: '07',
  agu: '08', ağu: '08', agustos: '08', ağustos: '08',
  eyl: '09', eylul: '09', eylül: '09',
  eki: '10', ekim: '10',
  kas: '11', kasim: '11', kasım: '11',
  ara: '12', aralik: '12', aralık: '12'
};

export function parseDateToIso(dStr) {
  if (!dStr) return '';
  const str = String(dStr).trim();
  const m = str.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (m) {
    const year = m[3];
    const month = m[2].padStart(2, '0');
    const day = m[1].padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  // Match Turkish text dates such as "28 Ara 2026 Bildirim" or "5 Mayıs 2026"
  const tm = str.toLowerCase().match(/(\d{1,2})\s+([a-zçğıöşü]+)\s+(\d{4})/i);
  if (tm) {
    const month = TURKISH_MONTHS[tm[2]];
    if (month) {
      const day = tm[1].padStart(2, '0');
      return `${tm[3]}-${month}-${day}`;
    }
  }
  return '';
}

/**
 * Parses extracted Fintables table headers and rows into normalized dividend records.
 * Supports both legacy `<td>`-only tables and current `<th> + <td>` sticky-column tables.
 */
export function parseFintablesTableData({ headers = [], rows = [] }) {
  if (!rows.length) return [];

  const symIdx = headers.findIndex(h => /kod|hisse|sembol|ticker|şirket/i.test(h));
  const exDateIdx = headers.findIndex(h => /hak kullanım|ex-date|dağıtım tarihi|tarih/i.test(h));
  const payDateIdx = headers.findIndex(h => /ödeme tarihi|hesaba geçiş|nakit ödeme/i.test(h));
  const grossIdx = headers.findIndex(h => /brüt|gross/i.test(h));
  const netIdx = headers.findIndex(h => /net/i.test(h));

  if (symIdx === -1 || grossIdx === -1) {
    console.warn(`⚠️ Warning: Critical columns (symbol/gross) not found via header match (${JSON.stringify(headers)}). Falling back to default layout.`);
  }

  const effectiveSymIdx = symIdx !== -1 ? symIdx : 0;
  const effectiveExIdx = exDateIdx !== -1 ? exDateIdx : 1;
  const effectiveGrossIdx = grossIdx !== -1 ? grossIdx : 3;
  const effectiveNetIdx = netIdx !== -1 ? netIdx : 4;

  const records = [];
  for (const row of rows) {
    if (!row || row.length < 4) continue;
    const symCell = row[effectiveSymIdx];
    const symHref = typeof symCell === 'object' && symCell !== null ? symCell.href : null;
    const symText = typeof symCell === 'object' && symCell !== null ? symCell.text : String(symCell || '');

    let sym = '';
    const hrefMatch = symHref ? String(symHref).match(/\/sirketler\/([A-Za-z0-9]+)\b/i) : null;
    if (hrefMatch) {
      sym = hrefMatch[1].toUpperCase();
    } else {
      sym = symText.split(/\s+/)[0].replace('.IS', '').trim().toUpperCase();
    }
    if (!sym || sym.length > 6) continue;

    const getText = idx => {
      if (idx < 0 || idx >= row.length) return '';
      const cell = row[idx];
      return typeof cell === 'object' && cell !== null ? String(cell.text || '') : String(cell || '');
    };

    const exDate = parseDateToIso(getText(effectiveExIdx));
    const rawPayStr = payDateIdx !== -1 ? getText(payDateIdx).trim() : '';
    const parsedPayDate = parseDateToIso(rawPayStr);
    const hasDeclaredPayDate = Boolean(parsedPayDate);
    const payDate = parsedPayDate || (exDate ? calculateBistTPlus2Settlement(exDate) : null);
    const grossDps = parseTurkishNumber(getText(effectiveGrossIdx) || '0');
    const netDpsRaw = parseTurkishNumber(getText(effectiveNetIdx) || '0');
    const hasDeclaredNet = netDpsRaw > 0;
    const netDps = hasDeclaredNet ? netDpsRaw : null;

    if (exDate && grossDps > 0) {
      records.push({
        symbol: sym,
        exDate,
        payDate,
        hasDeclaredPayDate,
        grossDps,
        netDps,
        hasDeclaredNet,
        source: 'FINTABLES_DIVIDEND_CALENDAR'
      });
    }
  }
  return records;
}

/**
 * Parses HTML from https://temettuhisseleri.com/temettutarihleri/ into normalized dividend records.
 * Tables 0 (upcoming) and 1 (current-year history) contain month-year header rows such as
 * ["Aralık 2026", "Yüzde", "Pay Başı"] followed by 4-cell rows ["FROTO", "26 Kasım", "%3.90", "2.6095₺"].
 * Values reported under "Pay Başı" are Net DPS (TRY); payment dates are not declared and are inferred via T+2.
 */
export function parseTemettuHisseleriHtml(html) {
  if (!html || typeof html !== 'string') return [];

  const stripTags = (s) => String(s || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
  const tableMatches = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/gi)];
  const records = [];
  const seenKeys = new Set();

  for (const tableMatch of tableMatches) {
    const tableHtml = tableMatch[1];
    const rowMatches = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    if (!rowMatches.length) continue;

    // Only process dividend calendar tables that contain a "Pay Başı" column header
    const firstRowCells = [...rowMatches[0][1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => stripTags(m[1]));
    if (!firstRowCells.some((c) => /pay\s*başı/i.test(c))) continue;

    let currentYear = null;
    for (const rowMatch of rowMatches) {
      const cells = [...rowMatch[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => stripTags(m[1]));
      if (cells.length === 0) continue;

      // Month-year section header row, e.g. ["Aralık 2026", "Yüzde", "Pay Başı"]
      const yearMatch = cells[0].match(/\b(20\d{2})\b/);
      if (yearMatch && cells.some((c) => /pay\s*başı/i.test(c))) {
        currentYear = yearMatch[1];
        continue;
      }

      if (!currentYear || cells.length < 4) continue;

      const sym = cells[0].replace(/\.IS$/i, '').trim().toUpperCase();
      if (!/^[A-Z0-9]{2,6}$/.test(sym)) continue;

      const exDate = parseDateToIso(`${cells[1]} ${currentYear}`);
      const netDps = parseTurkishNumber(cells[3]);
      if (!exDate || netDps <= 0) continue;

      const dedupeKey = `${sym}:${exDate}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const payDate = calculateBistTPlus2Settlement(exDate);
      records.push({
        symbol: sym,
        exDate,
        payDate,
        hasDeclaredPayDate: false, // TemettüHisseleri publishes ex-date only; T+2 inferred
        grossDps: null,
        netDps,
        hasDeclaredNet: true,
        source: 'TEMETTUHISSELERI_DIVIDEND_CALENDAR'
      });
    }
  }

  return records;
}

/**
 * Merges Fintables and TemettuHisseleri BIST dividend records by canonical (symbol.IS, exDate).
 * Prefers Fintables where available (provides both gross and net DPS) and uses TemettuHisseleri
 * to fill missing symbols/events or backfill missing net DPS without partial-Fintables suppression.
 */
export function mergeBistDividendSources(fintablesRecords = [], temettuHisseleriRecords = []) {
  const merged = new Map();

  for (const rec of fintablesRecords) {
    if (!rec || !rec.symbol || !rec.exDate) continue;
    const key = `${normalizeBistSymbol(rec.symbol)}:${rec.exDate}`;
    if (!merged.has(key)) {
      merged.set(key, { ...rec });
    }
  }

  for (const rec of temettuHisseleriRecords) {
    if (!rec || !rec.symbol || !rec.exDate) continue;
    const key = `${normalizeBistSymbol(rec.symbol)}:${rec.exDate}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...rec });
    } else if (
      (existing.netDps === null || existing.netDps === undefined || existing.netDps <= 0) &&
      rec.netDps > 0
    ) {
      merged.set(key, {
        ...existing,
        netDps: rec.netDps,
        hasDeclaredNet: true,
      });
    }
  }

  return Array.from(merged.values()).sort((a, b) => String(b.exDate).localeCompare(String(a.exDate)));
}

/**
 * Scrolls the virtualized Fintables dividend table incrementally to collect beyond the initial 48-row window.
 */
export async function collectFintablesVirtualizedTableData(page, options = {}) {
  const maxScrollSteps = options.maxScrollSteps ?? 18;
  const scrollStepPx = options.scrollStepPx ?? 650;
  const settleMs = options.settleMs ?? 350;

  let headers = [];
  const rowMap = new Map();
  let staleSteps = 0;

  for (let step = 0; step < maxScrollSteps; step++) {
    const batch = await page.evaluate(() => {
      const table = document.querySelector('table');
      if (!table) return null;
      const ths = Array.from(table.querySelectorAll('thead th')).map(th => th.innerText.trim().toLowerCase());
      const trs = Array.from(table.querySelectorAll('tbody tr')).map(tr =>
        Array.from(tr.querySelectorAll('th, td')).map(cell => ({
          text: cell.innerText.trim().replace(/\s+/g, ' '),
          href: cell.querySelector('a')?.getAttribute('href') || null,
        }))
      );
      return { headers: ths, rows: trs };
    });

    if (!batch) break;
    if (headers.length === 0 && batch.headers.length > 0) {
      headers = batch.headers;
    }

    let addedThisStep = 0;
    for (const row of batch.rows) {
      if (!row || row.length < 4) continue;
      const symCell = row[0];
      const dateCell = row[1];
      const key = `${symCell?.href || symCell?.text || ''}|${dateCell?.text || ''}`;
      if (!key || key === '|') continue;
      if (!rowMap.has(key)) {
        rowMap.set(key, row);
        addedThisStep++;
      }
    }

    if (step > 0 && addedThisStep === 0) {
      staleSteps++;
      if (staleSteps >= 2) break;
    } else {
      staleSteps = 0;
    }

    const scrolled = await page.evaluate((deltaY) => {
      const table = document.querySelector('table');
      if (!table) return false;
      let el = table.parentElement;
      while (el && el !== document.body) {
        const style = window.getComputedStyle(el);
        const canScroll = el.scrollHeight > el.clientHeight + 20 && /(auto|scroll)/.test(style.overflowY);
        if (canScroll) {
          const prev = el.scrollTop;
          el.scrollTop = Math.min(el.scrollHeight, prev + deltaY);
          return el.scrollTop > prev;
        }
        el = el.parentElement;
      }
      const prevWin = window.scrollY;
      window.scrollBy(0, deltaY);
      return window.scrollY > prevWin;
    }, scrollStepPx);

    if (!scrolled) break;
    await page.waitForTimeout(settleMs);
  }

  return { headers, rows: Array.from(rowMap.values()) };
}

export async function scrapeAndIngestBistDividends({
  maxAttempts = 3,
  baseBackoffMs = 2000,
  triggerSource = process.env.DIVIDEND_SYNC_TRIGGER || (process.env.GITHUB_ACTIONS ? 'github_actions' : 'cli_scraper'),
} = {}) {
  loadLocalEnvIfNeeded();
  const client = defaultSupabase || getSupabaseClient();
  const outcome = await runSyncWithRetry({
    supabase: client,
    triggerSource,
    maxAttempts,
    baseBackoffMs,
    attemptTimeoutMs: 180000,
    executeAttempt: () => runScrapeOnce(client),
  });

  if (!outcome.ok || !outcome.result) {
    throw new Error(outcome.error || 'Scraper failed after exhausting all retry attempts.');
  }

  return outcome.result;
}

export async function fetchFintablesLive(page) {
  const MAX_FINTABLES_URLS = 2;
  const fintablesUrls = ['https://fintables.com/sermaye-artirimlari/temettuler'];
  const telemetry = {
    source: 'fintables',
    httpStatus: 0,
    finalUrl: fintablesUrls[0],
    challenged: false,
    challengeReason: null,
    parsedCount: 0,
    outcome: 'ERROR',
    fallbackUsed: false,
    error: null,
  };
  let records = [];

  try {
    let tableData = null;
    for (let i = 0; i < fintablesUrls.length; i++) {
      const targetUrl = fintablesUrls[i];
      console.log(`🌐 Navigating to Fintables Temettüler (${targetUrl})...`);
      const resp = await page.goto(targetUrl, {
        waitUntil: 'domcontentloaded',
        timeout: 30000,
      });
      const status = resp ? resp.status() : 0;
      const finalUrl = page.url();
      const title = await page.title().catch(() => '');
      const htmlSnippet = await page.content().then((c) => c.slice(0, 4000)).catch(() => '');
      const challenge = detectChallengePage({ status, url: finalUrl, htmlSnippet, title });

      telemetry.httpStatus = status;
      telemetry.finalUrl = finalUrl;
      telemetry.challenged = challenge.challenged;
      telemetry.challengeReason = challenge.reason;

      if (status >= 400 || challenge.challenged) {
        console.warn(`⚠️ Fintables returned HTTP ${status} for ${targetUrl} (final URL: ${finalUrl}).`);
        if (status === 403 || status === 429 || challenge.challenged) {
          // Do not retry or attempt to bypass WAF/bot protection; immediately proceed to fallback sources.
          break;
        }
        if (i === 0 && fintablesUrls.length < MAX_FINTABLES_URLS) {
          await page.goto('https://fintables.com', { waitUntil: 'domcontentloaded', timeout: 20000 });
          const discovered = await page.evaluate(() => {
            const link = Array.from(document.querySelectorAll('a[href]')).find((a) =>
              /sermaye-artirimlari\/temett|temettu/i.test(a.getAttribute('href') || '')
            );
            return link ? new URL(link.getAttribute('href'), location.origin).href : null;
          });
          if (discovered && !fintablesUrls.includes(discovered) && fintablesUrls.length < MAX_FINTABLES_URLS) {
            try {
              const parsedUrl = new URL(discovered);
              if (parsedUrl.hostname === 'fintables.com' && /sermaye-artirimlari|temett/i.test(parsedUrl.pathname)) {
                console.log(`🔎 Discovered fallback Fintables dividend URL: ${discovered}`);
                fintablesUrls.push(discovered);
              }
            } catch {
              // Ignore invalid URLs
            }
          }
        }
        continue;
      }

      await page.waitForSelector('table tbody tr a[href*="/sirketler/"]', { state: 'attached', timeout: 15000 }).catch(() => null);
      await page.waitForTimeout(1500);

      tableData = await collectFintablesVirtualizedTableData(page);
      if (tableData && tableData.rows.length > 0) break;
      console.warn(`⚠️ Fintables returned 0 table rows on ${targetUrl} (HTTP ${status}).`);
    }

    if (tableData && tableData.rows.length > 0) {
      console.log(`📋 Resolved Table Headers: ${JSON.stringify(tableData.headers)}`);
      records = parseFintablesTableData(tableData);
      console.log(`📊 Successfully extracted ${records.length} records from Fintables (${tableData.rows.length} virtualized DOM rows).`);
    }
  } catch (fintablesErr) {
    telemetry.error = fintablesErr.message;
    console.warn(`⚠️ Fintables scrape note: ${fintablesErr.message}`);
  }

  telemetry.parsedCount = records.length;
  telemetry.outcome = classifySourceOutcome(telemetry);
  return { records, telemetry };
}

export async function fetchTemettuHisseleriLive({ fallbackUsed = false } = {}) {
  const thUrl = 'https://temettuhisseleri.com/temettutarihleri/';
  const telemetry = {
    source: 'temettuhisseleri',
    httpStatus: 0,
    finalUrl: thUrl,
    challenged: false,
    challengeReason: null,
    parsedCount: 0,
    outcome: 'ERROR',
    fallbackUsed: Boolean(fallbackUsed),
    error: null,
  };
  let records = [];

  console.log(`🌐 Fetching TemettüHisseleri (${thUrl}) for merge & gap-fill...`);
  try {
    const res = await fetch(thUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8',
      },
      signal: AbortSignal.timeout(20000),
    });
    telemetry.httpStatus = res.status;
    telemetry.finalUrl = res.url || thUrl;

    const html = await res.text();
    const challenge = detectChallengePage({
      status: res.status,
      url: telemetry.finalUrl,
      htmlSnippet: html.slice(0, 4000),
    });
    telemetry.challenged = challenge.challenged;
    telemetry.challengeReason = challenge.reason;

    if (res.ok && !challenge.challenged) {
      records = parseTemettuHisseleriHtml(html);
      console.log(`📊 Extracted ${records.length} records from TemettüHisseleri.`);
    } else {
      console.warn(`⚠️ TemettüHisseleri returned HTTP ${res.status}.`);
    }
  } catch (thErr) {
    telemetry.error = thErr.message;
    console.warn(`⚠️ TemettüHisseleri fetch note: ${thErr.message}`);
  }

  telemetry.parsedCount = records.length;
  telemetry.outcome = classifySourceOutcome(telemetry);
  return { records, telemetry };
}

export async function fetchIsYatirimLive(page, { fallbackUsed = true } = {}) {
  const targetUrl = 'https://arastirma.isyatirim.com.tr/sermaye-artirimlari/';
  const telemetry = {
    source: 'isyatirim',
    httpStatus: 0,
    finalUrl: targetUrl,
    challenged: false,
    challengeReason: null,
    parsedCount: 0,
    outcome: 'ERROR',
    fallbackUsed: Boolean(fallbackUsed),
    error: null,
  };
  const records = [];

  console.log('🌐 Attempting fallback to İş Yatırım Sermaye Artırımları...');
  try {
    const resp = await page.goto(targetUrl, {
      waitUntil: 'networkidle',
      timeout: 30000,
    });
    const status = resp ? resp.status() : 0;
    const finalUrl = page.url();
    const title = await page.title().catch(() => '');
    const htmlSnippet = await page.content().then((c) => c.slice(0, 4000)).catch(() => '');
    const challenge = detectChallengePage({ status, url: finalUrl, htmlSnippet, title });

    telemetry.httpStatus = status;
    telemetry.finalUrl = finalUrl;
    telemetry.challenged = challenge.challenged;
    telemetry.challengeReason = challenge.reason;

    if (status < 400 && !challenge.challenged) {
      await page.waitForTimeout(3000);
      const isTableData = await page.evaluate(() => {
        const table = document.querySelector('table');
        if (!table) return null;
        const ths = Array.from(table.querySelectorAll('th')).map((th) => th.innerText.trim().toLowerCase());
        const trs = Array.from(table.querySelectorAll('tbody tr')).map((tr) =>
          Array.from(tr.querySelectorAll('td')).map((td) => td.innerText.trim())
        );
        return { headers: ths, rows: trs };
      });

      if (isTableData && isTableData.rows.length > 0) {
        const { headers, rows } = isTableData;
        const symIdx = headers.findIndex((h) => /kod|hisse|şirket/i.test(h));
        const exIdx = headers.findIndex((h) => /tarih|hak kullanım/i.test(h));
        const grossIdx = headers.findIndex((h) => /temettü|brüt|nakit/i.test(h));

        for (const row of rows) {
          const sym = (row[symIdx !== -1 ? symIdx : 0] || '').replace('.IS', '').trim().toUpperCase();
          const exDate = parseDateToIso(row[exIdx !== -1 ? exIdx : 1] || '');
          const grossDps = parseTurkishNumber(row[grossIdx !== -1 ? grossIdx : 2] || '0');
          if (sym && exDate && grossDps > 0) {
            const payDate = calculateBistTPlus2Settlement(exDate);
            records.push({
              symbol: sym,
              exDate,
              payDate,
              hasDeclaredPayDate: false,
              grossDps,
              netDps: null,
              hasDeclaredNet: false,
              source: 'ISYATIRIM_CORPORATE_ACTIONS',
            });
          }
        }
        console.log(`📊 Successfully extracted ${records.length} fallback records from İş Yatırım.`);
      }
    }
  } catch (isErr) {
    telemetry.error = isErr.message;
    console.warn(`⚠️ İş Yatırım fallback note: ${isErr.message}`);
  }

  telemetry.parsedCount = records.length;
  telemetry.outcome = classifySourceOutcome(telemetry);
  return { records, telemetry };
}

async function runScrapeOnce(client) {
  console.log('🚀 Launching Playwright browser for BIST Dividend Scraping...');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'tr-TR',
    viewport: { width: 1280, height: 800 }
  });

  const page = await context.newPage();
  let fintablesRecords = [];
  let temettuHisseleriRecords = [];
  const extractedRecords = [];
  let sourceTelemetry = {};

  try {
    // 1. Primary Source: Fintables Temettüler (with virtual-scroll expansion)
    const finRes = await fetchFintablesLive(page);
    fintablesRecords = finRes.records;
    sourceTelemetry.fintables = finRes.telemetry;

    // 2. Broad-Coverage Complement: Always fetch TemettüHisseleri so partial virtual-scroll Fintables never suppresses universe coverage
    const thRes = await fetchTemettuHisseleriLive({ fallbackUsed: fintablesRecords.length === 0 });
    temettuHisseleriRecords = thRes.records;
    sourceTelemetry.temettuhisseleri = thRes.telemetry;

    extractedRecords.push(...mergeBistDividendSources(fintablesRecords, temettuHisseleriRecords));
    console.log(`🔀 Merged BIST dividend set: ${extractedRecords.length} unique (symbol, exDate) records.`);

    // 3. Secondary Fallback: İş Yatırım Sermaye Artırımları (only when both Fintables & TemettüHisseleri yield 0 rows)
    if (extractedRecords.length === 0) {
      const isRes = await fetchIsYatirimLive(page, { fallbackUsed: true });
      extractedRecords.push(...isRes.records);
      sourceTelemetry.isyatirim = isRes.telemetry;
    } else {
      sourceTelemetry.isyatirim = {
        source: 'isyatirim',
        httpStatus: 0,
        finalUrl: 'https://arastirma.isyatirim.com.tr/sermaye-artirimlari/',
        challenged: false,
        challengeReason: null,
        parsedCount: 0,
        outcome: 'SKIPPED',
        fallbackUsed: false,
        error: null,
      };
    }

  } catch (err) {
    console.error('❌ Scraper encountered unhandled error:', err.message);
    throw err;
  } finally {
    await browser.close();
  }

  const multiEval = evaluateMultiSourceRun(sourceTelemetry);
  sourceTelemetry = multiEval.entries;

  // Priority 8: Fail loudly if no records extracted
  if (extractedRecords.length === 0) {
    const emptyErr = new Error('Scraper extracted 0 records from all sources.');
    emptyErr.partialMetrics = {
      recordsProcessed: 0,
      recordsUpserted: 0,
      recordsSkipped: 0,
      recordsFailed: 1,
      reviewFlaggedCount: 0,
      sourceBreakdown: {},
      sourceHealth: multiEval.sourceHealth,
      sourceTelemetry,
    };
    throw emptyErr;
  }

  console.log(`\n🔍 Extracted ${extractedRecords.length} announced dividend declarations.`);
  const summary = await ingestAuditedDividends(extractedRecords, client);
  summary.sourceHealth = multiEval.sourceHealth;
  summary.sourceTelemetry = sourceTelemetry;

  if (summary.audited === 0 && summary.extracted > 0) {
    const err = new Error('All records failed database ingestion.');
    err.partialMetrics = {
      recordsProcessed: summary.extracted,
      recordsUpserted: summary.upserted,
      recordsSkipped: summary.skipped,
      recordsFailed: summary.failed,
      reviewFlaggedCount: summary.reviewFlagged,
      sourceBreakdown: summary.sourceBreakdown,
      sourceHealth: multiEval.sourceHealth,
      sourceTelemetry,
    };
    throw err;
  }
  return summary;
}

export async function ingestAuditedDividends(extractedRecords, dbClient = (defaultSupabase || getSupabaseClient())) {
  // 3. Mathematical Audit & Supabase Ingestion
  let auditedCount = 0;
  let upsertedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let skippedCatalogCount = 0;
  let reviewFlaggedCount = 0;
  const sourceBreakdown = {};
  const ensureSourceBucket = (srcKey) => {
    if (!sourceBreakdown[srcKey]) {
      sourceBreakdown[srcKey] = { extracted: 0, upserted: 0, skipped: 0, failed: 0 };
    }
    return sourceBreakdown[srcKey];
  };

  // Resolve asset_id map from public.assets so new inserts satisfy asset_dividends.asset_id NOT NULL
  const assetIdBySymbol = new Map();
  try {
    const { data: assetRows, error: assetErr } = await dbClient
      .from('assets')
      .select('id, symbol')
      .limit(5000);
    if (!assetErr && Array.isArray(assetRows)) {
      for (const a of assetRows) {
        if (a?.id && a?.symbol) {
          assetIdBySymbol.set(String(a.symbol).trim().toUpperCase(), a.id);
        }
      }
    }
  } catch {
    // Non-fatal: mock DBs in unit tests may not populate assets
  }
  const hasAssetCatalog = assetIdBySymbol.size > 0;

  for (const item of extractedRecords) {
    // Audit Rule 1: If both Net DPS and Gross DPS are provided, check bounds: 0 < netDps <= grossDps * 1.02
    if (item.netDps !== null && item.grossDps !== null && item.grossDps !== undefined) {
      if (item.netDps <= 0 || item.netDps > item.grossDps * 1.02) {
        console.warn(`⚠️ Skipping corrupted item for ${item.symbol}: Net DPS (${item.netDps}) out of bounds vs Gross (${item.grossDps})`);
        failedCount++;
        continue;
      }
    }

    // Audit Rule 2: Ensure payment date is a valid Turkish business day (not weekend or public holiday)
    let finalPayDate = item.payDate;
    if (finalPayDate) {
      const normalizedPayDate = rollToNextBusinessDay(finalPayDate);
      if (normalizedPayDate !== finalPayDate) {
        console.log(`📅 Adjusted holiday/weekend payDate ${finalPayDate} -> ${normalizedPayDate} for ${item.symbol}`);
        finalPayDate = normalizedPayDate;
      }
    }
    // Audit Rule 3: Review guard when gross equals net unless source explicitly states zero withholding
    const isGrossEqualsNetUnverified =
      item.netDps !== null &&
      item.grossDps !== null &&
      item.grossDps > 0 &&
      Math.abs(item.netDps - item.grossDps) < 1e-6 &&
      item.zeroWithholdingVerified !== true;

    if (isGrossEqualsNetUnverified) {
      console.warn(
        `[REVIEW_REQUIRED] Gross equals net (${item.netDps}) for ${item.symbol} on ${item.exDate}; flagging ${item.source}_GROSS_EQUALS_NET_REVIEW (is_confirmed=false).`
      );
    }

    // Strict Cash-Ledger Protection Decision Matrix:
    // 1. Declared Net DPS + Declared Payment Date (with withholding verified) -> ${source}, is_confirmed: true, creditable
    // 2. Gross === Net without zero-withholding confirmation -> ${source}_GROSS_EQUALS_NET_REVIEW, is_confirmed: false, amount = 0
    // 3. Declared Net DPS + Inferred T+2 Pay Date -> ${source}_PAY_DATE_INFERRED, is_confirmed: false, amount = 0
    // 4. Gross only / unannounced net -> ${source}_GROSS_ONLY_UNCONFIRMED, is_confirmed: false, amount = 0
    const hasDeclaredNet = item.hasDeclaredNet === true && item.netDps !== null && item.netDps > 0;
    const hasDeclaredPayDate = item.hasDeclaredPayDate === true && Boolean(finalPayDate);
    const isConfirmed = hasDeclaredNet && hasDeclaredPayDate && !isGrossEqualsNetUnverified;

    let provenance = item.source;
    if (!hasDeclaredNet) {
      provenance = `${item.source}_GROSS_ONLY_UNCONFIRMED`;
    } else if (isGrossEqualsNetUnverified) {
      provenance = `${item.source}_GROSS_EQUALS_NET_REVIEW`;
    } else if (!hasDeclaredPayDate) {
      provenance = `${item.source}_PAY_DATE_INFERRED`;
    }

    // Do NOT write gross DPS into the field consumed as a user cash credit.
    // Unconfirmed / review-flagged records must have amount = 0 to prevent accidental crediting.
    const creditableAmount = isConfirmed ? item.netDps : 0;

    // Canonical BIST symbol with .IS suffix (matches asset_dividends table)
    const canonicalSymbol = normalizeBistSymbol(item.symbol);
    const resolvedAssetId = assetIdBySymbol.get(canonicalSymbol) || assetIdBySymbol.get(canonicalSymbol.replace(/\.IS$/, '')) || null;

    const row = {
      ...(resolvedAssetId ? { asset_id: resolvedAssetId } : {}),
      symbol: canonicalSymbol,
      ex_date: item.exDate,
      payment_date: finalPayDate,
      amount: creditableAmount,
      net_amount: hasDeclaredNet ? item.netDps : null,
      gross_amount: item.grossDps !== null && item.grossDps !== undefined ? item.grossDps : null,
      currency: 'TRY',
      frequency: 'Semi-Annual',
      is_confirmed: isConfirmed,
      source: provenance,
      ...(isGrossEqualsNetUnverified
        ? { review_status: 'PENDING', review_reason: 'GROSS_EQUALS_NET_REVIEW' }
        : {}),
    };

    const srcBucket = ensureSourceBucket(provenance);
    srcBucket.extracted++;

    try {
      const { data: existing, error: fetchErr } = await dbClient
        .from('asset_dividends')
        .select('id, is_confirmed, source, amount, review_status, resolution_notes')
        .eq('symbol', canonicalSymbol)
        .eq('ex_date', item.exDate)
        .maybeSingle();

      if (fetchErr) {
        console.error(`❌ Failed fetching existing dividend for ${canonicalSymbol} on ${item.exDate} (potential duplicate rows): ${fetchErr.message}`);
        failedCount++;
        srcBucket.failed++;
        continue;
      }

      if (!existing && hasAssetCatalog && !resolvedAssetId) {
        skippedCatalogCount++;
        skippedCount++;
        srcBucket.skipped++;
        continue;
      }

      const decision = evaluateDividendUpsert(existing || null, row);

      if (decision.action === 'SKIP') {
        console.log(`🛡️ [GUARDED] Preserving existing dividend for ${canonicalSymbol} on ${item.exDate} (${decision.reason}).`);
        auditedCount++;
        skippedCount++;
        srcBucket.skipped++;
        continue;
      }

      let dbError = null;
      if (decision.action === 'UPDATE' && existing?.id) {
        const { error } = await dbClient
          .from('asset_dividends')
          .update(decision.payload)
          .eq('id', existing.id);
        dbError = error;
      } else {
        const { error } = await dbClient
          .from('asset_dividends')
          .upsert(decision.payload, { onConflict: 'symbol,ex_date' });
        dbError = error;
      }

      if (dbError) {
        console.warn(`⚠️ Supabase upsert failed for ${canonicalSymbol}: ${dbError.message}`);
        failedCount++;
        srcBucket.failed++;
      } else {
        auditedCount++;
        upsertedCount++;
        srcBucket.upserted++;
        if (decision.payload.review_status === 'PENDING') {
          reviewFlaggedCount++;
        }
        const netStr = item.netDps !== null ? `₺${item.netDps.toFixed(4)}` : 'NULL (Açıklanmadı -> Creditable: ₺0.00)';
        const grossStr = item.grossDps !== null && item.grossDps !== undefined ? `₺${item.grossDps.toFixed(4)}` : 'N/A';
        const statusStr = decision.payload.is_confirmed ? 'CONFIRMED' : 'ESTIMATED';
        console.log(`✅ [AUDITED & SAVED] ${canonicalSymbol} | Status: ${statusStr} | Source: ${decision.payload.source} | Ex: ${item.exDate} | Pay: ${finalPayDate || 'TBD'} | Net: ${netStr} | Gross: ${grossStr}`);
      }
    } catch (upsertErr) {
      console.warn(`⚠️ Upsert exception for ${canonicalSymbol}: ${upsertErr.message}`);
      failedCount++;
      srcBucket.failed++;
    }
  }

  console.log(`\n🎉 Ingestion finished: ${auditedCount} records synced (${upsertedCount} upserted, ${skippedCount} skipped), ${skippedCatalogCount} uncataloged skipped, ${failedCount} failed, ${reviewFlaggedCount} flagged for review.`);

  return {
    extracted: extractedRecords.length,
    audited: auditedCount,
    upserted: upsertedCount,
    skipped: skippedCount,
    failed: failedCount,
    skippedCatalog: skippedCatalogCount,
    reviewFlagged: reviewFlaggedCount,
    sourceBreakdown,
  };
}

if (process.argv[1]?.endsWith('scrape_bist_dividends_playwright.mjs')) {
  scrapeAndIngestBistDividends()
    .then(() => process.exit(0))
    .catch(err => {
      console.error('Fatal scrape error:', err);
      process.exit(1);
    });
}
