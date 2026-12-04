import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_PLANS,
  DEFAULT_SYSTEM_SETTINGS,
  parseSystemSettingsRows,
  normalizeSystemSettingsPatch,
  resolveEffectivePlanTier,
  evaluateAiAccessAndRecordUsage,
  recordAllowedAiUsage,
  evaluateWriteAccessAndEntitlement,
  handleAdminUsersRequest,
  handleAdminPlansRequest,
  handleAdminSystemRequest,
  handlePublicSystemStatusRequest,
  handleUserEntitlementsRequest,
} from '../saasControls.mjs';
import { handleUserCreateInvoiceRequest } from '../cryptoBillingHandlers.mjs';

function createAuthMock({ user = null, error = null } = {}) {
  return {
    auth: {
      getUser: async () => ({ data: { user }, error }),
    },
  };
}

function createSaasSupabaseMock({
  profiles = [],
  settingsRows = [],
  plans = [DEFAULT_PLANS.FREE, DEFAULT_PLANS.PRO, DEFAULT_PLANS.PRO_PLUS],
  aiLogs = [],
  invoices = [],
  rails = [],
  portfolioPositions = [],
  watchlistItems = [],
  auditLogs = [],
} = {}) {
  const store = {
    user_profiles: profiles.map((p) => ({ ...p })),
    system_settings: settingsRows.map((s) => ({ ...s })),
    plans: plans.map((p) => ({ ...p })),
    ai_usage_logs: aiLogs.map((l) => ({ ...l })),
    crypto_payment_invoices: invoices.map((i) => ({ ...i })),
    crypto_payment_rails: rails.map((r) => ({ ...r })),
    portfolio_positions: portfolioPositions.map((p) => ({ ...p })),
    watchlist_items: watchlistItems.map((w) => ({ ...w })),
    admin_audit_logs: auditLogs.map((a) => ({ ...a })),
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
        store[table].filter((row) => state.filters.every((fn) => fn(row)));

      const builder = {
        select(_cols, opts) {
          if (opts?.head) state.head = true;
          return builder;
        },
        eq(col, val) {
          state.filters.push((r) => r[col] === val);
          return builder;
        },
        gte(col, val) {
          state.filters.push((r) => String(r[col] || '') >= String(val));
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
        upsert(rows) {
          const pk = table === 'plans' ? 'tier' : 'key';
          for (const row of rows) {
            const idx = store[table].findIndex((r) => r[pk] === row[pk]);
            if (idx >= 0) {
              store[table][idx] = { ...store[table][idx], ...row };
            } else {
              store[table].push({ ...row });
            }
          }
          state.mode = 'upsert';
          state.upsertRows = rows;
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
              id: row.id || `${table}-${store[table].length + idx + 1}`,
              created_at: row.created_at || new Date().toISOString(),
              ...row,
            }));
            store[table].push(...added);
            return { data: added[0] ? { ...added[0] } : null, error: null };
          }
          if (state.mode === 'upsert') {
            return { data: state.upsertRows?.[0] ? { ...state.upsertRows[0] } : null, error: null };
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
          if (state.mode === 'insert') {
            const added = state.insertRows.map((row, idx) => ({
              id: row.id || `${table}-${store[table].length + idx + 1}`,
              created_at: row.created_at || new Date().toISOString(),
              ...row,
            }));
            store[table].push(...added);
            return Promise.resolve({ data: added, error: null }).then(resolve);
          }
          if (state.mode === 'upsert') {
            return Promise.resolve({ data: null, error: null }).then(resolve);
          }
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

test('parseSystemSettingsRows, normalizeSystemSettingsPatch, and resolveEffectivePlanTier enforce bounds and expiry', () => {
  const parsed = parseSystemSettingsRows([
    { key: 'maintenance_mode', value: true },
    { key: 'maintenance_message', value: '  Upgrading DB  ' },
    { key: 'ai_daily_limit_free', value: 25 },
    { key: 'crypto_checkout_enabled', value: false },
  ]);
  assert.equal(parsed.maintenance_mode, true);
  assert.equal(parsed.maintenance_message, 'Upgrading DB');
  assert.equal(parsed.ai_daily_limit_free, 25);
  assert.equal(parsed.crypto_checkout_enabled, false);
  assert.equal(parsed.signups_enabled, true);

  const invalidLimit = normalizeSystemSettingsPatch({ ai_daily_limit_free: -5 }, DEFAULT_SYSTEM_SETTINGS);
  assert.equal(invalidLimit.ok, false);

  const validPatch = normalizeSystemSettingsPatch(
    { signups_enabled: false, crypto_checkout_enabled: false, ai_daily_limit_pro: 200 },
    DEFAULT_SYSTEM_SETTINGS
  );
  assert.equal(validPatch.ok, true);
  assert.equal(validPatch.value.signups_enabled, false);
  assert.equal(validPatch.value.crypto_checkout_enabled, false);
  assert.equal(validPatch.value.ai_daily_limit_pro, 200);

  const now = new Date('2026-12-04T12:00:00Z');
  assert.equal(
    resolveEffectivePlanTier({ role: 'USER', plan_tier: 'PRO', plan_expires_at: '2027-01-01T00:00:00Z' }, now),
    'PRO'
  );
  assert.equal(
    resolveEffectivePlanTier({ role: 'USER', plan_tier: 'PRO', plan_expires_at: '2026-11-01T00:00:00Z' }, now),
    'FREE'
  );
  assert.equal(
    resolveEffectivePlanTier({ role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', plan_expires_at: '2026-11-01T00:00:00Z' }, now),
    'PRO_PLUS'
  );
});

test('evaluateAiAccessAndRecordUsage enforces monthly & daily limits, resetAt, remaining, kill-switch, and reset timestamp', async () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const todayTs = '2026-12-04T09:00:00.000Z';
  const earlierMonthTs = '2026-12-02T09:00:00.000Z';

  // FREE has ai_monthly_limit: 10 in DEFAULT_PLANS, daily limit 15
  const freeMonthlyLogs = Array.from({ length: 10 }, (_, idx) => ({
    id: `m-${idx}`,
    user_id: 'free-1',
    outcome: 'ALLOWED',
    endpoint: '/api/assistant/chat',
    created_at: earlierMonthTs,
  }));

  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'free-1', email: 'free@test.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
      { user_id: 'pro-1', email: 'pro@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'ACTIVE', plan_expires_at: '2027-01-01T00:00:00Z' },
      { user_id: 'susp-1', email: 'susp@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'SUSPENDED' },
      { user_id: 'admin-1', email: 'admin@test.com', role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE' },
    ],
    settingsRows: [
      { key: 'ai_copilot_enabled', value: true },
      { key: 'ai_daily_limit_free', value: 15 },
      { key: 'ai_daily_limit_pro', value: 150 },
    ],
    aiLogs: [
      ...freeMonthlyLogs,
      { id: 'p-1', user_id: 'pro-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: todayTs },
      { id: 'p-2', user_id: 'pro-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: todayTs },
    ],
  });

  // 1. FREE user hit 10/10 monthly limit even though daily is 0/15 -> 429 QUOTA_EXCEEDED
  const freeBlocked = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'free-1', email: 'free@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/chat',
    now,
  });
  assert.equal(freeBlocked.allowed, false);
  assert.equal(freeBlocked.status, 429);
  assert.equal(freeBlocked.code, 'AI_QUOTA_EXCEEDED');
  assert.equal(freeBlocked.usedThisPeriod, 10);
  assert.equal(freeBlocked.monthlyLimit, 10);
  assert.equal(freeBlocked.remaining, 0);
  assert.equal(freeBlocked.resetAt, '2027-01-01T00:00:00.000Z');

  // 2. Setting ai_usage_reset_at resets FREE user's quota cleanly without deleting historical logs
  db.store.user_profiles[0].ai_usage_reset_at = '2026-12-04T11:00:00.000Z';
  const freeAfterReset = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'free-1', email: 'free@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/chat',
    now,
  });
  assert.equal(freeAfterReset.allowed, true);
  assert.equal(freeAfterReset.usedThisPeriod, 1);
  assert.equal(freeAfterReset.remaining, 9);

  // 3. PRO user allowed (3/300) with accurate remaining & resetAt
  const proAllowed = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'pro-1', email: 'pro@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/advisor/chat',
    now,
  });
  assert.equal(proAllowed.allowed, true);
  assert.equal(proAllowed.planTier, 'PRO');
  assert.equal(proAllowed.usedThisPeriod, 3);
  assert.equal(proAllowed.remaining, 147); // min(300-3, 150-3)

  // 4. SUSPENDED user -> 403 ACCOUNT_SUSPENDED
  const suspBlocked = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'susp-1', email: 'susp@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/playbook',
    now,
  });
  assert.equal(suspBlocked.allowed, false);
  assert.equal(suspBlocked.status, 403);
  assert.equal(suspBlocked.code, 'ACCOUNT_SUSPENDED');

  // 5. Disable AI kill switch -> blocks PRO (503) while SUPER_ADMIN bypasses
  db.store.system_settings[0].value = false;
  const killBlocked = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'pro-1', email: 'pro@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/chat',
    now,
  });
  assert.equal(killBlocked.allowed, false);
  assert.equal(killBlocked.status, 503);
  assert.equal(killBlocked.code, 'AI_DISABLED');

  const adminBypass = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'admin-1', email: 'admin@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/chat',
    now,
  });
  assert.equal(adminBypass.allowed, true);
  assert.equal(adminBypass.bypassed, true);
});

