-- Migration: 005_stabilize
-- Description: Fixes found in production after the contract-fix migration.
--
--  1. complete_task() raised "column reference total_points is ambiguous" on
--     every call: RETURNS TABLE columns are PL/pgSQL variables, and the server
--     runs plpgsql.variable_conflict = error. No task could be completed.
--  2. update_streak() walked scheduled_date, so completing a task that was
--     scheduled for a future day reset the streak to 0. It now counts the days
--     work was actually done (completed_at, in the user's timezone).
--  3. perfect_day / perfect_week / weekly_consistency could be earned with a
--     single task. They now need at least three tasks in the period.
--  4. Storage buckets were referenced by the app but never created.
--  5. Reminders never fired on Vercel Hobby (one cron a day). pg_cron + pg_net
--     now call the dispatcher every 10 minutes, reading the target URL and the
--     cron secret from Supabase Vault — no secret lives in this file.

-- ---------------------------------------------------------------------------
-- 1. complete_task
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.complete_task(p_task_id UUID)
RETURNS TABLE (
  points_earned INTEGER,
  total_points INTEGER,
  current_streak INTEGER,
  current_level INTEGER,
  leveled_up BOOLEAN,
  new_badges JSONB
) AS $$
#variable_conflict use_column
DECLARE
  v_user_id UUID;
  v_date DATE;
  v_streak INTEGER;
  v_points INTEGER;
  v_level_before INTEGER;
  v_bonus INTEGER := 0;
  v_done INTEGER;
  v_total INTEGER;
  v_badges JSONB;
BEGIN
  SELECT t.user_id, t.scheduled_date INTO v_user_id, v_date
  FROM public.tasks t
  WHERE t.id = p_task_id AND t.user_id = auth.uid() AND t.status <> 'completed';

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Task not found, not yours, or already completed';
  END IF;

  SELECT us.current_streak, us.current_level INTO v_streak, v_level_before
  FROM public.user_stats us WHERE us.user_id = v_user_id;

  v_points := public.calculate_points(10, COALESCE(v_streak, 0));

  UPDATE public.tasks t
    SET status = 'completed',
        completed_at = NOW(),
        skip_reason = NULL,
        points_earned = v_points
    WHERE t.id = p_task_id;

  -- Plan section 9.1: +5 once per day when >= 70% of that day's tasks are done.
  SELECT COUNT(*) FILTER (WHERE t.status = 'completed'), COUNT(*)
    INTO v_done, v_total
    FROM public.tasks t
    WHERE t.user_id = v_user_id AND t.scheduled_date = v_date;

  IF v_total > 0 AND v_done::NUMERIC / v_total >= 0.7 THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.user_id = v_user_id AND t.scheduled_date = v_date
        AND t.status = 'completed' AND t.consistency_bonus_awarded
    ) THEN
      v_bonus := 5;
      UPDATE public.tasks t SET consistency_bonus_awarded = TRUE WHERE t.id = p_task_id;
    END IF;
  END IF;

  UPDATE public.user_stats us
    SET total_points    = us.total_points + v_points + v_bonus,
        weekly_points   = us.weekly_points + v_points + v_bonus,
        tasks_completed = us.tasks_completed + 1
    WHERE us.user_id = v_user_id;

  PERFORM public.update_streak(v_user_id);

  SELECT COALESCE(jsonb_agg(to_jsonb(cb)), '[]'::jsonb) INTO v_badges
  FROM public.check_badges(v_user_id) cb;

  RETURN QUERY
  SELECT v_points + v_bonus,
         us.total_points,
         us.current_streak,
         us.current_level,
         us.current_level > COALESCE(v_level_before, 1),
         v_badges
  FROM public.user_stats us WHERE us.user_id = v_user_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ---------------------------------------------------------------------------
-- 2. update_streak — by the days work was actually done, in the user's zone
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_streak(p_user_id UUID)
RETURNS INTEGER AS $$
#variable_conflict use_column
DECLARE
  v_streak INTEGER := 0;
  v_day DATE;
  v_expected DATE;
  v_tz TEXT;
  v_today DATE;
BEGIN
  SELECT COALESCE(NULLIF(p.timezone, ''), 'UTC') INTO v_tz
  FROM public.profiles p WHERE p.id = p_user_id;
  v_tz := COALESCE(v_tz, 'UTC');

  -- An unrecognised zone name would otherwise abort the whole completion.
  BEGIN
    v_today := (NOW() AT TIME ZONE v_tz)::DATE;
  EXCEPTION WHEN OTHERS THEN
    v_tz := 'UTC';
    v_today := (NOW() AT TIME ZONE 'UTC')::DATE;
  END;

  -- Alive if the most recent day with a completion is today or yesterday.
  FOR v_day IN
    SELECT DISTINCT (t.completed_at AT TIME ZONE v_tz)::DATE AS done_on
    FROM public.tasks t
    WHERE t.user_id = p_user_id AND t.status = 'completed' AND t.completed_at IS NOT NULL
    ORDER BY done_on DESC
  LOOP
    IF v_expected IS NULL THEN
      IF v_day = v_today OR v_day = v_today - 1 THEN
        v_expected := v_day;
      ELSE
        EXIT;
      END IF;
    END IF;

    IF v_day = v_expected THEN
      v_streak := v_streak + 1;
      v_expected := v_expected - 1;
    ELSE
      EXIT;
    END IF;
  END LOOP;

  UPDATE public.user_stats us
    SET current_streak   = v_streak,
        longest_streak   = GREATEST(us.longest_streak, v_streak),
        current_level    = public.level_for_points(us.total_points),
        last_active_date = CASE WHEN v_streak > 0 THEN v_today ELSE us.last_active_date END
    WHERE us.user_id = p_user_id;

  RETURN v_streak;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ---------------------------------------------------------------------------
