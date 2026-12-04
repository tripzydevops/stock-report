import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SYSTEM_SETTINGS,
  parseSystemSettingsRows,
  normalizeSystemSettingsPatch,
  resolveEffectivePlanTier,
  evaluateAiAccessAndRecordUsage,
  handleAdminUsersRequest,
  handleAdminSystemRequest,
  handlePublicSystemStatusRequest,
} from '../saasControls.mjs';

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
  aiLogs = [],
  auditLogs = [],
} = {}) {
  const store = {
    user_profiles: profiles.map((p) => ({ ...p })),
    system_settings: settingsRows.map((s) => ({ ...s })),
    ai_usage_logs: aiLogs.map((l) => ({ ...l })),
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
          for (const row of rows) {
            const idx = store[table].findIndex((r) => r.key === row.key);
            if (idx >= 0) {
              store[table][idx] = { ...store[table][idx], ...row };
            } else {
              store[table].push({ ...row });
            }
          }
          state.mode = 'upsert';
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
  ]);
  assert.equal(parsed.maintenance_mode, true);
  assert.equal(parsed.maintenance_message, 'Upgrading DB');
  assert.equal(parsed.ai_daily_limit_free, 25);
  assert.equal(parsed.signups_enabled, true);

  const invalidLimit = normalizeSystemSettingsPatch({ ai_daily_limit_free: -5 }, DEFAULT_SYSTEM_SETTINGS);
  assert.equal(invalidLimit.ok, false);

  const validPatch = normalizeSystemSettingsPatch(
    { signups_enabled: false, ai_daily_limit_pro: 200 },
    DEFAULT_SYSTEM_SETTINGS
  );
  assert.equal(validPatch.ok, true);
  assert.equal(validPatch.value.signups_enabled, false);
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

test('evaluateAiAccessAndRecordUsage enforces per-plan daily quotas, kill-switch, and suspension', async () => {
  const now = new Date('2026-12-04T12:00:00Z');
  const todayTs = '2026-12-04T09:00:00.000Z';

  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'free-1', email: 'free@test.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
      { user_id: 'pro-1', email: 'pro@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'ACTIVE', plan_expires_at: '2027-01-01T00:00:00Z' },
      { user_id: 'susp-1', email: 'susp@test.com', role: 'USER', plan_tier: 'PRO', account_status: 'SUSPENDED' },
      { user_id: 'admin-1', email: 'admin@test.com', role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE' },
    ],
    settingsRows: [
      { key: 'ai_copilot_enabled', value: true },
      { key: 'ai_daily_limit_free', value: 2 },
      { key: 'ai_daily_limit_pro', value: 5 },
    ],
    aiLogs: [
      { id: 'l-1', user_id: 'free-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: todayTs },
      { id: 'l-2', user_id: 'free-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: todayTs },
      { id: 'l-3', user_id: 'pro-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: todayTs },
      { id: 'l-4', user_id: 'pro-1', outcome: 'ALLOWED', endpoint: '/api/assistant/chat', created_at: todayTs },
    ],
  });

  // 1. FREE user at limit (2/2) -> 429 QUOTA_EXCEEDED
  const freeBlocked = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'free-1', email: 'free@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/chat',
    now,
  });
  assert.equal(freeBlocked.allowed, false);
  assert.equal(freeBlocked.status, 429);
  assert.equal(freeBlocked.code, 'AI_QUOTA_EXCEEDED');

  // 2. PRO user with 2/5 calls -> ALLOWED
  const proAllowed = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'pro-1', email: 'pro@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/advisor/chat',
    now,
  });
  assert.equal(proAllowed.allowed, true);
  assert.equal(proAllowed.planTier, 'PRO');
  assert.equal(proAllowed.usedToday, 3);

  // 3. SUSPENDED user -> 403 ACCOUNT_SUSPENDED
  const suspBlocked = await evaluateAiAccessAndRecordUsage({
    authClient: createAuthMock({ user: { id: 'susp-1', email: 'susp@test.com' } }),
    adminSupabase: db,
    endpoint: '/api/assistant/playbook',
    now,
  });
  assert.equal(suspBlocked.allowed, false);
  assert.equal(suspBlocked.status, 403);
  assert.equal(suspBlocked.code, 'ACCOUNT_SUSPENDED');

  // 4. Disable AI kill switch -> blocks PRO user (503) but lets SUPER_ADMIN pass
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

test('handleAdminUsersRequest & handleAdminSystemRequest enforce RBAC, self-protection, and audit logging', async () => {
  const db = createSaasSupabaseMock({
    profiles: [
      { user_id: 'admin-1', email: 'successofmentors@gmail.com', role: 'SUPER_ADMIN', plan_tier: 'PRO_PLUS', account_status: 'ACTIVE' },
      { user_id: 'user-1', email: 'trader@test.com', role: 'USER', plan_tier: 'FREE', account_status: 'ACTIVE' },
    ],
    aiLogs: [
      { id: 'a-1', user_id: 'user-1', endpoint: '/api/assistant/chat', plan_tier: 'FREE', outcome: 'ALLOWED', created_at: new Date().toISOString() },
    ],
  });

  const adminAuth = createAuthMock({ user: { id: 'admin-1', email: 'successofmentors@gmail.com' } });
  const regularAuth = createAuthMock({ user: { id: 'user-1', email: 'trader@test.com' } });

  // RBAC: regular user rejected
  const denied = await handleAdminUsersRequest({ method: 'GET', authClient: regularAuth, adminSupabase: db });
  assert.equal(denied.status, 403);

  // Admin lists users with AI counts & summary
  const listRes = await handleAdminUsersRequest({ method: 'GET', authClient: adminAuth, adminSupabase: db });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.summary.totalUsers, 2);
  const traderRow = listRes.body.items.find((u) => u.user_id === 'user-1');
  assert.equal(traderRow.aiCallsToday, 1);

  // Self-suspension blocked (400)
  const selfSusp = await handleAdminUsersRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: { user_id: 'admin-1', account_status: 'SUSPENDED' },
  });
  assert.equal(selfSusp.status, 400);

  // Admin upgrades user-1 to PRO + suspends/updates with audit trail
  const updRes = await handleAdminUsersRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: { user_id: 'user-1', plan_tier: 'PRO', reason: 'Granted PRO trial' },
  });
  assert.equal(updRes.status, 200);
  assert.equal(updRes.body.user.plan_tier, 'PRO');
  assert.equal(db.store.admin_audit_logs[0].action, 'ADMIN_USER_UPDATE');

  // Admin updates system settings & public status reflects changes
  const sysPatch = await handleAdminSystemRequest({
    method: 'PATCH',
    authClient: adminAuth,
    adminSupabase: db,
    body: {
      maintenance_mode: true,
      maintenance_message: 'Scheduled deploy',
      signups_enabled: false,
      ai_daily_limit_free: 10,
      reason: 'Pre-release lock',
    },
  });
  assert.equal(sysPatch.status, 200);
  assert.equal(sysPatch.body.settings.maintenance_mode, true);
  assert.equal(sysPatch.body.settings.signups_enabled, false);
  assert.equal(db.store.admin_audit_logs[1].action, 'ADMIN_SYSTEM_SETTINGS_UPDATE');

  const pubStatus = await handlePublicSystemStatusRequest({ adminSupabase: db });
  assert.equal(pubStatus.status, 200);
  assert.equal(pubStatus.body.maintenance_mode, true);
  assert.equal(pubStatus.body.maintenance_message, 'Scheduled deploy');
  assert.equal(pubStatus.body.signups_enabled, false);
});
