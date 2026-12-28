import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSupportResistanceLevels } from '../supportResistanceEngine.ts';

function makeDate(dayIndex) {
  const d = new Date(Date.UTC(2026, 0, 1 + dayIndex));
  return d.toISOString().slice(0, 10);
}

function makeWaveSeries(length = 70, lastClose = 100) {
  // Deterministic oscillating wave with clear swing highs near 110 & 120 and swing lows near 90 & 80
  const bars = [];
  for (let i = 0; i < length; i++) {
    let close = 100;
    if (i === 10) close = 80;
    else if (i === 20) close = 110;
    else if (i === 30) close = 90;
    else if (i === 40) close = 110.4; // Near 110 -> should cluster with i=20!
    else if (i === 50) close = 90.3;  // Near 90 -> should cluster with i=30!
    else if (i === 58) close = 120;
    else if (i === length - 1) close = lastClose;
    else close = 100 + Math.sin(i * 0.5) * 2;

    bars.push({
      date: makeDate(i),
      open: close - 0.5,
      high: close + 1.0,
      low: close - 1.0,
      close,
      volume: 100_000,
    });
  }
  return bars;
}

test('computeSupportResistanceLevels clusters nearby pivots and orders S1/S2 and R1/R2 deterministically', () => {
  const bars = makeWaveSeries(70, 100);
  const res1 = computeSupportResistanceLevels(bars);
  const res2 = computeSupportResistanceLevels([...bars].reverse()); // Shuffled order -> identical output

  assert.equal(res1.insufficientHistory, false);
  assert.deepEqual(res1, res2, 'Must be 100% deterministic regardless of input bar order');

  // Supports below 100: S1 (~89.15) > S2 (~79.0)
  assert.equal(res1.supports.length, 2);
  assert.equal(res1.supports[0].label, 'S1');
  assert.equal(res1.supports[1].label, 'S2');
  assert.ok(res1.supports[0].price > res1.supports[1].price);
  assert.ok(res1.supports[0].distancePct < 0);
  assert.equal(res1.supports[0].touches, 2, 'Two lows near 90 should merge into 1 cluster with 2 touches');

  // Resistances above 100: R1 (~111.2) < R2 (~121.0)
  assert.equal(res1.resistances.length, 2);
  assert.equal(res1.resistances[0].label, 'R1');
  assert.equal(res1.resistances[1].label, 'R2');
  assert.ok(res1.resistances[0].price < res1.resistances[1].price);
  assert.ok(res1.resistances[0].distancePct > 0);
  assert.equal(res1.resistances[0].touches, 2, 'Two highs near 110 should merge into 1 cluster with 2 touches');
});

test('computeSupportResistanceLevels handles edge cases: new 52W high, short history, flat prices', () => {
  // 1. Price at new high (135) -> zero resistance levels invented
  const breakoutBars = makeWaveSeries(70, 135);
  const highRes = computeSupportResistanceLevels(breakoutBars);
  assert.equal(highRes.resistances.length, 0, 'Must never invent resistance above a new high');
  assert.ok(highRes.supports.length > 0);

  // 2. Short history (< 30 bars) -> insufficientHistory = true, empty levels
  const shortBars = makeWaveSeries(15, 100);
  const shortRes = computeSupportResistanceLevels(shortBars);
  assert.equal(shortRes.insufficientHistory, true);
  assert.equal(shortRes.supports.length, 0);
  assert.equal(shortRes.resistances.length, 0);

  // 3. Flat prices (no swing highs or lows) -> empty levels, no NaN
  const flatBars = Array.from({ length: 50 }, (_, i) => ({
    date: makeDate(i),
    open: 50,
    high: 50,
    low: 50,
    close: 50,
    volume: 1000,
  }));
  const flatRes = computeSupportResistanceLevels(flatBars);
  assert.equal(flatRes.insufficientHistory, false);
  assert.equal(flatRes.supports.length, 0);
  assert.equal(flatRes.resistances.length, 0);

  // 4. Null / zero volume -> falls back cleanly to touch count + recency with finite scores (no NaN)
  const zeroVolBars = makeWaveSeries(70, 100).map((b) => ({ ...b, volume: null }));
  const zvRes = computeSupportResistanceLevels(zeroVolBars);
  assert.equal(zvRes.supports.length, 2);
  assert.equal(zvRes.resistances.length, 2);
  assert.ok(Number.isFinite(zvRes.supports[0].score));
  assert.ok(Number.isFinite(zvRes.resistances[0].score));
});
