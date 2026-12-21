-- Create updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

-- 1. assets table
CREATE TABLE IF NOT EXISTS assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    symbol VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(255) NOT NULL,
    asset_class VARCHAR(20) NOT NULL CHECK (asset_class IN ('stock', 'etf', 'fund')),
    market VARCHAR(20) NOT NULL CHECK (market IN ('US', 'BIST', 'TEFAS', 'GLOBAL')),
    currency VARCHAR(5) NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD', 'TRY', 'EUR')),
    sector VARCHAR(100),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Trigger for assets
DROP TRIGGER IF EXISTS update_assets_modtime ON assets;
CREATE TRIGGER update_assets_modtime
    BEFORE UPDATE ON assets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- 2. price_history table
CREATE TABLE IF NOT EXISTS price_history (
    id BIGSERIAL PRIMARY KEY,
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    open NUMERIC(18,6),
    high NUMERIC(18,6),
    low NUMERIC(18,6),
    close NUMERIC(18,6) NOT NULL,
    adj_close NUMERIC(18,6),
    volume BIGINT,
    UNIQUE (asset_id, date)
);

CREATE INDEX IF NOT EXISTS idx_price_history_asset_id_date ON price_history (asset_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_price_history_date ON price_history (date DESC);

-- 3. daily_indicators table
CREATE TABLE IF NOT EXISTS daily_indicators (
    id BIGSERIAL PRIMARY KEY,
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    ema_20 NUMERIC(18,6),
    ema_50 NUMERIC(18,6),
    ema_200 NUMERIC(18,6),
    rsi_14 NUMERIC(8,4),
    atr_14 NUMERIC(18,6),
    macd NUMERIC(18,6),
    macd_signal NUMERIC(18,6),
    macd_histogram NUMERIC(18,6),
    bb_upper NUMERIC(18,6),
    bb_middle NUMERIC(18,6),
    bb_lower NUMERIC(18,6),
    kc_upper NUMERIC(18,6),
    kc_lower NUMERIC(18,6),
    volume_ratio NUMERIC(8,4),
    high_52w NUMERIC(18,6),
    low_52w NUMERIC(18,6),
    UNIQUE (asset_id, date)
);

-- 4. trade_signals table
CREATE TABLE IF NOT EXISTS trade_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    strategy VARCHAR(50) NOT NULL,
    signal_date DATE NOT NULL,
    entry_price NUMERIC(18,6) NOT NULL,
    stop_loss NUMERIC(18,6),
    target_1 NUMERIC(18,6),
    target_2 NUMERIC(18,6),
    risk_reward_ratio NUMERIC(8,4),
    confidence_score NUMERIC(5,2),
    ai_rationale TEXT,
    status VARCHAR(20) DEFAULT 'open' CHECK (status IN ('open', 'target_hit', 'stopped_out', 'expired', 'invalidated')),
    outcome_pnl_pct NUMERIC(8,4),
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trade_signals_date ON trade_signals (signal_date DESC);
CREATE INDEX IF NOT EXISTS idx_trade_signals_asset_date ON trade_signals (asset_id, signal_date DESC);
CREATE INDEX IF NOT EXISTS idx_trade_signals_status ON trade_signals (status);

-- 5. market_regime table
CREATE TABLE IF NOT EXISTS market_regime (
    id BIGSERIAL PRIMARY KEY,
    market VARCHAR(20) NOT NULL CHECK (market IN ('US', 'BIST')),
    date DATE NOT NULL,
    regime VARCHAR(20) NOT NULL CHECK (regime IN ('bullish', 'neutral', 'bearish')),
    index_close NUMERIC(18,6),
    ema_50 NUMERIC(18,6),
    ema_200 NUMERIC(18,6),
    notes TEXT,
    UNIQUE (market, date)
);

-- 6. fx_rates table
CREATE TABLE IF NOT EXISTS fx_rates (
    id BIGSERIAL PRIMARY KEY,
    pair VARCHAR(10) NOT NULL DEFAULT 'USDTRY' CHECK (pair IN ('USDTRY', 'EURTRY', 'EURUSD')),
    date DATE NOT NULL,
    rate NUMERIC(18,6) NOT NULL,
    UNIQUE (pair, date)
);

-- 7. watchlist_items table
CREATE TABLE IF NOT EXISTS watchlist_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    notes TEXT,
    alert_above NUMERIC(18,6),
    alert_below NUMERIC(18,6),
    added_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. portfolio_positions table
CREATE TABLE IF NOT EXISTS portfolio_positions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    quantity NUMERIC(18,6) NOT NULL,
    avg_entry_price NUMERIC(18,6) NOT NULL,
    entry_date DATE,
    stop_loss NUMERIC(18,6),
    target_price NUMERIC(18,6),
    notes TEXT,
    is_open BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Trigger for portfolio_positions
DROP TRIGGER IF EXISTS update_portfolio_positions_modtime ON portfolio_positions;
CREATE TRIGGER update_portfolio_positions_modtime
    BEFORE UPDATE ON portfolio_positions
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- RLS Policies Setup (Enabling RLS on tables but leaving open for now as no auth spec was provided)
ALTER TABLE assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_indicators ENABLE ROW LEVEL SECURITY;
ALTER TABLE trade_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE market_regime ENABLE ROW LEVEL SECURITY;
ALTER TABLE fx_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE watchlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_positions ENABLE ROW LEVEL SECURITY;

-- Note: In a production Supabase app, you should create restrictive policies.
-- For now, allowing all operations for authenticated users or anon as needed.

-- View: v_latest_prices
CREATE OR REPLACE VIEW v_latest_prices AS
SELECT 
    a.id AS asset_id,
    a.symbol,
    a.name,
    a.asset_class,
    a.market,
    a.currency,
    a.sector,
    a.is_active,
    p.date AS latest_date,
    p.open,
    p.high,
    p.low,
    p.close AS latest_price,
    p.adj_close,
    p.volume,
    d.ema_20,
    d.ema_50,
    d.ema_200,
    d.rsi_14,
    d.atr_14,
    d.macd,
    d.macd_signal,
    d.macd_histogram,
    d.bb_upper,
    d.bb_middle,
    d.bb_lower,
    d.volume_ratio,
    d.high_52w,
    d.low_52w
FROM assets a
LEFT JOIN LATERAL (
    SELECT date, open, high, low, close, adj_close, volume
    FROM price_history ph
    WHERE ph.asset_id = a.id
    ORDER BY date DESC
    LIMIT 1
) p ON TRUE
LEFT JOIN LATERAL (
    SELECT ema_20, ema_50, ema_200, rsi_14, atr_14, macd, macd_signal,
           macd_histogram, bb_upper, bb_middle, bb_lower, volume_ratio,
           high_52w, low_52w
    FROM daily_indicators di
    WHERE di.asset_id = a.id
    ORDER BY date DESC
    LIMIT 1
) d ON TRUE
WHERE a.is_active = TRUE;

-- View: v_open_signals
CREATE OR REPLACE VIEW v_open_signals AS
SELECT 
    ts.id AS signal_id,
    ts.strategy,
    ts.signal_date,
    ts.entry_price,
    ts.stop_loss,
    ts.target_1,
    ts.target_2,
    ts.risk_reward_ratio,
    ts.confidence_score,
    ts.ai_rationale,
    a.symbol,
    a.name,
    a.market,
    a.asset_class
FROM trade_signals ts
JOIN assets a ON ts.asset_id = a.id
WHERE ts.status = 'open';

-- 9. report_files table (Immutable XLSX Storage Registry)
CREATE TABLE IF NOT EXISTS report_files (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_type TEXT NOT NULL,
    storage_path TEXT NOT NULL UNIQUE,
    trading_date DATE NOT NULL,
    generated_at TIMESTAMPTZ NOT NULL,
    file_size_bytes BIGINT,
    row_count INTEGER,
    checksum_sha256 TEXT,
    is_latest BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_report_files_type_latest ON report_files (report_type, is_latest);
CREATE INDEX IF NOT EXISTS idx_report_files_trading_date ON report_files (trading_date DESC);

-- 10. price_snapshots table
CREATE TABLE IF NOT EXISTS price_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    snapshot_time TIMESTAMPTZ NOT NULL,
    open NUMERIC(18,6),
    high NUMERIC(18,6),
    low NUMERIC(18,6),
    close NUMERIC(18,6),
    volume BIGINT,
    source TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_price_snapshots_asset_time ON price_snapshots (asset_id, snapshot_time DESC);

-- 11. stock_movements table
CREATE TABLE IF NOT EXISTS stock_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    movement_time TIMESTAMPTZ NOT NULL,
    direction TEXT,
    change_amount NUMERIC(18,6),
    change_pct NUMERIC(10,4),
    signal TEXT,
    score NUMERIC(8,4),
    metadata JSONB DEFAULT '{}'::jsonb,
    report_file_id UUID REFERENCES report_files(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_asset_time ON stock_movements (asset_id, movement_time DESC);

-- 12. opening_direction table
CREATE TABLE IF NOT EXISTS opening_direction (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    market TEXT NOT NULL,
    date DATE NOT NULL,
    prev_close NUMERIC(18,6),
    open_price NUMERIC(18,6),
    current_price NUMERIC(18,6),
    gap_percent NUMERIC(8,4) NOT NULL,
    gap_type TEXT NOT NULL,
    orb_status TEXT NOT NULL,
    bias TEXT NOT NULL,
    volume_spike BOOLEAN NOT NULL DEFAULT FALSE,
    recommended_action TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opening_direction_date ON opening_direction (date DESC);

-- 13. market_catalysts table
CREATE TABLE IF NOT EXISTS market_catalysts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID REFERENCES assets(id) ON DELETE CASCADE,
    symbol VARCHAR(20) NOT NULL,
    market VARCHAR(20) NOT NULL,
    category VARCHAR(50) NOT NULL,
    title TEXT NOT NULL,
    details TEXT,
    ai_verdict VARCHAR(20) NOT NULL,
    ai_takeaway TEXT NOT NULL,
    impact_score NUMERIC(5,2),
    source_url TEXT,
    published_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_market_catalysts_published ON market_catalysts (published_at DESC);

-- 14. portfolio_orders table
CREATE TABLE IF NOT EXISTS portfolio_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_ref VARCHAR(50) NOT NULL,
    symbol VARCHAR(20) NOT NULL,
    side VARCHAR(10) NOT NULL CHECK (side IN ('BUY', 'SELL')),
    order_type VARCHAR(20) DEFAULT 'Limit',
    quantity NUMERIC(18,6) NOT NULL,
    price NUMERIC(18,6) NOT NULL,
    total_amount NUMERIC(18,6) NOT NULL,
    currency VARCHAR(10) DEFAULT 'TRY',
    executed_at TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) DEFAULT 'Filled',
    notes TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 15. portfolio_transfers table
CREATE TABLE IF NOT EXISTS portfolio_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transfer_type VARCHAR(20) NOT NULL CHECK (transfer_type IN ('DEPOSIT', 'WITHDRAWAL')),
    amount NUMERIC(18,6) NOT NULL,
    currency VARCHAR(10) DEFAULT 'TRY',
    transfer_date DATE NOT NULL,
    notes TEXT,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 16. dividend_sync_runs table (Operational Monitoring)
CREATE TABLE IF NOT EXISTS public.dividend_sync_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trigger_source TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'PARTIAL', 'FAILED', 'RETRYING')),
    audited_count INTEGER NOT NULL DEFAULT 0,
    upserted_count INTEGER NOT NULL DEFAULT 0,
    review_flagged_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    records_processed INTEGER NOT NULL DEFAULT 0,
    records_upserted INTEGER NOT NULL DEFAULT 0,
    records_skipped INTEGER NOT NULL DEFAULT 0,
    records_failed INTEGER NOT NULL DEFAULT 0,
    attempt_number INTEGER NOT NULL DEFAULT 1,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    parent_run_id UUID REFERENCES public.dividend_sync_runs(id) ON DELETE SET NULL,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    source_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    source_health TEXT CHECK (source_health IS NULL OR source_health IN ('HEALTHY', 'DEGRADED', 'BLOCKED')),
    source_telemetry JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_summary TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dividend_sync_runs_created_at
    ON public.dividend_sync_runs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dividend_sync_runs_status_created_at
    ON public.dividend_sync_runs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dividend_sync_runs_parent_run_id
    ON public.dividend_sync_runs (parent_run_id)
    WHERE parent_run_id IS NOT NULL;

ALTER TABLE public.dividend_sync_runs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Public read dividend_sync_runs'
          AND tablename = 'dividend_sync_runs'
    ) THEN
        CREATE POLICY "Public read dividend_sync_runs"
            ON public.dividend_sync_runs
            FOR SELECT
            USING (true);
    END IF;
