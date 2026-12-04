/**
 * Admin Console API handlers for /api/admin/overview, /api/admin/catalog, and /api/admin/audit-logs.
 * Pure ESM so both Next.js API routes and Node unit tests can exercise all logic cleanly.
 */

import { resolveAdminActor, recordAdminAuditLog } from './adminAuth.mjs';
import {
  computeSourceCoverage,
  evaluateDividendSyncHealth,
  mergeYahooCoverageCounts,
} from './dividendMonitor.mjs';

const VALID_ASSET_CLASSES = ['stock', 'etf', 'fund'];
const VALID_CURRENCIES = ['TRY', 'USD', 'EUR'];

/**
 * Aggregates system health, dividend coverage, asset catalog gaps, user/plan counts, and data freshness.
 */
export async function handleAdminOverviewRequest({ authClient, adminSupabase } = {}) {
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole: 'SUPPORT',
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const [
    runsRes,
    reviewRes,
    nonYahooRes,
    yahooConfRes,
    yahooUnconfRes,
    assetsTotalRes,
    assetsActiveRes,
    missingSectorRes,
    bistCountRes,
    usCountRes,
    tefasCountRes,
    usersRes,
    paidUsersRes,
    positionsRes,
    signalsRes,
    reportsCountRes,
    latestPriceRes,
    latestFxRes,
    latestReportRes,
  ] = await Promise.all([
    adminSupabase.from('dividend_sync_runs').select('*').order('completed_at', { ascending: false }).limit(30),
    adminSupabase.from('asset_dividends').select('id', { count: 'exact', head: true }).eq('review_status', 'PENDING'),
    adminSupabase.from('asset_dividends').select('source, is_confirmed, review_status').not('source', 'ilike', 'YAHOO%').limit(2000),
    adminSupabase.from('asset_dividends').select('id', { count: 'exact', head: true }).ilike('source', 'YAHOO%').eq('is_confirmed', true),
    adminSupabase.from('asset_dividends').select('id', { count: 'exact', head: true }).ilike('source', 'YAHOO%').eq('is_confirmed', false),
    adminSupabase.from('assets').select('id', { count: 'exact', head: true }),
    adminSupabase.from('assets').select('id', { count: 'exact', head: true }).eq('is_active', true),
    adminSupabase.from('assets').select('id', { count: 'exact', head: true }).eq('is_active', true).or('sector.is.null,sector.eq.'),
    adminSupabase.from('assets').select('id', { count: 'exact', head: true }).eq('market', 'BIST'),
    adminSupabase.from('assets').select('id', { count: 'exact', head: true }).eq('market', 'US'),
    adminSupabase.from('assets').select('id', { count: 'exact', head: true }).eq('market', 'TEFAS'),
    adminSupabase.from('user_profiles').select('user_id', { count: 'exact', head: true }),
    adminSupabase.from('user_profiles').select('user_id', { count: 'exact', head: true }).in('plan_tier', ['PRO', 'PRO_PLUS']),
    adminSupabase.from('portfolio_positions').select('id', { count: 'exact', head: true }).eq('is_open', true),
    adminSupabase.from('trade_signals').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    adminSupabase.from('report_files').select('id', { count: 'exact', head: true }),
    adminSupabase.from('price_history').select('date').order('date', { ascending: false }).limit(1).maybeSingle(),
    adminSupabase.from('fx_rates').select('date').order('date', { ascending: false }).limit(1).maybeSingle(),
    adminSupabase.from('report_files').select('generated_at, report_type').order('generated_at', { ascending: false }).limit(1).maybeSingle(),
  ]);

  const baseCoverage = computeSourceCoverage(nonYahooRes.data || []);
  const sourceCoverage = mergeYahooCoverageCounts(
    baseCoverage,
    yahooConfRes.count || 0,
    yahooUnconfRes.count || 0
  );
  const resolvedReviewCount =
    typeof reviewRes.count === 'number' ? reviewRes.count : sourceCoverage.pendingReviewRows;

  const syncHealth = evaluateDividendSyncHealth({
    runs: runsRes.data || [],
    reviewCount: resolvedReviewCount,
  });

  return {
    status: 200,
    body: {
      actor: {
        email: actor.actorEmail,
        role: actor.actorRole,
      },
      syncHealth: {
        ...syncHealth,
        sourceCoverage,
        recentRuns: (runsRes.data || []).slice(0, 15),
      },
      catalog: {
        totalAssets: assetsTotalRes.count || 0,
        activeAssets: assetsActiveRes.count || 0,
        missingSectorCount: missingSectorRes.count || 0,
        byMarket: {
          BIST: bistCountRes.count || 0,
          US: usCountRes.count || 0,
          TEFAS: tefasCountRes.count || 0,
        },
      },
      platform: {
        totalUsers: usersRes.count || 0,
        paidUsers: paidUsersRes.count || 0,
        openPositionsCount: positionsRes.count || 0,
        openSignalsCount: signalsRes.count || 0,
        reportsCount: reportsCountRes.count || 0,
      },
      freshness: {
        latestPriceDate: latestPriceRes.data?.date || null,
        latestFxDate: latestFxRes.data?.date || null,
        latestReportAt: latestReportRes.data?.generated_at || null,
        latestReportType: latestReportRes.data?.report_type || null,
      },
      checkedAt: new Date().toISOString(),
    },
  };
}

/**
 * Lists or updates public.assets catalog metadata (sector, active flag, name, class, currency).
 */
