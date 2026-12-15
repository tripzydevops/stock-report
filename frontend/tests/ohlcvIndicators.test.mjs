import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeLatestIndicators } from '../src/lib/ohlcvIndicators.ts';

function makeBars(count, basePrice = 100) {
  const bars = [];
  const start = new Date('2025-01-02T00:00:00Z');
  for (let i = 0; i < count; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    const close = basePrice + i * 0.25;
    bars.push({
      date: d.toISOString().slice(0, 10),
      open: close - 0.5,
      high: close + 1.0,
      low: close - 1.0,
      close,
      volume: 100000 + (i === count - 1 ? 50000 : 0),
    });
  }
  return bars;
}

describe('computeLatestIndicators', () => {
  it('returns null ema_200 when fewer than 200 bars exist (100 bars)', () => {
    const ind = computeLatestIndicators(makeBars(100));
    assert.ok(ind);
    assert.equal(ind.ema_200, null);
    assert.notEqual(ind.ema_50, null);
    assert.notEqual(ind.ema_20, null);
    assert.notEqual(ind.volume_ratio, null);
  });

  it('returns null volume_ratio and ema_200 when fewer than 20 bars exist (10 bars)', () => {
    const ind = computeLatestIndicators(makeBars(10));
    assert.ok(ind);
    assert.equal(ind.ema_200, null);
    assert.equal(ind.ema_20, null);
    assert.equal(ind.volume_ratio, null);
  });

  it('computes ema_200, rsi_14, and volume_ratio when >= 200 bars exist (250 bars)', () => {
    const ind = computeLatestIndicators(makeBars(250));
    assert.ok(ind);
    assert.notEqual(ind.ema_200, null);
    assert.notEqual(ind.ema_50, null);
    assert.notEqual(ind.rsi_14, null);
    assert.notEqual(ind.atr_14, null);
    assert.ok(ind.volume_ratio > 1.4 && ind.volume_ratio < 1.55);
  });
});
