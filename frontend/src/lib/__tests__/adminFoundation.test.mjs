import test from 'node:test';
import assert from 'node:assert/strict';

import { hasRequiredRole, resolveAdminActor } from '../adminAuth.mjs';
import {
  handleAdminCatalogRequest,
  handleAdminAuditLogsRequest,
} from '../adminHandlers.mjs';
import { handleDividendReviewRequest } from '../dividendReviewHandler.mjs';

function createAuthMock({ user = null, error = null } = {}) {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error }),
    },
  };
}

function createSupabaseMock({
  profiles = [],
  assets = [],
  dividends = [],
  auditLogs = [],
} = {}) {
  const store = {
    user_profiles: profiles.map((p) => ({ ...p })),
    assets: assets.map((a) => ({ ...a })),
    asset_dividends: dividends.map((d) => ({ ...d })),
    admin_audit_logs: auditLogs.map((l) => ({ ...l })),
  };

  return {
    store,
    from(table) {
      assert.ok(table in store, `Unexpected table ${table}`);
      const state = {
        mode: 'select',
        filters: [],
        head: false,
        insertRows: null,
        updatePatch: null,
      };

      const applyFilters = () =>
        store[table].filter((r) => state.filters.every((fn) => fn(r)));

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
        or(expr) {
          if (expr.includes('sector.is.null')) {
            state.filters.push((r) => !r.sector);
          }
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        insert(rows) {
          state.mode = 'insert';
          state.insertRows = rows;
          return builder;
        },
        update(patch) {
          state.mode = 'update';
          state.updatePatch = patch;
          return builder;
        },
        async maybeSingle() {
          if (state.mode === 'insert') {
            const added = state.insertRows.map((row, idx) => ({
              id: `audit-${store[table].length + idx + 1}`,
              created_at: new Date().toISOString(),
              ...row,
            }));
            store[table].push(...added);
            return { data: added[0] || null, error: null };
          }
          const matched = applyFilters();
          if (state.mode === 'update') {
            if (matched.length === 0) return { data: null, error: null };
            Object.assign(matched[0], state.updatePatch);
            return { data: { ...matched[0] }, error: null };
          }
          return { data: matched[0] ? { ...matched[0] } : null, error: null };
        },
        then(resolve) {
          const matched = applyFilters();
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

test('hasRequiredRole and resolveAdminActor enforce RBAC hierarchy and suspension', async () => {
  assert.equal(hasRequiredRole('USER', 'SUPPORT'), false);
  assert.equal(hasRequiredRole('SUPPORT', 'SUPPORT'), true);
  assert.equal(hasRequiredRole('SUPPORT', 'DATA_ADMIN'), false);
  assert.equal(hasRequiredRole('DATA_ADMIN', 'DATA_ADMIN'), true);
  assert.equal(hasRequiredRole('SUPER_ADMIN', 'DATA_ADMIN'), true);

  const db = createSupabaseMock({
    profiles: [
      { user_id: 'u-user', email: 'u@test.com', role: 'USER', account_status: 'ACTIVE' },
      { user_id: 'u-susp', email: 's@test.com', role: 'SUPER_ADMIN', account_status: 'SUSPENDED' },
      { user_id: 'u-supp', email: 'sup@test.com', role: 'SUPPORT', account_status: 'ACTIVE' },
      { user_id: 'u-data', email: 'data@test.com', role: 'DATA_ADMIN', account_status: 'ACTIVE' },
    ],
  });

  const unauth = await resolveAdminActor({ authClient: createAuthMock({ user: null }), adminSupabase: db });
  assert.equal(unauth.ok, false);
  assert.equal(unauth.status, 401);

  const regular = await resolveAdminActor({
    authClient: createAuthMock({ user: { id: 'u-user', email: 'u@test.com' } }),
    adminSupabase: db,
    minRole: 'SUPPORT',
  });
  assert.equal(regular.ok, false);
  assert.equal(regular.status, 403);

  const suspended = await resolveAdminActor({
    authClient: createAuthMock({ user: { id: 'u-susp', email: 's@test.com' } }),
    adminSupabase: db,
    minRole: 'SUPPORT',
  });
  assert.equal(suspended.ok, false);
  assert.equal(suspended.status, 403);
  assert.match(suspended.error, /suspended/i);

  const supportForData = await resolveAdminActor({
    authClient: createAuthMock({ user: { id: 'u-supp', email: 'sup@test.com' } }),
    adminSupabase: db,
    minRole: 'DATA_ADMIN',
  });
  assert.equal(supportForData.ok, false);
  assert.equal(supportForData.status, 403);

  const dataAdmin = await resolveAdminActor({
    authClient: createAuthMock({ user: { id: 'u-data', email: 'data@test.com' } }),
    adminSupabase: db,
    minRole: 'DATA_ADMIN',
  });
  assert.equal(dataAdmin.ok, true);
  assert.equal(dataAdmin.actorRole, 'DATA_ADMIN');
});

test('handleAdminCatalogRequest filters assets, updates sector/active, and writes audit log with before/after states', async () => {
  const db = createSupabaseMock({
    profiles: [
      { user_id: 'admin-1', email: 'successofmentors@gmail.com', role: 'SUPER_ADMIN', account_status: 'ACTIVE' },
    ],
    assets: [
      { id: 'ast-1', symbol: 'FROTO.IS', name: 'Ford Otosan', asset_class: 'stock', market: 'BIST', currency: 'TRY', sector: null, is_active: true },
      { id: 'ast-2', symbol: 'AAPL', name: 'Apple Inc', asset_class: 'stock', market: 'US', currency: 'USD', sector: 'Technology', is_active: true },
    ],
  });

  const adminAuth = createAuthMock({ user: { id: 'admin-1', email: 'successofmentors@gmail.com' } });

  const getRes = await handleAdminCatalogRequest({
    method: 'GET',
    authClient: adminAuth,
    adminSupabase: db,
    query: { missing_sector: 'true' },
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.body.items.length, 1);
  assert.equal(getRes.body.items[0].symbol, 'FROTO.IS');

  const patchRes = await handleAdminCatalogRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: {
      id: 'ast-1',
      sector: 'Automotive',
      is_active: true,
      reason: 'Sector assignment for Strategy v1.1 guardrails',
    },
  });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.body.item.sector, 'Automotive');

  assert.equal(db.store.admin_audit_logs.length, 1);
  const log = db.store.admin_audit_logs[0];
  assert.equal(log.action, 'ASSET_CATALOG_UPDATED');
  assert.equal(log.target_type, 'assets');
  assert.equal(log.target_id, 'ast-1');
  assert.equal(log.before_state.sector, null);
  assert.equal(log.after_state.sector, 'Automotive');
});

test('handleAdminAuditLogsRequest enforces SUPPORT+ RBAC and returns recorded audit entries', async () => {
  const db = createSupabaseMock({
    profiles: [
      { user_id: 'u-user', email: 'u@test.com', role: 'USER', account_status: 'ACTIVE' },
      { user_id: 'u-supp', email: 'sup@test.com', role: 'SUPPORT', account_status: 'ACTIVE' },
    ],
    auditLogs: [
      {
        id: 'log-1',
        actor_email: 'successofmentors@gmail.com',
        actor_role: 'SUPER_ADMIN',
        action: 'ASSET_CATALOG_UPDATED',
        target_type: 'assets',
        target_id: 'ast-1',
        reason: 'Sector assignment',
      },
    ],
  });

  const denied = await handleAdminAuditLogsRequest({
    authClient: createAuthMock({ user: { id: 'u-user', email: 'u@test.com' } }),
    adminSupabase: db,
  });
  assert.equal(denied.status, 403);

  const ok = await handleAdminAuditLogsRequest({
    authClient: createAuthMock({ user: { id: 'u-supp', email: 'sup@test.com' } }),
    adminSupabase: db,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.items.length, 1);
  assert.equal(ok.body.items[0].action, 'ASSET_CATALOG_UPDATED');
});

test('handleDividendReviewRequest records immutable audit log entry on PATCH RESOLVED', async () => {
  const db = createSupabaseMock({
    profiles: [
      { user_id: 'admin-1', email: 'successofmentors@gmail.com', role: 'SUPER_ADMIN', account_status: 'ACTIVE' },
    ],
    dividends: [
      {
        id: 'div-1',
        symbol: 'SRVGY.IS',
        ex_date: '2026-12-25',
        payment_date: '2026-12-29',
        amount: 0,
        net_amount: 0.0769,
        gross_amount: 0.0769,
        currency: 'TRY',
        is_confirmed: false,
        source: 'FINTABLES_DIVIDEND_CALENDAR_GROSS_EQUALS_NET_REVIEW',
        review_status: 'PENDING',
        review_reason: 'GROSS_EQUALS_NET_REVIEW',
      },
    ],
  });

  const adminAuth = createAuthMock({ user: { id: 'admin-1', email: 'successofmentors@gmail.com' } });
  const res = await handleDividendReviewRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: {
      id: 'div-1',
      review_status: 'RESOLVED',
      net_amount: 0.0654,
      resolution_notes: 'KAP disclosure #9912 verified',
    },
  });

  assert.equal(res.status, 200);
  assert.equal(db.store.admin_audit_logs.length, 1);
  assert.equal(db.store.admin_audit_logs[0].action, 'DIVIDEND_REVIEW_RESOLVED');
  assert.equal(db.store.admin_audit_logs[0].target_id, 'div-1');
  assert.equal(db.store.admin_audit_logs[0].after_state.net_amount, 0.0654);
});
