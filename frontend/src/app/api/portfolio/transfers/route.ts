import { NextRequest, NextResponse } from 'next/server';
import { handlePortfolioTransfer } from '@/lib/portfolioRouteHandlers';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';
import { evaluateWriteAccessAndEntitlement } from '@/lib/saasControls';

export const dynamic = 'force-dynamic';

/**
 * Server-side validated cash transfers (deposit/withdraw) endpoint with idempotency support.
 */
export async function POST(request: NextRequest) {
  const adminSupabase = getAdminSupabase();
  if (adminSupabase) {
    const authSupabase = getAuthenticatedSupabase(request);
    const { data: { user } } = await authSupabase.auth.getUser();
    if (user) {
      const ent = await evaluateWriteAccessAndEntitlement({
        authClient: authSupabase,
        adminSupabase,
        resource: 'general_write',
      });
      if (!ent.allowed) {
        return NextResponse.json(
          { error: ent.error, code: ent.code, planTier: ent.planTier },
          { status: ent.status || 503 }
        );
      }
    }
  }
  return handlePortfolioTransfer(request);
}
