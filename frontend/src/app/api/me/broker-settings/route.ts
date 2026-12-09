import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSupabase, getAdminSupabase } from '@/lib/supabaseServer';

export const dynamic = 'force-dynamic';

export interface BrokerSettings {
  broker_platform: string;
  bist_commission_pct: number;
  us_commission_usd: number;
  dividend_credit_timing: 'ex_date' | 'payment_date';
}

const DEFAULT_SETTINGS: BrokerSettings = {
  broker_platform: 'midas',
  bist_commission_pct: 0.0,
  us_commission_usd: 1.5,
  dividend_credit_timing: 'ex_date',
};

export async function GET(request: NextRequest) {
  const authClient = getAuthenticatedSupabase(request);
  const { data: userData } = await authClient.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sb = getAdminSupabase() || authClient;
  const { data } = await sb
    .from('user_profiles')
    .select('broker_platform, bist_commission_pct, us_commission_usd, dividend_credit_timing')
    .eq('user_id', user.id)
    .maybeSingle();

  return NextResponse.json({
    broker_platform: data?.broker_platform || DEFAULT_SETTINGS.broker_platform,
    bist_commission_pct:
      data?.bist_commission_pct != null
        ? Number(data.bist_commission_pct)
        : DEFAULT_SETTINGS.bist_commission_pct,
    us_commission_usd:
      data?.us_commission_usd != null
        ? Number(data.us_commission_usd)
        : DEFAULT_SETTINGS.us_commission_usd,
    dividend_credit_timing:
      data?.dividend_credit_timing === 'payment_date' ? 'payment_date' : 'ex_date',
  });
}

export async function PATCH(request: NextRequest) {
  const authClient = getAuthenticatedSupabase(request);
  const { data: userData } = await authClient.auth.getUser();
  const user = userData?.user;
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: Partial<BrokerSettings> = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const broker_platform = String(body.broker_platform || 'midas').slice(0, 40);
  const bist_commission_pct = Math.max(0, Math.min(5, Number(body.bist_commission_pct ?? 0)));
  const us_commission_usd = Math.max(0, Math.min(50, Number(body.us_commission_usd ?? 1.5)));
  const dividend_credit_timing =
    body.dividend_credit_timing === 'payment_date' ? 'payment_date' : 'ex_date';

  const sb = getAdminSupabase() || authClient;
  const { error } = await sb
    .from('user_profiles')
    .update({
      broker_platform,
      bist_commission_pct,
      us_commission_usd,
      dividend_credit_timing,
    })
    .eq('user_id', user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    broker_platform,
    bist_commission_pct,
    us_commission_usd,
    dividend_credit_timing,
  });
}
