-- Consolidated migration: Quant Factor Z-Score RPC, date index, and service_role-only execute permissions.
CREATE INDEX IF NOT EXISTS idx_price_history_date
  ON public.price_history (date DESC);

CREATE OR REPLACE FUNCTION public.get_quant_factor_inputs()
RETURNS TABLE (
  symbol text,
  market text,
  as_of_date date,
  history_bars int,
  median_turnover_20d numeric,
  ret_1m numeric,
  ret_3m numeric,
  vol_surge numeric,
  trend_quality numeric,
  bb_z_score numeric,
  rsi numeric,
  realized_vol numeric
)
LANGUAGE sql
STABLE
SET search_path = public
SET statement_timeout = '15s'
AS $$
WITH recent AS (
  SELECT
    ph.asset_id,
    a.symbol,
    CASE WHEN a.market = 'BIST' OR a.symbol LIKE '%.IS' THEN 'BIST' ELSE 'US' END AS market,
    ph.date,
    ph.close::numeric AS close,
    COALESCE(ph.volume, 0)::numeric AS volume,
    ROW_NUMBER() OVER w AS rn,
    LEAD(ph.close::numeric) OVER w AS prev_close
  FROM public.price_history ph
  JOIN public.assets a ON a.id = ph.asset_id
  WHERE a.is_active = true
    AND ph.date >= current_date - 110
    AND ph.close > 0
  WINDOW w AS (PARTITION BY ph.asset_id ORDER BY ph.date DESC)
),
per_asset AS (
  SELECT
    asset_id,
    symbol,
    market,
    MAX(date) AS as_of_date,
    COUNT(*)::int AS history_bars,
    MAX(CASE WHEN rn = 1 THEN close END) AS c_last,
    MAX(CASE WHEN rn = 22 THEN close END) AS c_1m,
    MAX(CASE WHEN rn = 64 THEN close END) AS c_3m,
    MAX(CASE WHEN rn = 1 THEN volume END) AS v_last,
    AVG(CASE WHEN rn <= 20 THEN volume END) AS v_avg20,
    PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY close * volume) FILTER (WHERE rn <= 20 AND volume > 0) AS median_turnover_20d,
    AVG(CASE WHEN rn <= 20 THEN close END) AS mean_c20,
    STDDEV_SAMP(CASE WHEN rn <= 20 THEN close END) AS std_c20,
    STDDEV_SAMP(CASE WHEN rn <= 20 AND prev_close > 0 THEN (close - prev_close) / prev_close END) AS std_ret20,
    SUM(CASE WHEN rn <= 14 AND prev_close > 0 AND close > prev_close THEN (close - prev_close) / prev_close ELSE 0 END) AS gains14,
    SUM(CASE WHEN rn <= 14 AND prev_close > 0 AND close < prev_close THEN (prev_close - close) / prev_close ELSE 0 END) AS losses14
  FROM recent
  GROUP BY asset_id, symbol, market
)
SELECT
  REPLACE(symbol, '.IS', '') AS symbol,
  market,
  as_of_date,
  history_bars,
  median_turnover_20d::numeric,
  CASE WHEN c_1m > 0 THEN (c_last / c_1m) - 1.0 ELSE 0 END AS ret_1m,
  CASE WHEN c_3m > 0 THEN (c_last / c_3m) - 1.0 ELSE 0 END AS ret_3m,
  CASE WHEN v_avg20 > 0 THEN v_last / v_avg20 ELSE 1.0 END AS vol_surge,
  CASE
    WHEN c_1m > 0 THEN ((c_last / c_1m) - 1.0) / GREATEST(0.05, COALESCE(std_ret20, 0.015) * SQRT(252.0))
    ELSE 0
  END AS trend_quality,
  CASE WHEN std_c20 > 0 THEN (c_last - mean_c20) / std_c20 ELSE 0 END AS bb_z_score,
  CASE
    WHEN losses14 = 0 AND gains14 > 0 THEN 100.0
    WHEN losses14 = 0 THEN 50.0
    ELSE 100.0 - (100.0 / (1.0 + (gains14 / losses14)))
  END AS rsi,
  GREATEST(0.05, COALESCE(std_ret20, 0.015) * SQRT(252.0)) AS realized_vol
FROM per_asset
WHERE history_bars >= 64
  AND c_1m IS NOT NULL
  AND c_3m IS NOT NULL;
$$;

REVOKE EXECUTE ON FUNCTION public.get_quant_factor_inputs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_quant_factor_inputs() TO service_role;
