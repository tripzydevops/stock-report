import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleAdminCatalogRequest } from '@/lib/adminHandlers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const outcome = await handleAdminCatalogRequest({
    method: 'GET',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    query: {
      q: url.searchParams.get('q') || undefined,
      market: url.searchParams.get('market') || undefined,
      missing_sector: url.searchParams.get('missing_sector') || undefined,
      active_only: url.searchParams.get('active_only') || undefined,
      limit: url.searchParams.get('limit') || undefined,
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

  const outcome = await handleAdminCatalogRequest({
    method: 'PATCH',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    body,
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
