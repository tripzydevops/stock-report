import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { resolveAdminActor, recordAdminAuditLog } from '@/lib/adminAuth';

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization') || '';
    const accessToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!accessToken) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const authClient = getAuthenticatedSupabase(req);
    const adminSupabase = getAdminSupabase();
    if (!adminSupabase) {
      return NextResponse.json({ error: 'Admin database client unavailable' }, { status: 503 });
    }

    const actor = await resolveAdminActor({
      authClient,
      adminSupabase,
      minRole: 'DATA_ADMIN',
    });

    if (!actor.ok) {
      return NextResponse.json({ error: actor.error || 'Forbidden' }, { status: actor.status || 403 });
    }

    const body = await req.json();
    const assetId = typeof body?.assetId === 'string' ? body.assetId.trim() : '';
    const symbol = typeof body?.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    if (!assetId) {
      return NextResponse.json({ error: 'assetId is required' }, { status: 400 });
    }

    const { error: updateErr } = await adminSupabase
      .from('assets')
      .update({ is_active: false })
      .eq('id', assetId);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    await recordAdminAuditLog(adminSupabase, {
      actorUserId: actor.actorUserId || null,
      actorEmail: actor.actorEmail || 'admin',
      actorRole: actor.actorRole || 'DATA_ADMIN',
      action: 'asset.deactivate',
      targetType: 'asset',
      targetId: assetId,
      beforeState: { symbol, is_active: true },
      afterState: { symbol, is_active: false },
    });

    return NextResponse.json({ ok: true, assetId, symbol });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Internal server error' }, { status: 500 });
  }
}
