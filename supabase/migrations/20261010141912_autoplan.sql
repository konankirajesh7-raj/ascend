-- Phase C: notices that plan themselves, with undo.
--
-- Until now a notice became tasks only when the student pressed "Add to my
-- plan" (commit_circular, which needs auth.uid()). Notices that arrive on their
-- own — a watched notice board today, Gmail and WhatsApp next — are read by a
-- cron or a webhook, where there is no signed-in user. This migration:
--
--   * moves the commit into commit_circular_as(p_user, …), callable by the
--     service role only; commit_circular() stays as the signed-in wrapper, so
--     the review screen, the cron and the webhooks share one transaction;
--   * stamps everything one commit creates with an import_batch_id, and adds
--     undo_import() to take exactly that batch back out;
--   * records why a notice was not added automatically (auto_reason), where it
--     came from (origin), and the student's automation settings;
--   * lets notices come from Gmail, and tasks from Gmail and WhatsApp.

-- 1. What one commit created, and whether a person or the planner did it -----

ALTER TABLE public.circulars
  ADD COLUMN IF NOT EXISTS import_batch_id UUID,
  ADD COLUMN IF NOT EXISTS auto_added      BOOLEAN NOT NULL DEFAULT FALSE,
  -- Why the planner left it for review, in words the Inbox shows.
  ADD COLUMN IF NOT EXISTS auto_reason     TEXT CHECK (char_length(auto_reason) <= 300),
  -- Set once the planner has looked at it, so it is never planned twice.
  ADD COLUMN IF NOT EXISTS auto_checked_at TIMESTAMPTZ,
  -- Where it came from: { account, sender, subject, message_id, url } for mail,
  -- { number, contact } for WhatsApp, { board, url } for a notice board.
  ADD COLUMN IF NOT EXISTS origin          JSONB
    CHECK (origin IS NULL OR (jsonb_typeof(origin) = 'object' AND length(origin::TEXT) <= 2000));

ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS import_batch_id UUID,
  ADD COLUMN IF NOT EXISTS auto_added      BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS import_batch_id UUID,
  ADD COLUMN IF NOT EXISTS auto_added      BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS circulars_import_batch_idx ON public.circulars (import_batch_id) WHERE import_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS goals_import_batch_idx     ON public.goals (import_batch_id)     WHERE import_batch_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tasks_import_batch_idx     ON public.tasks (import_batch_id)     WHERE import_batch_id IS NOT NULL;

-- 2. New sources ----------------------------------------------------------------

ALTER TABLE public.circulars DROP CONSTRAINT IF EXISTS circulars_source_check;
ALTER TABLE public.circulars ADD CONSTRAINT circulars_source_check
  CHECK (source IN ('upload', 'paste', 'whatsapp', 'notice_board', 'sample', 'gmail'));

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_source_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_source_check
  CHECK (source IN ('manual', 'ai_plan', 'coach', 'circular', 'capture', 'gmail', 'whatsapp'));

-- 3. The student's automation settings (parsed with defaults in
--    src/lib/autoplan/settings.ts — every key is optional) ----------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS automation JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(automation) = 'object' AND length(automation::TEXT) <= 4000);

-- New goals are drawn in the light theme's primary colour.
ALTER TABLE public.goals ALTER COLUMN color SET DEFAULT '#4F46E5';

-- 4. commit_circular_as: the one place a notice becomes a goal, its tasks and
--    its checklist. p_auto marks a commit made by the planner. ------------------

