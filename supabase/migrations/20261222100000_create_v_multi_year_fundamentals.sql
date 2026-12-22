-- Multi-Year Fundamental Summary View (US GAAP only; strictly scoped by accounting_basis)
-- Powers Step 4c Screener filters:
--   * rev_cagr_5y_pct: 5-year revenue CAGR across 6 annual filings (t-5 -> t), NULL if < 6 positive years
--   * fcf_positive_years_5y / fcf_reported_years_5y: latest 5 annual periods
--   * avg_roe_5y_pct / min_roe_5y_pct: latest 5 annual periods, NULL if < 5 reported ROE years

CREATE OR REPLACE VIEW public.v_multi_year_fundamentals
WITH (security_invoker = true) AS
WITH ranked AS (
  SELECT
    asset_id,
    symbol,
    accounting_basis,
    period_end,
    revenue,
    free_cash_flow,
    roe_pct,
    ROW_NUMBER() OVER (PARTITION BY asset_id ORDER BY period_end DESC) AS rn
  FROM public.financial_statements
  WHERE period_type = 'annual'
    AND accounting_basis = 'US_GAAP'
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
  END AS min_roe_5y_pct
FROM ranked
GROUP BY asset_id;

GRANT SELECT ON public.v_multi_year_fundamentals TO anon, authenticated;
