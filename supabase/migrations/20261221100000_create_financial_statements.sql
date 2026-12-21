-- Migration: Create financial_statements and financial_statement_revisions tables
-- Purpose: Permanent, multi-year, point-in-time historical financial statement storage
--          with accounting basis flags, derived/cumulative markers, and restatement history.
-- Access: Public read-only (anon/authenticated SELECT); writes restricted to service_role sync jobs.

-- 1. Current row per (asset_id, period_type, period_end, source)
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
    filed_at DATE,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revision_number INTEGER NOT NULL DEFAULT 1 CHECK (revision_number >= 1),

    -- Income statement flow metrics (NUMERIC(24,4) accommodates multi-trillion TRY BIST figures)
    revenue NUMERIC(24, 4),
    operating_income NUMERIC(24, 4),
    ebitda NUMERIC(24, 4),
    net_income NUMERIC(24, 4),
    eps NUMERIC(18, 6),

    -- Cash flow metrics (capex stored as non-negative expenditure magnitude)
    operating_cash_flow NUMERIC(24, 4),
    capex NUMERIC(24, 4),
    free_cash_flow NUMERIC(24, 4),

    -- Balance sheet instants at period_end
    total_cash NUMERIC(24, 4),
    total_debt NUMERIC(24, 4),
    stockholders_equity NUMERIC(24, 4),
    shares_outstanding NUMERIC(24, 4),

    -- Per-period ratios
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

-- 2. Immutable revision archive for superseded filings / restatements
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

-- 3. Row Level Security: Read-only for anon/authenticated, writable only by service_role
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

/*
Rollback instructions:
    DROP POLICY IF EXISTS "Public read financial_statement_revisions" ON public.financial_statement_revisions;
    DROP POLICY IF EXISTS "Public read financial_statements" ON public.financial_statements;
    DROP TABLE IF EXISTS public.financial_statement_revisions;
    DROP TABLE IF EXISTS public.financial_statements;
*/
