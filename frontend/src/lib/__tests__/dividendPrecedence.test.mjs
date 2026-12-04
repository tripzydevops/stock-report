import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDividendUpsert,
  isExactAuthoritativeSource,
  isYahooEstimateSource,
  normalizeBistSymbol,
} from '../dividendPrecedence.mjs';

test('normalizeBistSymbol ensures exactly one .IS suffix', () => {
  assert.equal(normalizeBistSymbol('froto'), 'FROTO.IS');
  assert.equal(normalizeBistSymbol('FROTO.IS'), 'FROTO.IS');
  assert.equal(normalizeBistSymbol('  tuprs.is  '), 'TUPRS.IS');
});

test('exact canonical source matching rejects malformed prefix strings', () => {
  assert.equal(isExactAuthoritativeSource('KAP_OFFICIAL'), true);
  assert.equal(isExactAuthoritativeSource('FINTABLES_DIVIDEND_CALENDAR'), true);
  assert.equal(isExactAuthoritativeSource('FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED'), true);
  assert.equal(isExactAuthoritativeSource('FINTABLES_TEST'), false);
  assert.equal(isExactAuthoritativeSource('KAP_FAKE'), false);
  assert.equal(isYahooEstimateSource('YAHOO_LAST_DIVIDEND_VALUE'), true);
});

test('Yahoo estimate cannot overwrite an existing confirmed KAP dividend', () => {
  const existing = {
    id: 'row-1',
    is_confirmed: true,
    source: 'KAP_OFFICIAL',
    amount: 3.07,
  };
  const incomingYahoo = {
    symbol: 'FROTO.IS',
    ex_date: '2026-11-26',
    payment_date: '2026-11-30',
    amount: 3.64,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: true, // even if caller tries to pass true
    source: 'YAHOO_LAST_DIVIDEND_VALUE',
  };

  const decision = evaluateDividendUpsert(existing, incomingYahoo);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_confirmed_from_yahoo');
});

test('Yahoo estimate cannot promote or overwrite an unconfirmed authoritative BIST record', () => {
  const existing = {
    id: 'row-2',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
    amount: 0,
  };
  const incomingYahoo = {
    symbol: 'ISMEN.IS',
    ex_date: '2026-12-05',
    payment_date: '2026-12-09',
    amount: 2.15,
    currency: 'TRY',
    frequency: 'Annual',
    is_confirmed: false,
    source: 'YAHOO_ANNUALIZED_ESTIMATE',
  };

  const decision = evaluateDividendUpsert(existing, incomingYahoo);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_authoritative_from_yahoo');
});

test('Gross-only scraper record cannot downgrade an existing confirmed dividend', () => {
  const existing = {
    id: 'row-3',
    is_confirmed: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
    amount: 4.5,
  };
  const incomingGrossOnly = {
    symbol: 'TUPRS.IS',
    ex_date: '2026-09-28',
    payment_date: '2026-09-30',
    amount: 5.0, // even if non-zero passed, gross-only must not downgrade
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'ISYATIRIM_CORPORATE_ACTIONS_GROSS_ONLY_UNCONFIRMED',
  };

  const decision = evaluateDividendUpsert(existing, incomingGrossOnly);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_confirmed_from_unconfirmed_downgrade');
});

test('Gross-only scraper insert forces amount = 0 and is_confirmed = false', () => {
  const incomingGrossOnly = {
    symbol: 'TUPRS.IS',
    ex_date: '2026-12-15',
    payment_date: '2026-12-17',
    amount: 5.0,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
  };

  const decision = evaluateDividendUpsert(null, incomingGrossOnly);
  assert.equal(decision.action, 'INSERT');
  assert.equal(decision.payload.amount, 0);
  assert.equal(decision.payload.is_confirmed, false);
});

test('Yahoo insert forces is_confirmed = false even if caller attempts true', () => {
  const incomingYahoo = {
    symbol: 'AAPL',
    ex_date: '2026-11-10',
    payment_date: '2026-11-14',
    amount: 0.25,
    currency: 'USD',
    frequency: 'Quarterly',
    is_confirmed: true,
    source: 'YAHOO_LAST_DIVIDEND_VALUE',
  };

  const decision = evaluateDividendUpsert(null, incomingYahoo);
  assert.equal(decision.action, 'INSERT');
  assert.equal(decision.payload.is_confirmed, false);
});

