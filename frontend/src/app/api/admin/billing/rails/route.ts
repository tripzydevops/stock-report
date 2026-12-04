import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleAdminBillingRailsRequest } from '@/lib/cryptoBillingHandlers';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const outcome = await handleAdminBillingRailsRequest({
    method: 'GET',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}

export async function POST(request: NextRequest) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const outcome = await handleAdminBillingRailsRequest({
    method: 'POST',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    body,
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

  const outcome = await handleAdminBillingRailsRequest({
    method: 'PATCH',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    body,
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}

export async function DELETE(request: NextRequest) {
  const url = new URL(request.url);
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  const outcome = await handleAdminBillingRailsRequest({
    method: 'DELETE',
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    query: {
      id: url.searchParams.get('id') || undefined,
    },
    body,
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