END $$;

-- 17. asset_dividends table (Widened source VARCHAR(128) + review queue columns)
CREATE TABLE IF NOT EXISTS public.asset_dividends (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    symbol VARCHAR(50) NOT NULL,
    ex_date DATE NOT NULL,
    payment_date DATE,
    record_date DATE,
    amount NUMERIC(18,6) NOT NULL,
    net_amount NUMERIC(18,6),
    gross_amount NUMERIC(18,6),
    currency VARCHAR(10) NOT NULL,
    frequency VARCHAR(20),
    yield_pct NUMERIC(10,4),
    payout_ratio NUMERIC(10,4),
    is_confirmed BOOLEAN DEFAULT FALSE,
    source VARCHAR(128),
    review_status TEXT CHECK (review_status IN ('PENDING', 'RESOLVED', 'IGNORED')),
    review_reason TEXT,
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ,
    resolution_notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (asset_id, ex_date),
    UNIQUE (symbol, ex_date)
);

CREATE INDEX IF NOT EXISTS idx_asset_dividends_review_status
    ON public.asset_dividends (review_status, ex_date DESC)
    WHERE review_status IS NOT NULL;

-- 18. user_profiles table (RBAC + SaaS/Crypto billing readiness)
CREATE TABLE IF NOT EXISTS public.user_profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT,
    display_name TEXT,
    role TEXT NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'SUPPORT', 'DATA_ADMIN', 'SUPER_ADMIN')),
    plan_tier TEXT NOT NULL DEFAULT 'FREE' CHECK (plan_tier IN ('FREE', 'PRO', 'PRO_PLUS')),
    account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
    billing_provider TEXT CHECK (
        billing_provider IS NULL OR
        billing_provider IN ('manual', 'nowpayments', 'coinbase_commerce', 'btcpay', 'x402', 'stripe', 'paddle', 'direct_crypto')
    ),
    billing_asset TEXT,
    plan_expires_at TIMESTAMPTZ,
    ai_usage_reset_at TIMESTAMPTZ,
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