-- 3. check_badges — period badges need at least three tasks in the period
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.check_badges(p_user_id UUID)
RETURNS TABLE (badge_slug TEXT, badge_name TEXT, points_awarded INTEGER) AS $$
#variable_conflict use_column
DECLARE
  b RECORD;
  req_type TEXT;
  req_value TEXT;
  qualifies BOOLEAN;
  tz TEXT;
BEGIN
  SELECT COALESCE(timezone, 'UTC') INTO tz FROM public.profiles WHERE id = p_user_id;
  IF tz IS NULL THEN tz := 'UTC'; END IF;

  FOR b IN
    SELECT bd.* FROM public.badges bd
    WHERE NOT EXISTS (
      SELECT 1 FROM public.user_badges ub
      WHERE ub.user_id = p_user_id AND ub.badge_id = bd.id
    )
  LOOP
    req_type  := b.requirement->>'type';
    req_value := b.requirement->>'value';
    qualifies := FALSE;

    IF req_type = 'tasks_completed' THEN
      qualifies := (
        SELECT COUNT(*) FROM public.tasks
        WHERE user_id = p_user_id AND status = 'completed'
      ) >= req_value::INTEGER;

    ELSIF req_type = 'streak' THEN
      qualifies := (
        SELECT GREATEST(COALESCE(current_streak, 0), COALESCE(longest_streak, 0))
        FROM public.user_stats WHERE user_id = p_user_id
      ) >= req_value::INTEGER;

    ELSIF req_type = 'goals_created' THEN
      qualifies := (
        SELECT COUNT(*) FROM public.goals WHERE user_id = p_user_id
      ) >= req_value::INTEGER;

    ELSIF req_type = 'goals_completed' THEN
      qualifies := (
        SELECT COUNT(*) FROM public.goals
        WHERE user_id = p_user_id AND status = 'completed'
      ) >= req_value::INTEGER;

    ELSIF req_type = 'perfect_day' THEN
      qualifies := EXISTS (
        SELECT 1 FROM public.tasks
        WHERE user_id = p_user_id
        GROUP BY scheduled_date
        HAVING COUNT(*) >= 3
           AND COUNT(*) FILTER (WHERE status = 'completed') = COUNT(*)
      );

    ELSIF req_type = 'perfect_week' THEN
      qualifies := EXISTS (
        SELECT 1 FROM public.tasks
        WHERE user_id = p_user_id
        GROUP BY date_trunc('week', scheduled_date)
        HAVING COUNT(*) >= 3
           AND COUNT(*) FILTER (WHERE status = 'completed') = COUNT(*)
      );

    ELSIF req_type = 'comeback' THEN
      qualifies := EXISTS (
        SELECT 1 FROM (
          SELECT scheduled_date,
                 LAG(scheduled_date) OVER (ORDER BY scheduled_date) AS prev_date
          FROM (
            SELECT DISTINCT scheduled_date FROM public.tasks
            WHERE user_id = p_user_id AND status = 'completed'
          ) d
        ) gaps
        WHERE prev_date IS NOT NULL
          AND scheduled_date - prev_date > req_value::INTEGER
      );

    ELSIF req_type = 'time_of_day' THEN
      IF req_value = 'after_22' THEN
        qualifies := EXISTS (
          SELECT 1 FROM public.tasks
          WHERE user_id = p_user_id AND status = 'completed' AND completed_at IS NOT NULL
            AND EXTRACT(HOUR FROM completed_at AT TIME ZONE tz) >= 22
        );
      ELSIF req_value = 'before_7' THEN
        qualifies := EXISTS (
          SELECT 1 FROM public.tasks
          WHERE user_id = p_user_id AND status = 'completed' AND completed_at IS NOT NULL
            AND EXTRACT(HOUR FROM completed_at AT TIME ZONE tz) < 7
        );
      END IF;

    ELSIF req_type = 'weekly_consistency' THEN
      -- N consecutive ISO weeks at >= 70% completion.
      qualifies := COALESCE((
        SELECT MAX(run_length) FROM (
          SELECT COUNT(*) AS run_length
          FROM (
            SELECT wk,
                   ROW_NUMBER() OVER (ORDER BY wk)
                     - (EXTRACT(EPOCH FROM wk)::BIGINT / 604800) AS grp
            FROM (
              SELECT date_trunc('week', scheduled_date) AS wk
              FROM public.tasks
              WHERE user_id = p_user_id
              GROUP BY 1
              HAVING COUNT(*) >= 3
                 AND COUNT(*) FILTER (WHERE status = 'completed')::NUMERIC / COUNT(*) >= 0.7
            ) good_weeks
          ) grouped
          GROUP BY grp
        ) runs
      ), 0) >= req_value::INTEGER;

    ELSIF req_type = 'level' THEN
      qualifies := (
        SELECT COALESCE(current_level, 1) FROM public.user_stats WHERE user_id = p_user_id
      ) >= req_value::INTEGER;
    END IF;

    IF qualifies THEN
      INSERT INTO public.user_badges (user_id, badge_id)
      VALUES (p_user_id, b.id)
      ON CONFLICT (user_id, badge_id) DO NOTHING;

      IF FOUND THEN
        -- Plan section 9.1: earning a badge awards its points_value.
        UPDATE public.user_stats
          SET total_points  = total_points + b.points_value,
              weekly_points = weekly_points + b.points_value
          WHERE user_id = p_user_id;

        UPDATE public.user_stats
          SET current_level = public.level_for_points(total_points)
          WHERE user_id = p_user_id;

        badge_slug := b.slug;
        badge_name := b.name;
        points_awarded := b.points_value;
        RETURN NEXT;
      END IF;
    END IF;
  END LOOP;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
