import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseYahooDividendEvents, runUsDividendSync } from '../scripts/sync_us_dividends.mjs';

describe('sync_us_dividends.mjs', () => {
  it('parses trailing 12M monthly dividend events (e.g. TRIN) and computes TTM yield', () => {
    const chartJson = {
      chart: {
        result: [
          {
            meta: { regularMarketPrice: 16.0, currency: 'USD' },
            events: {
              dividends: {
                '1': { date: 1768435200, amount: 0.17 }, // 2026-01-15
                '2': { date: 1770940800, amount: 0.17 }, // 2026-02-13
                '3': { date: 1773360000, amount: 0.17 }, // 2026-03-13
                '4': { date: 1776211200, amount: 0.17 }, // 2026-04-15
                '5': { date: 1778803200, amount: 0.17 }, // 2026-05-15
                '6': { date: 1781136000, amount: 0.17 }, // 2026-06-11
                '7': { date: 1784073600, amount: 0.17 }, // 2026-07-15
                '8': { date: 1786665600, amount: 0.17 }, // 2026-08-14
                '9': { date: 1789000000, amount: 0.17 }, // 2026-09-10
                '10': { date: 1792022400, amount: 0.17 }, // 2026-10-15
                '11': { date: 1794528000, amount: 0.17 }, // 2026-11-13
                '12': { date: 1796947200, amount: 0.17 }, // 2026-12-11
              },
            },
          },
        ],
      },
    };

    const rows = parseYahooDividendEvents('TRIN', 'asset-trin', chartJson, new Date('2026-12-15T00:00:00Z'));
    assert.equal(rows.length, 12);
    assert.equal(rows[0].ex_date, '2026-01-15');
    assert.equal(rows[11].ex_date, '2026-12-11');
    assert.equal(rows[11].yield_pct, 12.75); // (12 * 0.17) / 16 = 12.75%
    assert.equal('payment_date' in rows[11], false); // omits payment_date so existing pay dates are not clobbered
    assert.equal(rows[11].is_confirmed, true);
    assert.equal(rows[11].source, 'YAHOO_LIVE');
  });

  it('excludes events outside trailing 365 days from TTM yield and sums same-day regular + special dividends', () => {
    const chartJson = {
      chart: {
        result: [
          {
            meta: { regularMarketPrice: 100.0, currency: 'USD' },
            events: {
              dividends: {
                'old': { date: Date.parse('2025-12-01T00:00:00Z') / 1000, amount: 2.0 }, // >365d old -> excluded from TTM
                'reg': { date: Date.parse('2026-06-15T00:00:00Z') / 1000, amount: 1.5 },
                'spc': { date: Date.parse('2026-06-15T00:00:00Z') / 1000, amount: 0.5 }, // same-day special -> summed to 2.0
                'fut': { date: Date.parse('2027-01-10T00:00:00Z') / 1000, amount: 1.5 }, // future -> excluded from TTM
              },
            },
          },
        ],
      },
    };
    const rows = parseYahooDividendEvents('TEST', 'asset-test', chartJson, new Date('2026-12-15T00:00:00Z'));
    assert.equal(rows.length, 3);
    const june = rows.find((r) => r.ex_date === '2026-06-15');
    assert.equal(june.amount, 2.0); // 1.5 + 0.5 combined
    assert.equal(rows[rows.length - 1].yield_pct, 2.0); // only the 2.0 within (now-365d, now] counts toward TTM yield
  });

  it('guards against bogus ADR dividend yields > 25% by leaving yield_pct null', () => {
    const chartJson = {
      chart: {
        result: [
          {
            meta: { regularMarketPrice: 33.95, currency: 'USD' },
            events: {
              dividends: {
                '1': { date: 1773360000, amount: 68.0 },
              },
            },
          },
        ],
      },
    };
    const rows = parseYahooDividendEvents('HMC', 'asset-hmc', chartJson);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].yield_pct, null);
  });

  it('upserts collected US dividend rows idempotently on asset_id,ex_date', async () => {
    const upsertedBatches = [];
    const mockSupabase = {
      from(table) {
        if (table === 'assets') {
          const chain = {
            select() { return chain; },
            eq() { return chain; },
            order() { return chain; },
            in() { return chain; },
            then(resolve) {
              return Promise.resolve({ data: [{ id: 'a-trin', symbol: 'TRIN' }], error: null }).then(resolve);
            },
          };
          return chain;
        }
        return {
          upsert(rows, opts) {
            upsertedBatches.push({ rows, opts });
            return Promise.resolve({ error: null });
          },
        };
      },
    };

    const mockFetch = async () => ({
      ok: true,
      json: async () => ({
        chart: {
          result: [
            {
              meta: { regularMarketPrice: 16.0, currency: 'USD' },
              events: { dividends: { '1': { date: 1796947200, amount: 0.17 } } },
            },
          ],
        },
      }),
    });

    const summary = await runUsDividendSync({ supabase: mockSupabase, fetchImpl: mockFetch });
    assert.equal(summary.totalAssets, 1);
    assert.equal(summary.upserted, 1);
    assert.equal(summary.errors, 0);
    assert.equal(upsertedBatches[0].opts.onConflict, 'asset_id,ex_date');

    // Also verify --dry-run skips all DB upserts
    const drySummary = await runUsDividendSync({ supabase: mockSupabase, fetchImpl: mockFetch, dryRun: true });
    assert.equal(drySummary.dryRun, true);
    assert.equal(drySummary.rowsCollected, 1);
    assert.equal(drySummary.upserted, 0);
    assert.equal(upsertedBatches.length, 1);
  });
});
