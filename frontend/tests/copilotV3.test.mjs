import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateToolArgs, executeCopilotTool, clearSuperinvestorToolCache } from '../src/lib/copilotTools.ts';
import { runCopilotV3Loop } from '../src/lib/copilotV3Runner.ts';

function makeMockSupabase(tableResponses) {
  return {
    from(table) {
      const resp = tableResponses[table] || { data: [], error: null };
      const chain = {
        select() { return chain; },
        eq() { return chain; },
        not() { return chain; },
        gt() { return chain; },
        gte() { return chain; },
        lte() { return chain; },
        in() { return chain; },
        or() { return chain; },
        order() { return chain; },
        limit() {
          if (resp instanceof Error) return Promise.reject(resp);
          return Promise.resolve(resp);
        },
        then(resolve, reject) {
          if (resp instanceof Error) return Promise.reject(resp).then(resolve, reject);
          return Promise.resolve(resp).then(resolve, reject);
        },
      };
      return chain;
    },
  };
}

describe('AI Copilot v3 — Tools & Runner (8 Scenarios)', () => {
  it('1. validates tool arguments strictly (rejects unknown fields, >5 symbols, bad enums/ranges)', () => {
    assert.equal(validateToolArgs('unknown_tool', {}).ok, false);
    assert.equal(validateToolArgs('get_portfolio_risk_summary', { injected: true }).ok, false);
    assert.equal(validateToolArgs('get_active_trade_signals', { market: 'CRYPTO' }).ok, false);
    assert.equal(validateToolArgs('get_active_trade_signals', { market: 'US', max_age_days: 99 }).ok, false);
    assert.equal(validateToolArgs('get_ticker_deep_dive', { symbols: ['A', 'B', 'C', 'D', 'E', 'F'] }).ok, false);

    const ok = validateToolArgs('get_ticker_deep_dive', { symbols: ['abbv', 'thyao.is'] });
    assert.equal(ok.ok, true);
    if (ok.ok) {
      assert.deepEqual(ok.args.symbols, ['ABBV', 'THYAO']);
    }
  });

  it('2. gates get_active_trade_signals inside executor (FREE gets count only, PRO gets full budgetFit & verifiedTickers)', async () => {
    const publicDb = makeMockSupabase({
      trade_signals: {
        data: [
          {
            asset_id: 'a-mdlz',
            strategy: 'connors_rsi-2_rebound',
            signal_date: '2026-12-14',
            entry_price: 64.0,
            stop_loss: 62.78,
            target_1: 68.0,
            confidence_score: 82,
            assets: { symbol: 'MDLZ', market: 'US', currency: 'USD' },
          },
        ],
        error: null,
      },
      v_asset_screener: {
        data: [
          { asset_id: 'a-mdlz', latest_price: 63.2, rsi_14: 36.6, ema_200: 61.0, volume_ratio: 1.35, composite_score: 5.8 },
        ],
        error: null,
      },
    });
    const userDb = makeMockSupabase({
      portfolio_transfers: { data: [{ transfer_type: 'DEPOSIT', amount: 124, currency: 'USD' }], error: null },
      portfolio_orders: { data: [], error: null },
    });

    // FREE user: zero leakage
    const freeRes = await executeCopilotTool('get_active_trade_signals', { market: 'US' }, {
      userSupabase: userDb,
      publicSupabase: publicDb,
      isProUnlocked: false,
      now: new Date('2026-12-15T12:00:00Z'),
    });
    assert.equal(freeRes.ok, true);
    assert.equal(freeRes.data.proLocked, true);
    assert.equal(freeRes.data.openSignalCount, 1);
    assert.equal(freeRes.data.signals, undefined);
    assert.deepEqual(freeRes.verifiedTickers, {});

    // PRO user: full data + exact share math
    const proRes = await executeCopilotTool('get_active_trade_signals', { market: 'US' }, {
      userSupabase: userDb,
      publicSupabase: publicDb,
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });
    assert.equal(proRes.ok, true);
    assert.equal(proRes.data.signals.length, 1);
    assert.equal(proRes.data.signals[0].symbol, 'MDLZ');
    assert.equal(proRes.data.signals[0].trend, 'ABOVE_EMA200');
    assert.equal(proRes.data.signals[0].volRatio, 1.35);
    assert.equal(proRes.data.signals[0].budgetFit.wholeShares, 1);
    assert.equal(proRes.data.signals[0].budgetFit.fractionalShares, 1.96);
    assert.equal(proRes.verifiedTickers.MDLZ, 'MDLZ');
  });

  it('3. computes Portfolio Risk Desk breached stops, buckets, and estimated cash via RLS userSupabase', async () => {
    const userDb = makeMockSupabase({
      portfolio_positions: {
        data: [
          {
            asset_id: 'a-kchol',
            quantity: 10,
            avg_entry_price: 200,
            entry_date: '2026-10-01',
            stop_loss: 185,
            target_price: 230,
            bucket: 'recovery',
            assets: { symbol: 'KCHOL.IS', market: 'BIST', currency: 'TRY', sector: 'Conglomerates' },
          },
        ],
        error: null,
      },
      portfolio_transfers: { data: [{ transfer_type: 'DEPOSIT', amount: 124, currency: 'USD' }], error: null },
      portfolio_orders: { data: [], error: null },
    });
    const publicDb = makeMockSupabase({
      v_asset_screener: {
        data: [{ asset_id: 'a-kchol', latest_price: 175, rsi_14: 38, ema_200: 195, volume_ratio: 0.9, composite_score: 6.2 }],
        error: null,
      },
    });

    const res = await executeCopilotTool('get_portfolio_risk_summary', {}, {
      userSupabase: userDb,
      publicSupabase: publicDb,
      isProUnlocked: true,
      usdTryRate: 35,
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.estimatedSpendableCash.USD, 124);
    assert.equal(res.data.riskDesk.breachedStopsCount, 1);
    assert.equal(res.data.positions[0].trend, 'BELOW_EMA200');
    assert.equal(res.verifiedTickers.KCHOL, 'KCHOL');
  });

  it('4. fetches ticker deep dive with VolRatio, EMA200, KAP catalysts, and Pro-gated signal', async () => {
    const publicDb = makeMockSupabase({
      v_asset_screener: {
        data: [
          {
            asset_id: 'a-asels',
            symbol: 'ASELS.IS',
            market: 'BIST',
            asset_class: 'stock',
            currency: 'TRY',
            latest_price: 358.5,
            rsi_14: 61.2,
            ema_200: 290,
            volume_ratio: 1.55,
            pe_ratio: 22.1,
            rev_growth_pct: 35.1,
            operating_margin_pct: 22.8,
            debt_to_equity_ratio: 0.25,
            dividend_yield_pct: 0.12,
            composite_score: 8.4,
            value_band: 'Fair',
            active_signal_strategy: 'momentum_breakout',
          },
        ],
        error: null,
      },
      market_catalysts: {
        data: [
          {
            symbol: 'ASELS.IS',
            category: 'KAP',
            title: 'Yeni savunma sanayi sipariş sözleşmesi',
            ai_verdict: 'Bullish',
            impact_score: 8.5,
            published_at: '2026-12-14T10:00:00Z',
          },
        ],
        error: null,
      },
    });

    const freeRes = await executeCopilotTool('get_ticker_deep_dive', { symbols: ['ASELS'] }, {
      userSupabase: makeMockSupabase({}),
      publicSupabase: publicDb,
      isProUnlocked: false,
    });
    assert.equal(freeRes.ok, true);
    assert.equal(freeRes.data.tickers[0].volRatio, 1.55);
    assert.equal(freeRes.data.tickers[0].recentCatalysts.length, 1);
    assert.equal(freeRes.data.tickers[0].activeSignal, 'PRO_LOCKED');
    assert.equal(freeRes.verifiedTickers.ASELS, 'ASELS');
  });

  it('5. returns market regimes cleanly from get_market_regime_benchmarks', async () => {
    const publicDb = makeMockSupabase({
      market_regime: {
        data: [
          { market: 'US', date: '2026-12-15', regime: 'bearish', index_close: 585.2 },
          { market: 'BIST', date: '2026-12-15', regime: 'bearish', index_close: 9850 },
        ],
        error: null,
      },
    });
    const res = await executeCopilotTool('get_market_regime_benchmarks', {}, {
      userSupabase: makeMockSupabase({}),
      publicSupabase: publicDb,
      isProUnlocked: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.regimes.length, 2);
  });

  it('6. runs multi-turn tool loop (signal call -> final grounded response with verifiedTickers)', async () => {
    let callCount = 0;
    const mockFetch = async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ functionCall: { name: 'get_ticker_deep_dive', args: { symbols: ['ABBV'] } } }],
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [{ text: '**ABBV** has VolRatio 1.42x and is ABOVE_EMA200.' }],
              },
            },
          ],
        }),
      };
    };

    const publicDb = makeMockSupabase({
      v_asset_screener: {
        data: [{ asset_id: 'a-abbv', symbol: 'ABBV', market: 'US', currency: 'USD', latest_price: 282, ema_200: 260, volume_ratio: 1.42, composite_score: 6.8 }],
        error: null,
      },
      market_catalysts: { data: [], error: null },
    });

    const out = await runCopilotV3Loop({
      apiKey: 'test-key',
      models: ['gemini-3.1-flash-lite'],
      messages: [
        { role: 'user', content: 'What should I do with my $124 US capital?' },
        { role: 'assistant', content: 'Top signal: ABBV.' },
        { role: 'user', content: 'What about ABBV volume and EMA200?' },
      ],
      isEn: true,
      toolCtx: { userSupabase: makeMockSupabase({}), publicSupabase: publicDb, isProUnlocked: true },
      fetchImpl: mockFetch,
    });

    assert.equal(out.roundsUsed, 1);
    assert.deepEqual(out.toolsExecuted, ['get_ticker_deep_dive']);
    assert.equal(out.verifiedTickers.ABBV, 'ABBV');
    assert.ok(out.text.includes('1.42x'));
  });

  it('7. handles tool-free follow-up answer cleanly with zero tool rounds', async () => {
    const mockFetch = async () => ({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'EMA200 is the 200-day exponential moving average.' }] } }],
      }),
    });

    const out = await runCopilotV3Loop({
      apiKey: 'test-key',
      models: ['gemini-3.1-flash-lite'],
      messages: [{ role: 'user', content: 'What does EMA200 mean?' }],
      isEn: true,
      toolCtx: { userSupabase: makeMockSupabase({}), publicSupabase: makeMockSupabase({}), isProUnlocked: false },
      fetchImpl: mockFetch,
    });

    assert.equal(out.roundsUsed, 0);
    assert.deepEqual(out.toolsExecuted, []);
    assert.ok(out.text.includes('200-day'));
  });

  it('8. handles tool database error gracefully without crashing (instructs model not to guess)', async () => {
    const failingDb = makeMockSupabase({
      market_regime: { data: null, error: { message: 'connection reset' } },
    });
    const res = await executeCopilotTool('get_market_regime_benchmarks', {}, {
      userSupabase: makeMockSupabase({}),
      publicSupabase: failingDb,
      isProUnlocked: false,
    });
    assert.equal(res.ok, false);
    assert.ok(res.data.error.includes('Data temporarily unavailable'));
    assert.ok(res.data.error.includes('Do not guess'));
  });

  it('9. never substitutes entry price when live price is missing in Risk Desk summary', async () => {
    const userDb = makeMockSupabase({
      portfolio_positions: {
        data: [
          {
            asset_id: 'a-noprice',
            quantity: 10,
            avg_entry_price: 200,
            entry_date: '2026-10-01',
            stop_loss: 185,
            target_price: 230,
            bucket: 'swing',
            assets: { symbol: 'NOPX.IS', market: 'BIST', currency: 'TRY', sector: 'Industrials' },
          },
        ],
        error: null,
      },
      portfolio_transfers: { data: [], error: null },
      portfolio_orders: { data: [], error: null },
    });
    const publicDb = makeMockSupabase({
      v_asset_screener: { data: [], error: null },
    });

    const res = await executeCopilotTool('get_portfolio_risk_summary', {}, {
      userSupabase: userDb,
      publicSupabase: publicDb,
      isProUnlocked: true,
      usdTryRate: 35,
    });
    assert.equal(res.ok, true);
    assert.equal(res.data.positions[0].livePrice, null);
    assert.equal(res.data.positions[0].priceUnavailable, true);
    assert.equal(res.data.riskDesk.priceUnavailableCount, 1);
    assert.deepEqual(res.data.riskDesk.priceUnavailableSymbols, ['NOPX']);
    assert.deepEqual(res.data.riskDesk.riskCoverage, {
      pricedPositions: 0,
      unpricedPositions: 1,
      isPartial: true,
    });
    assert.equal(res.data.riskDesk.totalRiskAtStopsTry, 0);
  });

  it('10. falls back to second model when first model fetch times out/throws', async () => {
    let attempts = 0;
    const mockFetch = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('simulated timeout');
      return {
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Fallback model succeeded.' }] } }],
        }),
      };
    };

    const out = await runCopilotV3Loop({
      apiKey: 'test-key',
      models: ['gemini-3.1-flash-lite', 'gemini-3.5-flash'],
      messages: [{ role: 'user', content: 'Explain RSI' }],
      isEn: true,
      toolCtx: { userSupabase: makeMockSupabase({}), publicSupabase: makeMockSupabase({}), isProUnlocked: false },
      fetchImpl: mockFetch,
    });

    assert.equal(attempts, 2);
    assert.equal(out.text, 'Fallback model succeeded.');
  });

  it('11. gates Tool #5 (get_superinvestor_picks) for FREE (top 5, null scores) vs PRO (full scores) and uses TTL cache', async () => {
    clearSuperinvestorToolCache();
    let fundQueryCount = 0;
    const makeNvdaRow = (i) => ({
      asset_id: `id-nv-${i}`,
      data: {
        keyData: {
          roePct: 110,
          debtToEquityRatio: 0.14,
          revenueGrowthPct: 90,
          earningsGrowthPct: 100,
          forwardPE: 18,
          operatingMarginPct: 60,
          dividendYield: 0.4,
          freeCashflow: 50e9,
          pegRatio: 0.7,
        },
        annualFinancials: [
          { date: '2022-01-31', sales: 20e9, netIncome: 4e9 },
          { date: '2023-01-31', sales: 40e9, netIncome: 12e9, salesGrowth: 100, netIncomeGrowth: 200 },
          { date: '2024-01-31', sales: 80e9, netIncome: 30e9, salesGrowth: 100, netIncomeGrowth: 150 },
          { date: '2025-01-31', sales: 140e9, netIncome: 65e9, salesGrowth: 75, netIncomeGrowth: 116 },
        ],
      },
      assets: { id: `id-nv-${i}`, symbol: `NV${i}`, name: `NV Corp ${i}`, market: 'US', currency: 'USD', sector: 'Technology', is_active: true },
    });

    const publicDb = {
      from(table) {
        if (table === 'asset_fundamentals') fundQueryCount += 1;
        const resp =
          table === 'asset_fundamentals'
            ? { data: Array.from({ length: 7 }, (_, i) => makeNvdaRow(i)), error: null }
            : { data: Array.from({ length: 7 }, (_, i) => ({ asset_id: `id-nv-${i}`, latest_price: 150, composite_score: 9.1 })), error: null };
        const chain = {
          select() { return chain; },
          eq() { return chain; },
          in() { return chain; },
          limit() { return Promise.resolve(resp); },
        };
        return chain;
      },
    };

    // FREE user: top 5, scores strictly null
    const freeRes = await executeCopilotTool('get_superinvestor_picks', { market: 'US', strategy: 'garp_conviction' }, {
      userSupabase: makeMockSupabase({}),
      publicSupabase: publicDb,
      isProUnlocked: false,
      now: new Date('2026-12-15T12:00:00Z'),
    });
    assert.equal(freeRes.ok, true);
    assert.equal(freeRes.data.strategies[0].scoreLocked, true);
    assert.equal(freeRes.data.strategies[0].topPicks.length, 5);
    assert.equal(freeRes.data.strategies[0].lockedRowCount, 2);
    assert.equal(freeRes.data.strategies[0].topPicks[0].compositeScore, null);
    assert.equal(fundQueryCount, 1);

    // PRO user within 5-min TTL: hits cache (fundQueryCount stays 1!) and unlocks all 7 with real scores
    const proRes = await executeCopilotTool('get_superinvestor_picks', { market: 'US', strategy: 'garp_conviction' }, {
      userSupabase: makeMockSupabase({}),
      publicSupabase: publicDb,
      isProUnlocked: true,
      now: new Date('2026-12-15T12:02:00Z'),
    });
    assert.equal(proRes.ok, true);
    assert.equal(fundQueryCount, 1);
    assert.equal(proRes.data.strategies[0].scoreLocked, false);
    assert.equal(proRes.data.strategies[0].topPicks.length, 7);
    assert.equal(proRes.data.strategies[0].topPicks[0].compositeScore, 9.1);
    assert.equal(proRes.verifiedTickers.NV0, 'NV0');
  });

  it('12. computes Tool #6 (get_dividend_calendar) projected income separated by TRY/USD and handles missing payment_date', async () => {
    const userDb = makeMockSupabase({
      portfolio_positions: {
        data: [
          { asset_id: 'a-tuprs', quantity: 100, bucket: 'dividend', assets: { symbol: 'TUPRS.IS', market: 'BIST', currency: 'TRY' } },
          { asset_id: 'a-agnc', quantity: 50, bucket: 'core', assets: { symbol: 'AGNC', market: 'US', currency: 'USD' } },
        ],
        error: null,
      },
    });
    const publicDb = makeMockSupabase({
      asset_dividends: {
        data: [
          { asset_id: 'a-tuprs', symbol: 'TUPRS.IS', ex_date: '2026-12-28', payment_date: null, amount: 12.0, net_amount: 10.2, currency: 'TRY', yield_pct: 8.5, is_confirmed: true },
          { asset_id: 'a-agnc', symbol: 'AGNC', ex_date: '2026-12-30', payment_date: '2027-01-10', amount: 0.12, net_amount: null, currency: 'USD', yield_pct: 18.5, is_confirmed: true },
        ],
        error: null,
      },
    });

    const res = await executeCopilotTool('get_dividend_calendar', { market: 'ALL', days_ahead: 90, holdings_only: true }, {
      userSupabase: userDb,
      publicSupabase: publicDb,
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });

    assert.equal(res.ok, true);
    assert.equal(res.data.eventCount, 2);
    assert.equal(res.data.estimatedProjectedTotalsByCurrency.TRY, 1020); // 100 * 10.2 net
    assert.equal(res.data.estimatedProjectedTotalsByCurrency.USD, 6); // 50 * 0.12
    assert.equal(res.data.events[0].paymentDate, 'TBD');
    assert.equal(res.data.events[0].isDividendOrCoreBucket, true);
    assert.equal(res.verifiedTickers.TUPRS, 'TUPRS');
    assert.equal(res.verifiedTickers.AGNC, 'AGNC');
  });

  it('13. treats BIST PAY_DATE_INFERRED net dividends (e.g. BIMAS) as confirmed while keeping true estimates unconfirmed', async () => {
    const userDb = makeMockSupabase({
      portfolio_positions: {
        data: [
          { asset_id: 'a-bimas', quantity: 6, bucket: 'swing', assets: { symbol: 'BIMAS.IS', market: 'BIST', currency: 'TRY' } },
          { asset_id: 'a-est', quantity: 10, bucket: 'core', assets: { symbol: 'ESTIM.IS', market: 'BIST', currency: 'TRY' } },
        ],
        error: null,
      },
    });
    const publicDb = makeMockSupabase({
      asset_dividends: {
        data: [
          {
            asset_id: 'a-bimas',
            symbol: 'BIMAS.IS',
            ex_date: '2026-12-16',
            payment_date: '2026-12-18',
            amount: 0,
            net_amount: 2.125,
            currency: 'TRY',
            yield_pct: null,
            is_confirmed: false,
            source: 'TEMETTUHISSELERI_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
          },
          {
            asset_id: 'a-est',
            symbol: 'ESTIM.IS',
            ex_date: '2026-12-20',
            payment_date: null,
            amount: 1.5,
            net_amount: null,
            currency: 'TRY',
            yield_pct: null,
            is_confirmed: false,
            source: 'YAHOO_ESTIMATE',
          },
        ],
        error: null,
      },
    });

    const res = await executeCopilotTool('get_dividend_calendar', { market: 'BIST', days_ahead: 90, holdings_only: true }, {
      userSupabase: userDb,
      publicSupabase: publicDb,
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });

    assert.equal(res.ok, true);
    const bimas = res.data.events.find((e) => e.symbol === 'BIMAS');
    const est = res.data.events.find((e) => e.symbol === 'ESTIM');
    assert.equal(bimas.isConfirmed, true);
    assert.equal(bimas.confirmationStatus, 'CONFIRMED_PAY_DATE_T2_INFERRED');
    assert.equal(bimas.estimatedProjectedIncome, 12.75);
    assert.equal(est.isConfirmed, false);
    assert.equal(est.confirmationStatus, 'UNCONFIRMED_ESTIMATE');
  });

  it('14. screens full US universe via Tool #7 (screen_assets) separating max_share_price vs budget/currency, excluding SLG & ADR outliers', async () => {
    const publicDb = makeMockSupabase({
      v_asset_screener: {
        data: [
          { symbol: 'HMC', name: 'Honda Motor', asset_class: 'stock', market: 'US', currency: 'USD', sector: 'Auto', latest_price: 33.95, ema_200: 30, rsi_14: 50.4, volume_ratio: 1.0, pe_ratio: 9.0, dividend_yield_pct: 204.44, composite_score: 2.3 },
          { symbol: 'SLG', name: 'SL Green Realty', asset_class: 'stock', market: 'US', currency: 'USD', sector: 'Real Estate', latest_price: 65.0, ema_200: 60, rsi_14: 50.0, volume_ratio: 1.0, pe_ratio: 15.0, dividend_yield_pct: 5.0, composite_score: 5.0 },
          { symbol: 'AGNC', name: 'AGNC Investment Corp.', asset_class: 'stock', market: 'US', currency: 'USD', sector: 'Real Estate', latest_price: 8.05, ema_200: 9.68, rsi_14: 47.4, volume_ratio: 1.1, pe_ratio: 6.2, dividend_yield_pct: 18.51, composite_score: 3.3 },
          { symbol: 'O', name: 'Realty Income', asset_class: 'stock', market: 'US', currency: 'USD', sector: 'Real Estate', latest_price: 55.0, ema_200: 54.0, rsi_14: 49.0, volume_ratio: 0.95, pe_ratio: 42.0, dividend_yield_pct: 5.75, composite_score: 6.1 },
          { symbol: 'MAIN', name: 'Main Street Capital', asset_class: 'stock', market: 'US', currency: 'USD', sector: 'Financials', latest_price: 52.0, ema_200: 49.0, rsi_14: 55.0, volume_ratio: 1.2, pe_ratio: 10.5, dividend_yield_pct: 7.4, composite_score: 7.2 },
          { symbol: 'TUPRS.IS', name: 'Tupras', asset_class: 'stock', market: 'BIST', currency: 'TRY', sector: 'Energy', latest_price: 322.0, ema_200: 290.0, rsi_14: 55.0, volume_ratio: 1.1, pe_ratio: 8.0, dividend_yield_pct: 8.5, composite_score: 7.8 },
        ],
        error: null,
      },
    });

    // 1. Price ceiling only (max_share_price) -> budgetFit must be null (no fabricated share count)
    const ceilingRes = await executeCopilotTool(
      'screen_assets',
      { market: 'US', monthly_dividends_only: true, max_share_price: 124, sort_by: 'dividend_yield_pct', limit: 10 },
      { userSupabase: makeMockSupabase({}), publicSupabase: publicDb, isProUnlocked: true }
    );
    assert.equal(ceilingRes.ok, true);
    assert.equal(ceilingRes.data.matchCount, 3);
    assert.equal(ceilingRes.data.matches.some((m) => m.symbol === 'HMC' || m.symbol === 'SLG'), false);
    const agncCeiling = ceilingRes.data.matches.find((m) => m.symbol === 'AGNC');
    assert.equal(agncCeiling.payoutFrequency, 'KNOWN_MONTHLY_PAYER');
    assert.equal(agncCeiling.budgetFit, null);

    // 2. Explicit USD budget -> computes wholeShares for USD assets & flags currencyMismatch for TRY assets
    const budgetRes = await executeCopilotTool(
      'screen_assets',
      { market: 'ALL', budget: 124, budget_currency: 'USD', sort_by: 'composite_score', limit: 10 },
      { userSupabase: makeMockSupabase({}), publicSupabase: publicDb, isProUnlocked: true }
    );
    assert.equal(budgetRes.ok, true);
    const agncBudget = budgetRes.data.matches.find((m) => m.symbol === 'AGNC');
    const tuprsBudget = budgetRes.data.matches.find((m) => m.symbol === 'TUPRS');
    assert.equal(agncBudget.budgetFit.wholeShares, 15); // floor(124 / 8.05) = 15
    assert.equal(tuprsBudget.budgetFit.currencyMismatch, true);
    assert.equal(tuprsBudget.budgetFit.wholeShares, null);
  });
});
