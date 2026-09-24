-- AI call telemetry: which feature, which model, how long, how many tokens,
-- and why it failed. This is what shows a retired model or a slow provider
-- before users report "the coach is stuck".
--
-- Written only by the server (service role). Users can read their own rows;
-- the rows are exported and deleted with the account.

CREATE TABLE IF NOT EXISTS public.ai_events (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  feature       TEXT NOT NULL,
  provider      TEXT NOT NULL,
  model         TEXT NOT NULL,
  ok            BOOLEAN NOT NULL,
  error_class   TEXT,
  latency_ms    INTEGER,
  input_tokens  INTEGER,
  output_tokens INTEGER,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_events_created_at_idx ON public.ai_events (created_at DESC);
CREATE INDEX IF NOT EXISTS ai_events_user_idx ON public.ai_events (user_id, created_at DESC);

ALTER TABLE public.ai_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own ai events" ON public.ai_events;
CREATE POLICY "Users read own ai events"
  ON public.ai_events FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

REVOKE INSERT, UPDATE, DELETE ON public.ai_events FROM anon, authenticated;

-- Telemetry is operational, not user history: keep 30 days.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ascend-prune-ai-events') THEN
    PERFORM cron.unschedule('ascend-prune-ai-events');
  END IF;
END $$;

SELECT cron.schedule(
  'ascend-prune-ai-events',
  '23 3 * * *',
  $$DELETE FROM public.ai_events WHERE created_at < now() - interval '30 days'$$
);

-- Retry in the coach chat: remove the reply (or partial reply) being
-- regenerated, i.e. every assistant turn after the user's latest question.
-- Invoker rights — RLS already limits the caller to their own messages.
CREATE OR REPLACE FUNCTION public.discard_last_coach_reply()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_removed INTEGER;
BEGIN
  SELECT max(created_at) INTO v_since
  FROM public.coach_messages
  WHERE user_id = auth.uid() AND role = 'user';

  IF v_since IS NULL THEN
    RETURN 0;
  END IF;

  DELETE FROM public.coach_messages
  WHERE user_id = auth.uid()
    AND role = 'assistant'
    AND created_at > v_since;
  GET DIAGNOSTICS v_removed = ROW_COUNT;
  RETURN v_removed;
END;
$$;

REVOKE ALL ON FUNCTION public.discard_last_coach_reply() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discard_last_coach_reply() TO authenticated;
