-- Phase 3: college notices (circulars) → action → tracking.
--
-- circulars        one uploaded or pasted notice and what the AI read from it.
--                  Nothing becomes a task until the student reviews it and
--                  commit_circular() runs.
-- circular_items   the checklist: deadlines, actions, documents, fees, events,
--                  each with the page and quote it came from.
-- tasks            gain source / circular_id / priority / due_date. due_date
--                  is the notice's deadline, kept apart from scheduled_date
--                  (when the student plans to do it) — so completing a task
--                  early never looks like completing it "in the future".
-- reminder_log     one row per (item, ladder step) so a deadline reminder is
--                  sent once, however often the cron runs. Service role only.

CREATE TABLE IF NOT EXISTS public.circulars (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title         TEXT NOT NULL DEFAULT 'Untitled notice' CHECK (char_length(title) BETWEEN 1 AND 200),
  source        TEXT NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'paste', 'whatsapp', 'notice_board', 'sample')),
  status        TEXT NOT NULL DEFAULT 'processing'
                CHECK (status IN ('processing', 'ready', 'failed', 'committed', 'dismissed', 'superseded')),
  -- Objects in the private 'circulars' bucket, all under "<user id>/".
  file_paths    TEXT[] NOT NULL DEFAULT '{}',
  raw_text      TEXT CHECK (char_length(raw_text) <= 60000),
  content_hash  TEXT,
  issued_on     DATE,
  reference_no  TEXT CHECK (char_length(reference_no) <= 120),
  department    TEXT CHECK (char_length(department) <= 200),
  summary_en    TEXT CHECK (char_length(summary_en) <= 2000),
  summary_te    TEXT CHECK (char_length(summary_te) <= 4000),
  priority      TEXT CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  applies_to_me TEXT CHECK (applies_to_me IN ('yes', 'no', 'unclear')),
  extraction    JSONB,
  provider      TEXT,
  model         TEXT,
  error         TEXT CHECK (char_length(error) <= 500),
  supersedes_id UUID REFERENCES public.circulars(id) ON DELETE SET NULL,
  goal_id       UUID REFERENCES public.goals(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every stored file must sit in the owner's own folder (a CHECK cannot hold a
-- subquery, so an immutable helper does the array walk).

CREATE OR REPLACE FUNCTION public.paths_owned_by(p_paths TEXT[], p_user UUID)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT coalesce(bool_and(split_part(path, '/', 1) = p_user::TEXT), TRUE)
  FROM unnest(p_paths) AS path
$$;

ALTER TABLE public.circulars DROP CONSTRAINT IF EXISTS circulars_files_owned;
ALTER TABLE public.circulars ADD CONSTRAINT circulars_files_owned
  CHECK (public.paths_owned_by(file_paths, user_id) AND cardinality(file_paths) <= 8);

CREATE INDEX IF NOT EXISTS circulars_user_idx ON public.circulars (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS circulars_hash_idx ON public.circulars (user_id, content_hash);

DROP TRIGGER IF EXISTS update_circulars_updated_at ON public.circulars;
CREATE TRIGGER update_circulars_updated_at
  BEFORE UPDATE ON public.circulars
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.circular_items (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  circular_id   UUID NOT NULL REFERENCES public.circulars(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('deadline', 'action', 'document', 'fee', 'event')),
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  details       TEXT CHECK (char_length(details) <= 1000),
  due_date      DATE,
  due_time      TIME,
  amount        NUMERIC(12, 2) CHECK (amount IS NULL OR amount >= 0),
  document_kind TEXT,
  done          BOOLEAN NOT NULL DEFAULT FALSE,
  done_at       TIMESTAMPTZ,
  task_id       UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  source_page   SMALLINT,
  source_quote  TEXT CHECK (char_length(source_quote) <= 500),
  confidence    NUMERIC(3, 2) CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  position      SMALLINT NOT NULL DEFAULT 0,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS circular_items_circular_idx ON public.circular_items (circular_id, position);
CREATE INDEX IF NOT EXISTS circular_items_due_idx ON public.circular_items (due_date) WHERE NOT done;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS circular_id UUID REFERENCES public.circulars(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS priority TEXT,
  ADD COLUMN IF NOT EXISTS due_date DATE;

ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_source_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_source_check
  CHECK (source IN ('manual', 'ai_plan', 'coach', 'circular', 'capture'));
ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS tasks_priority_check;
ALTER TABLE public.tasks ADD CONSTRAINT tasks_priority_check
  CHECK (priority IS NULL OR priority IN ('critical', 'high', 'medium', 'low'));

CREATE INDEX IF NOT EXISTS tasks_circular_idx ON public.tasks (circular_id) WHERE circular_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.reminder_log (
  item_id    UUID NOT NULL REFERENCES public.circular_items(id) ON DELETE CASCADE,
  step       TEXT NOT NULL,
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, step)
);

ALTER TABLE public.circulars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.circular_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reminder_log ENABLE ROW LEVEL SECURITY; -- no policies: service role only

DROP POLICY IF EXISTS "Users manage own circulars" ON public.circulars;
CREATE POLICY "Users manage own circulars" ON public.circulars
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users manage own circular items" ON public.circular_items;
CREATE POLICY "Users manage own circular items" ON public.circular_items
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.circulars c WHERE c.id = circular_id AND c.user_id = auth.uid())
  );

