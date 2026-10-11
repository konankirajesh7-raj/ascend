-- Phase B: dated timetable exceptions, term dates, and class attendance.

ALTER TABLE public.academic_profiles
  ADD COLUMN IF NOT EXISTS term_start DATE,
  ADD COLUMN IF NOT EXISTS term_end DATE,
  ADD COLUMN IF NOT EXISTS attendance_threshold SMALLINT NOT NULL DEFAULT 75;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.academic_profiles'::regclass
      AND conname = 'academic_profiles_term_range_check'
  ) THEN
    ALTER TABLE public.academic_profiles
      ADD CONSTRAINT academic_profiles_term_range_check
      CHECK (
        (term_start IS NULL AND term_end IS NULL)
        OR (term_start IS NOT NULL AND term_end IS NOT NULL AND term_end >= term_start)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.academic_profiles'::regclass
      AND conname = 'academic_profiles_attendance_threshold_check'
  ) THEN
    ALTER TABLE public.academic_profiles
      ADD CONSTRAINT academic_profiles_attendance_threshold_check
      CHECK (attendance_threshold BETWEEN 1 AND 100);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.routine_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  exception_date DATE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('holiday', 'cancelled', 'extra_class')),
  routine_block_id UUID REFERENCES public.routine_blocks(id) ON DELETE CASCADE,
  label TEXT,
  start_time TIME,
  end_time TIME,
  location TEXT CHECK (location IS NULL OR char_length(location) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT routine_exception_shape_check CHECK (
    (kind = 'holiday' AND routine_block_id IS NULL AND start_time IS NULL AND end_time IS NULL)
    OR (kind = 'cancelled' AND routine_block_id IS NOT NULL AND start_time IS NULL AND end_time IS NULL)
    OR (
      kind = 'extra_class'
      AND routine_block_id IS NULL
      AND char_length(trim(coalesce(label, ''))) BETWEEN 1 AND 120
      AND start_time IS NOT NULL
      AND end_time IS NOT NULL
      AND end_time > start_time
    )
  )
);

CREATE INDEX IF NOT EXISTS routine_exceptions_user_date_idx
  ON public.routine_exceptions (user_id, exception_date);
CREATE UNIQUE INDEX IF NOT EXISTS routine_exceptions_one_holiday_per_day
  ON public.routine_exceptions (user_id, exception_date)
  WHERE kind = 'holiday';
CREATE UNIQUE INDEX IF NOT EXISTS routine_exceptions_one_cancellation_per_block_day
  ON public.routine_exceptions (user_id, exception_date, routine_block_id)
  WHERE kind = 'cancelled';

ALTER TABLE public.routine_exceptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users manage own routine exceptions" ON public.routine_exceptions;
CREATE POLICY "Users manage own routine exceptions"
  ON public.routine_exceptions
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- New tables may not be exposed through the Data API without explicit grants.
REVOKE ALL ON public.routine_exceptions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.routine_exceptions TO authenticated;

CREATE TABLE IF NOT EXISTS public.attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  routine_block_id UUID REFERENCES public.routine_blocks(id) ON DELETE CASCADE,
  exception_id UUID REFERENCES public.routine_exceptions(id) ON DELETE CASCADE,
  class_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'cancelled')),
  points_awarded INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded IN (0, 5)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT attendance_one_session_source CHECK (
    (routine_block_id IS NOT NULL AND exception_id IS NULL)
    OR (routine_block_id IS NULL AND exception_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS attendance_one_mark_per_session
  ON public.attendance (user_id, (COALESCE(routine_block_id, exception_id)), class_date);
CREATE INDEX IF NOT EXISTS attendance_user_date_idx
  ON public.attendance (user_id, class_date DESC);

ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users view own attendance" ON public.attendance;
CREATE POLICY "Users view own attendance"
  ON public.attendance
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Clients read their own marks; writes go through mark_attendance so the
-- date window, class ownership, deduplication, and points all stay atomic.
REVOKE ALL ON public.attendance FROM anon, authenticated;
GRANT SELECT ON public.attendance TO authenticated;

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
  v_term_start DATE;
  v_term_end DATE;
  v_valid_session BOOLEAN := FALSE;
  v_attendance_id UUID;
  v_points INTEGER := 0;
  v_already_marked BOOLEAN := FALSE;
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
    SELECT EXISTS (
      SELECT 1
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
        )
    ) INTO v_valid_session;
  ELSE
    SELECT EXISTS (
      SELECT 1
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
        )
    ) INTO v_valid_session;
  END IF;

  IF NOT v_valid_session THEN
    RAISE EXCEPTION 'class does not belong to this timetable or is not scheduled on that date';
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

REVOKE ALL ON FUNCTION public.mark_attendance(UUID, UUID, DATE, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_attendance(UUID, UUID, DATE, TEXT) TO authenticated;
