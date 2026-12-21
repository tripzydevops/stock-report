import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  resolveCanonicalStockSymbol,
  buildStockDetailHref,
  parseStockSymbol,
  pickBestCandidateRow,
  scoreToLetterGrade,
  countActiveScreenerFilters,
} from '../stockWorkspaceHelpers.ts';

describe('stockWorkspaceHelpers', () => {
  describe('resolveCanonicalStockSymbol', () => {
    it('preserves US tickers and share-class dots/dashes', () => {
      assert.equal(resolveCanonicalStockSymbol('KO'), 'KO');
      assert.equal(resolveCanonicalStockSymbol(' brk.b ', 'US'), 'BRK.B');
      assert.equal(resolveCanonicalStockSymbol('BF-B', 'US'), 'BF-B');
    });

    it('ensures .IS suffix for BIST tickers without duplicating it', () => {
      assert.equal(resolveCanonicalStockSymbol('ASELS', 'BIST'), 'ASELS.IS');
      assert.equal(resolveCanonicalStockSymbol('THYAO.IS', 'BIST'), 'THYAO.IS');
      assert.equal(resolveCanonicalStockSymbol('thyao.is'), 'THYAO.IS');
    });
  });

  describe('buildStockDetailHref', () => {
    it('builds URL-encoded /stock/[symbol]?from= links', () => {
      assert.equal(buildStockDetailHref('KO', 'screener', 'US'), '/stock/KO?from=screener');
      assert.equal(buildStockDetailHref('ASELS', 'portfolio', 'BIST'), '/stock/ASELS.IS?from=portfolio');
      assert.equal(buildStockDetailHref('BRK.B'), '/stock/BRK.B?from=screener');
    });
  });

  describe('scoreToLetterGrade', () => {
    it('maps score boundaries to letter grades and handles null/NaN safely', () => {
      assert.deepEqual(scoreToLetterGrade(90), { grade: 'A+', tone: 'emerald' });
      assert.deepEqual(scoreToLetterGrade(85), { grade: 'A+', tone: 'emerald' });
      assert.deepEqual(scoreToLetterGrade(75), { grade: 'A', tone: 'emerald' });
      assert.deepEqual(scoreToLetterGrade(68), { grade: 'B+', tone: 'sky' });
      assert.deepEqual(scoreToLetterGrade(60), { grade: 'B', tone: 'sky' });
      assert.deepEqual(scoreToLetterGrade(52), { grade: 'C+', tone: 'amber' });
      assert.deepEqual(scoreToLetterGrade(45), { grade: 'C', tone: 'amber' });
      assert.deepEqual(scoreToLetterGrade(35), { grade: 'D', tone: 'rose' });
      assert.deepEqual(scoreToLetterGrade(20), { grade: 'F', tone: 'rose' });
      assert.deepEqual(scoreToLetterGrade(null), { grade: '—', tone: 'slate' });
      assert.deepEqual(scoreToLetterGrade(undefined), { grade: '—', tone: 'slate' });
      assert.deepEqual(scoreToLetterGrade(NaN), { grade: '—', tone: 'slate' });
    });
  });

  describe('countActiveScreenerFilters', () => {
    it('counts non-default preset, search text, and non-empty range filters', () => {
      assert.equal(countActiveScreenerFilters(null), 0);
      assert.equal(
        countActiveScreenerFilters({
          preset: 'none',
          search: '   ',
          filters: { peMin: '', peMax: '', sector: '' },
        }),
        0
      );
      assert.equal(
        countActiveScreenerFilters({
          preset: 'high_growth',
          search: 'ko',
          filters: { peMin: '10', peMax: '', divYieldMin: '2', sector: 'Consumer Staples' },
        }),
        5
      );
    });
  });

  describe('parseStockSymbol', () => {
    it('accepts valid US, share-class, BIST, lowercase, whitespace-padded, and 16-char symbols', () => {
      for (const input of ['BRK.B', 'BF-B', 'ASELS.IS', ' ko ', 'sasa.is', 'A'.repeat(16)]) {
        const res = parseStockSymbol(input);
        assert.equal(res.ok, true, `Expected ${input} to be valid`);
      }
      const padded = parseStockSymbol(' ko ');
      assert.equal(padded.ok, true);
      if (padded.ok) {
        assert.equal(padded.rawSymbol, 'KO');
        assert.equal(padded.cleanSymbol, 'KO');
        assert.equal(padded.hasIsSuffix, false);
      }
    });

    it('rejects malformed, empty, whitespace-only, non-string, and 17-char symbols', () => {
      for (const input of ['KO,PEP', 'A)B', '', '   ', '.IS', null, undefined, 'A'.repeat(17)]) {
        assert.deepEqual(parseStockSymbol(input), { ok: false }, `Expected ${String(input)} to be rejected`);
      }
    });

    it('returns deterministic candidate arrays in stable order', () => {
      const asels = parseStockSymbol('ASELS.IS');
      assert.equal(asels.ok, true);
      if (asels.ok) assert.deepEqual(asels.candidates, ['ASELS.IS', 'ASELS']);

      const sasaIs = parseStockSymbol('sasa.is');
      assert.equal(sasaIs.ok, true);
      if (sasaIs.ok) assert.deepEqual(sasaIs.candidates, ['SASA.IS', 'SASA']);

      const sasaBare = parseStockSymbol('SASA');
      assert.equal(sasaBare.ok, true);
      if (sasaBare.ok) assert.deepEqual(sasaBare.candidates, ['SASA', 'SASA.IS']);

      const ko = parseStockSymbol('KO');
      assert.equal(ko.ok, true);
      if (ko.ok) assert.deepEqual(ko.candidates, ['KO', 'KO.IS']);

      const brkb = parseStockSymbol('BRK.B');
      assert.equal(brkb.ok, true);
      if (brkb.ok) assert.deepEqual(brkb.candidates, ['BRK.B']);
    });
  });

  describe('pickBestCandidateRow', () => {
    it('picks KO ahead of KO.IS regardless of row order', () => {
      const cands = ['KO', 'KO.IS'];
      assert.deepEqual(
        pickBestCandidateRow([{ symbol: 'KO.IS', name: 'BIST' }, { symbol: 'KO', name: 'US' }], cands),
        { symbol: 'KO', name: 'US' }
      );
      assert.deepEqual(
        pickBestCandidateRow([{ symbol: 'KO', name: 'US' }, { symbol: 'KO.IS', name: 'BIST' }], cands),
        { symbol: 'KO', name: 'US' }
      );
    });

    it('matches symbols case-insensitively', () => {
      assert.deepEqual(
        pickBestCandidateRow([{ symbol: 'ko', name: 'Lowercase' }], ['KO', 'KO.IS']),
        { symbol: 'ko', name: 'Lowercase' }
      );
    });

    it('returns the fallback row when only the fallback exists', () => {
      assert.deepEqual(
        pickBestCandidateRow([{ symbol: 'KO.IS', name: 'BIST' }], ['KO', 'KO.IS']),
        { symbol: 'KO.IS', name: 'BIST' }
      );
      assert.deepEqual(
        pickBestCandidateRow([{ symbol: 'SASA.IS', name: 'Sasa' }], ['SASA', 'SASA.IS']),
        { symbol: 'SASA.IS', name: 'Sasa' }
      );
    });

    it('returns null on empty rows or when no row matches any candidate', () => {
      assert.equal(pickBestCandidateRow([], ['KO', 'KO.IS']), null);
      assert.equal(pickBestCandidateRow(null, ['KO', 'KO.IS']), null);
      assert.equal(pickBestCandidateRow([{ symbol: 'PEP', name: 'Pepsi' }], ['KO', 'KO.IS']), null);
    });
  });
});
