import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleAdminUsersRequest } from '@/lib/saasControls';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const outcome = await handleAdminUsersRequest({
    method: 'GET',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    query: {
      q: url.searchParams.get('q') || undefined,
      role: url.searchParams.get('role') || undefined,
      plan_tier: url.searchParams.get('plan_tier') || undefined,
      account_status: url.searchParams.get('account_status') || undefined,
    },
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}

export async function PATCH(request: NextRequest) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const outcome = await handleAdminUsersRequest({
    method: 'PATCH',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    body,
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