-- 19. admin_audit_logs table (Immutable Admin Audit Trail)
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
    request_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at
    ON public.admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_target
    ON public.admin_audit_logs (target_type, target_id, created_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- 20. crypto_payment_rails table (Admin-Configurable Receiving Wallets / Networks / Coins)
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

-- 21. crypto_payment_invoices table (Direct Crypto Checkout Invoices & Verification Receipts)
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

-- 22. system_settings table (Feature Flags, Maintenance Mode, AI Quotas)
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
                    'ai_daily_limit_pro_plus',
                    'crypto_checkout_enabled',
                    'dividend_sync_enabled',
                    'new_feature_cashflow_strategy'
                )
            );
    END IF;
END $$;

-- 23. ai_usage_logs table (Per-Plan AI Copilot Request & Quota Telemetry)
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

-- 24. plans table (Single Source of Truth for SaaS Entitlements & Pricing)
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

-- 25. financial_statements & financial_statement_revisions (Multi-year point-in-time history)
CREATE TABLE IF NOT EXISTS public.financial_statements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    period_type TEXT NOT NULL CHECK (period_type IN ('annual', 'quarterly')),
    period_end DATE NOT NULL,
    fiscal_period TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('sec_edgar', 'isyatirim', 'yfinance')),
    accounting_basis TEXT NOT NULL CHECK (accounting_basis IN ('US_GAAP', 'IFRS', 'XI_29', 'UFRS')),
    currency TEXT NOT NULL CHECK (char_length(currency) BETWEEN 3 AND 6),
    is_cumulative BOOLEAN NOT NULL DEFAULT FALSE,
    derived BOOLEAN NOT NULL DEFAULT FALSE,
    first_filed_at DATE,
    filed_at DATE,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revision_number INTEGER NOT NULL DEFAULT 1 CHECK (revision_number >= 1),
    revenue NUMERIC(24, 4),
    operating_income NUMERIC(24, 4),
    ebitda NUMERIC(24, 4),
    net_income NUMERIC(24, 4),
    eps NUMERIC(18, 6),
    operating_cash_flow NUMERIC(24, 4),
    capex NUMERIC(24, 4),
    free_cash_flow NUMERIC(24, 4),
    total_cash NUMERIC(24, 4),
    total_debt NUMERIC(24, 4),
    stockholders_equity NUMERIC(24, 4),
    shares_outstanding NUMERIC(24, 4),
    operating_margin_pct NUMERIC(10, 4),
    roe_pct NUMERIC(10, 4),
    debt_to_equity NUMERIC(10, 4),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (asset_id, period_type, period_end, source)
);

