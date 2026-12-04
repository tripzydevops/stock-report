import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { handleUserVerifyInvoiceRequest } from '@/lib/cryptoBillingHandlers';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const outcome = await handleUserVerifyInvoiceRequest({
    authClient: getAuthenticatedSupabase(request),
    adminSupabase: getAdminSupabase(),
    body,
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
