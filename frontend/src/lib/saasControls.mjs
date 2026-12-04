/**
 * Admin Panel Phase 2 & 2.5:
 * - Single-source-of-truth Plan Entitlements (`public.plans`)
 * - Portfolio / Watchlist server-side paywall & Maintenance write-lock
 * - Monthly + Daily AI Copilot usage metering (`remaining`, `resetAt`, admin Reset Usage)
 * - Operational feature flags (`crypto_checkout_enabled`, `dividend_sync_enabled`, `new_feature_cashflow_strategy`)
 */

import { ADMIN_ROLES, normalizeRole, resolveAdminActor, recordAdminAuditLog } from './adminAuth.mjs';

export const VALID_PLAN_TIERS = ['FREE', 'PRO', 'PRO_PLUS'];
export const VALID_ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED'];
export const VALID_BILLING_PROVIDERS = [
  'manual',
  'nowpayments',
  'coinbase_commerce',
  'btcpay',
  'x402',
  'stripe',
  'paddle',
  'direct_crypto',
];

export const DEFAULT_PLANS = {
  FREE: {
    tier: 'FREE',
    display_name: 'Free',
    portfolio_limit: 5,
    watchlist_limit: 10,
    ai_monthly_limit: 10,
    ai_daily_limit: 15,
    data_refresh_cadence: 'Daily',
    support_tier: 'Community',
    monthly_price_usd: 0,
    yearly_price_usd: 0,
    features: [
      'Up to 5 open portfolio positions',
      'Up to 10 watchlist symbols',
      '10 AI Copilot queries / month',
      'Daily market refresh',
    ],
  },
  PRO: {
    tier: 'PRO',
    display_name: 'Pro',
    portfolio_limit: 50,
    watchlist_limit: 100,
    ai_monthly_limit: 300,
    ai_daily_limit: 150,
    data_refresh_cadence: 'Hourly',
    support_tier: 'Email',
    monthly_price_usd: 19,
    yearly_price_usd: 190,
    features: [
      'Up to 50 open portfolio positions',
      'Up to 100 watchlist symbols',
      '300 AI Copilot queries / month',
      'Full Dividend Ops & Yield Strategy v1.1',
    ],
  },
  PRO_PLUS: {
    tier: 'PRO_PLUS',
    display_name: 'Premium (Pro+)',
    portfolio_limit: null,
    watchlist_limit: null,
    ai_monthly_limit: 1000,
    ai_daily_limit: 500,
    data_refresh_cadence: 'Near-real-time',
    support_tier: 'Priority',
    monthly_price_usd: 39,
    yearly_price_usd: 390,
    features: [
      'Unlimited portfolio positions',
      'Unlimited watchlist symbols',
      '1,000 AI Copilot queries / month',
      'Priority support & near-real-time refresh',
    ],
  },
};

export const DEFAULT_SYSTEM_SETTINGS = {
  maintenance_mode: false,
  maintenance_message: '',
  signups_enabled: true,
  ai_copilot_enabled: true,
  ai_daily_limit_free: 15,
  ai_daily_limit_pro: 150,
  ai_daily_limit_pro_plus: 500,
  crypto_checkout_enabled: true,
  dividend_sync_enabled: true,
  new_feature_cashflow_strategy: true,
};

const SETTING_DESCRIPTIONS = {
  maintenance_mode: 'Show global maintenance banner and lock non-admin writes',
  maintenance_message: 'Optional maintenance notice message shown in banner',
  signups_enabled: 'Allow new user signups in AuthModal',
  ai_copilot_enabled: 'Global kill switch for AI Copilot endpoints',
  ai_daily_limit_free: 'Daily AI Copilot request quota for FREE tier',
  ai_daily_limit_pro: 'Daily AI Copilot request quota for PRO tier',
  ai_daily_limit_pro_plus: 'Daily AI Copilot request quota for PRO_PLUS tier',
  crypto_checkout_enabled: 'Allow users to generate new crypto billing invoices',
  dividend_sync_enabled: 'Allow automated/scheduled dividend sync executions',
  new_feature_cashflow_strategy: 'Enable Dividend Cash-Flow Strategy v1.1 tab',
};

function coerceBoolean(val, fallback) {
  if (typeof val === 'boolean') return val;
  if (val === 'true') return true;
  if (val === 'false') return false;
  return fallback;
}

function coerceLimit(val, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(10000, Math.round(num)));
}

export function parseSystemSettingsRows(rows = []) {
  const next = { ...DEFAULT_SYSTEM_SETTINGS };
  if (!Array.isArray(rows)) return next;

  const map = new Map();
  for (const row of rows) {
    if (row?.key) map.set(String(row.key), row.value);
  }

  for (const boolKey of [
    'maintenance_mode',
    'signups_enabled',
    'ai_copilot_enabled',
    'crypto_checkout_enabled',
    'dividend_sync_enabled',
    'new_feature_cashflow_strategy',
  ]) {
    if (map.has(boolKey)) {
      next[boolKey] = coerceBoolean(map.get(boolKey), next[boolKey]);
    }
  }

  if (map.has('maintenance_message')) {
    const rawMsg = map.get('maintenance_message');
    next.maintenance_message =
      rawMsg === null || rawMsg === undefined ? '' : String(rawMsg).trim().slice(0, 240);
  }
  if (map.has('ai_daily_limit_free')) {
    next.ai_daily_limit_free = coerceLimit(map.get('ai_daily_limit_free'), next.ai_daily_limit_free);
  }
  if (map.has('ai_daily_limit_pro')) {
    next.ai_daily_limit_pro = coerceLimit(map.get('ai_daily_limit_pro'), next.ai_daily_limit_pro);
  }
  if (map.has('ai_daily_limit_pro_plus')) {
    next.ai_daily_limit_pro_plus = coerceLimit(
      map.get('ai_daily_limit_pro_plus'),
      next.ai_daily_limit_pro_plus
    );
  }

  return next;
}

