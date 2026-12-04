/**
 * Admin-gated Review Queue handler for unverified asset_dividends (e.g. GROSS_EQUALS_NET_REVIEW).
 * Pure ESM so both Next.js API routes and Node unit tests can exercise all branches without HTTP coupling.
 */

import { recordAdminAuditLog, resolveAdminActor } from './adminAuth.mjs';

export const VALID_REVIEW_STATUSES = ['PENDING', 'RESOLVED', 'IGNORED'];
export const ADMIN_EMAIL_ALLOWLIST = ['successofmentors@gmail.com'];

export function isAdminUser(user) {
  if (!user || typeof user !== 'object') return false;
  const email = String(user.email || '').trim().toLowerCase();
  const role = String(user.app_metadata?.role || user.user_metadata?.role || '').trim().toLowerCase();
  return role === 'admin' || ADMIN_EMAIL_ALLOWLIST.includes(email);
}

export function validateReviewPatchPayload(body) {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }

  const id = body.id ? String(body.id).trim() : null;
  const symbol = body.symbol ? String(body.symbol).trim().toUpperCase() : null;
  const exDate = body.ex_date ? String(body.ex_date).trim() : null;

  if (!id && !(symbol && exDate)) {
    return { valid: false, error: 'Provide either id or (symbol and ex_date) to identify the dividend record.' };
  }

  const reviewStatus = String(body.review_status || '').trim().toUpperCase();
  if (!VALID_REVIEW_STATUSES.includes(reviewStatus)) {
    return {
      valid: false,
      error: `Invalid review_status "${body.review_status}". Expected PENDING, RESOLVED, or IGNORED.`,
    };
  }

  let netAmount = undefined;
  if (body.net_amount !== undefined && body.net_amount !== null && body.net_amount !== '') {
    const num = Number(body.net_amount);
    if (!Number.isFinite(num) || num < 0) {
      return { valid: false, error: 'net_amount must be a finite non-negative number.' };
    }
    netAmount = num;
  }

  let grossAmount = undefined;
  if (body.gross_amount !== undefined && body.gross_amount !== null && body.gross_amount !== '') {
    const num = Number(body.gross_amount);
    if (!Number.isFinite(num) || num < 0) {
      return { valid: false, error: 'gross_amount must be a finite non-negative number.' };
    }
    grossAmount = num;
  }

  const resolutionNotes =
    body.resolution_notes !== undefined && body.resolution_notes !== null
      ? String(body.resolution_notes).trim().slice(0, 500)
      : undefined;

  if (reviewStatus === 'RESOLVED' && (!resolutionNotes || resolutionNotes.length === 0)) {
    return {
      valid: false,
      error: 'Resolution notes are required when marking a record RESOLVED.',
    };
  }

  const isConfirmed =
    body.is_confirmed !== undefined ? Boolean(body.is_confirmed) : undefined;

  const source =
    body.source !== undefined && body.source !== null && String(body.source).trim()
      ? String(body.source).trim().toUpperCase().slice(0, 80)
      : undefined;

  return {
    valid: true,
    patch: {
      id,
      symbol,
      ex_date: exDate,
      review_status: reviewStatus,
      net_amount: netAmount,
      gross_amount: grossAmount,
      is_confirmed: isConfirmed,
      resolution_notes: resolutionNotes,
      source,
    },
  };
}

export async function resolveAdminSession(authClient) {
  if (!authClient || !authClient.auth || typeof authClient.auth.getUser !== 'function') {
    return { ok: false, status: 401, error: 'Authentication client unavailable.' };
  }

  try {
    const { data, error } = await authClient.auth.getUser();
    const user = data?.user || null;
    if (error || !user) {
      return { ok: false, status: 401, error: 'Unauthorized: authenticated admin session required.' };
    }
    if (!isAdminUser(user)) {
      return { ok: false, status: 403, error: 'Forbidden: admin privileges required to review dividend queue.' };
    }
    return {
      ok: true,
      user,
      actorEmail: String(user.email || user.id || 'admin'),
    };
  } catch (err) {
    return {
      ok: false,
      status: 401,
      error: err instanceof Error ? err.message : 'Unauthorized',
    };
  }
}

