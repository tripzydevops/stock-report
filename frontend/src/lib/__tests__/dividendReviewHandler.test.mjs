import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isAdminUser,
  validateReviewPatchPayload,
  handleDividendReviewRequest,
} from '../dividendReviewHandler.mjs';

function createMockAuthClient({ user = null, error = null } = {}) {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error }),
    },
  };
}

function createMockAdminSupabase(initialRows = []) {
  const rows = initialRows.map((r) => ({ ...r }));

  return {
    rows,
    from(table) {
      assert.equal(table, 'asset_dividends');
      const state = {
        mode: 'select',
        filters: [],
        head: false,
        updatePatch: null,
      };

      const builder = {
        select(_cols, opts) {
          if (opts?.head) state.head = true;
          return builder;
        },
        eq(col, val) {
          state.filters.push((r) => r[col] === val);
          return builder;
        },
        not(col, op, val) {
          if (op === 'is' && val === null) {
            state.filters.push((r) => r[col] !== null && r[col] !== undefined);
          }
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        update(patch) {
          state.mode = 'update';
          state.updatePatch = patch;
          return builder;
        },
        async maybeSingle() {
          const matched = rows.filter((r) => state.filters.every((fn) => fn(r)));
          if (state.mode === 'update') {
            if (matched.length === 0) return { data: null, error: null };
            Object.assign(matched[0], state.updatePatch);
            return { data: { ...matched[0] }, error: null };
          }
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        },
        then(resolve) {
          const matched = rows.filter((r) => state.filters.every((fn) => fn(r)));
          if (state.head) {
            return Promise.resolve({ data: null, count: matched.length, error: null }).then(resolve);
          }
          return Promise.resolve({ data: matched.map((r) => ({ ...r })), error: null }).then(resolve);
        },
      };

      return builder;
    },
  };
}

test('isAdminUser grants access only to role=admin or allowlisted admin email', () => {
  assert.equal(isAdminUser(null), false);
  assert.equal(isAdminUser({ email: 'user@example.com', app_metadata: { role: 'user' } }), false);
  assert.equal(isAdminUser({ email: 'ops@example.com', app_metadata: { role: 'admin' } }), true);
  assert.equal(isAdminUser({ email: 'successofmentors@gmail.com' }), true);
});

test('validateReviewPatchPayload rejects invalid statuses and negative amounts', () => {
  assert.equal(validateReviewPatchPayload(null).valid, false);
  assert.equal(validateReviewPatchPayload({ review_status: 'RESOLVED' }).valid, false);
  assert.equal(validateReviewPatchPayload({ id: '1', review_status: 'BAD' }).valid, false);
  assert.equal(
    validateReviewPatchPayload({ id: '1', review_status: 'RESOLVED', net_amount: -2 }).valid,
    false
  );

  const ok = validateReviewPatchPayload({
    id: 'row-1',
    review_status: 'resolved',
    net_amount: '1.25',
    resolution_notes: 'Verified via KAP',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.patch.review_status, 'RESOLVED');
  assert.equal(ok.patch.net_amount, 1.25);

  const missingNote = validateReviewPatchPayload({
    id: 'row-1',
    review_status: 'RESOLVED',
    net_amount: 1.25,
    resolution_notes: '   ',
  });
  assert.equal(missingNote.valid, false);
  assert.match(missingNote.error, /Resolution notes are required/i);

  const ignoredNoNote = validateReviewPatchPayload({
    id: 'row-1',
    review_status: 'IGNORED',
  });
  assert.equal(ignoredNoNote.valid, true);
});

test('handleDividendReviewRequest returns 401 when unauthenticated and 403 for non-admin', async () => {
  const sb = createMockAdminSupabase();

  const unauth = await handleDividendReviewRequest({
    method: 'GET',
    authClient: createMockAuthClient({ user: null }),
    adminSupabase: sb,
  });
  assert.equal(unauth.status, 401);

  const nonAdmin = await handleDividendReviewRequest({
    method: 'GET',
    authClient: createMockAuthClient({ user: { id: 'u-1', email: 'viewer@test.com', user_metadata: { role: 'user' } } }),
    adminSupabase: sb,
  });
  assert.equal(nonAdmin.status, 403);
});

test('handleDividendReviewRequest allows admin GET and PATCH RESOLVED / IGNORED transitions', async () => {
  const sb = createMockAdminSupabase([
    {
      id: 'div-srvgy-1',
      symbol: 'SRVGY.IS',
      ex_date: '2026-12-25',
      payment_date: '2026-12-29',
      amount: 0,
      net_amount: 0.5,
      gross_amount: 0.5,
      currency: 'TRY',
      is_confirmed: false,
      source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
      review_status: 'PENDING',
      review_reason: 'GROSS_EQUALS_NET_REVIEW',
      reviewed_by: null,
      reviewed_at: null,
      resolution_notes: null,
    },
  ]);

  const adminAuth = createMockAuthClient({
    user: { id: 'admin-1', email: 'successofmentors@gmail.com', app_metadata: { role: 'admin' } },
  });

  const getRes = await handleDividendReviewRequest({
    method: 'GET',
    authClient: adminAuth,
    adminSupabase: sb,
    queryStatus: 'PENDING',
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.body.items.length, 1);
  assert.equal(getRes.body.counts.pending, 1);

  const missingRes = await handleDividendReviewRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: sb,
    body: {
      id: 'does-not-exist',
      review_status: 'RESOLVED',
      net_amount: 0.4,
      resolution_notes: 'KAP disclosure check',
    },
  });
  assert.equal(missingRes.status, 404);

  const missingNoteRes = await handleDividendReviewRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: sb,
    body: {
      id: 'div-srvgy-1',
      review_status: 'RESOLVED',
      net_amount: 0.425,
    },
  });
  assert.equal(missingNoteRes.status, 400);

  const resolveRes = await handleDividendReviewRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: sb,
    body: {
      id: 'div-srvgy-1',
      review_status: 'RESOLVED',
      net_amount: 0.425,
      resolution_notes: 'Confirmed from KAP disclosure #9912',
    },
  });
  assert.equal(resolveRes.status, 200);
  assert.equal(resolveRes.body.item.review_status, 'RESOLVED');
  assert.equal(resolveRes.body.item.is_confirmed, true);
  assert.equal(resolveRes.body.item.amount, 0.425);
  assert.equal(resolveRes.body.item.net_amount, 0.425);
  assert.equal(resolveRes.body.item.source, 'KAP_OFFICIAL');
  assert.equal(resolveRes.body.item.reviewed_by, 'successofmentors@gmail.com');

  const ignoreRes = await handleDividendReviewRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: sb,
    body: {
      id: 'div-srvgy-1',
      review_status: 'IGNORED',
      resolution_notes: 'Cancelled corporate action',
    },
  });
  assert.equal(ignoreRes.status, 200);
  assert.equal(ignoreRes.body.item.review_status, 'IGNORED');
  assert.equal(ignoreRes.body.item.is_confirmed, false);
  assert.equal(ignoreRes.body.item.amount, 0);
});