export function normalizeSystemSettingsPatch(payload, current = DEFAULT_SYSTEM_SETTINGS) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Request payload must be a JSON object.' };
  }

  const next = { ...DEFAULT_SYSTEM_SETTINGS, ...current };

  for (const boolKey of [
    'maintenance_mode',
    'signups_enabled',
    'ai_copilot_enabled',
    'crypto_checkout_enabled',
    'dividend_sync_enabled',
    'new_feature_cashflow_strategy',
  ]) {
    if (payload[boolKey] !== undefined) {
      if (typeof payload[boolKey] !== 'boolean') {
        return { ok: false, error: `${boolKey} must be a boolean.` };
      }
      next[boolKey] = payload[boolKey];
    }
  }

  if (payload.maintenance_message !== undefined) {
    const msg = payload.maintenance_message === null ? '' : String(payload.maintenance_message).trim();
    next.maintenance_message = msg.slice(0, 240);
  }

  for (const field of ['ai_daily_limit_free', 'ai_daily_limit_pro', 'ai_daily_limit_pro_plus']) {
    if (payload[field] !== undefined) {
      const n = Number(payload[field]);
      if (!Number.isInteger(n) || n < 0 || n > 10000) {
        return { ok: false, error: `${field} must be an integer between 0 and 10000.` };
      }
      next[field] = n;
    }
  }

  return { ok: true, value: next };
}

export function normalizePlanPatch(payload, existing) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Request payload must be a JSON object.' };
  }

  const next = {
    display_name: existing.display_name,
    portfolio_limit: existing.portfolio_limit,
    watchlist_limit: existing.watchlist_limit,
    ai_monthly_limit: existing.ai_monthly_limit,
    ai_daily_limit: existing.ai_daily_limit,
    data_refresh_cadence: existing.data_refresh_cadence,
    support_tier: existing.support_tier,
    monthly_price_usd: Number(existing.monthly_price_usd || 0),
    yearly_price_usd: Number(existing.yearly_price_usd || 0),
    features: Array.isArray(existing.features) ? existing.features : [],
  };

  if (payload.display_name !== undefined) {
    const trimmed = String(payload.display_name || '').trim();
    if (!trimmed) return { ok: false, error: 'display_name cannot be empty.' };
    next.display_name = trimmed.slice(0, 60);
  }

  for (const nullableIntField of ['portfolio_limit', 'watchlist_limit']) {
    if (payload[nullableIntField] !== undefined) {
      const val = payload[nullableIntField];
      if (val === null || String(val).trim() === '') {
        next[nullableIntField] = null;
      } else {
        const n = Number(val);
        if (!Number.isInteger(n) || n < 1 || n > 100000) {
          return { ok: false, error: `${nullableIntField} must be an integer >= 1 or null for unlimited.` };
        }
        next[nullableIntField] = n;
      }
    }
  }

  for (const intField of ['ai_monthly_limit', 'ai_daily_limit']) {
    if (payload[intField] !== undefined) {
      const n = Number(payload[intField]);
      if (!Number.isInteger(n) || n < 0 || n > 100000) {
        return { ok: false, error: `${intField} must be an integer between 0 and 100000.` };
      }
      next[intField] = n;
    }
  }

  for (const priceField of ['monthly_price_usd', 'yearly_price_usd']) {
    if (payload[priceField] !== undefined) {
      const p = Number(payload[priceField]);
      if (!Number.isFinite(p) || p < 0 || p > 100000) {
        return { ok: false, error: `${priceField} must be a non-negative number.` };
      }
      next[priceField] = Number(p.toFixed(2));
    }
  }

  if (payload.data_refresh_cadence !== undefined) {
    next.data_refresh_cadence = String(payload.data_refresh_cadence || '').trim().slice(0, 60) || existing.data_refresh_cadence;
  }

  if (payload.support_tier !== undefined) {
    next.support_tier = String(payload.support_tier || '').trim().slice(0, 60) || existing.support_tier;
  }

  if (Array.isArray(payload.features)) {
    next.features = payload.features.map((f) => String(f || '').trim()).filter(Boolean).slice(0, 10);
  }

  return { ok: true, value: next };
}

export function resolveEffectivePlanTier(profile, now = new Date()) {
  if (!profile || typeof profile !== 'object') {
    return 'FREE';
  }
  const rawTier = String(profile.plan_tier || 'FREE').trim().toUpperCase();
  const tier = VALID_PLAN_TIERS.includes(rawTier) ? rawTier : 'FREE';
  const role = normalizeRole(profile.role);

  if (role !== 'USER') {
    return tier;
  }

  if (tier !== 'FREE' && profile.plan_expires_at) {
    const expiresMs = new Date(profile.plan_expires_at).getTime();
    const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return 'FREE';
    }
  }

  return tier;
}

export function getDailyAiLimitForTier(planTier, settings = DEFAULT_SYSTEM_SETTINGS, planMap = DEFAULT_PLANS) {
  const tier = String(planTier || 'FREE').trim().toUpperCase();
  if (tier === 'PRO_PLUS') {
    return settings.ai_daily_limit_pro_plus ?? planMap.PRO_PLUS?.ai_daily_limit ?? DEFAULT_PLANS.PRO_PLUS.ai_daily_limit;
  }
  if (tier === 'PRO') {
    return settings.ai_daily_limit_pro ?? planMap.PRO?.ai_daily_limit ?? DEFAULT_PLANS.PRO.ai_daily_limit;
  }
  return settings.ai_daily_limit_free ?? planMap.FREE?.ai_daily_limit ?? DEFAULT_PLANS.FREE.ai_daily_limit;
}

export async function loadSystemSettingsSafe(adminSupabase) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }
  try {
    const { data, error } = await adminSupabase.from('system_settings').select('key, value');
    if (error || !Array.isArray(data)) {
      return { ...DEFAULT_SYSTEM_SETTINGS };
    }
    return parseSystemSettingsRows(data);
  } catch {
    return { ...DEFAULT_SYSTEM_SETTINGS };
  }
}