CREATE INDEX IF NOT EXISTS idx_financial_statements_asset_period
    ON public.financial_statements (asset_id, period_type, period_end DESC);

CREATE INDEX IF NOT EXISTS idx_financial_statements_symbol_period
    ON public.financial_statements (symbol, period_type, period_end DESC);

CREATE INDEX IF NOT EXISTS idx_financial_statements_source_basis
    ON public.financial_statements (source, accounting_basis);

CREATE INDEX IF NOT EXISTS idx_financial_statements_pit
    ON public.financial_statements (asset_id, period_type, first_filed_at);

CREATE TABLE IF NOT EXISTS public.financial_statement_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    statement_id UUID NOT NULL REFERENCES public.financial_statements(id) ON DELETE CASCADE,
    asset_id UUID NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
    symbol TEXT NOT NULL,
    period_type TEXT NOT NULL CHECK (period_type IN ('annual', 'quarterly')),
    period_end DATE NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('sec_edgar', 'isyatirim', 'yfinance')),
    revision_number INTEGER NOT NULL CHECK (revision_number >= 1),
    filed_at DATE,
    superseded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    snapshot JSONB NOT NULL,
    UNIQUE (statement_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_fin_stmt_revisions_lookup
    ON public.financial_statement_revisions (asset_id, period_type, period_end, filed_at);

ALTER TABLE public.financial_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_statement_revisions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'financial_statements'
          AND policyname = 'Public read financial_statements'
    ) THEN
        CREATE POLICY "Public read financial_statements"
            ON public.financial_statements
            FOR SELECT
            TO anon, authenticated
            USING (TRUE);
    END IF;
END $$;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'financial_statement_revisions'
          AND policyname = 'Public read financial_statement_revisions'
    ) THEN
        CREATE POLICY "Public read financial_statement_revisions"
            ON public.financial_statement_revisions
            FOR SELECT
            TO anon, authenticated
            USING (TRUE);
    END IF;
END $$;
