-- Migration: 003_contract_fixes
-- Description: Reconcile the SQL layer with the build plan and the TypeScript
-- layer. Before this migration the two halves of the app disagreed about badge
-- requirement shapes, badge rarity casing, the points formula, the goal status
-- enum and level progression, so most gamification could never fire.
--
-- Plan references: section 9.1 (points), 9.2 (levels), 9.3 (badges).

-- ---------------------------------------------------------------------------
-- 1. Goal status enum: the UI and src/types/goals.ts use 'archived'; the
--    original CHECK only allowed 'abandoned', so archiving a goal threw.
-- ---------------------------------------------------------------------------

ALTER TABLE public.goals DROP CONSTRAINT IF EXISTS goals_status_check;
UPDATE public.goals SET status = 'archived' WHERE status = 'abandoned';
ALTER TABLE public.goals
  ADD CONSTRAINT goals_status_check
  CHECK (status IN ('active', 'completed', 'paused', 'archived'));

-- ---------------------------------------------------------------------------
-- 2. Badges: one canonical shape shared with src/lib/utils/badges.ts.
--    rarity becomes lowercase; requirement becomes a uniform {type, value};
--    a stable slug lets the client join its constants to these rows.
-- ---------------------------------------------------------------------------

ALTER TABLE public.badges ADD COLUMN IF NOT EXISTS slug TEXT;

ALTER TABLE public.badges DROP CONSTRAINT IF EXISTS badges_rarity_check;
UPDATE public.badges SET rarity = LOWER(rarity);
ALTER TABLE public.badges
  ALTER COLUMN rarity SET DEFAULT 'common';
ALTER TABLE public.badges
  ADD CONSTRAINT badges_rarity_check
  CHECK (rarity IN ('common', 'rare', 'epic', 'legendary'));

-- Re-state every badge with the canonical slug + requirement shape.
-- ON CONFLICT (name) keeps this safe to re-run and repairs rows seeded by 001.
INSERT INTO public.badges (name, description, icon, category, requirement, points_value, rarity, slug) VALUES
  ('First Step',        'Complete your first task',                    '👣',   'milestone',   '{"type":"tasks_completed","value":1}',        10,  'common',    'first-step'),
  ('First Flame',       'Maintain a 3-day streak',                     '🔥',   'streak',      '{"type":"streak","value":3}',                 25,  'common',    'first-flame'),
  ('Goal Setter',       'Create your first goal',                      '🎯',   'milestone',   '{"type":"goals_created","value":1}',          10,  'common',    'goal-setter'),
  ('Week Warrior',      'Maintain a 7-day streak',                     '⚡',   'streak',      '{"type":"streak","value":7}',                 50,  'rare',      'week-warrior'),
  ('Perfect Day',       'Complete 100% of tasks in a single day',      '⭐',   'consistency', '{"type":"perfect_day","value":1}',            30,  'common',    'perfect-day'),
  ('Perfect Week',      'Complete 100% of tasks for a full week',      '🌟',   'consistency', '{"type":"perfect_week","value":1}',          100,  'epic',      'perfect-week'),
  ('Goal Getter',       'Complete your first goal',                    '🏆',   'completion',  '{"type":"goals_completed","value":1}',        75,  'rare',      'goal-getter'),
  ('Comeback Kid',      'Resume completing tasks after a 3+ day break','💪',   'comeback',    '{"type":"comeback","value":3}',               50,  'rare',      'comeback-kid'),
  ('Fortnight Fire',    'Maintain a 14-day streak',                    '🔥🔥', 'streak',      '{"type":"streak","value":14}',               100,  'epic',      'fortnight-fire'),
  ('Month Master',      'Maintain a 30-day streak',                    '👑',   'streak',      '{"type":"streak","value":30}',               200,  'legendary', 'month-master'),
  ('Five-Goal Club',    'Complete 5 goals',                            '🖐️',  'milestone',   '{"type":"goals_completed","value":5}',       150,  'epic',      'five-goal-club'),
  ('Night Owl',         'Complete a task after 10 PM',                 '🦉',   'special',     '{"type":"time_of_day","value":"after_22"}',   15,  'common',    'night-owl'),
  ('Early Bird',        'Complete a task before 7 AM',                 '🐦',   'special',     '{"type":"time_of_day","value":"before_7"}',   15,  'common',    'early-bird'),
  ('Consistency King',  'Maintain 70%+ completion rate for 4 weeks',   '📈',   'consistency', '{"type":"weekly_consistency","value":4}',    250,  'legendary', 'consistency-king'),
  ('The Ascended',      'Reach Level 10',                              '✨',   'milestone',   '{"type":"level","value":10}',                500,  'legendary', 'the-ascended')
