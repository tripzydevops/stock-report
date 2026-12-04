-- Migration: 20261204070000_widen_asset_dividends_source.sql
-- Purpose: Widen public.asset_dividends.source from VARCHAR(50) to VARCHAR(128)
-- so authoritative provenance identifiers (up to 58+ chars such as
-- TEMETTUHISSELERI_DIVIDEND_CALENDAR_PAY_DATE_INFERRED and *_GROSS_EQUALS_NET_REVIEW)
-- persist without PostgreSQL 22001 value-too-long errors.

ALTER TABLE public.asset_dividends
    ALTER COLUMN source TYPE VARCHAR(128);

-- Rollback instructions:
-- (Only safe if no rows have length(source) > 50; otherwise normalize/truncate first)
-- ALTER TABLE public.asset_dividends ALTER COLUMN source TYPE VARCHAR(50);
