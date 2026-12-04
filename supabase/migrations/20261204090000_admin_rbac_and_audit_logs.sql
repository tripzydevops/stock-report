-- Migration: 20261204090000_admin_rbac_and_audit_logs.sql
-- Purpose: Admin Panel Phase 1 - RBAC user_profiles (with crypto-friendly billing columns)
-- and immutable admin_audit_logs table with strict RLS.

-- 1. public.user_profiles table
CREATE TABLE IF NOT EXISTS public.user_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    display_name TEXT,
    role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'SUPPORT', 'DATA_ADMIN', 'SUPER_ADMIN')),
    plan_tier TEXT NOT NULL DEFAULT 'FREE' CHECK (plan_tier IN ('FREE', 'PRO', 'PRO_PLUS')),
    account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
    billing_provider TEXT CHECK (
        billing_provider IS NULL OR
        billing_provider IN ('manual', 'nowpayments', 'coinbase_commerce', 'btcpay', 'x402', 'stripe', 'paddle')
    ),
    billing_asset TEXT,
    plan_expires_at TIMESTAMPTZ,
    last_seen_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_role_status
    ON public.user_profiles (role, account_status);

CREATE INDEX IF NOT EXISTS idx_user_profiles_plan_tier
    ON public.user_profiles (plan_tier);

ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'user_profiles'
          AND policyname = 'Users read own profile'
    ) THEN
        CREATE POLICY "Users read own profile"
            ON public.user_profiles
            FOR SELECT
            USING (auth.uid() = user_id);
    END IF;
END $$;

-- Backfill existing auth.users rows idempotently
INSERT INTO public.user_profiles (user_id, email, role, plan_tier)
SELECT
    u.id,
    u.email,
    CASE
        WHEN lower(coalesce(u.email, '')) = 'successofmentors@gmail.com'
          OR u.id = 'b509e10d-863a-4d3a-9b1d-c1ec13e49dcb'::uuid THEN 'SUPER_ADMIN'
        ELSE 'USER'
    END,
    CASE
        WHEN lower(coalesce(u.email, '')) = 'successofmentors@gmail.com'
          OR u.id = 'b509e10d-863a-4d3a-9b1d-c1ec13e49dcb'::uuid THEN 'PRO_PLUS'
        ELSE 'FREE'
    END
FROM auth.users u
ON CONFLICT (user_id) DO NOTHING;

-- 2. public.admin_audit_logs table (immutable; service_role writes only)
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_email TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT,
    before_state JSONB,
    after_state JSONB,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target
    ON public.admin_audit_logs (target_type, target_id, created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Rollback instructions:
-- DROP TABLE IF EXISTS public.admin_audit_logs;
-- DROP TABLE IF EXISTS public.user_profiles;
