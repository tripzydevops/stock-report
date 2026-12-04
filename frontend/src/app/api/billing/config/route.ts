import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handlePublicBillingConfigRequest } from '@/lib/cryptoBillingHandlers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const outcome = await handlePublicBillingConfigRequest({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