test('Yahoo update on existing Yahoo estimate preserves prior amount if new amount is 0', () => {
  const existing = {
    id: 'row-4',
    is_confirmed: false,
    source: 'YAHOO_ESTIMATED',
    amount: 0.25,
  };
  const incomingYahoo = {
    symbol: 'AAPL',
    ex_date: '2026-11-10',
    payment_date: '2026-11-14',
    amount: 0,
    currency: 'USD',
    frequency: 'Quarterly',
    is_confirmed: false,
    source: 'YAHOO_LAST_DIVIDEND_VALUE',
  };

  const decision = evaluateDividendUpsert(existing, incomingYahoo);
  assert.equal(decision.action, 'UPDATE');
  assert.equal(decision.payload.amount, 0.25);
  assert.equal(decision.payload.is_confirmed, false);
});

test('Confirmed Fintables record upgrades an earlier gross-only placeholder', () => {
  const existing = {
    id: 'row-5',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
    amount: 0,
  };
  const incomingConfirmed = {
    symbol: 'TUPRS.IS',
    ex_date: '2026-12-15',
    payment_date: '2026-12-17',
    amount: 4.25,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
  };

  const decision = evaluateDividendUpsert(existing, incomingConfirmed);
  assert.equal(decision.action, 'UPDATE');
  assert.equal(decision.reason, 'confirmed_upgrades_unconfirmed_placeholder');
  assert.equal(decision.payload.is_confirmed, true);
  assert.equal(decision.payload.amount, 4.25);
  assert.equal(decision.payload.source, 'FINTABLES_DIVIDEND_CALENDAR');
});

test('Lower-precedence YAHOO_ANNUALIZED_ESTIMATE cannot overwrite YAHOO_LAST_DIVIDEND_VALUE', () => {
  const existing = {
    id: 'row-6',
    is_confirmed: false,
    source: 'YAHOO_LAST_DIVIDEND_VALUE',
    amount: 0.25,
  };
  const incomingLower = {
    symbol: 'AAPL',
    ex_date: '2026-11-10',
    payment_date: '2026-11-14',
    amount: 0.21,
    currency: 'USD',
    frequency: 'Quarterly',
    is_confirmed: false,
    source: 'YAHOO_ANNUALIZED_ESTIMATE',
  };

  const decision = evaluateDividendUpsert(existing, incomingLower);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_higher_precedence_yahoo_estimate');
});

test('Chronological precedence: confirmed record arriving before a later gross-only record is preserved without downgrade', () => {
  // Scenario: An authoritative confirmed record (e.g., KAP or confirmed Fintables net record)
  // was persisted first. Later, a gross-only scrape (or an unconfirmed estimate) arrives for the same (symbol, ex_date).
  // Precedence Outcome Specification:
  // 1. Action: MUST be 'SKIP'.
  // 2. Reason: MUST be 'protected_confirmed_from_unconfirmed_downgrade'.
  // 3. Database State: Existing confirmed row (is_confirmed: true, amount > 0, source) remains untouched.
  // 4. Cash Ledger Safety: Unconfirmed gross records never overwrite verified net amounts.
  const existingConfirmed = {
    id: 'row-authoritative-kap',
    symbol: 'KCHOL.IS',
    ex_date: '2026-10-15',
    payment_date: '2026-10-19',
    amount: 2.85,
    currency: 'TRY',
    frequency: 'Annual',
    is_confirmed: true,
    source: 'KAP_OFFICIAL',
  };

  const laterGrossOnly = {
    symbol: 'KCHOL.IS',
    ex_date: '2026-10-15',
    payment_date: '2026-10-19',
    amount: 3.5, // Gross DPS in scrape
    currency: 'TRY',
    frequency: 'Annual',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_ONLY_UNCONFIRMED',
  };

  const decision = evaluateDividendUpsert(existingConfirmed, laterGrossOnly);
  assert.equal(decision.action, 'SKIP', 'Must SKIP incoming unconfirmed record when confirmed record already exists');
  assert.equal(decision.reason, 'protected_confirmed_from_unconfirmed_downgrade');
  assert.equal(decision.payload, undefined, 'No update payload generated for skipped downgrade');
});