export async function loadPlansSafe(adminSupabase) {
  const base = {
    FREE: { ...DEFAULT_PLANS.FREE },
    PRO: { ...DEFAULT_PLANS.PRO },
    PRO_PLUS: { ...DEFAULT_PLANS.PRO_PLUS },
  };
  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return base;
  }
  try {
    const { data, error } = await adminSupabase.from('plans').select('*');
    if (error || !Array.isArray(data) || data.length === 0) {
      return base;
    }
    for (const row of data) {
      const tier = String(row?.tier || '').trim().toUpperCase();
      if (!VALID_PLAN_TIERS.includes(tier)) continue;
      base[tier] = {
        ...base[tier],
        ...row,
        tier,
        portfolio_limit:
          row.portfolio_limit === null || row.portfolio_limit === undefined
            ? null
            : Number(row.portfolio_limit),
        watchlist_limit:
          row.watchlist_limit === null || row.watchlist_limit === undefined
            ? null
            : Number(row.watchlist_limit),
        ai_monthly_limit: Number(row.ai_monthly_limit ?? base[tier].ai_monthly_limit),
        ai_daily_limit: Number(row.ai_daily_limit ?? base[tier].ai_daily_limit),
        monthly_price_usd: Number(row.monthly_price_usd ?? base[tier].monthly_price_usd),
        yearly_price_usd: Number(row.yearly_price_usd ?? base[tier].yearly_price_usd),
        features: Array.isArray(row.features) ? row.features : base[tier].features,
      };
    }
    return base;
  } catch {
    return base;
  }
}

async function insertAiUsageLogSafe(adminSupabase, row) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') return;
  try {
    await adminSupabase.from('ai_usage_logs').insert([row]);
  } catch {
    // Telemetry logging must not crash user AI requests
  }
}

async function countAllowedAiLogsSince(adminSupabase, { userId, clientKey, sinceIso }) {
  try {
    let qb = adminSupabase
      .from('ai_usage_logs')
      .select('id', { count: 'exact', head: true })
      .eq('outcome', 'ALLOWED')
      .gte('created_at', sinceIso);

    if (userId) {
      qb = qb.eq('user_id', userId);
    } else {
      qb = qb.eq('client_key', clientKey);
    }

    const res = await qb;
    if (typeof res?.count === 'number') return res.count;
    if (Array.isArray(res?.data)) return res.data.length;
    return 0;
  } catch {
    return 0;
  }
}

function getNextUtcMonthStartIso(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  return new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0)).toISOString();
}

/**
 * Evaluates AI kill-switch, account suspension, monthly plan limit (`public.plans`),
 * and daily limit (`system_settings`), respecting `user_profiles.ai_usage_reset_at`.
 */
export async function evaluateAiAccessAndRecordUsage({
  authClient = null,
  adminSupabase = null,
  endpoint = '/api/assistant/chat',
  clientKey = 'anonymous',
  recordOnAllow = true,
  now = new Date(),
} = {}) {
  const safeClientKey = String(clientKey || 'anonymous').slice(0, 120);
  const resetAt = getNextUtcMonthStartIso(now);

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return {
      allowed: true,
      usedToday: 0,
      dailyLimit: DEFAULT_SYSTEM_SETTINGS.ai_daily_limit_free,
      usedThisPeriod: 0,
      monthlyLimit: DEFAULT_PLANS.FREE.ai_monthly_limit,
      remaining: DEFAULT_PLANS.FREE.ai_monthly_limit,
      resetAt,
      planTier: 'FREE',
      bypassed: false,
      actorContext: { userId: null, userEmail: null, clientKey: safeClientKey, planTier: 'FREE', bypassed: false },
    };
  }

  const [settings, plansMap] = await Promise.all([
    loadSystemSettingsSafe(adminSupabase),
    loadPlansSafe(adminSupabase),
  ]);

  let user = null;
  if (authClient?.auth && typeof authClient.auth.getUser === 'function') {
    try {
      const { data } = await authClient.auth.getUser();
      user = data?.user || null;
    } catch {
      user = null;
    }
  }

  let profile = null;
  if (user?.id) {
    try {
      const { data } = await adminSupabase
        .from('user_profiles')
        .select('user_id, email, role, plan_tier, account_status, plan_expires_at, ai_usage_reset_at')
        .eq('user_id', user.id)
        .maybeSingle();
      profile = data || null;
    } catch {
      profile = null;
    }
  }

  const role = normalizeRole(profile?.role || user?.app_metadata?.role || user?.user_metadata?.role);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const accountStatus = String(profile?.account_status || 'ACTIVE').trim().toUpperCase();
  const effectivePlan = resolveEffectivePlanTier(profile, now);
  const planConfig = plansMap[effectivePlan] || DEFAULT_PLANS.FREE;
  const monthlyLimit = Number(planConfig.ai_monthly_limit ?? DEFAULT_PLANS.FREE.ai_monthly_limit);
  const dailyLimit = getDailyAiLimitForTier(effectivePlan, settings, plansMap);
  const userEmail = profile?.email || user?.email || null;
  const nowIso = now.toISOString();

  if (accountStatus === 'SUSPENDED') {
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: user?.id || null,
      user_email: userEmail,
      client_key: user?.id ? null : safeClientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'SUSPENDED',
      meta: { role },
      created_at: nowIso,
    });
    return {
      allowed: false,
      status: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: 'Account is suspended. Contact support for assistance.',
      usedToday: 0,
      dailyLimit,
      usedThisPeriod: 0,
      monthlyLimit,
      remaining: 0,
      resetAt,
      planTier: effectivePlan,
    };
  }

  if (!settings.ai_copilot_enabled && !isSuperAdmin) {
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: user?.id || null,
      user_email: userEmail,
      client_key: user?.id ? null : safeClientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'DISABLED',
      meta: { role },
      created_at: nowIso,
    });
    return {
      allowed: false,
      status: 503,
      code: 'AI_DISABLED',
      error: 'AI Copilot is temporarily paused by administrator.',
      usedToday: 0,
      dailyLimit,
      usedThisPeriod: 0,
      monthlyLimit,
      remaining: 0,
      resetAt,
      planTier: effectivePlan,
    };
  }

  const utcDayStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
  const utcMonthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0);
  const resetTimestampMs = profile?.ai_usage_reset_at ? new Date(profile.ai_usage_reset_at).getTime() : 0;

  const daySinceIso = new Date(Math.max(utcDayStartMs, Number.isFinite(resetTimestampMs) ? resetTimestampMs : 0)).toISOString();
  const monthSinceIso = new Date(Math.max(utcMonthStartMs, Number.isFinite(resetTimestampMs) ? resetTimestampMs : 0)).toISOString();

  const [usedToday, usedThisPeriod] = await Promise.all([
    countAllowedAiLogsSince(adminSupabase, { userId: user?.id, clientKey: safeClientKey, sinceIso: daySinceIso }),
    countAllowedAiLogsSince(adminSupabase, { userId: user?.id, clientKey: safeClientKey, sinceIso: monthSinceIso }),
  ]);

  if (!isSuperAdmin && (usedThisPeriod >= monthlyLimit || usedToday >= dailyLimit)) {
    const monthlyHit = usedThisPeriod >= monthlyLimit;
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: user?.id || null,
      user_email: userEmail,
      client_key: user?.id ? null : safeClientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'QUOTA_EXCEEDED',
      meta: { usedToday, dailyLimit, usedThisPeriod, monthlyLimit },
      created_at: nowIso,
    });
    return {
      allowed: false,
      status: 429,
      code: 'AI_QUOTA_EXCEEDED',
      error: monthlyHit
        ? `Monthly AI Copilot quota reached (${usedThisPeriod}/${monthlyLimit}) for ${planConfig.display_name}. Upgrade at /billing for higher limits.`
        : `Daily AI Copilot limit reached (${usedToday}/${dailyLimit}) for ${planConfig.display_name}. Upgrade at /billing for higher limits.`,
      usedToday,
      dailyLimit,
      usedThisPeriod,
      monthlyLimit,
      remaining: 0,
      resetAt,
      planTier: effectivePlan,
    };
  }

  const actorContext = {
    userId: user?.id || null,
    userEmail,
    clientKey: user?.id ? null : safeClientKey,
    planTier: effectivePlan,
    bypassed: isSuperAdmin,
  };

  if (recordOnAllow) {
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: actorContext.userId,
      user_email: actorContext.userEmail,
      client_key: actorContext.clientKey,
      endpoint,
      plan_tier: effectivePlan,
      outcome: 'ALLOWED',
      meta: { bypassed: isSuperAdmin },
      created_at: nowIso,
    });
  }

  const nextToday = recordOnAllow ? usedToday + 1 : usedToday;
  const nextPeriod = recordOnAllow ? usedThisPeriod + 1 : usedThisPeriod;
  const remainingMonth = Math.max(0, monthlyLimit - nextPeriod);
  const remainingDay = Math.max(0, dailyLimit - nextToday);
  const remaining = isSuperAdmin ? monthlyLimit : Math.min(remainingMonth, remainingDay);

  return {
    allowed: true,
    usedToday: nextToday,
    dailyLimit,
    usedThisPeriod: nextPeriod,
    monthlyLimit,
    remaining,
    resetAt,
    planTier: effectivePlan,
    bypassed: isSuperAdmin,
    actorContext,
  };
}