export async function handleReviewQueueGet({
  supabase,
  statusFilter = 'PENDING',
  limit = 50,
} = {}) {
  if (!supabase || typeof supabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const normalizedFilter = String(statusFilter || 'PENDING').trim().toUpperCase();
  const safeLimit = Math.min(200, Math.max(1, Math.round(Number(limit) || 50)));

  let listQuery = supabase
    .from('asset_dividends')
    .select(
      'id, symbol, ex_date, payment_date, amount, net_amount, gross_amount, currency, is_confirmed, source, review_status, review_reason, reviewed_by, reviewed_at, resolution_notes, updated_at'
    )
    .order('ex_date', { ascending: false })
    .limit(safeLimit);

  if (normalizedFilter === 'ALL') {
    listQuery = listQuery.not('review_status', 'is', null);
  } else if (VALID_REVIEW_STATUSES.includes(normalizedFilter)) {
    listQuery = listQuery.eq('review_status', normalizedFilter);
  } else {
    return {
      status: 400,
      body: { error: `Invalid status filter "${statusFilter}". Expected PENDING, RESOLVED, IGNORED, or ALL.` },
    };
  }

  const [
    { data: items, error: listErr },
    { count: pendingCount },
    { count: resolvedCount },
    { count: ignoredCount },
  ] = await Promise.all([
    listQuery,
    supabase.from('asset_dividends').select('id', { count: 'exact', head: true }).eq('review_status', 'PENDING'),
    supabase.from('asset_dividends').select('id', { count: 'exact', head: true }).eq('review_status', 'RESOLVED'),
    supabase.from('asset_dividends').select('id', { count: 'exact', head: true }).eq('review_status', 'IGNORED'),
  ]);

  if (listErr) {
    return { status: 500, body: { error: listErr.message } };
  }

  return {
    status: 200,
    body: {
      items: items || [],
      counts: {
        pending: pendingCount || 0,
        resolved: resolvedCount || 0,
        ignored: ignoredCount || 0,
      },
      filter: normalizedFilter,
    },
  };
}

export async function handleReviewQueuePatch({
  supabase,
  actorUserId = null,
  actorEmail,
  actorRole = 'DATA_ADMIN',
  body,
} = {}) {
  if (!supabase || typeof supabase.from !== 'function') {
    return { status: 500, body: { error: 'Database client unavailable.' } };
  }

  const validation = validateReviewPatchPayload(body);
  if (!validation.valid) {
    return { status: 400, body: { error: validation.error } };
  }

  const patch = validation.patch;

  let findQuery = supabase
    .from('asset_dividends')
    .select(
      'id, symbol, ex_date, payment_date, amount, net_amount, gross_amount, currency, is_confirmed, source, review_status, review_reason, reviewed_by, reviewed_at, resolution_notes'
    );

  if (patch.id) {
    findQuery = findQuery.eq('id', patch.id);
  } else {
    findQuery = findQuery.eq('symbol', patch.symbol).eq('ex_date', patch.ex_date);
  }

  const { data: existing, error: fetchErr } = await findQuery.maybeSingle();
  if (fetchErr) {
    return { status: 500, body: { error: fetchErr.message } };
  }
  if (!existing) {
    return { status: 404, body: { error: 'Dividend record not found.' } };
  }

  const nowIso = new Date().toISOString();
  const updateFields = {
    review_status: patch.review_status,
    updated_at: nowIso,
  };

  if (patch.resolution_notes !== undefined) {
    updateFields.resolution_notes = patch.resolution_notes;
  }

  if (patch.review_status === 'PENDING') {
    updateFields.reviewed_by = null;
    updateFields.reviewed_at = null;
    updateFields.is_confirmed = false;
    updateFields.amount = 0;
  } else if (patch.review_status === 'IGNORED') {
    updateFields.reviewed_by = actorEmail;
    updateFields.reviewed_at = nowIso;
    updateFields.is_confirmed = false;
    updateFields.amount = 0;
  } else {
    // RESOLVED
    updateFields.reviewed_by = actorEmail;
    updateFields.reviewed_at = nowIso;

    const nextNet = patch.net_amount !== undefined ? patch.net_amount : existing.net_amount;
    const nextGross = patch.gross_amount !== undefined ? patch.gross_amount : existing.gross_amount;
    if (nextNet !== undefined && nextNet !== null) {
      updateFields.net_amount = Number(nextNet);
    }
    if (nextGross !== undefined && nextGross !== null) {
      updateFields.gross_amount = Number(nextGross);
    }

    const numericNet = Number(nextNet);
    const shouldConfirm =
      patch.is_confirmed !== undefined ? patch.is_confirmed : Number.isFinite(numericNet) && numericNet > 0;

    updateFields.is_confirmed = shouldConfirm;
    updateFields.amount = shouldConfirm && Number.isFinite(numericNet) && numericNet > 0 ? numericNet : 0;

    if (patch.source) {
      updateFields.source = patch.source;
    } else if (shouldConfirm && String(existing.source || '').includes('GROSS_EQUALS_NET_REVIEW')) {
      updateFields.source = 'KAP_OFFICIAL';
    }
  }

  const { data: updated, error: updateErr } = await supabase
    .from('asset_dividends')
    .update(updateFields)
    .eq('id', existing.id)
    .select(
      'id, symbol, ex_date, payment_date, amount, net_amount, gross_amount, currency, is_confirmed, source, review_status, review_reason, reviewed_by, reviewed_at, resolution_notes, updated_at'
    )
    .maybeSingle();

  if (updateErr) {
    return { status: 500, body: { error: updateErr.message } };
  }

  const finalItem = updated || { ...existing, ...updateFields };

  await recordAdminAuditLog(supabase, {
    actorUserId,
    actorEmail,
    actorRole,
    action: `DIVIDEND_REVIEW_${patch.review_status}`,
    targetType: 'asset_dividends',
    targetId: existing.id,
    beforeState: {
      review_status: existing.review_status,
      net_amount: existing.net_amount,
      amount: existing.amount,
      is_confirmed: existing.is_confirmed,
      source: existing.source,
    },
    afterState: {
      review_status: finalItem.review_status,
      net_amount: finalItem.net_amount,
      amount: finalItem.amount,
      is_confirmed: finalItem.is_confirmed,
      source: finalItem.source,
    },
    reason: patch.resolution_notes || null,
  });

  return {
    status: 200,
    body: {
      success: true,
      item: finalItem,
    },
  };
}

export async function handleDividendReviewRequest({
  method,
  authClient,
  adminSupabase,
  queryStatus = 'PENDING',
  queryLimit = 50,
  body = null,
} = {}) {
  const session = await resolveAdminActor({
    authClient,
    adminSupabase,
    minRole: 'DATA_ADMIN',
  });
  if (!session.ok) {
    return {
      status: session.status,
      body: { error: session.error },
    };
  }

  if (method === 'GET') {
    return handleReviewQueueGet({
      supabase: adminSupabase,
      statusFilter: queryStatus,
      limit: queryLimit,
    });
  }

  if (method === 'PATCH') {
    return handleReviewQueuePatch({
      supabase: adminSupabase,
      actorUserId: session.actorUserId || null,
      actorEmail: session.actorEmail,
      actorRole: session.actorRole || 'DATA_ADMIN',
      body,
    });
  }

  return {
    status: 405,
    body: { error: `Unsupported method ${method}` },
  };
}
