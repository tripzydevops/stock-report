-- Migration: Backup and demote legacy YAHOO_LIVE BIST rows + expose net_amount in v_dividend_summary
-- Created: 2026-12-03

-- 1. Narrow, reversible backup of BIST YAHOO_LIVE rows only (US/non-.IS untouched)
CREATE TABLE IF NOT EXISTS public.asset_dividends_yahoo_bist_backup_2026_12_03 AS
SELECT *
FROM public.asset_dividends
WHERE source = 'YAHOO_LIVE'
  AND symbol LIKE '%.IS';

ALTER TABLE public.asset_dividends_yahoo_bist_backup_2026_12_03 ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'asset_dividends_yahoo_bist_backup_2026_12_03'
          AND policyname = 'Service role full access asset_dividends_yahoo_bist_backup_2026_12_03'
    ) THEN
        CREATE POLICY "Service role full access asset_dividends_yahoo_bist_backup_2026_12_03"
            ON public.asset_dividends_yahoo_bist_backup_2026_12_03
            FOR ALL
            USING (auth.role() = 'service_role');
    END IF;
END $$;

-- 2. Demote ONLY legacy BIST YAHOO_LIVE rows so authoritative BIST scrapes can replace them
UPDATE public.asset_dividends
SET is_confirmed = false,
    updated_at = NOW()
WHERE source = 'YAHOO_LIVE'
  AND symbol LIKE '%.IS'
  AND is_confirmed = true;

-- 3. Surface authoritative net_amount when unconfirmed cash-ledger amount = 0
CREATE OR REPLACE VIEW public.v_dividend_summary AS
SELECT
    a.id AS asset_id,
    a.symbol,
    a.name,
    a.market,
    a.currency,
    p.latest_price,
    div_stats.latest_dps,
    div_stats.latest_ex_date,
    div_stats.last_365d_dividend,
    CASE
        WHEN p.latest_price > 0::numeric AND div_stats.last_365d_dividend > 0::numeric
            THEN round(div_stats.last_365d_dividend / p.latest_price * 100::numeric, 2)
        ELSE NULL::numeric
    END AS trailing_yield_pct,
    div_stats.total_dividend_events
FROM public.assets a
LEFT JOIN public.v_latest_prices p ON p.asset_id = a.id
JOIN LATERAL (
    SELECT
        (
            SELECT COALESCE(NULLIF(ad1.net_amount, 0::numeric), ad1.amount)::numeric(14,6)
            FROM public.asset_dividends ad1
            WHERE ad1.asset_id = a.id
            ORDER BY ad1.ex_date DESC
            LIMIT 1
        ) AS latest_dps,
        (
            SELECT ad1.ex_date
            FROM public.asset_dividends ad1
            WHERE ad1.asset_id = a.id
            ORDER BY ad1.ex_date DESC
            LIMIT 1
        ) AS latest_ex_date,
        COALESCE(
            sum(COALESCE(NULLIF(ad.net_amount, 0::numeric), ad.amount))
                FILTER (WHERE ad.ex_date >= (CURRENT_DATE - '365 days'::interval)),
            0::numeric
        ) AS last_365d_dividend,
        count(*) AS total_dividend_events
    FROM public.asset_dividends ad
    WHERE ad.asset_id = a.id
) div_stats ON div_stats.total_dividend_events > 0
WHERE a.is_active = true;

-- Rollback instructions:
-- UPDATE public.asset_dividends ad
-- SET is_confirmed = b.is_confirmed,
--     updated_at = b.updated_at
-- FROM public.asset_dividends_yahoo_bist_backup_2026_12_03 b
-- WHERE ad.id = b.id;
-- DROP TABLE IF EXISTS public.asset_dividends_yahoo_bist_backup_2026_12_03;