export async function handleAdminCatalogRequest({
  method,
  authClient,
  adminSupabase,
  query = {},
  body = null,
} = {}) {
  const minRole = method === 'GET' ? 'SUPPORT' : 'DATA_ADMIN';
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
    const search = String(query.q || '').trim();
    const market = String(query.market || '').trim().toUpperCase();
    const missingSector = String(query.missing_sector || '').toLowerCase() === 'true';
    const activeOnly = String(query.active_only || '').toLowerCase() === 'true';
    const safeLimit = Math.min(200, Math.max(1, Math.round(Number(query.limit) || 100)));

    let qb = adminSupabase
      .from('assets')
      .select('id, symbol, name, asset_class, market, currency, sector, is_active, updated_at')
      .order('symbol', { ascending: true })
      .limit(safeLimit);

    if (market && market !== 'ALL') {
      qb = qb.eq('market', market);
    }
    if (activeOnly) {
      qb = qb.eq('is_active', true);
    }
    if (missingSector) {
      qb = qb.or('sector.is.null,sector.eq.');
    }
    if (search) {
      qb = qb.or(`symbol.ilike.%${search}%,name.ilike.%${search}%,sector.ilike.%${search}%`);
    }

    const { data, error } = await qb;
    if (error) {
      return { status: 500, body: { error: error.message } };
    }

    return {
      status: 200,
      body: {
        items: data || [],
        count: (data || []).length,
      },
    };
  }

  if (method === 'PATCH') {
    if (!body || typeof body !== 'object') {
      return { status: 400, body: { error: 'Request body must be a JSON object.' } };
    }

    const id = body.id ? String(body.id).trim() : null;
    if (!id) {
      return { status: 400, body: { error: 'Asset id is required.' } };
    }

    const updates = { updated_at: new Date().toISOString() };
    let hasField = false;

    if (body.name !== undefined) {
      const trimmedName = String(body.name || '').trim();
      if (!trimmedName) {
        return { status: 400, body: { error: 'Asset name cannot be empty.' } };
      }
      updates.name = trimmedName.slice(0, 255);
      hasField = true;
    }

    if (body.sector !== undefined) {
      const trimmedSector = body.sector === null ? null : String(body.sector).trim();
      updates.sector = trimmedSector ? trimmedSector.slice(0, 100) : null;
      hasField = true;
    }

    if (body.is_active !== undefined) {
      updates.is_active = Boolean(body.is_active);
      hasField = true;
    }

    if (body.asset_class !== undefined) {
      const cls = String(body.asset_class || '').trim().toLowerCase();
      if (!VALID_ASSET_CLASSES.includes(cls)) {
        return { status: 400, body: { error: `Invalid asset_class "${body.asset_class}".` } };
      }
      updates.asset_class = cls;
      hasField = true;
    }

    if (body.currency !== undefined) {
      const cur = String(body.currency || '').trim().toUpperCase();
      if (!VALID_CURRENCIES.includes(cur)) {
        return { status: 400, body: { error: `Invalid currency "${body.currency}".` } };
      }
      updates.currency = cur;
      hasField = true;
    }

    if (!hasField) {
      return { status: 400, body: { error: 'Provide at least one field to update (sector, is_active, name, asset_class, currency).' } };
    }

    const { data: existing, error: fetchErr } = await adminSupabase
      .from('assets')
      .select('id, symbol, name, asset_class, market, currency, sector, is_active')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr) {
      return { status: 500, body: { error: fetchErr.message } };
    }
    if (!existing) {
      return { status: 404, body: { error: 'Asset not found.' } };
    }

    const { data: updated, error: updErr } = await adminSupabase
      .from('assets')
      .update(updates)
      .eq('id', id)
      .select('id, symbol, name, asset_class, market, currency, sector, is_active, updated_at')
      .maybeSingle();

    if (updErr) {
      return { status: 500, body: { error: updErr.message } };
    }

    const finalItem = updated || { ...existing, ...updates };
    const reason = body.reason ? String(body.reason).trim().slice(0, 500) : null;

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId,
      actorEmail: actor.actorEmail,
      actorRole: actor.actorRole,
      action: 'ASSET_CATALOG_UPDATED',
      targetType: 'assets',
      targetId: existing.id,
      beforeState: {
        name: existing.name,
        sector: existing.sector,
        is_active: existing.is_active,
        asset_class: existing.asset_class,
        currency: existing.currency,
      },
      afterState: {
        name: finalItem.name,
        sector: finalItem.sector,
        is_active: finalItem.is_active,
        asset_class: finalItem.asset_class,
        currency: finalItem.currency,
      },
      reason: reason || `Updated catalog metadata for ${existing.symbol}`,
    });

    return {
      status: 200,
      body: {
        success: true,
        item: finalItem,
      },
    };
  }

  return { status: 405, body: { error: `Unsupported method ${method}` } };
}

/**
 * Lists recent immutable admin audit log entries.
 */
export async function handleAdminAuditLogsRequest({
  authClient,
  adminSupabase,
  query = {},
} = {}) {
  const actor = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole: 'SUPPORT',
  });
  if (!actor.ok) {
    return { status: actor.status, body: { error: actor.error } };
  }

  if (!adminSupabase || typeof adminSupabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const safeLimit = Math.min(100, Math.max(1, Math.round(Number(query.limit) || 50)));
  const targetType = String(query.target_type || '').trim();
  const action = String(query.action || '').trim();

  let qb = adminSupabase
    .from('admin_audit_logs')
    .select('id, actor_user_id, actor_email, actor_role, action, target_type, target_id, before_state, after_state, reason, created_at')
    .order('created_at', { ascending: false })
    .limit(safeLimit);

  if (targetType) {
    qb = qb.eq('target_type', targetType);
  }
  if (action) {
    qb = qb.eq('action', action);
  }

  const { data, error } = await qb;
  if (error) {
    return { status: 500, body: { error: error.message } };
  }

  return {
    status: 200,
    body: {
      items: data || [],
      count: (data || []).length,
    },
  };
}
