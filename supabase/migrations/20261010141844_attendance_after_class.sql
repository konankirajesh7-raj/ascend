-- Do not award attendance points for a class before it has finished.
CREATE OR REPLACE FUNCTION public.mark_attendance(
  p_routine_block_id UUID,
  p_exception_id UUID,
  p_class_date DATE,
  p_status TEXT
)
RETURNS TABLE (
  attendance_id UUID,
  marked_status TEXT,
  points_awarded INTEGER,
  already_marked BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_timezone TEXT;
  v_today DATE;
  v_local_now TIME;
  v_class_end TIME;
  v_term_start DATE;
  v_term_end DATE;
  v_valid_session BOOLEAN := FALSE;
  v_attendance_id UUID;
  v_points INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000';
  END IF;

  IF (p_routine_block_id IS NULL) = (p_exception_id IS NULL) THEN
    RAISE EXCEPTION 'choose exactly one scheduled class';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('present', 'absent', 'cancelled') THEN
    RAISE EXCEPTION 'invalid attendance status';
  END IF;

  SELECT public.safe_timezone(p.timezone)
    INTO v_timezone
    FROM public.profiles AS p
    WHERE p.id = v_user_id;
  v_timezone := coalesce(v_timezone, 'UTC');
  v_today := (now() AT TIME ZONE v_timezone)::date;
  v_local_now := (now() AT TIME ZONE v_timezone)::time;

  IF p_class_date < v_today - 1 OR p_class_date > v_today THEN
    RAISE EXCEPTION 'attendance can only be marked for today or yesterday';
  END IF;

  SELECT ap.term_start, ap.term_end
    INTO v_term_start, v_term_end
    FROM public.academic_profiles AS ap
    WHERE ap.user_id = v_user_id;

  IF (v_term_start IS NOT NULL AND p_class_date < v_term_start)
     OR (v_term_end IS NOT NULL AND p_class_date > v_term_end) THEN
    RAISE EXCEPTION 'class date is outside the current term';
  END IF;

  IF p_routine_block_id IS NOT NULL THEN
    SELECT rb.end_time
      INTO v_class_end
      FROM public.routine_blocks AS rb
      WHERE rb.id = p_routine_block_id
        AND rb.user_id = v_user_id
        AND rb.kind IN ('class', 'lab')
        AND rb.weekday = extract(dow FROM p_class_date)::SMALLINT
        AND NOT EXISTS (
          SELECT 1 FROM public.routine_exceptions AS e
          WHERE e.user_id = v_user_id
            AND e.exception_date = p_class_date
            AND e.kind = 'holiday'
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.routine_exceptions AS e
          WHERE e.user_id = v_user_id
            AND e.exception_date = p_class_date
            AND e.kind = 'cancelled'
            AND e.routine_block_id = rb.id
        );
    v_valid_session := FOUND;
  ELSE
    SELECT e.end_time
      INTO v_class_end
      FROM public.routine_exceptions AS e
      WHERE e.id = p_exception_id
        AND e.user_id = v_user_id
        AND e.exception_date = p_class_date
        AND e.kind = 'extra_class'
        AND NOT EXISTS (
          SELECT 1 FROM public.routine_exceptions AS holiday
          WHERE holiday.user_id = v_user_id
            AND holiday.exception_date = p_class_date
            AND holiday.kind = 'holiday'
        );
    v_valid_session := FOUND;
  END IF;

  IF NOT v_valid_session THEN
    RAISE EXCEPTION 'class does not belong to this timetable or is not scheduled on that date';
  END IF;

  IF p_class_date = v_today AND p_status IN ('present', 'absent') AND v_class_end > v_local_now THEN
    RAISE EXCEPTION 'attendance can be marked after the class ends';
  END IF;

  INSERT INTO public.attendance (user_id, routine_block_id, exception_id, class_date, status)
  VALUES (v_user_id, p_routine_block_id, p_exception_id, p_class_date, p_status)
  ON CONFLICT (user_id, (COALESCE(routine_block_id, exception_id)), class_date) DO NOTHING
  RETURNING id INTO v_attendance_id;

  IF v_attendance_id IS NULL THEN
    SELECT a.id, a.status, a.points_awarded
      INTO v_attendance_id, marked_status, v_points
      FROM public.attendance AS a
      WHERE a.user_id = v_user_id
        AND coalesce(a.routine_block_id, a.exception_id) = coalesce(p_routine_block_id, p_exception_id)
        AND a.class_date = p_class_date;
    RETURN QUERY SELECT v_attendance_id, marked_status, v_points, TRUE;
    RETURN;
  END IF;

  IF p_status = 'present' THEN
    INSERT INTO public.user_stats (user_id, total_points, weekly_points, current_level)
    VALUES (v_user_id, 5, 5, public.level_for_points(5))
    ON CONFLICT (user_id) DO UPDATE
      SET total_points = coalesce(public.user_stats.total_points, 0) + 5,
          weekly_points = coalesce(public.user_stats.weekly_points, 0) + 5,
          current_level = public.level_for_points(coalesce(public.user_stats.total_points, 0) + 5),
          updated_at = now();

    UPDATE public.attendance AS a
      SET points_awarded = 5
      WHERE a.id = v_attendance_id;
    v_points := 5;
  END IF;

  RETURN QUERY SELECT v_attendance_id, p_status, v_points, FALSE;
END;
$$;
