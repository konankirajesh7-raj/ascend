-- Phase 3: badges for the college-notice flow.
--
--   Deadline Slayer  finish 5 tasks from notices on or before their deadline
--   Early Filer      finish a notice task at least 3 days early
--   Paperwork Pro    keep 8 different documents in the vault
--
-- check_badges is recreated from migration 005 with three new requirement
-- types; every existing rule is unchanged. A trigger re-checks badges when a
-- document is added, since nothing else runs check_badges then.

INSERT INTO public.badges (name, description, icon, category, requirement, points_value, rarity, slug) VALUES
  ('Deadline Slayer', 'Finish 5 tasks from college notices on time',        '🗡️', 'notices', '{"type":"circular_on_time","value":5}', 75, 'rare',   'deadline-slayer'),
  ('Early Filer',     'Finish a notice task 3 or more days before its deadline', '📮', 'notices', '{"type":"circular_early","value":3}',  40, 'common', 'early-filer'),
  ('Paperwork Pro',   'Keep 8 different documents in your vault',           '🗂️', 'notices', '{"type":"vault_documents","value":8}', 50, 'rare',   'paperwork-pro')
ON CONFLICT (name) DO UPDATE SET
  description  = EXCLUDED.description,
  icon         = EXCLUDED.icon,
  category     = EXCLUDED.category,
  requirement  = EXCLUDED.requirement,
  points_value = EXCLUDED.points_value,
  rarity       = EXCLUDED.rarity,
  slug         = EXCLUDED.slug;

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

    ELSIF req_type = 'circular_on_time' THEN
      -- Tasks from college notices finished on or before their deadline,
      -- judged by the student's own calendar day.
      qualifies := (
        SELECT COUNT(*) FROM public.tasks
        WHERE user_id = p_user_id AND source = 'circular' AND status = 'completed'
          AND due_date IS NOT NULL AND completed_at IS NOT NULL
          AND (completed_at AT TIME ZONE tz)::DATE <= due_date
      ) >= req_value::INTEGER;

    ELSIF req_type = 'circular_early' THEN
      qualifies := EXISTS (
        SELECT 1 FROM public.tasks
        WHERE user_id = p_user_id AND source = 'circular' AND status = 'completed'
          AND due_date IS NOT NULL AND completed_at IS NOT NULL
          AND due_date - (completed_at AT TIME ZONE tz)::DATE >= req_value::INTEGER
      );

    ELSIF req_type = 'vault_documents' THEN
      qualifies := (
        SELECT COUNT(DISTINCT kind) FROM public.vault_documents WHERE user_id = p_user_id
      ) >= req_value::INTEGER;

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

CREATE OR REPLACE FUNCTION public.check_badges_after_document()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.check_badges(NEW.user_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_vault_document_added ON public.vault_documents;
CREATE TRIGGER on_vault_document_added
  AFTER INSERT ON public.vault_documents
  FOR EACH ROW EXECUTE FUNCTION public.check_badges_after_document();
