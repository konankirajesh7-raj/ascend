-- Migration: 007_pg_cron_scheduler
-- Description: Run background jobs from the database on a real schedule.
--
-- Vercel's Hobby plan allows one cron a day, so reminders (which need a
-- 15-minute window) never fired. pg_cron triggers the app's dispatcher over
-- HTTP via pg_net instead: every 10 minutes for reminders and the delivery
-- queue, hourly for the jobs that act on each user's local hour.
--
-- The target URL and the cron secret are read from Supabase Vault at run time,
-- so no secret is stored in this file. Set them once with:
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
--   select vault.create_secret('https://<your-app>', 'app_url');

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net;

GRANT USAGE ON SCHEMA cron TO postgres;

CREATE OR REPLACE FUNCTION public.invoke_cron_dispatch(p_tier TEXT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_secret TEXT;
  v_url TEXT;
BEGIN
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret';
  SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'app_url';

  -- Not configured yet: do nothing rather than fail every tick.
  IF v_secret IS NULL OR v_url IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN net.http_get(
    url := rtrim(v_url, '/') || '/api/cron/dispatch?tier=' || p_tier,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 55000
  );
END;
$$;

-- Only the scheduler may run this; it can read the cron secret.
REVOKE ALL ON FUNCTION public.invoke_cron_dispatch(TEXT) FROM PUBLIC, anon, authenticated;

-- Sets or rotates the two Vault entries above. Callable only with the
-- service-role key, so the secret can be written from a script that reads it
-- from the environment instead of being pasted into SQL.
CREATE OR REPLACE FUNCTION public.configure_cron_dispatch(p_secret TEXT, p_app_url TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF COALESCE(length(p_secret), 0) < 16 THEN
    RAISE EXCEPTION 'cron secret is too short';
  END IF;
  IF p_app_url !~ '^https://' THEN
    RAISE EXCEPTION 'app url must be https';
  END IF;

  SELECT id INTO v_id FROM vault.secrets WHERE name = 'cron_secret';
  IF v_id IS NULL THEN
    PERFORM vault.create_secret(p_secret, 'cron_secret');
  ELSE
    PERFORM vault.update_secret(v_id, p_secret);
  END IF;

  SELECT id INTO v_id FROM vault.secrets WHERE name = 'app_url';
  IF v_id IS NULL THEN
    PERFORM vault.create_secret(p_app_url, 'app_url');
  ELSE
    PERFORM vault.update_secret(v_id, p_app_url);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.configure_cron_dispatch(TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.configure_cron_dispatch(TEXT, TEXT) TO service_role;

-- cron.schedule upserts by job name, so re-running this migration is safe.
SELECT cron.schedule(
  'ascend-frequent',
  '*/10 * * * *',
  $job$SELECT public.invoke_cron_dispatch('frequent')$job$
);

SELECT cron.schedule(
  'ascend-hourly',
  '2 * * * *',
  $job$SELECT public.invoke_cron_dispatch('hourly')$job$
);

-- pg_net keeps every response; without pruning the table grows forever.
SELECT cron.schedule(
  'ascend-prune-http-responses',
  '17 3 * * *',
  $job$DELETE FROM net._http_response WHERE created < NOW() - INTERVAL '2 days'$job$
);
