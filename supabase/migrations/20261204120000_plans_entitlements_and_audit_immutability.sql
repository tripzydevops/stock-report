-- Migration: 20261204120000_plans_entitlements_and_audit_immutability.sql
-- Purpose: Admin Panel Phase 2.5 - public.plans entitlements table, operational feature flags,
-- per-user ai_usage_reset_at support, and DB-enforced append-only admin_audit_logs with request_id.

-- 1. public.plans table (single source of truth for entitlements & pricing)
CREATE TABLE IF NOT EXISTS public.plans (
    tier TEXT PRIMARY KEY CHECK (tier IN ('FREE', 'PRO', 'PRO_PLUS')),
    display_name TEXT NOT NULL,
    portfolio_limit INTEGER,
    watchlist_limit INTEGER,
    ai_monthly_limit INTEGER NOT NULL,
    ai_daily_limit INTEGER NOT NULL,
    data_refresh_cadence TEXT NOT NULL,
    support_tier TEXT NOT NULL,
    monthly_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
    yearly_price_usd NUMERIC(10, 2) NOT NULL DEFAULT 0,
    features JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'plans'
          AND policyname = 'Anyone can read plans'
    ) THEN
        CREATE POLICY "Anyone can read plans"
            ON public.plans
            FOR SELECT
            USING (TRUE);
    END IF;
END $$;

INSERT INTO public.plans (
    tier,
    display_name,
    portfolio_limit,
    watchlist_limit,
    ai_monthly_limit,
    ai_daily_limit,
    data_refresh_cadence,
    support_tier,
    monthly_price_usd,
    yearly_price_usd,
    features
)
VALUES
    (
        'FREE',
        'Free',
        5,
        10,
        10,
        15,
        'Daily',
        'Community',
        0,
        0,
        '["Up to 5 open portfolio positions","Up to 10 watchlist symbols","10 AI Copilot queries / month","Daily market refresh"]'::jsonb
    ),
    (
        'PRO',
        'Pro',
        50,
        100,
        300,
        150,
        'Hourly',
        'Email',
        19,
        190,
        '["Up to 50 open portfolio positions","Up to 100 watchlist symbols","300 AI Copilot queries / month","Full Dividend Ops & Yield Strategy v1.1"]'::jsonb
    ),
    (
        'PRO_PLUS',
        'Premium (Pro+)',
        NULL,
        NULL,
        1000,
        500,
        'Near-real-time',
        'Priority',
        39,
        390,
        '["Unlimited portfolio positions","Unlimited watchlist symbols","1,000 AI Copilot queries / month","Priority support & near-real-time refresh"]'::jsonb
    )
ON CONFLICT (tier) DO NOTHING;

-- 2. Additional operational feature flags in public.system_settings
INSERT INTO public.system_settings (key, value, description)
VALUES
    ('crypto_checkout_enabled', 'true'::jsonb, 'Allow users to generate new crypto billing invoices'),
    ('dividend_sync_enabled', 'true'::jsonb, 'Allow automated/scheduled dividend sync executions'),
    ('new_feature_cashflow_strategy', 'true'::jsonb, 'Enable Dividend Cash-Flow Strategy v1.1 tab')
ON CONFLICT (key) DO NOTHING;

DROP POLICY IF EXISTS "Anyone can read public system settings" ON public.system_settings;
CREATE POLICY "Anyone can read public system settings"
    ON public.system_settings
    FOR SELECT
    USING (
        key IN (
            'maintenance_mode',
            'maintenance_message',
            'signups_enabled',
            'ai_copilot_enabled',
            'ai_daily_limit_free',
            'ai_daily_limit_pro',
            'ai_daily_limit_pro_plus',
            'crypto_checkout_enabled',
            'dividend_sync_enabled',
            'new_feature_cashflow_strategy'
        )
    );

-- 3. Support per-user AI usage reset timestamps
ALTER TABLE public.user_profiles
    ADD COLUMN IF NOT EXISTS ai_usage_reset_at TIMESTAMPTZ;

-- 4. Request ID + DB-enforced append-only immutability on public.admin_audit_logs
ALTER TABLE public.admin_audit_logs
    ADD COLUMN IF NOT EXISTS request_id TEXT;

CREATE OR REPLACE FUNCTION public.prevent_admin_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'admin_audit_logs is append-only; UPDATE and DELETE operations are prohibited.';
END;
$$;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_append_only ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON public.admin_audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.prevent_admin_audit_log_mutation();

-- Rollback instructions:
-- DROP TRIGGER IF EXISTS trg_admin_audit_logs_append_only ON public.admin_audit_logs;
-- DROP FUNCTION IF EXISTS public.prevent_admin_audit_log_mutation();
-- ALTER TABLE public.admin_audit_logs DROP COLUMN IF EXISTS request_id;
-- ALTER TABLE public.user_profiles DROP COLUMN IF EXISTS ai_usage_reset_at;
-- DROP TABLE IF EXISTS public.plans;