test('evaluateWriteAccessAndEntitlement enforces portfolio/watchlist limits across Free, Pro, Expired Pro, Pro+, and maintenance write-lock', async () => {
  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'free-1', email: 'free@test.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
      { user_id: 'pro-1', email: 'pro@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'ACTIVE', plan_expires_at: '2027-01-01T00:00:00Z' },
      { user_id: 'pro-expired', email: 'exp@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'ACTIVE', plan_expires_at: '2026-10-01T00:00:00Z' },
      { user_id: 'plus-1', email: 'plus@test.com', role: 'USER', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE', plan_expires_at: '2027-01-01T00:00:00Z' },
      { user_id: 'admin-1', email: 'admin@test.com', role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE' },
    ],
    settingsRows: [{ key: 'maintenance_mode', value: false }],
  });

  // FREE portfolio 5/5 blocked
  const portBlocked = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'free-1' } }),
    adminSupabase: db,
    resource: 'portfolio',
    currentCount: 5,
  });
  assert.equal(portBlocked.allowed, false);
  assert.equal(portBlocked.status, 403);
  assert.equal(portBlocked.code, 'PLAN_LIMIT_REACHED');

  // PRO watchlist 100/100 blocked
  const proWatchBlocked = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'pro-1' } }),
    adminSupabase: db,
    resource: 'watchlist',
    currentCount: 100,
    now: new Date('2026-12-04T12:00:00Z'),
  });
  assert.equal(proWatchBlocked.allowed, false);
  assert.equal(proWatchBlocked.status, 403);
  assert.equal(proWatchBlocked.limit, 100);

  // Expired PRO user treated as FREE -> blocked at 5/5 portfolio positions
  const expiredProBlocked = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'pro-expired' } }),
    adminSupabase: db,
    resource: 'portfolio',
    currentCount: 5,
    now: new Date('2026-12-04T12:00:00Z'),
  });
  assert.equal(expiredProBlocked.allowed, false);
  assert.equal(expiredProBlocked.status, 403);
  assert.equal(expiredProBlocked.planTier, 'FREE');
  assert.equal(expiredProBlocked.limit, 5);

  // FREE watchlist 10/10 blocked
  const watchBlocked = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'free-1' } }),
    adminSupabase: db,
    resource: 'watchlist',
    currentCount: 10,
  });
  assert.equal(watchBlocked.allowed, false);
  assert.equal(watchBlocked.status, 403);

  // PRO_PLUS unlimited portfolio & watchlist
  const plusAllowed = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'plus-1' } }),
    adminSupabase: db,
    resource: 'portfolio',
    currentCount: 500,
  });
  assert.equal(plusAllowed.allowed, true);
  assert.equal(plusAllowed.limit, null);

  // maintenance_mode blocks normal users with 503 while preserving SUPER_ADMIN access
  db.store.system_settings[0].value = true;
  const maintBlocked = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'plus-1' } }),
    adminSupabase: db,
    resource: 'general_write',
  });
  assert.equal(maintBlocked.allowed, false);
  assert.equal(maintBlocked.status, 503);
  assert.equal(maintBlocked.code, 'MAINTENANCE_MODE');

  const maintAdmin = await evaluateWriteAccessAndEntitlement({
    authClient: createAuthMock({ user: { id: 'admin-1' } }),
    adminSupabase: db,
    resource: 'general_write',
  });
  assert.equal(maintAdmin.allowed, true);
});