CREATE OR REPLACE FUNCTION public.commit_circular_as(
  p_user UUID,
  p_circular_id UUID,
  p_items JSONB,
  p_auto BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_circular public.circulars%ROWTYPE;
  v_batch    UUID := gen_random_uuid();
  v_goal_id  UUID;
  v_item     JSONB;
  v_task     JSONB;
  v_task_id  UUID;
  v_position INTEGER := 0;
  v_tasks    INTEGER := 0;
  v_target   DATE;
BEGIN
  IF p_user IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) > 60 THEN
    RAISE EXCEPTION 'expected an array of at most 60 items';
  END IF;

  -- Every statement below is tied to p_user: this runs with the caller's
  -- rights, which for the signed-in wrapper are the owner's.
  SELECT * INTO v_circular FROM public.circulars
  WHERE id = p_circular_id AND user_id = p_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'circular not found';
  END IF;
  IF v_circular.status = 'committed' THEN
    RETURN jsonb_build_object('goal_id', v_circular.goal_id, 'tasks', 0, 'already', TRUE, 'batch_id', v_circular.import_batch_id);
  END IF;
  IF v_circular.status <> 'ready' THEN
    RAISE EXCEPTION 'circular is not ready to commit (status %)', v_circular.status;
  END IF;

  SELECT max(NULLIF(i ->> 'due_date', '')::DATE) INTO v_target
  FROM jsonb_array_elements(p_items) AS i;

  INSERT INTO public.goals (
    user_id, title, description, category, color, icon, target_date, status, progress_pct,
    import_batch_id, auto_added
  )
  VALUES (
    p_user,
    left(v_circular.title, 200),
    left(coalesce(v_circular.summary_en, 'From a college notice.'), 2000),
    'education', '#EA580C', 'target', v_target, 'active', 0,
    v_batch, coalesce(p_auto, FALSE)
  )
  RETURNING id INTO v_goal_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_task_id := NULL;
    v_task := v_item -> 'task';

    IF v_task IS NOT NULL AND jsonb_typeof(v_task) = 'object' THEN
      INSERT INTO public.tasks (
        user_id, goal_id, title, description, scheduled_date, scheduled_time,
        duration_minutes, recurrence, status, points_earned,
        source, circular_id, priority, due_date,
        import_batch_id, auto_added
      )
      VALUES (
        p_user, v_goal_id,
        left(v_task ->> 'title', 200),
        left(v_item ->> 'details', 1000),
        (v_task ->> 'scheduled_date')::DATE,
        NULLIF(v_task ->> 'scheduled_time', '')::TIME,
        greatest(5, least(480, coalesce((v_task ->> 'duration_minutes')::INTEGER, 30))),
        'once', 'pending', 0,
        'circular', p_circular_id,
        NULLIF(v_item ->> 'priority', ''),
        NULLIF(v_item ->> 'due_date', '')::DATE,
        v_batch, coalesce(p_auto, FALSE)
      )
      RETURNING id INTO v_task_id;
      v_tasks := v_tasks + 1;
    END IF;

    INSERT INTO public.circular_items (
      circular_id, user_id, kind, title, details, due_date, due_time, amount,
      document_kind, done, done_at, task_id, source_page, source_quote, confidence, position
    )
    VALUES (
      p_circular_id, p_user,
      v_item ->> 'kind',
      left(v_item ->> 'title', 200),
      left(v_item ->> 'details', 1000),
      NULLIF(v_item ->> 'due_date', '')::DATE,
      NULLIF(v_item ->> 'due_time', '')::TIME,
      NULLIF(v_item ->> 'amount', '')::NUMERIC,
      NULLIF(v_item ->> 'document_kind', ''),
      coalesce((v_item ->> 'done')::BOOLEAN, FALSE),
      CASE WHEN coalesce((v_item ->> 'done')::BOOLEAN, FALSE) THEN now() END,
      v_task_id,
      NULLIF(v_item ->> 'source_page', '')::SMALLINT,
      left(v_item ->> 'source_quote', 500),
      NULLIF(v_item ->> 'confidence', '')::NUMERIC,
      v_position
    );
    v_position := v_position + 1;
  END LOOP;

  UPDATE public.circulars
  SET status = 'committed', goal_id = v_goal_id,
      import_batch_id = v_batch, auto_added = coalesce(p_auto, FALSE), auto_reason = NULL
  WHERE id = p_circular_id;

  -- A corrigendum retires the notice it revises.
  IF v_circular.supersedes_id IS NOT NULL THEN
    UPDATE public.circulars SET status = 'superseded'
    WHERE id = v_circular.supersedes_id AND user_id = p_user;
  END IF;

  RETURN jsonb_build_object('goal_id', v_goal_id, 'tasks', v_tasks, 'items', v_position, 'batch_id', v_batch);
