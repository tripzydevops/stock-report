-- Helper RPC used by sync_to_supabase.py to detect newly added or underfilled assets
-- (< 200 bars in price_history) so the daily GitHub Actions sync automatically uploads
-- their full 1-year OHLCV history once while keeping existing assets on fast tail(30) updates.

CREATE OR REPLACE FUNCTION public.get_asset_bar_counts()
RETURNS TABLE (
    asset_id uuid,
    bar_count integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT ph.asset_id, COUNT(*)::integer AS bar_count
    FROM public.price_history ph
    GROUP BY ph.asset_id;
$$;

REVOKE ALL ON FUNCTION public.get_asset_bar_counts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_asset_bar_counts() TO service_role;