/**
 * Records an ALLOWED usage log only after upstream AI execution succeeded and returns `{ used, limit, remaining, resetAt }`.
 */
export async function recordAllowedAiUsage({
  adminSupabase = null,
  endpoint = '/api/assistant/chat',
  access,
  now = new Date(),
} = {}) {
  const monthlyLimit = Number(access?.monthlyLimit ?? DEFAULT_PLANS.FREE.ai_monthly_limit);
  const dailyLimit = Number(access?.dailyLimit ?? DEFAULT_SYSTEM_SETTINGS.ai_daily_limit_free);
  const nextPeriod = Number(access?.usedThisPeriod ?? 0) + 1;
  const nextToday = Number(access?.usedToday ?? 0) + 1;
  const bypassed = Boolean(access?.bypassed);
  const resetAt = access?.resetAt || getNextUtcMonthStartIso(now);

  if (adminSupabase && typeof adminSupabase.from === 'function') {
    const ctx = access?.actorContext || {};
    await insertAiUsageLogSafe(adminSupabase, {
      user_id: ctx.userId || null,
      user_email: ctx.userEmail || null,
      client_key: ctx.clientKey || null,
      endpoint,
      plan_tier: ctx.planTier || access?.planTier || 'FREE',
      outcome: 'ALLOWED',
      meta: { bypassed },
      created_at: now.toISOString(),
    });
  }

  const remaining = bypassed
    ? monthlyLimit
    : Math.max(0, Math.min(monthlyLimit - nextPeriod, dailyLimit - nextToday));

  return {
    used: nextPeriod,
    limit: monthlyLimit,
    remaining,
    resetAt,
  };
}

/**
 * Enforces maintenance_mode write-lock, account suspension, and portfolio/watchlist plan limits.
 */
