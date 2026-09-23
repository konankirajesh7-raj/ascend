-- Migration: 008_apply_schedule_changes
-- Description: Apply a coach timetable proposal atomically.
--
-- The client used to issue one UPDATE per change, matched tasks by title
-- across every goal (a generic title like "Submit documents" moved unrelated
-- tasks), and stopped at the first error with earlier changes already
-- committed — a half-applied timetable and no message.
--
-- Each change names a real task id (reconcileChanges guarantees it). That task
-- moves, and so do its later pending instances: same goal, same title, from
-- the task's date onwards — the routine going forward, which is what the
-- proposal means. Everything runs in one transaction.

CREATE OR REPLACE FUNCTION public.apply_schedule_changes(p_changes JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_user UUID := auth.uid();
  v_change JSONB;
  v_task RECORD;
  v_time TIME;
  v_updated INTEGER := 0;
  v_rows INTEGER;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Not signed in';
  END IF;
  IF jsonb_typeof(p_changes) <> 'array' THEN
    RAISE EXCEPTION 'Expected an array of changes';
  END IF;
  IF jsonb_array_length(p_changes) > 50 THEN
    RAISE EXCEPTION 'Too many changes in one proposal';
  END IF;

  FOR v_change IN SELECT * FROM jsonb_array_elements(p_changes) LOOP
    SELECT t.id, t.goal_id, t.title, t.scheduled_date INTO v_task
    FROM public.tasks t
    WHERE t.id = (v_change->>'task_id')::UUID
      AND t.user_id = v_user;

    IF v_task.id IS NULL THEN
      RAISE EXCEPTION 'A task in this proposal no longer exists';
    END IF;

    -- Rejects anything that isn't a clock time before any row is touched.
    v_time := (v_change->>'to_time')::TIME;

    UPDATE public.tasks t
      SET scheduled_time = v_time
      WHERE t.user_id = v_user
        AND t.status = 'pending'
        AND t.goal_id = v_task.goal_id
        AND t.title = v_task.title
        AND t.scheduled_date >= v_task.scheduled_date;

    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_updated := v_updated + v_rows;
  END LOOP;

  RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_schedule_changes(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_schedule_changes(JSONB) TO authenticated;