test('Yahoo ranking: YAHOO_LAST_DIVIDEND_VALUE (rank 2) cannot overwrite YAHOO_LIVE (rank 3)', () => {
  const existingLive = {
    id: 'row-yahoo-live',
    is_confirmed: false,
    source: 'YAHOO_LIVE',
    amount: 0.50,
  };
  const incomingLastValue = {
    symbol: 'MSFT',
    ex_date: '2026-11-19',
    payment_date: '2026-12-10',
    amount: 0.45,
    currency: 'USD',
    frequency: 'Quarterly',
    is_confirmed: false,
    source: 'YAHOO_LAST_DIVIDEND_VALUE',
  };

  const decision = evaluateDividendUpsert(existingLive, incomingLastValue);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_higher_precedence_yahoo_estimate');
});

test('Yahoo ranking: YAHOO_LIVE (rank 3) successfully upgrades YAHOO_LAST_DIVIDEND_VALUE (rank 2)', () => {
  const existingLastValue = {
    id: 'row-yahoo-last',
    is_confirmed: false,
    source: 'YAHOO_LAST_DIVIDEND_VALUE',
    amount: 0.45,
  };
  const incomingLive = {
    symbol: 'MSFT',
    ex_date: '2026-11-19',
    payment_date: '2026-12-10',
    amount: 0.50,
    currency: 'USD',
    frequency: 'Quarterly',
    is_confirmed: false,
    source: 'YAHOO_LIVE',
  };

  const decision = evaluateDividendUpsert(existingLastValue, incomingLive);
  assert.equal(decision.action, 'UPDATE');
  assert.equal(decision.reason, 'safe_update');
  assert.equal(decision.payload.source, 'YAHOO_LIVE');
  assert.equal(decision.payload.amount, 0.50);
  assert.equal(decision.payload.is_confirmed, false);
});

test('Declared payment date upgrades inferred payment date placeholder from same source', () => {
  const existingInferred = {
    id: 'row-inferred',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
    amount: 0,
    payment_date: '2026-12-30',
  };
  const incomingDeclared = {
    symbol: 'MEDTR.IS',
    ex_date: '2026-12-28',
    payment_date: '2026-12-31', // official declared pay date
    amount: 0.0964,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
  };

  const decision = evaluateDividendUpsert(existingInferred, incomingDeclared);
  assert.equal(decision.action, 'UPDATE');
  assert.equal(decision.reason, 'declared_pay_date_upgrades_inferred_placeholder');
  assert.equal(decision.payload.is_confirmed, true);
  assert.equal(decision.payload.amount, 0.0964);
  assert.equal(decision.payload.payment_date, '2026-12-31');
  assert.equal(decision.payload.source, 'FINTABLES_DIVIDEND_CALENDAR');
});

test('Inferred payment date cannot downgrade or overwrite an existing declared payment date record', () => {
  const existingDeclared = {
    id: 'row-declared',
    is_confirmed: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
    amount: 0.0964,
    payment_date: '2026-12-31',
  };
  const incomingInferred = {
    symbol: 'MEDTR.IS',
    ex_date: '2026-12-28',
    payment_date: '2026-12-30', // inferred T+2 date
    amount: 0,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
  };

  const decision = evaluateDividendUpsert(existingDeclared, incomingInferred);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_confirmed_from_unconfirmed_downgrade');
});