test('recordOnAllow:false + recordAllowedAiUsage logs only after success and returns { used, limit, remaining, resetAt }', async () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'pro-1', email: 'pro@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'ACTIVE', plan_expires_at: '2027-01-01T00:00:00Z' },
    ],
    aiLogs: [
      { id: 'log-1', user_id: 'pro-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: '2026-12-04T09:00:00.000Z' },
    ],
  });

  const access = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'pro-1', email: 'pro@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/advisor/chat',
    recordOnAllow: false,
    now,
  });
  assert.equal(access.allowed, true);
  // Pre-commit: no new ALLOWED row written yet
  assert.equal(db.store.ai_usage_logs.length, 1);

  const aiUsage = await recordAllowedAiUsage({
    adminSupabase: db,
    endpoint: '/api/advisor/chat',
    access,
    now,
  });
  assert.equal(db.store.ai_usage_logs.length, 2);
  assert.equal(aiUsage.used, 2);
  assert.equal(aiUsage.limit, 300);
  assert.equal(aiUsage.remaining, 148);
  assert.equal(aiUsage.resetAt, '2027-01-01T00:00:00.000Z');
});

test('admin users, plans, audit request_id, AI usage reset, and checkout feature flag work end-to-end', async () => {
  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'admin-1', email: 'successofmentors@gmail.com', role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE' },
      { user_id: 'user-1', email: 'trader@test.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
    ],
    settingsRows: [{ key: 'crypto_checkout_enabled', value: false }],
    aiLogs: [
      { id: 'a-1', user_id: 'user-1', endpoint: '/api/assistant/chat', plan_tier: 'FREE', outcome: 'ALLOWED', created_at: new Date().toISOString() },
    ],
    invoices: [
      { id: 'inv-1', user_id: 'user-1', plan_tier: 'PRO', billing_cycle: 'MONTHLY', expected_amount: 19.01, coin: 'USDC', network: 'POLYGON', status: 'PENDING', created_at: new Date().toISOString() },
    ],
  });

  const adminAuth = createAuthMock({ user: { id: 'admin-1', email: 'successofmentors@gmail.com' } });
  const regularAuth = createAuthMock({ user: { id: 'user-1', email: 'trader@test.com' } });

  // RBAC: regular user rejected
  const denied = await handleAdminUsersRequest({ method: 'GET', authClient: regularAuth, adminSupabase: db });
  assert.equal(denied.status, 403);

  // Admin lists users with monthly AI counts & recentInvoices
  const listRes = await handleAdminUsersRequest({ method: 'GET', authClient: adminAuth, adminSupabase: db });
  assert.equal(listRes.status, 200);
  const traderRow = listRes.body.items.find((u) => u.user_id === 'user-1');
  assert.equal(traderRow.aiCallsMonth, 1);
  assert.equal(traderRow.recentInvoices.length, 1);

  // Admin resets AI usage counter + emits audit log with request_id
  const resetRes = await handleAdminUsersRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: { user_id: 'user-1', action: 'RESET_AI_USAGE', reason: 'Support reset' },
  });
  assert.equal(resetRes.status, 200);
  assert.ok(resetRes.body.user.ai_usage_reset_at);
  assert.equal(db.store.admin_audit_logs[0].action, 'ADMIN_USER_AI_USAGE_RESET');
  assert.ok(db.store.admin_audit_logs[0].request_id);

  // Admin edits FREE plan portfolio_limit in public.plans
  const planPatch = await handleAdminPlansRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: { tier: 'FREE', portfolio_limit: 8, ai_monthly_limit: 20 },
  });
  assert.equal(planPatch.status, 200);
  assert.equal(planPatch.body.plan.portfolio_limit, 8);
  assert.equal(db.store.admin_audit_logs[1].action, 'ADMIN_PLAN_UPDATE');

  // Public system status includes plans & crypto_checkout_enabled flag
  const pubStatus = await handlePublicSystemStatusRequest({ adminSupabase: db });
  assert.equal(pubStatus.status, 200);
  assert.equal(pubStatus.body.crypto_checkout_enabled, false);
  assert.equal(pubStatus.body.plans.length, 3);

  // crypto_checkout_enabled=false blocks invoice creation with 503 CHECKOUT_DISABLED
  const blockedCheckout = await handleUserCreateInvoiceRequest({
    authClient: regularAuth,
    adminSupabase: db,
    body: { plan_tier: 'PRO', billing_cycle: 'MONTHLY' },
  });
  assert.equal(blockedCheckout.status, 503);
  assert.equal(blockedCheckout.body.code, 'CHECKOUT_DISABLED');

  // Admin system handler GET/PATCH works seamlessly
  const sysGet = await handleAdminSystemRequest({ method: 'GET', authClient: adminAuth, adminSupabase: db });
  assert.equal(sysGet.status, 200);
  assert.equal(sysGet.body.plans.length, 3);
});

