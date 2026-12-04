-- Migration: 20261204100000_crypto_billing_rails_and_invoices.sql
-- Purpose: Direct crypto billing with admin-configurable payment rails (address, network, coin, verification)
-- and per-user payment invoices.

-- 1. Widen public.user_profiles.billing_provider to include 'direct_crypto'
ALTER TABLE public.user_profiles
    DROP CONSTRAINT IF EXISTS user_profiles_billing_provider_check;

ALTER TABLE public.user_profiles
    ADD CONSTRAINT user_profiles_billing_provider_check CHECK (
        billing_provider IS NULL OR
        billing_provider IN ('manual', 'nowpayments', 'coinbase_commerce', 'btcpay', 'x402', 'stripe', 'paddle', 'direct_crypto')
    );

-- 2. public.crypto_payment_rails table (admin-configurable receiving wallets / networks / coins)
CREATE TABLE IF NOT EXISTS public.crypto_payment_rails (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    label TEXT NOT NULL,
    network TEXT NOT NULL,
    network_type TEXT NOT NULL DEFAULT 'EVM' CHECK (network_type IN ('EVM', 'SOLANA', 'TRON', 'OTHER')),
    chain_id INTEGER,
    coin TEXT NOT NULL,
    wallet_address TEXT NOT NULL,
    token_contract TEXT,
    token_decimals INTEGER NOT NULL DEFAULT 6 CHECK (token_decimals >= 0 AND token_decimals <= 18),
    rpc_url TEXT,
    explorer_tx_url_template TEXT,
    min_confirmations INTEGER NOT NULL DEFAULT 5 CHECK (min_confirmations >= 1 AND min_confirmations <= 200),
    verification_mode TEXT NOT NULL DEFAULT 'AUTO_EVM_RPC' CHECK (verification_mode IN ('AUTO_EVM_RPC', 'MANUAL_REVIEW')),
    warning_note TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crypto_payment_rails_active
    ON public.crypto_payment_rails (is_active, is_default DESC, created_at ASC);

ALTER TABLE public.crypto_payment_rails ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'crypto_payment_rails'
          AND policyname = 'Authenticated users read active crypto rails'
    ) THEN
        CREATE POLICY "Authenticated users read active crypto rails"
            ON public.crypto_payment_rails
            FOR SELECT
            USING (is_active = TRUE);
    END IF;
END $$;

-- Idempotently seed initial Polygon USDC rail using admin-provided receiving address
INSERT INTO public.crypto_payment_rails (
    label,
    network,
    network_type,
    chain_id,
    coin,
    wallet_address,
    token_contract,
    token_decimals,
    rpc_url,
    explorer_tx_url_template,
    min_confirmations,
    verification_mode,
    warning_note,
    is_active,
    is_default
)
SELECT
    'Polygon USDC (Primary)',
    'POLYGON',
    'EVM',
    137,
    'USDC',
    '0x25Cfa37C465ed214e92bc4061cF4929dF3A6375D',
    '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    6,
    'https://polygon-bor-rpc.publicnode.com',
    'https://polygonscan.com/tx/{tx}',
    5,
    'AUTO_EVM_RPC',
    'Do not forget to select the "Polygon Network" and send native USDC.',
    TRUE,
    TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM public.crypto_payment_rails
);

-- 3. public.crypto_payment_invoices table (snapshots rail fields at checkout time)
CREATE TABLE IF NOT EXISTS public.crypto_payment_invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    user_email TEXT,
    rail_id UUID REFERENCES public.crypto_payment_rails(id) ON DELETE SET NULL,
    plan_tier TEXT NOT NULL CHECK (plan_tier IN ('PRO', 'PRO_PLUS')),
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('MONTHLY', 'YEARLY')),
    duration_days INTEGER NOT NULL CHECK (duration_days > 0),
    base_amount_usd NUMERIC(12, 4) NOT NULL,
    expected_amount NUMERIC(18, 6) NOT NULL,
    coin TEXT NOT NULL,
    network TEXT NOT NULL,
    network_type TEXT NOT NULL DEFAULT 'EVM',
    chain_id INTEGER,
    wallet_address TEXT NOT NULL,
    token_contract TEXT,
    token_decimals INTEGER NOT NULL DEFAULT 6,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
        status IN ('PENDING', 'SUBMITTED', 'VERIFIED', 'MANUAL_REVIEW', 'EXPIRED', 'REJECTED')
    ),
    tx_hash TEXT UNIQUE,
    sender_address TEXT,
    paid_amount NUMERIC(18, 6),
    confirmations INTEGER,
    verification_details JSONB,
    admin_notes TEXT,
    verified_by TEXT,
    verified_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crypto_payment_invoices_user
    ON public.crypto_payment_invoices (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_crypto_payment_invoices_status
    ON public.crypto_payment_invoices (status, created_at DESC);

ALTER TABLE public.crypto_payment_invoices ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'crypto_payment_invoices'
          AND policyname = 'Users read own crypto invoices'
    ) THEN
        CREATE POLICY "Users read own crypto invoices"
            ON public.crypto_payment_invoices
            FOR SELECT
            USING (auth.uid() = user_id);
    END IF;
END $$;

-- Rollback instructions:
-- DROP TABLE IF EXISTS public.crypto_payment_invoices;
-- DROP TABLE IF EXISTS public.crypto_payment_rails;
-- ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS user_profiles_billing_provider_check;
-- ALTER TABLE public.user_profiles ADD CONSTRAINT user_profiles_billing_provider_check CHECK (
--     billing_provider IS NULL OR
--     billing_provider IN ('manual', 'nowpayments', 'coinbase_commerce', 'btcpay', 'x402', 'stripe', 'paddle')
-- );