test('Inferred payment date insert sets amount = 0 and is_confirmed = false for cash-ledger safety', () => {
  const incomingInferred = {
    symbol: 'MEDTR.IS',
    ex_date: '2026-12-28',
    payment_date: '2026-12-30',
    amount: 0.0964, // caller might pass non-zero
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
  };

  const decision = evaluateDividendUpsert(null, incomingInferred);
  assert.equal(decision.action, 'INSERT');
  assert.equal(decision.payload.amount, 0, 'Unconfirmed inferred source must force amount = 0');
  assert.equal(decision.payload.is_confirmed, false);
  assert.equal(decision.payload.source, 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED');
});

test('Yahoo estimate cannot overwrite an inferred Fintables record', () => {
  const existingInferred = {
    id: 'row-inferred-7',
    symbol: 'MEDTR.IS',
    ex_date: '2026-12-28',
    payment_date: '2026-12-30',
    amount: 0,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
  };
  const incomingYahoo = {
    symbol: 'MEDTR.IS',
    ex_date: '2026-12-28',
    payment_date: '2026-12-30',
    amount: 0.10,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'YAHOO_LIVE',
  };

  const decision = evaluateDividendUpsert(existingInferred, incomingYahoo);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_authoritative_from_yahoo');
});

test('Authoritative BIST inferred-net supersedes legacy confirmed YAHOO_LIVE row and preserves net_amount/gross_amount', () => {
  const existingLegacyYahoo = {
    id: 'row-yahoo-bimas',
    symbol: 'BIMAS.IS',
    ex_date: '2026-12-16',
    is_confirmed: true,
    source: 'YAHOO_LIVE',
    amount: 2.5,
  };
  const incomingFintablesInferred = {
    symbol: 'BIMAS.IS',
    ex_date: '2026-12-16',
    payment_date: '2026-12-18',
    amount: 0,
    net_amount: 2.125,
    gross_amount: 2.5,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
  };

  const decision = evaluateDividendUpsert(existingLegacyYahoo, incomingFintablesInferred);
  assert.equal(decision.action, 'UPDATE');
  assert.equal(decision.reason, 'authoritative_bist_supersedes_yahoo');
  assert.equal(decision.payload.source, 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED');
  assert.equal(decision.payload.is_confirmed, false);
  assert.equal(decision.payload.amount, 0);
  assert.equal(decision.payload.net_amount, 2.125);
  assert.equal(decision.payload.gross_amount, 2.5);
});

test('Confirmed KAP disclosure is protected from non-KAP confirmed Fintables overwrite', () => {
  const existingKap = {
    id: 'row-kap-froto',
    symbol: 'FROTO.IS',
    ex_date: '2026-11-26',
    is_confirmed: true,
    source: 'KAP_OFFICIAL_DISCLOSURE',
    amount: 2.6095,
  };
  const incomingFintables = {
    symbol: 'FROTO.IS',
    ex_date: '2026-11-26',
    payment_date: '2026-11-30',
    amount: 2.61,
    net_amount: 2.61,
    gross_amount: 3.07,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
  };

  const decision = evaluateDividendUpsert(existingKap, incomingFintables);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_kap_from_non_kap_overwrite');
});

test('Gross-only BIST scrape cannot downgrade existing inferred-net BIST record', () => {
  const existingInferredNet = {
    id: 'row-fintables-inferred',
    symbol: 'TCELL.IS',
    ex_date: '2026-12-09',
    is_confirmed: false,
    source: 'FINTABLES_DIVIDEND_CALENDAR_PAY_DATE_INFERRED',
    amount: 0,
  };
  const incomingGrossOnly = {
    symbol: 'TCELL.IS',
    ex_date: '2026-12-09',
    payment_date: '2026-12-11',
    amount: 0,
    gross_amount: 4.0,
    currency: 'TRY',
    frequency: 'Semi-Annual',
    is_confirmed: false,
    source: 'ISYATIRIM_CORPORATE_ACTIONS_GROSS_ONLY_UNCONFIRMED',
  };

  const decision = evaluateDividendUpsert(existingInferredNet, incomingGrossOnly);
  assert.equal(decision.action, 'SKIP');
  assert.equal(decision.reason, 'protected_inferred_net_from_gross_only_downgrade');
});

test('Human-finalized RESOLVED and IGNORED review decisions cannot be overwritten by later scrapes', () => {
  const incomingConfirmedFintables = {
    symbol: 'SRVGY.IS',
    ex_date: '2026-12-25',
    payment_date: '2026-12-29',
    amount: 0.0769,
    net_amount: 0.0769,
    gross_amount: 0.0769,
    currency: 'TRY',
    frequency: 'Annual',
    is_confirmed: true,
    source: 'FINTABLES_DIVIDEND_CALENDAR',
  };

  const resolvedDecision = evaluateDividendUpsert(
    {
      id: 'rev-1',
      symbol: 'SRVGY.IS',
      ex_date: '2026-12-25',
      is_confirmed: true,
      source: 'KAP_OFFICIAL',
      amount: 0.0654,
      review_status: 'RESOLVED',
      resolution_notes: 'Verified via KAP',
    },
    incomingConfirmedFintables
  );
  assert.equal(resolvedDecision.action, 'SKIP');
  assert.equal(resolvedDecision.reason, 'protected_finalized_resolved_review');

  const ignoredDecision = evaluateDividendUpsert(
    {
      id: 'rev-2',
      symbol: 'AKSA.IS',
      ex_date: '2026-12-15',
      is_confirmed: false,
      source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
      amount: 0,
      review_status: 'IGNORED',
      resolution_notes: 'Cancelled dividend',
    },
    { ...incomingConfirmedFintables, symbol: 'AKSA.IS', ex_date: '2026-12-15' }
  );
  assert.equal(ignoredDecision.action, 'SKIP');
  assert.equal(ignoredDecision.reason, 'protected_finalized_ignored_review');
});