ON CONFLICT (name) DO UPDATE SET
  description  = EXCLUDED.description,
  icon         = EXCLUDED.icon,
  category     = EXCLUDED.category,
  requirement  = EXCLUDED.requirement,
  points_value = EXCLUDED.points_value,
  rarity       = EXCLUDED.rarity,
  slug         = EXCLUDED.slug;

ALTER TABLE public.badges ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS badges_slug_key ON public.badges(slug);

-- ---------------------------------------------------------------------------
-- 3. Points: plan section 9.1 is 10 x (1.0 + streak * 0.1), capped at 3.0x.
--    The original stepped ladder capped at 2.0x and disagreed with the client.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.calculate_points(base_points INTEGER, current_streak INTEGER)
RETURNS INTEGER AS $$
BEGIN
  RETURN ROUND(
    base_points * LEAST(1.0 + GREATEST(current_streak, 0) * 0.1, 3.0)
  );
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ---------------------------------------------------------------------------
-- 4. Levels: plan section 9.2 cumulative thresholds.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.level_for_points(p_points INTEGER)
RETURNS INTEGER AS $$
BEGIN
  RETURN CASE
    WHEN p_points >= 5500 THEN 10
    WHEN p_points >= 4000 THEN 9
    WHEN p_points >= 3000 THEN 8
    WHEN p_points >= 2200 THEN 7
    WHEN p_points >= 1500 THEN 6
    WHEN p_points >= 1000 THEN 5
    WHEN p_points >= 600  THEN 4
    WHEN p_points >= 300  THEN 3
    WHEN p_points >= 100  THEN 2
    ELSE 1
  END;
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ---------------------------------------------------------------------------
-- 5. Streak update, now also recomputing the level from total points.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.update_streak(p_user_id UUID)
RETURNS INTEGER AS $$
DECLARE
  streak INTEGER := 0;
  day DATE;
  expected DATE;
