-- Materialized view for /api/screener so the endpoint avoids recomputing
-- v_asset_screener (~1.9s per call) on every cache miss.
CREATE MATERIALIZED VIEW IF NOT EXISTS public.mv_asset_screener AS SELECT * FROM public.v_asset_screener;
CREATE UNIQUE INDEX IF NOT EXISTS mv_asset_screener_asset_id_uidx ON public.mv_asset_screener (asset_id);
REVOKE ALL ON public.mv_asset_screener FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mv_asset_screener TO service_role;

CREATE OR REPLACE FUNCTION public.refresh_mv_asset_screener()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  REFRESH MATERIALIZED VIEW CONCURRENTLY public.mv_asset_screener;
END $$;
REVOKE EXECUTE ON FUNCTION public.refresh_mv_asset_screener() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_mv_asset_screener() TO service_role;

SELECT cron.schedule('marketpulse_refresh_mv_asset_screener', '*/15 * * * *', 'SELECT public.refresh_mv_asset_screener();');
