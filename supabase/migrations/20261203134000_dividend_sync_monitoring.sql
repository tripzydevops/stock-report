-- Migration: 20261203134000_dividend_sync_monitoring.sql
-- Purpose: Operational monitoring ledger for scheduled & manual dividend synchronization runs.

CREATE TABLE IF NOT EXISTS public.dividend_sync_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trigger_source TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'PARTIAL', 'FAILED')),
    audited_count INTEGER NOT NULL DEFAULT 0,
    upserted_count INTEGER NOT NULL DEFAULT 0,
    review_flagged_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    source_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
    error_summary TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dividend_sync_runs_created_at
    ON public.dividend_sync_runs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_dividend_sync_runs_status_created_at
    ON public.dividend_sync_runs (status, created_at DESC);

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

-- Rollback instructions:
-- DROP POLICY IF EXISTS "Public read dividend_sync_runs" ON public.dividend_sync_runs;
-- DROP TABLE IF EXISTS public.dividend_sync_runs;
