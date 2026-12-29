-- Materialized view for /api/screener multi-year fundamentals (~502 ms -> ~0.25 ms).
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_multi_year_fundamentals AS
SELECT * FROM public.v_multi_year_fundamentals;
CREATE UNIQUE INDEX IF NOT EXISTS mv_multi_year_fundamentals_asset_id_uidx
  ON public.mv_multi_year_fundamentals (asset_id);
REVOKE ALL ON public.mv_multi_year_fundamentals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mv_multi_year_fundamentals TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_mv_multi_year_fundamentals()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_multi_year_fundamentals;
END $$;
REVOKE EXECUTE ON FUNCTION public.refresh_mv_multi_year_fundamentals() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_mv_multi_year_fundamentals() TO service_role;

SELECT cron.schedule(
  'marketpulse_refresh_mv_multi_year_fundamentals',
  '20,50 * * * *',
  'SELECT public.refresh_mv_multi_year_fundamentals();'
);
