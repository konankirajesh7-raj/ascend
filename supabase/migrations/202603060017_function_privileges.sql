-- Phase 8: lock down functions that run with the owner's rights.
--
-- Supabase grants EXECUTE on every new function to anon and authenticated.
-- For SECURITY DEFINER functions that bypass RLS that was too wide:
-- anyone, signed in or not, could call /rest/v1/rpc/reset_weekly_points and
-- zero every student's weekly points, or run check_badges / update_streak on
-- someone else's account.
--
--   cron-only      reset_weekly_points, update_streak, calculate_user_points:
--                  service role only (the jobs, and other functions, still
--                  call them — a definer function runs as its owner).
--   own account    check_badges: the badge rules move to award_badges_for;
--                  check_badges is now a guarded front door that only accepts
--                  the caller's own id (or the service role, for the jobs).
--                  Callers keep the same name and signature.
--   signed-in only complete_task (it already checks auth.uid()).
--   triggers       award_goal_completion, check_badges_after_document,
--                  handle_new_user, handle_new_user_stats: nobody needs to
--                  call these directly; triggers fire regardless of EXECUTE.
--
-- Future migrations that change the badge rules must replace
-- award_badges_for, not check_badges.

-- Cron-only.
REVOKE EXECUTE ON FUNCTION public.reset_weekly_points() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.update_streak(UUID) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.calculate_user_points(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_weekly_points() TO service_role;
GRANT EXECUTE ON FUNCTION public.update_streak(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.calculate_user_points(UUID) TO service_role;

-- Signed-in only.
REVOKE EXECUTE ON FUNCTION public.complete_task(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_task(UUID) TO authenticated, service_role;

-- Trigger functions.
REVOKE EXECUTE ON FUNCTION public.award_goal_completion() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.check_badges_after_document() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user_stats() FROM PUBLIC, anon, authenticated;

-- check_badges: rules behind a guard.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'award_badges_for'
  ) THEN
    ALTER FUNCTION public.check_badges(UUID) RENAME TO award_badges_for;
  END IF;
END $$;

REVOKE EXECUTE ON FUNCTION public.award_badges_for(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.award_badges_for(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.check_badges(p_user_id UUID)
RETURNS TABLE (badge_slug TEXT, badge_name TEXT, points_awarded INTEGER)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Inside a definer function current_user is always the owner, so the
  -- caller is read from the request's JWT: the signed-in user's own id, or
  -- the service role (the background jobs).
  IF p_user_id IS DISTINCT FROM auth.uid()
     AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'check_badges: you can only check your own badges' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT b.badge_slug, b.badge_name, b.points_awarded FROM public.award_badges_for(p_user_id) b;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.check_badges(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_badges(UUID) TO authenticated, service_role;

-- A fixed search_path, so a schema earlier on the path can never shadow a
-- table these functions use.
ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.handle_new_user() SET search_path = public;
ALTER FUNCTION public.handle_new_user_stats() SET search_path = public;
ALTER FUNCTION public.calculate_points(INTEGER, INTEGER) SET search_path = public;
ALTER FUNCTION public.calculate_user_points(UUID) SET search_path = public;
ALTER FUNCTION public.update_goal_progress() SET search_path = public;
ALTER FUNCTION public.level_for_points(INTEGER) SET search_path = public;
ALTER FUNCTION public.paths_owned_by(TEXT[], UUID) SET search_path = public;
