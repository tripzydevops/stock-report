-- Migration: 20261203153000_dividend_ops_v1_1.sql
-- Purpose: Dividend Operations v1.1 - retry tracking, expanded run metrics, and asset_dividends manual review queue.

-- 1. Extend public.dividend_sync_runs with explicit record metrics, retry metadata, and finished_at
ALTER TABLE public.dividend_sync_runs
    ADD COLUMN IF NOT EXISTS records_processed INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS records_upserted INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS records_skipped INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS records_failed INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS attempt_number INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS max_attempts INTEGER NOT NULL DEFAULT 3,
    ADD COLUMN IF NOT EXISTS parent_run_id UUID REFERENCES public.dividend_sync_runs(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;

UPDATE public.dividend_sync_runs
SET
    records_processed = CASE WHEN records_processed = 0 THEN COALESCE(audited_count, 0) ELSE records_processed END,
    records_upserted = CASE WHEN records_upserted = 0 THEN COALESCE(upserted_count, 0) ELSE records_upserted END,
    records_failed = CASE WHEN records_failed = 0 THEN COALESCE(error_count, 0) ELSE records_failed END,
    finished_at = COALESCE(finished_at, completed_at)
WHERE finished_at IS NULL;

-- Replace status CHECK constraint safely to include RETRYING
DO $$
DECLARE
    constraint_rec RECORD;
BEGIN
    FOR constraint_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.dividend_sync_runs'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%status%'
    LOOP
        EXECUTE format('ALTER TABLE public.dividend_sync_runs DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
    END LOOP;

    ALTER TABLE public.dividend_sync_runs
        ADD CONSTRAINT dividend_sync_runs_status_check
        CHECK (status IN ('SUCCESS', 'PARTIAL', 'FAILED', 'RETRYING'));
END $$;

CREATE INDEX IF NOT EXISTS idx_dividend_sync_runs_parent_run_id
    ON public.dividend_sync_runs (parent_run_id)
    WHERE parent_run_id IS NOT NULL;

-- 2. Extend public.asset_dividends with manual review queue columns
ALTER TABLE public.asset_dividends
    ADD COLUMN IF NOT EXISTS review_status TEXT,
    ADD COLUMN IF NOT EXISTS review_reason TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_by TEXT,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS resolution_notes TEXT;

DO $$
DECLARE
    constraint_rec RECORD;
BEGIN
    FOR constraint_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.asset_dividends'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%review_status%'
    LOOP
        EXECUTE format('ALTER TABLE public.asset_dividends DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
    END LOOP;

    ALTER TABLE public.asset_dividends
        ADD CONSTRAINT asset_dividends_review_status_check
        CHECK (review_status IN ('PENDING', 'RESOLVED', 'IGNORED'));
END $$;

CREATE INDEX IF NOT EXISTS idx_asset_dividends_review_status
    ON public.asset_dividends (review_status, ex_date DESC)
    WHERE review_status IS NOT NULL;

-- Backfill any existing unreviewed GROSS_EQUALS_NET_REVIEW rows into the PENDING queue
UPDATE public.asset_dividends
SET
    review_status = 'PENDING',
    review_reason = COALESCE(review_reason, 'GROSS_EQUALS_NET_REVIEW')
WHERE source ILIKE '%GROSS_EQUALS_NET_REVIEW%'
  AND review_status IS NULL;

-- Rollback instructions:
-- DROP INDEX IF EXISTS public.idx_asset_dividends_review_status;
-- ALTER TABLE public.asset_dividends DROP CONSTRAINT IF EXISTS asset_dividends_review_status_check;
-- ALTER TABLE public.asset_dividends DROP COLUMN IF EXISTS resolution_notes, DROP COLUMN IF EXISTS reviewed_at, DROP COLUMN IF EXISTS reviewed_by, DROP COLUMN IF EXISTS review_reason, DROP COLUMN IF EXISTS review_status;
-- DROP INDEX IF EXISTS public.idx_dividend_sync_runs_parent_run_id;
-- ALTER TABLE public.dividend_sync_runs DROP CONSTRAINT IF EXISTS dividend_sync_runs_status_check;
-- ALTER TABLE public.dividend_sync_runs ADD CONSTRAINT dividend_sync_runs_status_check CHECK (status IN ('SUCCESS', 'PARTIAL', 'FAILED'));
-- ALTER TABLE public.dividend_sync_runs DROP COLUMN IF EXISTS finished_at, DROP COLUMN IF EXISTS parent_run_id, DROP COLUMN IF EXISTS max_attempts, DROP COLUMN IF EXISTS attempt_number, DROP COLUMN IF EXISTS records_failed, DROP COLUMN IF EXISTS records_skipped, DROP COLUMN IF EXISTS records_upserted, DROP COLUMN IF EXISTS records_processed;