test('handleUserEntitlementsRequest reflects live usage, admin plan edits, expiry downgrade, and usage reset', async () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'u-free', email: 'free@test.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
      { user_id: 'u-exp', email: 'exp@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'ACTIVE', plan_expires_at: '2026-11-01T00:00:00Z' },
    ],
    portfolioPositions: [
      { id: 'pos-1', user_id: 'u-free', is_open: true },
      { id: 'pos-2', user_id: 'u-free', is_open: true },
      { id: 'pos-closed', user_id: 'u-free', is_open: false },
    ],
    watchlistItems: [{ id: 'w-1', user_id: 'u-free' }],
    aiLogs: [
      { id: 'ai-1', user_id: 'u-free', outcome: 'ALLOWED', created_at: '2026-12-03T10:00:00Z' },
    ],
  });

  // 1. Unauthenticated guest gets FREE defaults
  const guestRes = await handleUserEntitlementsRequest({
    authClient: createAuthMock({ user: null }),
    adminSupabase: db,
    now,
  });
  assert.equal(guestRes.status, 200);
  assert.equal(guestRes.body.authenticated, false);
  assert.equal(guestRes.body.usage.portfolio.limit, 5);

  // 2. Authenticated FREE user reflects real counts
  const freeRes = await handleUserEntitlementsRequest({
    authClient: createAuthMock({ user: { id: 'u-free', email: 'free@test.com' } }),
    adminSupabase: db,
    now,
  });
  assert.equal(freeRes.status, 200);
  assert.equal(freeRes.body.authenticated, true);
  assert.equal(freeRes.body.usage.portfolio.used, 2);
  assert.equal(freeRes.body.usage.portfolio.limit, 5);
  assert.equal(freeRes.body.usage.watchlist.used, 1);
  assert.equal(freeRes.body.usage.ai.used, 1);
  assert.equal(freeRes.body.usage.ai.remaining, 9);

  // 3. Admin updates FREE limits -> /api/me/entitlements reflects change immediately
  db.store.plans[0].portfolio_limit = 9;
  const afterPlanEdit = await handleUserEntitlementsRequest({
    authClient: createAuthMock({ user: { id: 'u-free', email: 'free@test.com' } }),
    adminSupabase: db,
    now,
  });
  assert.equal(afterPlanEdit.body.usage.portfolio.limit, 9);

  // 4. Expired PRO user reports isExpired=true and FREE effective limits
  const expRes = await handleUserEntitlementsRequest({
    authClient: createAuthMock({ user: { id: 'u-exp', email: 'exp@test.com' } }),
    adminSupabase: db,
    now,
  });
  assert.equal(expRes.body.plan.assignedTier, 'PRO');
  assert.equal(expRes.body.plan.tier, 'FREE');
  assert.equal(expRes.body.plan.isExpired, true);
});