export async function evaluateWriteAccessAndEntitlement({
  authClient = null,
  adminSupabase = null,
  resource = 'general_write',
  currentCount = 0,
  now = new Date(),
} = {}) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { allowed: true, planTier: 'FREE', limit: null };
  }

  const [settings, plansMap] = await Promise.all([
    loadSystemSettingsSafe(adminSupabase),
    loadPlansSafe(adminSupabase),
  ]);

  let user = null;
  if (authClient?.auth && typeof authClient.auth.getUser === 'function') {
    try {
      const { data } = await authClient.auth.getUser();
      user = data?.user || null;
    } catch {
      user = null;
    }
  }

  let profile = null;
  if (user?.id) {
    try {
      const { data } = await adminSupabase
        .from('user_profiles')
        .select('user_id, role, plan_tier, account_status, plan_expires_at')
        .eq('user_id', user.id)
        .maybeSingle();
      profile = data || null;
    } catch {
      profile = null;
    }
  }

  const role = normalizeRole(profile?.role || user?.app_metadata?.role || user?.user_metadata?.role);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const accountStatus = String(profile?.account_status || 'ACTIVE').trim().toUpperCase();
  const effectivePlan = resolveEffectivePlanTier(profile, now);
  const planConfig = plansMap[effectivePlan] || DEFAULT_PLANS.FREE;

  if (accountStatus === 'SUSPENDED') {
    return {
      allowed: false,
      status: 403,
      code: 'ACCOUNT_SUSPENDED',
      error: 'Account is suspended. Mutations are disabled.',
      planTier: effectivePlan,
    };
  }

  if (settings.maintenance_mode && !isSuperAdmin) {
    return {
      allowed: false,
      status: 503,
      code: 'MAINTENANCE_MODE',
      error:
        settings.maintenance_message ||
        'Platform is currently in maintenance mode. Portfolio writes are temporarily paused.',
      planTier: effectivePlan,
    };
  }

  if (!isSuperAdmin && resource === 'portfolio' && planConfig.portfolio_limit !== null) {
    if (Number(currentCount) >= Number(planConfig.portfolio_limit)) {
      return {
        allowed: false,
        status: 403,
        code: 'PLAN_LIMIT_REACHED',
        error: `${planConfig.display_name} plan limit reached: maximum ${planConfig.portfolio_limit} open portfolio positions. Upgrade at /billing for more.`,
        planTier: effectivePlan,
        limit: Number(planConfig.portfolio_limit),
        currentCount: Number(currentCount),
      };
    }
  }

  if (!isSuperAdmin && resource === 'watchlist' && planConfig.watchlist_limit !== null) {
    if (Number(currentCount) >= Number(planConfig.watchlist_limit)) {
      return {
        allowed: false,
        status: 403,
        code: 'PLAN_LIMIT_REACHED',
        error: `${planConfig.display_name} plan limit reached: maximum ${planConfig.watchlist_limit} watchlist symbols. Upgrade at /billing for more.`,
        planTier: effectivePlan,
        limit: Number(planConfig.watchlist_limit),
        currentCount: Number(currentCount),
      };
    }
  }

  return {
    allowed: true,
    planTier: effectivePlan,
    limit:
      resource === 'portfolio'
        ? planConfig.portfolio_limit
        : resource === 'watchlist'
        ? planConfig.watchlist_limit
        : null,
  };
}

/**
 * Admin handler: list/search users with monthly AI usage & invoice history,
 * or update role/plan/expiry/status or reset AI quota counter.
 */
