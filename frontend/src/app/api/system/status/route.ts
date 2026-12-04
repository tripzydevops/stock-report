import { NextResponse } from 'next/server';
import { getAdminSupabase } from '@/lib/supabaseServer';
import { handlePublicSystemStatusRequest } from '@/lib/saasControls';

export const dynamic = 'force-dynamic';

export async function GET() {
  const outcome = await handlePublicSystemStatusRequest({
    adminSupabase: getAdminSupabase(),
  });
  return NextResponse.json(outcome.body, { status: outcome.status });
}
