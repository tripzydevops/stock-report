import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleDividendReviewRequest } from '@/lib/dividendReviewHandler';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const queryStatus = url.searchParams.get('status') || 'PENDING';
  const queryLimit = Number(url.searchParams.get('limit') || '50');

  const outcome = await handleDividendReviewRequest({
    method: 'GET',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    queryStatus,
    queryLimit,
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

  const outcome = await handleDividendReviewRequest({
    method: 'PATCH',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    body,
  });

  return NextResponse.json(outcome.body, { status: outcome.status });
}
