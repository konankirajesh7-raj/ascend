-- Hardening from the Phase 1 review.

-- 1. Retry must only discard the reply to the question being retried. The old
--    version deleted the replies after the latest stored question — which,
--    when the retried question had never been saved (offline, 429), was the
--    previous question's answer.
DROP FUNCTION IF EXISTS public.discard_last_coach_reply();

CREATE OR REPLACE FUNCTION public.discard_last_coach_reply(p_question TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_since TIMESTAMPTZ;
  v_content TEXT;
BEGIN
  SELECT created_at, content INTO v_since, v_content
  FROM public.coach_messages
  WHERE user_id = auth.uid() AND role = 'user'
  ORDER BY created_at DESC
  LIMIT 1;

  IF v_since IS NULL OR btrim(v_content) <> btrim(p_question) THEN
    RETURN FALSE;
  END IF;

  DELETE FROM public.coach_messages
  WHERE user_id = auth.uid()
    AND role = 'assistant'
    AND created_at > v_since;
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.discard_last_coach_reply(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.discard_last_coach_reply(TEXT) TO authenticated;

-- 2. One "Everyday tasks" goal per user, even when several task cards are
--    confirmed at the same moment.
CREATE UNIQUE INDEX IF NOT EXISTS goals_one_everyday_per_user
  ON public.goals (user_id)
  WHERE title = 'Everyday tasks' AND status IN ('active', 'paused');
