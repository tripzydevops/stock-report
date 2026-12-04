-- Migration: 20261204110000_admin_saas_controls_ai_usage_and_flags.sql
-- Purpose: Admin Panel Phase 2 - System feature flags & AI daily quotas (public.system_settings),
-- AI Copilot request & quota logs (public.ai_usage_logs), and automatic user_profiles creation trigger.

-- 1. public.system_settings table
CREATE TABLE IF NOT EXISTS public.system_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    description TEXT,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'system_settings'
          AND policyname = 'Anyone can read public system settings'
    ) THEN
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
                    'ai_daily_limit_pro_plus'
                )
            );
    END IF;
END $$;

INSERT INTO public.system_settings (key, value, description)
VALUES
    ('maintenance_mode', 'false'::jsonb, 'Show global maintenance banner to platform users'),
    ('maintenance_message', '""'::jsonb, 'Optional maintenance notice message shown in banner'),
    ('signups_enabled', 'true'::jsonb, 'Allow new user signups in AuthModal'),
    ('ai_copilot_enabled', 'true'::jsonb, 'Global kill switch for AI Copilot endpoints'),
    ('ai_daily_limit_free', '15'::jsonb, 'Daily AI Copilot request quota for FREE tier'),
    ('ai_daily_limit_pro', '150'::jsonb, 'Daily AI Copilot request quota for PRO tier'),
    ('ai_daily_limit_pro_plus', '500'::jsonb, 'Daily AI Copilot request quota for PRO_PLUS tier')
ON CONFLICT (key) DO NOTHING;

-- 2. public.ai_usage_logs table
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    user_email TEXT,
    client_key TEXT,
    endpoint TEXT NOT NULL,
    plan_tier TEXT NOT NULL DEFAULT 'FREE',
    outcome TEXT NOT NULL DEFAULT 'ALLOWED' CHECK (outcome IN ('ALLOWED', 'QUOTA_EXCEEDED', 'DISABLED', 'SUSPENDED')),
    meta JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_user_created
    ON public.ai_usage_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_client_created
    ON public.ai_usage_logs (client_key, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_created_at
    ON public.ai_usage_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_endpoint_created
    ON public.ai_usage_logs (endpoint, created_at DESC);

ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'ai_usage_logs'
          AND policyname = 'Users read own AI usage logs'
    ) THEN
        CREATE POLICY "Users read own AI usage logs"
            ON public.ai_usage_logs
            FOR SELECT
            USING (auth.uid() = user_id);
    END IF;
END $$;

-- 3. Automatic public.user_profiles creation trigger on new auth.users registration
CREATE OR REPLACE FUNCTION public.handle_new_auth_user_profile()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.user_profiles (user_id, email, role, plan_tier, account_status)
    VALUES (NEW.id, NEW.email, 'USER', 'FREE', 'ACTIVE')
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_profile
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_new_auth_user_profile();

-- Rollback instructions:
-- DROP TRIGGER IF EXISTS on_auth_user_created_profile ON auth.users;
-- DROP FUNCTION IF EXISTS public.handle_new_auth_user_profile();
-- DROP TABLE IF EXISTS public.ai_usage_logs;
-- DROP TABLE IF EXISTS public.system_settings;
