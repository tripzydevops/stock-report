-- Add split-adjusted 5Y Median P/E (`pe_median_5y`, `pe_valid_years_5y`) to `public.v_multi_year_fundamentals`
-- Strictly scoped to US_GAAP annual filings:
--   * Adjusts pre-split as-reported EPS via `shares_outstanding / latest_shares` when `latest_shares / shares_outstanding >= 1.8`
--   * Pairs with split-adjusted `price_history.close` on or immediately before `COALESCE(first_filed_at, period_end)`
--   * Excludes non-positive EPS and outliers (> 150x); requires >= 4 valid years in the latest 5 annual filings

CREATE OR REPLACE VIEW public.v_multi_year_fundamentals
WITH (security_invoker = true) AS
WITH ranked AS (
  SELECT
    fs.asset_id,
    fs.symbol,
    fs.accounting_basis,
    fs.period_end,
    COALESCE(fs.first_filed_at, fs.period_end) AS eval_date,
    fs.revenue,
    fs.free_cash_flow,
    fs.roe_pct,
    fs.eps,
    fs.shares_outstanding,
    FIRST_VALUE(fs.shares_outstanding) OVER (
      PARTITION BY fs.asset_id
      ORDER BY CASE WHEN fs.shares_outstanding IS NOT NULL AND fs.shares_outstanding > 0 THEN 0 ELSE 1 END, fs.period_end DESC
    ) AS latest_shares,
    ROW_NUMBER() OVER (PARTITION BY fs.asset_id ORDER BY fs.period_end DESC) AS rn
  FROM public.financial_statements fs
  WHERE fs.period_type = 'annual'
    AND fs.accounting_basis = 'US_GAAP'
),
with_pe AS (
  SELECT
    r.*,
    CASE
      WHEN r.rn <= 5
       AND r.eps IS NOT NULL AND r.eps > 0
       AND p.close IS NOT NULL AND p.close > 0
      THEN
        CASE
          WHEN r.shares_outstanding IS NOT NULL AND r.shares_outstanding > 0
           AND r.latest_shares IS NOT NULL AND r.latest_shares > 0
           AND (r.latest_shares / r.shares_outstanding) >= 1.8
          THEN p.close / (r.eps * (r.shares_outstanding / r.latest_shares))
          ELSE p.close / r.eps
        END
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
