-- Security audit 2026-12-29: close SECURITY DEFINER exposure and pin search_path.
REVOKE EXECUTE ON FUNCTION public.get_asset_bar_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_asset_bar_counts() TO service_role;
REVOKE EXECUTE ON FUNCTION public.handle_new_auth_user_profile() FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.prevent_admin_audit_log_mutation() SET search_path = public;
