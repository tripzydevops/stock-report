-- Automatically tombstone any deleted portfolio_orders row so no delete path
-- (UI, API, script, or SQL editor) can forget to block stale offline replays.
CREATE OR REPLACE FUNCTION public.tombstone_deleted_portfolio_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.order_ref IS NOT NULL AND length(trim(OLD.order_ref)) > 0 THEN
    INSERT INTO public.portfolio_order_tombstones (user_id, order_ref, symbol, reason)
    VALUES (OLD.user_id, OLD.order_ref, OLD.symbol, 'Auto-tombstoned on portfolio_orders DELETE')
    ON CONFLICT (user_id, order_ref) DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.tombstone_deleted_portfolio_order() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tombstone_deleted_portfolio_order() TO service_role;

DROP TRIGGER IF EXISTS trg_tombstone_deleted_portfolio_order ON public.portfolio_orders;
CREATE TRIGGER trg_tombstone_deleted_portfolio_order
AFTER DELETE ON public.portfolio_orders
FOR EACH ROW
EXECUTE FUNCTION public.tombstone_deleted_portfolio_order();
