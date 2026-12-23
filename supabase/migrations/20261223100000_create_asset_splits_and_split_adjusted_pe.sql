-- Create `public.asset_splits` to store exact historical split ratios (ex-date + ratio)
-- and replace the 1.8x share-ratio heuristic in `public.v_multi_year_fundamentals`
-- with exact cumulative post-filing split adjustment.

CREATE TABLE IF NOT EXISTS public.asset_splits (
  symbol TEXT NOT NULL,
  ex_date DATE NOT NULL,
  split_ratio DOUBLE PRECISION NOT NULL CHECK (split_ratio > 0),
  source TEXT NOT NULL DEFAULT 'yfinance',
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (symbol, ex_date)
);

CREATE INDEX IF NOT EXISTS idx_asset_splits_symbol_ex_date
  ON public.asset_splits (symbol, ex_date DESC);

ALTER TABLE public.asset_splits ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'asset_splits' AND policyname = 'asset_splits_public_read'
  ) THEN
    CREATE POLICY asset_splits_public_read
      ON public.asset_splits
      FOR SELECT
      TO anon, authenticated
      USING (true);
  END IF;
END
$$;

GRANT SELECT ON public.asset_splits TO anon, authenticated;

-- Update `public.v_multi_year_fundamentals` to adjust each annual filing's EPS
-- by the exact cumulative split factor of all splits with `ex_date > eval_date`
-- (ASC 260-10-55-12: 10-K EPS already reflects splits on/before filing date,
-- while splits after `eval_date` — including post-latest-10-K splits like BKNG 25:1 —
-- must divide reported EPS to match split-adjusted `price_history.close`).

CREATE OR REPLACE VIEW public.v_multi_year_fundamentals
WITH (security_invoker = true) AS
WITH ranked AS (
  SELECT
    fs.asset_id,
    fs.symbol,
    fs.accounting_basis,
    fs.period_end,
    COALESCE(fs.first_filed_at::date, fs.period_end) AS eval_date,
    COALESCE(fs.filed_at::date, fs.first_filed_at::date, fs.period_end) AS restatement_date,
    fs.revenue,
    fs.free_cash_flow,
    fs.roe_pct,
    fs.eps,
    ROW_NUMBER() OVER (PARTITION BY fs.asset_id ORDER BY fs.period_end DESC) AS rn
  FROM public.financial_statements fs
  WHERE fs.period_type = 'annual'
    AND fs.accounting_basis = 'US_GAAP'
),
with_pe AS (
  SELECT
    r.*,
    COALESCE(sp.cum_split_factor, 1.0) AS cum_split_factor,
    CASE
      WHEN r.rn <= 5
       AND r.eps IS NOT NULL AND r.eps > 0
       AND p.close IS NOT NULL AND p.close > 0
      THEN p.close / (r.eps / COALESCE(sp.cum_split_factor, 1.0))
      ELSE NULL
    END AS annual_pe
  FROM ranked r
  LEFT JOIN LATERAL (
    SELECT ph.close
    FROM public.price_history ph
    WHERE ph.asset_id = r.asset_id
      AND ph.date <= r.eval_date
    ORDER BY ph.date DESC
    LIMIT 1
  ) p ON r.rn <= 5
  LEFT JOIN LATERAL (
    SELECT EXP(SUM(LN(s.split_ratio))) AS cum_split_factor
    FROM public.asset_splits s
    WHERE s.symbol = r.symbol
      AND s.ex_date > r.restatement_date
  ) sp ON r.rn <= 5
)
SELECT
  asset_id,
  MAX(symbol) AS symbol,
  'US_GAAP'::text AS accounting_basis,
  COUNT(*)::int AS annual_years,
  MAX(period_end) AS latest_period_end,
  CASE
    WHEN MAX(CASE WHEN rn = 1 THEN revenue END) > 0
     AND MAX(CASE WHEN rn = 6 THEN revenue END) > 0
    THEN ROUND(
      ((POWER(
        (MAX(CASE WHEN rn = 1 THEN revenue END) / MAX(CASE WHEN rn = 6 THEN revenue END))::double precision,
        0.2
      ) - 1.0) * 100.0)::numeric,
      2
    )
    ELSE NULL
  END AS rev_cagr_5y_pct,
  COUNT(*) FILTER (WHERE rn <= 5 AND free_cash_flow IS NOT NULL)::int AS fcf_reported_years_5y,
  COUNT(*) FILTER (WHERE rn <= 5 AND free_cash_flow > 0)::int AS fcf_positive_years_5y,
  COUNT(*) FILTER (WHERE rn <= 5 AND roe_pct IS NOT NULL)::int AS roe_reported_years_5y,
  CASE
    WHEN COUNT(*) FILTER (WHERE rn <= 5 AND roe_pct IS NOT NULL) = 5
    THEN ROUND(AVG(roe_pct) FILTER (WHERE rn <= 5), 2)
    ELSE NULL
  END AS avg_roe_5y_pct,
  CASE
    WHEN COUNT(*) FILTER (WHERE rn <= 5 AND roe_pct IS NOT NULL) = 5
    THEN ROUND(MIN(roe_pct) FILTER (WHERE rn <= 5), 2)
    ELSE NULL
  END AS min_roe_5y_pct,
  COUNT(*) FILTER (WHERE rn <= 5 AND annual_pe IS NOT NULL AND annual_pe > 0 AND annual_pe <= 150)::int AS pe_valid_years_5y,
  CASE
    WHEN COUNT(*) FILTER (WHERE rn <= 5 AND annual_pe IS NOT NULL AND annual_pe > 0 AND annual_pe <= 150) >= 4
    THEN ROUND(
      (PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY annual_pe)
        FILTER (WHERE rn <= 5 AND annual_pe IS NOT NULL AND annual_pe > 0 AND annual_pe <= 150))::numeric,
      2
    )
    ELSE NULL
  END AS pe_median_5y
FROM with_pe
GROUP BY asset_id;

GRANT SELECT ON public.v_multi_year_fundamentals TO anon, authenticated;
