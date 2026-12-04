-- Migration: 20261204073000_dividend_source_resilience_telemetry.sql
-- Purpose: Persist per-source HTTP status, challenge detection, parsed count, fallback usage,
-- and source_health ('HEALTHY', 'DEGRADED', 'BLOCKED') on public.dividend_sync_runs.

ALTER TABLE public.dividend_sync_runs
    ADD COLUMN IF NOT EXISTS source_health TEXT,
    ADD COLUMN IF NOT EXISTS source_telemetry JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
DECLARE
    constraint_rec RECORD;
BEGIN
    FOR constraint_rec IN
        SELECT conname
        FROM pg_constraint
        WHERE conrelid = 'public.dividend_sync_runs'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%source_health%'
    LOOP
        EXECUTE format('ALTER TABLE public.dividend_sync_runs DROP CONSTRAINT IF EXISTS %I', constraint_rec.conname);
    END LOOP;

    ALTER TABLE public.dividend_sync_runs
        ADD CONSTRAINT dividend_sync_runs_source_health_check
        CHECK (source_health IS NULL OR source_health IN ('HEALTHY', 'DEGRADED', 'BLOCKED'));
END $$;

-- Rollback instructions:
-- ALTER TABLE public.dividend_sync_runs DROP CONSTRAINT IF EXISTS dividend_sync_runs_source_health_check;
-- ALTER TABLE public.dividend_sync_runs DROP COLUMN IF EXISTS source_telemetry, DROP COLUMN IF EXISTS source_health;
