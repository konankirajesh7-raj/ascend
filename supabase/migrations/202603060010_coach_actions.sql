-- Coach actions: a proposal stored in coach_messages.context.actions runs at
-- most once. claim_coach_action flips it from 'proposed' to 'running' under a
-- row lock, so two taps (or two tabs) cannot both execute it;
-- settle_coach_action writes the outcome back into that one array element.
-- Invoker rights: RLS already limits both to the caller's own messages.

CREATE OR REPLACE FUNCTION public.claim_coach_action(p_message_id UUID, p_tool_call_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_context JSONB;
  v_index INTEGER;
  v_action JSONB;
  v_claimed_at TIMESTAMPTZ;
BEGIN
  SELECT context INTO v_context
  FROM public.coach_messages
  WHERE id = p_message_id AND user_id = auth.uid() AND role = 'assistant'
  FOR UPDATE;

  IF v_context IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT (t.ordinality - 1)::INTEGER, t.value
  INTO v_index, v_action
  FROM jsonb_array_elements(COALESCE(v_context -> 'actions', '[]'::JSONB)) WITH ORDINALITY AS t(value, ordinality)
  WHERE t.value ->> 'toolCallId' = p_tool_call_id
  LIMIT 1;

  IF v_action IS NULL THEN
    RETURN NULL;
  END IF;

  -- A run that died mid-way (function timeout) may be retried after 2 minutes.
  v_claimed_at := NULLIF(v_action ->> 'claimedAt', '')::TIMESTAMPTZ;
  IF v_action ->> 'status' = 'proposed'
     OR (v_action ->> 'status' = 'running' AND v_claimed_at < now() - interval '2 minutes') THEN
    UPDATE public.coach_messages
    SET context = jsonb_set(
      context,
      ARRAY['actions', v_index::TEXT],
      v_action || jsonb_build_object('status', 'running', 'claimedAt', now())
    )
    WHERE id = p_message_id;
    RETURN v_action || jsonb_build_object('claimed', true);
  END IF;

  RETURN v_action || jsonb_build_object('claimed', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_coach_action(p_message_id UUID, p_tool_call_id TEXT, p_outcome JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_context JSONB;
  v_index INTEGER;
  v_action JSONB;
BEGIN
  SELECT context INTO v_context
  FROM public.coach_messages
  WHERE id = p_message_id AND user_id = auth.uid() AND role = 'assistant'
  FOR UPDATE;

  SELECT (t.ordinality - 1)::INTEGER, t.value
  INTO v_index, v_action
  FROM jsonb_array_elements(COALESCE(v_context -> 'actions', '[]'::JSONB)) WITH ORDINALITY AS t(value, ordinality)
  WHERE t.value ->> 'toolCallId' = p_tool_call_id
  LIMIT 1;

  IF v_action IS NULL THEN
    RETURN NULL;
  END IF;

  -- Only status, summary and href may change; name and input are fixed at proposal time.
  v_action := (v_action - 'claimedAt')
    || jsonb_strip_nulls(jsonb_build_object(
      'status', p_outcome ->> 'status',
      'summary', p_outcome ->> 'summary',
      'href', p_outcome ->> 'href'
    ));

  UPDATE public.coach_messages
  SET context = jsonb_set(context, ARRAY['actions', v_index::TEXT], v_action)
  WHERE id = p_message_id;
  RETURN v_action;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_coach_action(UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.settle_coach_action(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_coach_action(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.settle_coach_action(UUID, TEXT, JSONB) TO authenticated;