END;
$$;

REVOKE ALL ON FUNCTION public.commit_circular_as(UUID, UUID, JSONB, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.commit_circular_as(UUID, UUID, JSONB, BOOLEAN) TO service_role;

-- The signed-in wrapper. It runs with the owner's rights only to reach the
-- function above, and passes nothing but the caller's own id.
CREATE OR REPLACE FUNCTION public.commit_circular(p_circular_id UUID, p_items JSONB)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.commit_circular_as(auth.uid(), p_circular_id, p_items, FALSE)
$$;

REVOKE ALL ON FUNCTION public.commit_circular(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_circular(UUID, JSONB) TO authenticated, service_role;

-- 5. undo_import: take one commit back out — its tasks, its checklist and its
--    goal — and return the notice to review. All or nothing: once a task from
--    the batch has been completed or skipped the student has started on it, and
--    removing the rest would leave a half-plan (and its points) behind. ---------

CREATE OR REPLACE FUNCTION public.undo_import_as(p_user UUID, p_batch UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_circular public.circulars%ROWTYPE;
  v_started  INTEGER;
  v_tasks    INTEGER;
BEGIN
  IF p_user IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO v_circular FROM public.circulars
  WHERE import_batch_id = p_batch AND user_id = p_user
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('undone', FALSE, 'reason', 'not_found');
  END IF;

  SELECT count(*) INTO v_started FROM public.tasks
  WHERE import_batch_id = p_batch AND user_id = p_user AND status <> 'pending';
  IF v_started > 0 THEN
    RETURN jsonb_build_object('undone', FALSE, 'reason', 'started', 'circular_id', v_circular.id, 'goal_id', v_circular.goal_id);
  END IF;

  DELETE FROM public.circular_items WHERE circular_id = v_circular.id AND user_id = p_user;

  DELETE FROM public.tasks WHERE import_batch_id = p_batch AND user_id = p_user;
  GET DIAGNOSTICS v_tasks = ROW_COUNT;

  -- The goal goes too, unless the student has since put tasks of their own in it.
  DELETE FROM public.goals g
  WHERE g.import_batch_id = p_batch AND g.user_id = p_user
    AND NOT EXISTS (SELECT 1 FROM public.tasks t WHERE t.goal_id = g.id);
  UPDATE public.goals SET import_batch_id = NULL, auto_added = FALSE
  WHERE import_batch_id = p_batch AND user_id = p_user;

  UPDATE public.circulars
  SET status = 'ready', goal_id = NULL, import_batch_id = NULL, auto_added = FALSE,
      auto_reason = 'You took this out of your plan. Review it to add it again.'
  WHERE id = v_circular.id;

  -- The notice this one had replaced is current again.
  IF v_circular.supersedes_id IS NOT NULL THEN
    UPDATE public.circulars
    SET status = CASE WHEN goal_id IS NOT NULL THEN 'committed' ELSE 'ready' END
    WHERE id = v_circular.supersedes_id AND user_id = p_user AND status = 'superseded';
  END IF;

  RETURN jsonb_build_object('undone', TRUE, 'circular_id', v_circular.id, 'tasks', v_tasks);
END;
$$;

REVOKE ALL ON FUNCTION public.undo_import_as(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_import_as(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.undo_import(p_batch UUID)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.undo_import_as(auth.uid(), p_batch)
$$;

REVOKE ALL ON FUNCTION public.undo_import(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.undo_import(UUID) TO authenticated;