-- ---------------------------------------------------------------------------
-- commit_circular: the reviewed notice becomes a goal, its tasks and its
-- checklist in one transaction. Items with a "task" object get a scheduled
-- task linked to them; the rest are checklist-only.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.commit_circular(p_circular_id UUID, p_items JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_uid      UUID := auth.uid();
  v_circular public.circulars%ROWTYPE;
  v_goal_id  UUID;
  v_item     JSONB;
  v_task     JSONB;
  v_task_id  UUID;
  v_position INTEGER := 0;
  v_tasks    INTEGER := 0;
  v_target   DATE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) > 60 THEN
    RAISE EXCEPTION 'expected an array of at most 60 items';
  END IF;

  SELECT * INTO v_circular FROM public.circulars
  WHERE id = p_circular_id AND user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'circular not found';
  END IF;
  IF v_circular.status = 'committed' THEN
    RETURN jsonb_build_object('goal_id', v_circular.goal_id, 'tasks', 0, 'already', TRUE);
  END IF;
  IF v_circular.status <> 'ready' THEN
    RAISE EXCEPTION 'circular is not ready to commit (status %)', v_circular.status;
  END IF;

  SELECT max(NULLIF(i ->> 'due_date', '')::DATE) INTO v_target
  FROM jsonb_array_elements(p_items) AS i;

  INSERT INTO public.goals (user_id, title, description, category, color, icon, target_date, status, progress_pct)
  VALUES (
    v_uid,
    left(v_circular.title, 200),
    left(coalesce(v_circular.summary_en, 'From a college notice.'), 2000),
    'education', '#F59E0B', 'target', v_target, 'active', 0
  )
  RETURNING id INTO v_goal_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_task_id := NULL;
    v_task := v_item -> 'task';

    IF v_task IS NOT NULL AND jsonb_typeof(v_task) = 'object' THEN
      INSERT INTO public.tasks (
        user_id, goal_id, title, description, scheduled_date, scheduled_time,
        duration_minutes, recurrence, status, points_earned,
        source, circular_id, priority, due_date
      )
      VALUES (
        v_uid, v_goal_id,
        left(v_task ->> 'title', 200),
        left(v_item ->> 'details', 1000),
        (v_task ->> 'scheduled_date')::DATE,
        NULLIF(v_task ->> 'scheduled_time', '')::TIME,
        greatest(5, least(480, coalesce((v_task ->> 'duration_minutes')::INTEGER, 30))),
        'once', 'pending', 0,
        'circular', p_circular_id,
        NULLIF(v_item ->> 'priority', ''),
        NULLIF(v_item ->> 'due_date', '')::DATE
      )
      RETURNING id INTO v_task_id;
      v_tasks := v_tasks + 1;
    END IF;

    INSERT INTO public.circular_items (
      circular_id, user_id, kind, title, details, due_date, due_time, amount,
      document_kind, done, done_at, task_id, source_page, source_quote, confidence, position
    )
    VALUES (
      p_circular_id, v_uid,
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
  SET status = 'committed', goal_id = v_goal_id
  WHERE id = p_circular_id;

  -- A corrigendum retires the notice it revises.
  IF v_circular.supersedes_id IS NOT NULL THEN
    UPDATE public.circulars SET status = 'superseded'
    WHERE id = v_circular.supersedes_id AND user_id = v_uid;
  END IF;

  RETURN jsonb_build_object('goal_id', v_goal_id, 'tasks', v_tasks, 'items', v_position);
END;
$$;

REVOKE ALL ON FUNCTION public.commit_circular(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.commit_circular(UUID, JSONB) TO authenticated;

-- Ticking a checklist item that has a task completes the task too, through
-- complete_task so points, streak and badges stay in one place.
CREATE OR REPLACE FUNCTION public.set_circular_item_done(p_item_id UUID, p_done BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_item public.circular_items%ROWTYPE;
  v_result JSONB := NULL;
BEGIN
  SELECT * INTO v_item FROM public.circular_items
  WHERE id = p_item_id AND user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item not found';
  END IF;

  UPDATE public.circular_items
  SET done = p_done, done_at = CASE WHEN p_done THEN now() END
  WHERE id = p_item_id;

  IF p_done AND v_item.task_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.tasks WHERE id = v_item.task_id AND status = 'pending') THEN
      SELECT to_jsonb(t) INTO v_result FROM public.complete_task(v_item.task_id) AS t;
    END IF;
  END IF;

  RETURN jsonb_build_object('done', p_done, 'completion', v_result);
END;
$$;

REVOKE ALL ON FUNCTION public.set_circular_item_done(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_circular_item_done(UUID, BOOLEAN) TO authenticated;