export async function handleAdminUsersRequest({
  method,
  authClient,
  adminSupabase,
  query = {},
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const now = new Date();
    const utcStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const utcMonthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0);
    const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const lookbackIso = new Date(Math.min(utcMonthStartMs, sevenDaysAgoMs)).toISOString();

    let invoicesData = [];
    try {
      const invRes = await adminSupabase
        .from('crypto_payment_invoices')
        .select('id, user_id, plan_tier, billing_cycle, expected_amount, coin, network, status, tx_hash, created_at')
        .order('created_at', { ascending: false })
        .limit(500);
      if (!invRes.error && Array.isArray(invRes.data)) {
        invoicesData = invRes.data;
      }
    } catch {
      invoicesData = [];
    }

    const [profilesRes, aiLogsRes] = await Promise.all([
      adminSupabase
        .from('user_profiles')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
      adminSupabase
        .from('ai_usage_logs')
        .select('user_id, outcome, created_at')
        .eq('outcome', 'ALLOWED')
        .gte('created_at', lookbackIso)
        .limit(5000),
    ]);

    if (profilesRes.error) {
      return { status: 500, body: { error: profilesRes.error.message } };
    }

    const allProfiles = profilesRes.data || [];
    const resetByUser = new Map();
    for (const p of allProfiles) {
      if (p?.user_id && p.ai_usage_reset_at) {
        const ms = new Date(p.ai_usage_reset_at).getTime();
        if (Number.isFinite(ms)) resetByUser.set(String(p.user_id), ms);
      }
    }

    const usageByUser = new Map();
    for (const log of aiLogsRes.data || []) {
      if (!log?.user_id) continue;
      const uid = String(log.user_id);
      const resetMs = resetByUser.get(uid) || 0;
      const ts = log.created_at ? new Date(log.created_at).getTime() : 0;
      if (ts < resetMs) continue;

      const entry = usageByUser.get(uid) || { aiCallsToday: 0, aiCalls7d: 0, aiCallsMonth: 0 };
      if (ts >= utcMonthStartMs) entry.aiCallsMonth += 1;
      if (ts >= sevenDaysAgoMs) entry.aiCalls7d += 1;
      if (ts >= utcStartMs) entry.aiCallsToday += 1;
      usageByUser.set(uid, entry);
    }

    const invoicesByUser = new Map();
    for (const inv of invoicesData) {
      if (!inv?.user_id) continue;
      const uid = String(inv.user_id);
      const list = invoicesByUser.get(uid) || [];
      if (list.length < 5) {
        list.push(inv);
        invoicesByUser.set(uid, list);
      }
    }

    const summary = {
      totalUsers: allProfiles.length,
      activeUsers: allProfiles.filter((u) => String(u.account_status || 'ACTIVE').toUpperCase() === 'ACTIVE').length,
      suspendedUsers: allProfiles.filter((u) => String(u.account_status || '').toUpperCase() === 'SUSPENDED').length,
      paidUsers: allProfiles.filter((u) => ['PRO', 'PRO_PLUS'].includes(String(u.plan_tier || '').toUpperCase())).length,
      byTier: {
        FREE: allProfiles.filter((u) => String(u.plan_tier || 'FREE').toUpperCase() === 'FREE').length,
        PRO: allProfiles.filter((u) => String(u.plan_tier || '').toUpperCase() === 'PRO').length,
        PRO_PLUS: allProfiles.filter((u) => String(u.plan_tier || '').toUpperCase() === 'PRO_PLUS').length,
      },
    };

    const search = String(query.q || '').trim().toLowerCase();
    const roleFilter = String(query.role || '').trim().toUpperCase();
    const planFilter = String(query.plan_tier || '').trim().toUpperCase();
    const statusFilter = String(query.account_status || '').trim().toUpperCase();

    const filtered = allProfiles
      .filter((u) => {
        if (roleFilter && roleFilter !== 'ALL' && normalizeRole(u.role) !== roleFilter) return false;
        if (planFilter && planFilter !== 'ALL' && String(u.plan_tier || 'FREE').toUpperCase() !== planFilter) return false;
        if (
          statusFilter &&
          statusFilter !== 'ALL' &&
          String(u.account_status || 'ACTIVE').toUpperCase() !== statusFilter
        ) {
          return false;
        }
        if (search) {
          const hay = `${u.email || ''} ${u.display_name || ''} ${u.user_id || ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .map((u) => {
        const usage = usageByUser.get(String(u.user_id)) || {
          aiCallsToday: 0,
          aiCalls7d: 0,
          aiCallsMonth: 0,
        };
        return {
          ...u,
          aiCallsToday: usage.aiCallsToday,
          aiCalls7d: usage.aiCalls7d,
          aiCallsMonth: usage.aiCallsMonth,
          recentInvoices: invoicesByUser.get(String(u.user_id)) || [],
        };
      });

    return {
      status: 200,
      body: {
        items: filtered,
        count: filtered.length,
        summary,
      },
    };
  }

  if (method === 'PATCH') {
    if (!body || typeof body !== 'object') {
      return { status: 400, body: { error: 'Request body must be a JSON object.' } };
    }

    const userId = body.user_id ? String(body.user_id).trim() : null;
    if (!userId) {
      return { status: 400, body: { error: 'user_id is required.' } };
    }

    const { data: existing, error: fetchErr } = await adminSupabase
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr) {
      return { status: 500, body: { error: fetchErr.message } };
    }
    if (!existing) {
      return { status: 404, body: { error: `User profile ${userId} not found.` } };
    }

    const nowIso = new Date().toISOString();

    if (String(body.action || '').trim().toUpperCase() === 'RESET_AI_USAGE') {
      const { data: updated, error: updErr } = await adminSupabase
        .from('user_profiles')
        .update({ ai_usage_reset_at: nowIso, updated_at: nowIso })
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();

      if (updErr) {
        return { status: 500, body: { error: updErr.message } };
      }

      await recordAdminAuditLog(adminSupabase, {
        actorUserId: actor.actorUserId,
        actorEmail: actor.actorEmail,
        actorRole: actor.actorRole,
        action: 'ADMIN_USER_AI_USAGE_RESET',
        targetType: 'user_profiles',
        targetId: userId,
        beforeState: { ai_usage_reset_at: existing.ai_usage_reset_at || null },
        afterState: { ai_usage_reset_at: nowIso },
        reason: body.reason || `Reset AI Copilot usage counter for ${existing.email || userId}`,
      });

      return { status: 200, body: { user: updated } };
    }

    const isSelf = actor.actorUserId && String(actor.actorUserId) === String(userId);
    const updates = { updated_at: nowIso };
    let hasField = false;

    if (body.role !== undefined) {
      const nextRole = String(body.role || '').trim().toUpperCase();
      if (!ADMIN_ROLES.includes(nextRole)) {
        return { status: 400, body: { error: `Invalid role "${body.role}".` } };
      }
      if (isSelf && nextRole !== 'SUPER_ADMIN') {
        return { status: 400, body: { error: 'Cannot demote your own SUPER_ADMIN account.' } };
      }
      updates.role = nextRole;
      hasField = true;
    }

    if (body.plan_tier !== undefined) {
      const nextPlan = String(body.plan_tier || '').trim().toUpperCase();
      if (!VALID_PLAN_TIERS.includes(nextPlan)) {
        return { status: 400, body: { error: `Invalid plan_tier "${body.plan_tier}".` } };
      }
      updates.plan_tier = nextPlan;
      hasField = true;
    }

    if (body.account_status !== undefined) {
      const nextStatus = String(body.account_status || '').trim().toUpperCase();
      if (!VALID_ACCOUNT_STATUSES.includes(nextStatus)) {
        return { status: 400, body: { error: `Invalid account_status "${body.account_status}".` } };
      }
      if (isSelf && nextStatus === 'SUSPENDED') {
        return { status: 400, body: { error: 'Cannot suspend your own active admin account.' } };
      }
      updates.account_status = nextStatus;
      hasField = true;
    }

    if (body.plan_expires_at !== undefined) {
      if (body.plan_expires_at === null || String(body.plan_expires_at).trim() === '') {
        updates.plan_expires_at = null;
      } else {
        const parsed = new Date(body.plan_expires_at);
        if (Number.isNaN(parsed.getTime())) {
          return { status: 400, body: { error: 'Invalid plan_expires_at timestamp.' } };
        }
        updates.plan_expires_at = parsed.toISOString();
      }
      hasField = true;
    }

    if (body.billing_provider !== undefined) {
      if (body.billing_provider === null || String(body.billing_provider).trim() === '') {
        updates.billing_provider = null;
      } else {
        const prov = String(body.billing_provider).trim().toLowerCase();
        if (!VALID_BILLING_PROVIDERS.includes(prov)) {
          return { status: 400, body: { error: `Invalid billing_provider "${body.billing_provider}".` } };
        }
        updates.billing_provider = prov;
      }
      hasField = true;
    }

    if (body.billing_asset !== undefined) {
      const rawAsset = body.billing_asset === null ? null : String(body.billing_asset).trim();
      updates.billing_asset = rawAsset ? rawAsset.slice(0, 60) : null;
      hasField = true;
    }

    if (!hasField) {
      return {
        status: 400,
        body: { error: 'Provide at least one field to update (role, plan_tier, account_status, plan_expires_at).' },
      };
    }

    const { data: updated, error: updErr } = await adminSupabase
      .from('user_profiles')
      .update(updates)
      .eq('user_id', userId)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return { status: 500, body: { error: updErr.message } };
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ADMIN_USER_UPDATE',
      targetType: 'user_profiles',
      targetId: userId,
      beforeState: {
        role: existing.role,
        plan_tier: existing.plan_tier,
        account_status: existing.account_status,
        plan_expires_at: existing.plan_expires_at,
      },
      afterState: {
        role: updated?.role,
        plan_tier: updated?.plan_tier,
        account_status: updated?.account_status,
        plan_expires_at: updated?.plan_expires_at,
      },
      reason: body.reason || `Updated user ${existing.email || userId}`,
    });

    return { status: 200, body: { user: updated } };
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Admin handler: read or edit single-source-of-truth plan entitlements & pricing in `public.plans`.
 */
export async function handleAdminPlansRequest({
  method,
  authClient,
  adminSupabase,
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const plansMap = await loadPlansSafe(adminSupabase);
    return {
      status: 200,
      body: {
        plans: [plansMap.FREE, plansMap.PRO, plansMap.PRO_PLUS],
      },
    };
  }

  if (method === 'PATCH') {
    const tier = String(body?.tier || '').trim().toUpperCase();
    if (!VALID_PLAN_TIERS.includes(tier)) {
      return { status: 400, body: { error: 'Valid plan tier (FREE, PRO, PRO_PLUS) is required.' } };
    }

    const plansMap = await loadPlansSafe(adminSupabase);
    const existing = plansMap[tier];
    const normalized = normalizePlanPatch(body, existing);
    if (!normalized.ok) {
      return { status: 400, body: { error: normalized.error } };
    }

    const row = {
      tier,
      ...normalized.value,
      updated_by: actor.actorEmail,
      updated_at: new Date().toISOString(),
    };

    const { data: updated, error: updErr } = await adminSupabase
      .from('plans')
      .upsert([row], { onConflict: 'tier' })
      .select('*')
      .maybeSingle();

    if (updErr) {
      return { status: 500, body: { error: updErr.message } };
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ADMIN_PLAN_UPDATE',
      targetType: 'plans',
      targetId: tier,
      beforeState: {
        display_name: existing.display_name,
        portfolio_limit: existing.portfolio_limit,
        watchlist_limit: existing.watchlist_limit,
        ai_monthly_limit: existing.ai_monthly_limit,
        monthly_price_usd: existing.monthly_price_usd,
      },
      afterState: {
        display_name: row.display_name,
        portfolio_limit: row.portfolio_limit,
        watchlist_limit: row.watchlist_limit,
        ai_monthly_limit: row.ai_monthly_limit,
        monthly_price_usd: row.monthly_price_usd,
      },
      reason: body?.reason || `Updated entitlements for plan ${tier}`,
    });

    return { status: 200, body: { plan: updated || row } };
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Admin handler: read/update feature flags & AI daily quotas + view 7-day AI usage telemetry.
 */
export async function handleAdminSystemRequest({
  method,
  authClient,
  adminSupabase,
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'SUPER_ADMIN';
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole,
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  if (method === 'GET') {
    const now = new Date();
    const utcStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    const sevenDaysAgoIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    const [settings, plansMap, logsRes] = await Promise.all([
      loadSystemSettingsSafe(adminSupabase),
      loadPlansSafe(adminSupabase),
      adminSupabase
        .from('ai_usage_logs')
        .select('*')
        .gte('created_at', sevenDaysAgoIso)
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    const logs = Array.isArray(logsRes.data) ? logsRes.data : [];
    const byEndpoint = {};
    const byPlan = {};
    const activeActors = new Set();
    let callsToday = 0;
    let calls7d = 0;
    let blocked7d = 0;

    for (const log of logs) {
      const outcome = String(log.outcome || 'ALLOWED').toUpperCase();
      const ts = log.created_at ? new Date(log.created_at).getTime() : 0;
      const endpoint = log.endpoint || 'unknown';
      const plan = log.plan_tier || 'FREE';

      if (outcome === 'ALLOWED') {
        calls7d += 1;
        if (ts >= utcStartMs) callsToday += 1;
        byEndpoint[endpoint] = (byEndpoint[endpoint] || 0) + 1;
        byPlan[plan] = (byPlan[plan] || 0) + 1;
        if (log.user_id) activeActors.add(`u:${log.user_id}`);
        else if (log.client_key) activeActors.add(`c:${log.client_key}`);
      } else {
        blocked7d += 1;
      }
    }

    return {
      status: 200,
      body: {
        settings,
        plans: [plansMap.FREE, plansMap.PRO, plansMap.PRO_PLUS],
        aiUsage: {
          callsToday,
          calls7d,
          blocked7d,
          activeUsers7d: activeActors.size,
          byEndpoint,
          byPlan,
          recentLogs: logs.slice(0, 40),
        },
      },
    };
  }

  if (method === 'PATCH') {
    const current = await loadSystemSettingsSafe(adminSupabase);
    const normalized = normalizeSystemSettingsPatch(body, current);
    if (!normalized.ok) {
      return { status: 400, body: { error: normalized.error } };
    }

    const next = normalized.value;
    const nowIso = new Date().toISOString();
    const keys = Object.keys(DEFAULT_SYSTEM_SETTINGS);
    const rowsToUpsert = [];

    for (const key of keys) {
      if (current[key] !== next[key]) {
        rowsToUpsert.push({
          key,
          value: next[key],
          description: SETTING_DESCRIPTIONS[key] || null,
          updated_by: actor.actorEmail,
          updated_at: nowIso,
        });
      }
    }

    if (rowsToUpsert.length > 0) {
      const { error: upsertErr } = await adminSupabase
        .from('system_settings')
        .upsert(rowsToUpsert, { onConflict: 'key' });

      if (upsertErr) {
        return { status: 500, body: { error: upsertErr.message } };
      }

      await recordAdminAuditLog(adminSupabase, {
        actorUserId: actor.actorUserId,
        actorEmail: actor.actorEmail,
        actorRole: actor.actorRole,
        action: 'ADMIN_SYSTEM_SETTINGS_UPDATE',
        targetType: 'system_settings',
        targetId: rowsToUpsert.map((r) => r.key).join(','),
        beforeState: current,
        afterState: next,
        reason: body?.reason || 'Updated platform feature flags / AI quotas',
      });
    }

    return { status: 200, body: { settings: next } };
  }

  return { status: 405, body: { error: `Method ${method} not allowed.` } };
}

/**
 * Public status handler for maintenance banner, feature flags, and plans catalog.
 */
export async function handlePublicSystemStatusRequest({ adminSupabase = null } = {}) {
  const [settings, plansMap] = await Promise.all([
    loadSystemSettingsSafe(adminSupabase),
    loadPlansSafe(adminSupabase),
  ]);
  return {
    status: 200,
    body: {
      ...settings,
      plans: [plansMap.FREE, plansMap.PRO, plansMap.PRO_PLUS],
    },
  };
}

async function countUserTableSafe(adminSupabase, table, userId, extraFilters = {}) {
  if (!adminSupabase || typeof adminSupabase.from !== 'function' || !userId) return 0;
  try {
    let qb = adminSupabase.from(table).select('id', { count: 'exact', head: true }).eq('user_id', userId);
    for (const [col, val] of Object.entries(extraFilters)) {
      qb = qb.eq(col, val);
    }
    const res = await qb;
    if (typeof res?.count === 'number') return res.count;
    if (Array.isArray(res?.data)) return res.data.length;
    return 0;
  } catch {
    return 0;
  }
}

/**
 * Returns the caller's effective plan entitlements (backed by public.plans),
 * live consumption (portfolio, watchlist, monthly AI), and active feature flags.
 */
export async function handleUserEntitlementsRequest({
  authClient = null,
  adminSupabase = null,
  now = new Date(),
} = {}) {
  const resetAt = getNextUtcMonthStartIso(now);
  const [settings, plansMap] = await Promise.all([
    loadSystemSettingsSafe(adminSupabase),
    loadPlansSafe(adminSupabase),
  ]);

  let user = null;
  if (authClient?.auth && typeof authClient.auth.getUser === 'function') {
    try {
      const { data } = await authClient.auth.getUser();
      user = data?.user || null;
    } catch {
      user = null;
    }
  }

  const publicFlags = {
    maintenance_mode: Boolean(settings.maintenance_mode),
    maintenance_message: String(settings.maintenance_message || ''),
    ai_copilot_enabled: settings.ai_copilot_enabled !== false,
    crypto_checkout_enabled: settings.crypto_checkout_enabled !== false,
  };

  if (!user?.id) {
    const freePlan = plansMap.FREE || DEFAULT_PLANS.FREE;
    return {
      status: 200,
      body: {
        authenticated: false,
        plan: {
          tier: 'FREE',
          assignedTier: 'FREE',
          displayName: freePlan.display_name,
          expiresAt: null,
          isExpired: false,
          isAdmin: false,
          billingProvider: null,
          billingAsset: null,
          accountStatus: 'ACTIVE',
        },
        usage: {
          portfolio: { used: 0, limit: freePlan.portfolio_limit },
          watchlist: { used: 0, limit: freePlan.watchlist_limit },
          ai: {
            used: 0,
            limit: Number(freePlan.ai_monthly_limit),
            remaining: Number(freePlan.ai_monthly_limit),
            resetAt,
          },
        },
        flags: publicFlags,
      },
    };
  }

  let profile = null;
  if (adminSupabase && typeof adminSupabase.from === 'function') {
    try {
      const { data } = await adminSupabase
        .from('user_profiles')
        .select('user_id, email, role, plan_tier, account_status, billing_provider, billing_asset, plan_expires_at, ai_usage_reset_at')
        .eq('user_id', user.id)
        .maybeSingle();
      profile = data || null;
    } catch {
      profile = null;
    }
  }

  const role = normalizeRole(profile?.role || user.app_metadata?.role || user.user_metadata?.role);
  const isAdmin = role === 'SUPER_ADMIN';
  const assignedRaw = String(profile?.plan_tier || 'FREE').trim().toUpperCase();
  const assignedTier = VALID_PLAN_TIERS.includes(assignedRaw) ? assignedRaw : 'FREE';
  const effectiveTier = resolveEffectivePlanTier(profile, now);
  const isExpired = Boolean(
    !isAdmin &&
      assignedTier !== 'FREE' &&
      effectiveTier === 'FREE' &&
      profile?.plan_expires_at
  );

  const planConfig = plansMap[effectiveTier] || DEFAULT_PLANS.FREE;
  const monthlyLimit = Number(planConfig.ai_monthly_limit ?? DEFAULT_PLANS.FREE.ai_monthly_limit);

  const utcMonthStartMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0);
  const resetTsMs = profile?.ai_usage_reset_at ? new Date(profile.ai_usage_reset_at).getTime() : 0;
  const monthSinceIso = new Date(
    Math.max(utcMonthStartMs, Number.isFinite(resetTsMs) ? resetTsMs : 0)
  ).toISOString();

  const [portfolioUsed, watchlistUsed, aiUsed] = await Promise.all([
    countUserTableSafe(adminSupabase, 'portfolio_positions', user.id, { is_open: true }),
    countUserTableSafe(adminSupabase, 'watchlist_items', user.id),
    adminSupabase && typeof adminSupabase.from === 'function'
      ? countAllowedAiLogsSince(adminSupabase, {
          userId: user.id,
          clientKey: '',
          sinceIso: monthSinceIso,
        })
      : Promise.resolve(0),
  ]);

  const remaining = isAdmin ? monthlyLimit : Math.max(0, monthlyLimit - aiUsed);

  return {
    status: 200,
    body: {
      authenticated: true,
      plan: {
        tier: effectiveTier,
        assignedTier,
        displayName: planConfig.display_name,
        expiresAt: profile?.plan_expires_at || null,
        isExpired,
        isAdmin,
        billingProvider: profile?.billing_provider || null,
        billingAsset: profile?.billing_asset || null,
        accountStatus: String(profile?.account_status || 'ACTIVE').trim().toUpperCase(),
      },
      usage: {
        portfolio: {
          used: portfolioUsed,
          limit: isAdmin ? null : planConfig.portfolio_limit,
        },
        watchlist: {
          used: watchlistUsed,
          limit: isAdmin ? null : planConfig.watchlist_limit,
        },
        ai: {
          used: aiUsed,
          limit: monthlyLimit,
          remaining,
          resetAt,
        },
      },
      flags: publicFlags,
    },
  };
}
