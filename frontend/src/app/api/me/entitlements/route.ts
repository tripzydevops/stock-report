import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleUserEntitlementsRequest } from '@/lib/saasControls';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const outcome = await handleUserEntitlementsRequest({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
