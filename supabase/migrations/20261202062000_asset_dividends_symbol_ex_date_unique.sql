-- ==============================================================================
-- Migration: 20261202062000_asset_dividends_symbol_ex_date_unique.sql
-- Description: Adds UNIQUE (symbol, ex_date) constraint on public.asset_dividends
--              so ON CONFLICT (symbol, ex_date) upserts from KAP and Playwright
--              dividend sync jobs succeed without PostgreSQL 42P10 errors.
-- ==============================================================================

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.asset_dividends'::regclass
          AND conname = 'asset_dividends_symbol_ex_date_key'
    ) THEN
        ALTER TABLE public.asset_dividends
        ADD CONSTRAINT asset_dividends_symbol_ex_date_key UNIQUE (symbol, ex_date);
    END IF;
END $$;

-- ==============================================================================
-- Rollback:
-- ALTER TABLE public.asset_dividends DROP CONSTRAINT IF EXISTS asset_dividends_symbol_ex_date_key;
-- ==============================================================================
