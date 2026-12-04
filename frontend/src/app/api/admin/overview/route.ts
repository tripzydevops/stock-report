import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleAdminOverviewRequest } from '@/lib/adminHandlers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const outcome = await handleAdminOverviewRequest({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
