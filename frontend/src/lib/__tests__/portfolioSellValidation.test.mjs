import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateSellPositionAvailability,
  mapSellRpcConflictError,
} from '../portfolioSellValidation.mjs';

const POS_UUID = '11111111-1111-4111-8111-111111111111';
const USER_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function createMockAuthSupabase({ positions = [], orders = [] } = {}) {
  return {
    from: (table) => {
      const records = table === 'portfolio_positions' ? positions : orders;
      const eqFilters = [];
      let inFilter = null;

      const builder = {
        select: () => builder,
        eq: (col, val) => {
          eqFilters.push([col, val]);
          return builder;
        },
        in: (col, vals) => {
          inFilter = [col, vals];
          return builder;
        },
        maybeSingle: async () => {
          const match = records.find((r) => eqFilters.every(([c, v]) => r[c] === v));
          return { data: match || null, error: null };
        },
        then: (resolve, reject) => {
          const filtered = records.filter((r) => {
            const eqOk = eqFilters.every(([c, v]) => r[c] === v);
            const inOk = !inFilter || inFilter[1].includes(r[inFilter[0]]);
            return eqOk && inOk;
          });
          return Promise.resolve({ data: filtered, error: null }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

test('validateSellPositionAvailability requires explicit valid UUID positionId and positive quantity', async () => {
  const db = createMockAuthSupabase();

  const missingRes = await validateSellPositionAvailability({
    authSupabase: db,
    userId: USER_UUID,
    positionId: '',
    cleanSym: 'TCELL',
    requestedShares: 5,
  });
  assert.equal(missingRes.ok, false);
  assert.equal(missingRes.status, 400);
  assert.equal(missingRes.body.code, 'MISSING_POSITION_ID');

  const badUuidRes = await validateSellPositionAvailability({
    authSupabase: db,
    userId: USER_UUID,
    positionId: 'not-a-uuid',
    cleanSym: 'TCELL',
    requestedShares: 5,
  });
  assert.equal(badUuidRes.ok, false);
  assert.equal(badUuidRes.status, 400);

  const nonPositiveRes = await validateSellPositionAvailability({
    authSupabase: db,
    userId: USER_UUID,
    positionId: POS_UUID,
    cleanSym: 'TCELL',
    requestedShares: 0,
  });
  assert.equal(nonPositiveRes.ok, false);
  assert.equal(nonPositiveRes.status, 400);
  assert.equal(nonPositiveRes.body.code, 'INVALID_QUANTITY');
});

test('validateSellPositionAvailability enforces ownership (404) and confirmed minus active pending sells (409 Conflict)', async () => {
  const db = createMockAuthSupabase({
    positions: [
      { id: POS_UUID, user_id: USER_UUID, quantity: 20, is_open: true, asset_id: 'asset-tcell' },
    ],
    orders: [
      { id: 'ord-p1', user_id: USER_UUID, symbol: 'TCELL.IS', side: 'SELL', status: 'Pending', quantity: 12, order_ref: 'ORD-PEND-1' },
      { id: 'ord-f1', user_id: USER_UUID, symbol: 'TCELL.IS', side: 'SELL', status: 'Filled', quantity: 5, order_ref: 'ORD-FILL-1' },
    ],
  });

  // Wrong user -> 404
  const wrongUser = await validateSellPositionAvailability({
    authSupabase: db,
    userId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    positionId: POS_UUID,
    cleanSym: 'TCELL',
    requestedShares: 5,
  });
  assert.equal(wrongUser.ok, false);
  assert.equal(wrongUser.status, 404);

  // Oversell: confirmed (20) - active Pending (12) = 8 available; requesting 10 -> 409 Conflict
  const oversell = await validateSellPositionAvailability({
    authSupabase: db,
    userId: USER_UUID,
    positionId: POS_UUID,
    cleanSym: 'TCELL',
    requestedShares: 10,
    idempotencyKey: 'ORD-NEW-2',
  });
  assert.equal(oversell.ok, false);
  assert.equal(oversell.status, 409);
  assert.equal(oversell.body.code, 'OVERSELL_CONFLICT');
  assert.equal(oversell.body.positionId, POS_UUID);
  assert.equal(oversell.body.availableQuantity, 8);

  // Requesting <= 8 succeeds
  const valid = await validateSellPositionAvailability({
    authSupabase: db,
    userId: USER_UUID,
    positionId: POS_UUID,
    cleanSym: 'TCELL',
    requestedShares: 8,
    idempotencyKey: 'ORD-NEW-3',
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.availableQuantity, 8);

  // Idempotent retry matching order_ref ORD-PEND-1 does not double-count itself -> 20 available
  const retry = await validateSellPositionAvailability({
    authSupabase: db,
    userId: USER_UUID,
    positionId: POS_UUID,
    cleanSym: 'TCELL',
    requestedShares: 12,
    idempotencyKey: 'ORD-PEND-1',
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.pendingSellQuantity, 0);
  assert.equal(retry.availableQuantity, 20);
});

test('mapSellRpcConflictError maps RPC oversell exception to 409 Conflict with availableQuantity and positionId', () => {
  const mapped = mapSellRpcConflictError({
    rpcErrorMessage: 'Cannot execute SELL order: Insufficient quantity (holding: 6, requested: 10)',
    positionId: POS_UUID,
    requestedShares: 10,
  });
  assert.ok(mapped);
  assert.equal(mapped.status, 409);
  assert.equal(mapped.body.code, 'OVERSELL_CONFLICT');
  assert.equal(mapped.body.positionId, POS_UUID);
  assert.equal(mapped.body.availableQuantity, 6);

  const unrelated = mapSellRpcConflictError({
    rpcErrorMessage: 'connection timeout',
    positionId: POS_UUID,
    requestedShares: 10,
  });
  assert.equal(unrelated, null);
});