BEGIN
  -- Walk completed days backwards. The streak is still alive if the most
  -- recent completed day is today OR yesterday (today's window is not over).
  FOR day IN
    SELECT DISTINCT scheduled_date FROM public.tasks
    WHERE user_id = p_user_id AND status = 'completed'
    ORDER BY scheduled_date DESC
  LOOP
    IF expected IS NULL THEN
      IF day = CURRENT_DATE OR day = CURRENT_DATE - 1 THEN
        expected := day;
      ELSE
        EXIT;
      END IF;
    END IF;

    IF day = expected THEN
      streak := streak + 1;
      expected := expected - 1;
    ELSE
      EXIT;
    END IF;
  END LOOP;

  UPDATE public.user_stats
    SET current_streak = streak,
        longest_streak = GREATEST(longest_streak, streak),
        current_level  = public.level_for_points(total_points),
        last_active_date = CASE WHEN streak > 0 THEN CURRENT_DATE ELSE last_active_date END
    WHERE user_id = p_user_id;

  RETURN streak;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- ---------------------------------------------------------------------------
-- 6. Badge evaluation for all 15 badges, awarding badge points on unlock.
--    Previously only 'tasks_completed' was handled, so 14 of 15 were dead.
-- ---------------------------------------------------------------------------

-- Migration 001 declared this as RETURNS VOID, so the return type has to be
-- dropped before it can be widened to a result set.
DROP FUNCTION IF EXISTS public.check_badges(UUID);

CREATE OR REPLACE FUNCTION public.check_badges(p_user_id UUID)
RETURNS TABLE (badge_slug TEXT, badge_name TEXT, points_awarded INTEGER) AS $$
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
        HAVING COUNT(*) > 0
           AND COUNT(*) FILTER (WHERE status = 'completed') = COUNT(*)
      );

    ELSIF req_type = 'perfect_week' THEN
      qualifies := EXISTS (
        SELECT 1 FROM public.tasks
        WHERE user_id = p_user_id
        GROUP BY date_trunc('week', scheduled_date)
        HAVING COUNT(*) > 0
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
              HAVING COUNT(*) > 0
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

-- ---------------------------------------------------------------------------
-- 7. Server-side task completion: single source of truth for points.
--    Replaces the client-side arithmetic in src/lib/hooks/useTasks.ts, which
--    could not be trusted and silently failed against RLS on user_stats.
-- ---------------------------------------------------------------------------

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS consistency_bonus_awarded BOOLEAN DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.complete_task(p_task_id UUID)
RETURNS TABLE (
  points_earned INTEGER,
  total_points INTEGER,
  current_streak INTEGER,
  current_level INTEGER,
  leveled_up BOOLEAN,
  new_badges JSONB
) AS $$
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

  UPDATE public.tasks
    SET status = 'completed',
        completed_at = NOW(),
        skip_reason = NULL,
        points_earned = v_points
    WHERE id = p_task_id;

  -- Plan section 9.1: +5 once per day when >= 70% of that day's tasks are done.
  SELECT COUNT(*) FILTER (WHERE status = 'completed'), COUNT(*)
    INTO v_done, v_total
    FROM public.tasks
    WHERE user_id = v_user_id AND scheduled_date = v_date;

  IF v_total > 0 AND v_done::NUMERIC / v_total >= 0.7 THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.tasks
      WHERE user_id = v_user_id AND scheduled_date = v_date
        AND status = 'completed' AND consistency_bonus_awarded
    ) THEN
      v_bonus := 5;
      UPDATE public.tasks SET consistency_bonus_awarded = TRUE WHERE id = p_task_id;
    END IF;
  END IF;

  UPDATE public.user_stats
    SET total_points    = total_points + v_points + v_bonus,
        weekly_points   = weekly_points + v_points + v_bonus,
        tasks_completed = tasks_completed + 1
    WHERE user_id = v_user_id;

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
-- 8. Goal completion bonus (+100, once per goal) — plan section 9.1.
-- ---------------------------------------------------------------------------

ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS completion_bonus_awarded BOOLEAN DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.award_goal_completion()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'completed'
     AND COALESCE(OLD.status, '') <> 'completed'
     AND NOT COALESCE(NEW.completion_bonus_awarded, FALSE) THEN
    UPDATE public.goals SET completion_bonus_awarded = TRUE WHERE id = NEW.id;
    UPDATE public.user_stats
      SET total_points  = total_points + 100,
          weekly_points = weekly_points + 100
      WHERE user_id = NEW.user_id;
    UPDATE public.user_stats
      SET current_level = public.level_for_points(total_points)
      WHERE user_id = NEW.user_id;
    PERFORM public.check_badges(NEW.user_id);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_goal_completed ON public.goals;
CREATE TRIGGER on_goal_completed
AFTER UPDATE OF status ON public.goals
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.award_goal_completion();

-- ---------------------------------------------------------------------------
-- 9. Goal progress must also recompute on INSERT, not only on status change.
-- ---------------------------------------------------------------------------

DROP TRIGGER IF EXISTS on_task_inserted ON public.tasks;
CREATE TRIGGER on_task_inserted
AFTER INSERT ON public.tasks
FOR EACH ROW EXECUTE FUNCTION public.update_goal_progress();

-- ---------------------------------------------------------------------------
-- 10. RLS gaps: user_stats had no INSERT policy, so the client upsert in
--     useTasks.ts silently failed. user_badges had no INSERT policy either.
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "Users can insert own stats" ON public.user_stats;
CREATE POLICY "Users can insert own stats" ON public.user_stats
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own badges" ON public.user_badges;
CREATE POLICY "Users can insert own badges" ON public.user_badges
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile" ON public.profiles
  FOR INSERT WITH CHECK (auth.uid() = id);

-- ---------------------------------------------------------------------------
-- 11. Missing indexes flagged by the audit.
-- ---------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_user_badges_user ON public.user_badges(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user_status_date ON public.tasks(user_id, status, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_milestones_goal ON public.milestones(goal_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON public.chat_messages(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_app_notifications_user ON public.app_notifications(user_id, read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_analytics_user ON public.user_analytics(user_id, recorded_at DESC);

-- ---------------------------------------------------------------------------
-- 12. Realtime: the notifications subscription in useNotifications.ts could
--     never deliver, because the table was not in the realtime publication.
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;

    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'user_stats'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.user_stats;
    END IF;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 13. Weekly points reset helper, used by the weekly cron.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reset_weekly_points()
RETURNS INTEGER AS $$
DECLARE affected INTEGER;
BEGIN
  UPDATE public.user_stats SET weekly_points = 0 WHERE weekly_points <> 0;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
