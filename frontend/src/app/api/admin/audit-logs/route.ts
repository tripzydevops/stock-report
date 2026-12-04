import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleAdminAuditLogsRequest } from '@/lib/adminHandlers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const outcome = await handleAdminAuditLogsRequest({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    query: {
      target_type: url.searchParams.get('target_type') || undefined,
      action: url.searchParams.get('action') || undefined,
      limit: url.searchParams.get('limit') || undefined,
    },
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
