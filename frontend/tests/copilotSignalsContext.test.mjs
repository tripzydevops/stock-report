import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldFetchActiveSignals,
  computeEstimatedCashByCurrency,
  formatActiveSignalsContext,
} from '../src/lib/copilotSignalsContext.ts';

describe('copilotSignalsContext', () => {
  it('detects US capital deployment query and filters to US market', () => {
    const res = shouldFetchActiveSignals('What should I do with my US capital?');
    assert.equal(res.shouldFetch, true);
    assert.equal(res.marketFilter, 'US');
  });

  it('computes estimated cash per currency using transfer_type and filled orders', () => {
    const cash = computeEstimatedCashByCurrency(
      [
        { transfer_type: 'DEPOSIT', amount: 124, currency: 'USD' },
        { transfer_type: 'DEPOSIT', amount: 10000, currency: 'TRY' },
        { transfer_type: 'WITHDRAWAL', amount: 2000, currency: 'TRY' },
        { transfer_type: 'FEE', amount: 50, currency: 'TRY' },
      ],
      [
        { side: 'BUY', status: 'Filled', total_amount: 5000, currency: 'TRY' },
        { side: 'BUY', status: 'Canceled', total_amount: 9999, currency: 'USD' },
      ]
    );
    assert.equal(cash.USD, 124);
    assert.equal(cash.TRY, 2950);
  });

  it('includes open US signals with pre-computed whole and fractional share counts for Pro users', () => {
    const signals = [
      {
        asset_id: 'a-us-1',
        strategy: 'Momentum Breakout',
        signal_date: '2026-12-14',
        entry_price: 25.0,
        stop_loss: 22.5,
        target_1: 30.0,
        confidence_score: 88,
        assets: { symbol: 'SOFI', market: 'US', currency: 'USD' },
      },
      {
        asset_id: 'a-bist-1',
        strategy: 'Trend Pullback',
        signal_date: '2026-12-14',
        entry_price: 300.0,
        stop_loss: 280.0,
        target_1: 340.0,
        confidence_score: 90,
        assets: { symbol: 'THYAO.IS', market: 'BIST', currency: 'TRY' },
      },
    ];
    const metrics = new Map([
      ['a-us-1', { asset_id: 'a-us-1', latest_price: 24.8, rsi_14: 58.2, volume_ratio: 1.45, composite_score: 7.8 }],
    ]);
    const block = formatActiveSignalsContext({
      signals,
      screenerByAssetId: metrics,
      estimatedCashByCcy: { USD: 124 },
      marketFilter: 'US',
      isProUnlocked: true,
    });

    assert.ok(block);
    assert.ok(block.includes('SOFI (US, Momentum Breakout'));
    assert.ok(!block.includes('THYAO'));
    assert.ok(block.includes('wholeShares=5')); // floor(124 / 24.8) = 5
    assert.ok(block.includes('fractional=5.00'));
  });

  it('does not leak Pro trade signals to FREE users', () => {
    const signals = [
      {
        asset_id: 'a-us-1',
        strategy: 'Momentum Breakout',
        signal_date: '2026-12-14',
        entry_price: 25.0,
        stop_loss: 22.5,
        target_1: 30.0,
        confidence_score: 88,
        assets: { symbol: 'SOFI', market: 'US', currency: 'USD' },
      },
    ];
    const block = formatActiveSignalsContext({
      signals,
      screenerByAssetId: new Map(),
      estimatedCashByCcy: { USD: 124 },
      marketFilter: 'US',
      isProUnlocked: false,
    });

    assert.ok(block);
    assert.ok(!block.includes('SOFI'));
    assert.ok(block.includes('Pro feature'));
  });

  it('never substitutes stale entry_price as live price when screener row is missing, and includes ageDays', () => {
    const signals = [
      {
        asset_id: 'a-missing',
        strategy: 'Trend Pullback',
        signal_date: '2026-12-10',
        entry_price: 50.0,
        stop_loss: 45.0,
        target_1: 60.0,
        confidence_score: 80,
        assets: { symbol: 'ABCD', market: 'US', currency: 'USD' },
      },
    ];
    const block = formatActiveSignalsContext({
      signals,
      screenerByAssetId: new Map(),
      estimatedCashByCcy: { USD: 124 },
      marketFilter: 'US',
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });

    assert.ok(block);
    assert.ok(block.includes('age=5d'));
    assert.ok(block.includes('live=N/A USD'));
    assert.ok(block.includes('Budget fit: N/A (live price unavailable)'));
    assert.ok(!block.includes('wholeShares='));
  });

  it('blends confidence and freshness and deduplicates repeated tickers', () => {
    const signals = [
      {
        asset_id: 'a-old-hi',
        strategy: 'connors_rsi-2_rebound',
        signal_date: '2026-12-02', // 13d old -> 82 - 26 = 56
        entry_price: 50,
        stop_loss: 45,
        target_1: 60,
        confidence_score: 82,
        assets: { symbol: 'OLD1', market: 'US', currency: 'USD' },
      },
      {
        asset_id: 'a-fresh-mid',
        strategy: 'momentum_breakout',
        signal_date: '2026-12-13', // 2d old -> 68 - 4 = 64 (beats OLD1)
        entry_price: 100,
        stop_loss: 95,
        target_1: 112,
        confidence_score: 68,
        assets: { symbol: 'FRSH', market: 'US', currency: 'USD' },
      },
      {
        asset_id: 'a-fresh-mid',
        strategy: 'volatility_squeeze',
        signal_date: '2026-12-13', // duplicate ticker, lower confidence -> deduped
        entry_price: 100,
        stop_loss: 94,
        target_1: 115,
        confidence_score: 60,
        assets: { symbol: 'FRSH', market: 'US', currency: 'USD' },
      },
      {
        asset_id: 'a-fresh-hi',
        strategy: 'connors_rsi-2_rebound',
        signal_date: '2026-12-14', // 1d old -> 82 - 2 = 80 (ranks #1)
        entry_price: 80,
        stop_loss: 75,
        target_1: 90,
        confidence_score: 82,
        assets: { symbol: 'BEST', market: 'US', currency: 'USD' },
      },
    ];
    const block = formatActiveSignalsContext({
      signals,
      screenerByAssetId: new Map(),
      estimatedCashByCcy: { USD: 124 },
      marketFilter: 'US',
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });

    assert.ok(block);
    assert.ok(block.indexOf('BEST') < block.indexOf('FRSH'));
    assert.ok(block.indexOf('FRSH') < block.indexOf('OLD1'));
    assert.equal(block.match(/FRSH/g)?.length, 1);
  });

  it('scopes dedupe key by market:symbol and ranks missing confidence below real scores', () => {
    const signals = [
      {
        asset_id: 'a-us-same',
        strategy: 'momentum_breakout',
        signal_date: '2026-12-14',
        entry_price: 50,
        stop_loss: 45,
        target_1: 60,
        confidence_score: 45,
        assets: { symbol: 'TEST', market: 'US', currency: 'USD' },
      },
      {
        asset_id: 'a-bist-same',
        strategy: 'momentum_breakout',
        signal_date: '2026-12-14',
        entry_price: 50,
        stop_loss: 45,
        target_1: 60,
        confidence_score: null,
        assets: { symbol: 'TEST.IS', market: 'BIST', currency: 'TRY' },
      },
    ];
    const block = formatActiveSignalsContext({
      signals,
      screenerByAssetId: new Map(),
      estimatedCashByCcy: { USD: 124, TRY: 1000 },
      marketFilter: 'ALL',
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });

    assert.ok(block);
    assert.ok(block.includes('TEST (US,'));
    assert.ok(block.includes('TEST (BIST,'));
    assert.ok(block.indexOf('TEST (US,') < block.indexOf('TEST (BIST,'));
  });

  it('re-triggers active signals on follow-up volume/EMA questions and includes VolRatio + EMA200 trend', () => {
    const prior = [
      { role: 'user', content: 'What should I do with my $124 US capital?' },
      { role: 'assistant', content: 'Here is the evaluation of your active trade signals: ABBV, RMD, MDLZ.' },
    ];
    const intent = shouldFetchActiveSignals('What about their volume?', prior);
    assert.equal(intent.shouldFetch, true);
    assert.equal(intent.marketFilter, 'US');

    const signals = [
      {
        asset_id: 'a-abbv',
        strategy: 'trend_pullback',
        signal_date: '2026-12-14',
        entry_price: 280,
        stop_loss: 274.81,
        target_1: 300,
        confidence_score: 75,
        assets: { symbol: 'ABBV', market: 'US', currency: 'USD' },
      },
    ];
    const metrics = new Map([
      ['a-abbv', { asset_id: 'a-abbv', latest_price: 282, rsi_14: 43.5, ema_200: 260, volume_ratio: 1.42, composite_score: 6.8 }],
    ]);
    const block = formatActiveSignalsContext({
      signals,
      screenerByAssetId: metrics,
      estimatedCashByCcy: { USD: 124 },
      marketFilter: 'US',
      isProUnlocked: true,
      now: new Date('2026-12-15T12:00:00Z'),
    });

    assert.ok(block);
    assert.ok(block.includes('trend=ABOVE_EMA200'));
    assert.ok(block.includes('VolRatio=1.42x'));
  });
});
