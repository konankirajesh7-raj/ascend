-- Fixes from the Phase 8 review.
--
-- 1. notice_sources: students could PATCH their own rows through the public
--    API, including the columns the scheduler uses (last_checked_at,
--    baseline_done, …) — setting last_checked_at to null every hour put their
--    boards first in every cron run and starved everyone else's. They may now
--    only add a board (user_id, url, label) and rename or pause it; the
--    status columns are written by the server with the service role.
-- 2. The three-board limit counted rows and then inserted with no lock, so
--    parallel inserts all saw zero and all succeeded. A per-user advisory
--    lock makes the count see the rows committed before it.
-- 3. The morning plan and the coach check-in de-duplicated by checking and
--    then inserting; two overlapping cron runs could both send. A unique
--    index per (user, local date) makes the second insert fail — and
--    dispatchNotification inserts before it pushes, so nothing is sent twice.
-- 4. search_everything used the database's UTC calendar; between midnight
--    and 05:30 in India that put today's items on yesterday. It now uses the
--    student's own timezone (profiles.timezone).

-- 1 ------------------------------------------------------------------------
REVOKE INSERT, UPDATE ON public.notice_sources FROM authenticated, anon;
GRANT INSERT (user_id, url, label) ON public.notice_sources TO authenticated;
GRANT UPDATE (enabled, label) ON public.notice_sources TO authenticated;

-- 2 ------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.limit_notice_sources()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- Held until this transaction ends, so a parallel insert for the same
  -- student waits and then counts this row too.
  PERFORM pg_advisory_xact_lock(hashtextextended('notice_sources:' || NEW.user_id::text, 0));
  IF (SELECT count(*) FROM public.notice_sources WHERE user_id = NEW.user_id) >= 3 THEN
    RAISE EXCEPTION 'notice_sources_limit' USING ERRCODE = 'P0001', HINT = 'At most three notice boards can be watched.';
  END IF;
  RETURN NEW;
END;
$$;

-- 3 ------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS notifications_daily_plan_once
  ON public.notifications (user_id, (data->>'local_date'))
  WHERE type = 'daily_plan';
CREATE UNIQUE INDEX IF NOT EXISTS notifications_coach_check_in_once
  ON public.notifications (user_id, (data->>'local_date'))
  WHERE type = 'coach_check_in';

-- 4 ------------------------------------------------------------------------
-- A timezone name that Postgres cannot use falls back to UTC instead of
-- failing the whole search.
CREATE OR REPLACE FUNCTION public.safe_timezone(p_zone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  IF p_zone IS NULL OR p_zone = '' THEN
    RETURN 'UTC';
  END IF;
  PERFORM now() AT TIME ZONE p_zone;
  RETURN p_zone;
EXCEPTION WHEN invalid_parameter_value THEN
  RETURN 'UTC';
END;
$$;

CREATE OR REPLACE FUNCTION public.search_everything(p_query TEXT, p_limit INTEGER DEFAULT 30)
RETURNS TABLE (kind TEXT, id UUID, title TEXT, snippet TEXT, parent_id UUID, day DATE, score REAL)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
AS $$
  WITH q AS (
    SELECT
      left(trim(p_query), 100) AS raw,
      -- ILIKE pattern with the user's own % and _ taken literally.
      '%' || replace(replace(replace(left(trim(p_query), 100), '\', '\\'), '%', '\%'), '_', '\_') || '%' AS pattern,
      websearch_to_tsquery('simple', left(trim(p_query), 100)) AS ts
  ),
  -- The student's own clock: "today" and the dates shown are theirs.
  me AS (
    SELECT z.tz, (now() AT TIME ZONE z.tz)::date AS today
    FROM (SELECT public.safe_timezone((SELECT p.timezone FROM public.profiles p WHERE p.id = auth.uid())) AS tz) z
  ),
  hits AS (
    SELECT 'goal'::text AS kind, g.id, g.title, left(coalesce(g.description, ''), 140) AS snippet, NULL::uuid AS parent_id,
           g.target_date AS day,
           GREATEST(CASE WHEN g.title ILIKE q.pattern THEN 0.9 ELSE 0 END, word_similarity(q.raw, g.title))::real AS score
    FROM public.goals g, q
    WHERE g.user_id = auth.uid() AND g.status <> 'archived'
      AND (g.title ILIKE q.pattern OR q.raw <% g.title OR g.description ILIKE q.pattern)

    UNION ALL
    -- A routine repeats its title every day: one row per title, the next
    -- pending one first, else the most recent.
    SELECT * FROM (
      SELECT DISTINCT ON (lower(t.title))
             'task'::text, t.id, t.title,
             t.status || CASE WHEN t.scheduled_time IS NOT NULL THEN ' · ' || to_char(t.scheduled_time, 'HH24:MI') ELSE '' END,
             t.goal_id, t.scheduled_date,
             GREATEST(CASE WHEN t.title ILIKE q.pattern THEN 0.85 ELSE 0 END, word_similarity(q.raw, t.title))::real
      FROM public.tasks t, q, me
      WHERE t.user_id = auth.uid() AND (t.title ILIKE q.pattern OR q.raw <% t.title)
      ORDER BY lower(t.title), (t.status = 'pending' AND t.scheduled_date >= me.today) DESC, abs(t.scheduled_date - me.today)
    ) task_hits

    UNION ALL
    SELECT 'notice'::text, c.id, c.title,
           CASE
             WHEN c.title ILIKE q.pattern OR q.raw <% c.title THEN left(coalesce(c.summary_en, c.department, ''), 160)
             ELSE ts_headline('simple', coalesce(c.raw_text, c.summary_en, ''), q.ts,
                              'MaxWords=22, MinWords=8, MaxFragments=1, StartSel=«, StopSel=»')
           END,
           NULL::uuid, coalesce(c.issued_on, (c.created_at AT TIME ZONE me.tz)::date),
           GREATEST(CASE WHEN c.title ILIKE q.pattern THEN 0.95 ELSE 0 END,
                    word_similarity(q.raw, c.title),
                    CASE WHEN c.reference_no ILIKE q.pattern OR c.department ILIKE q.pattern THEN 0.7 ELSE 0 END,
                    LEAST(0.6, ts_rank(to_tsvector('simple', coalesce(c.title, '') || ' ' || coalesce(c.summary_en, '') || ' ' || coalesce(c.raw_text, '')), q.ts)))::real
    FROM public.circulars c, q, me
    WHERE c.user_id = auth.uid() AND c.status NOT IN ('dismissed', 'processing')
      AND (c.title ILIKE q.pattern OR q.raw <% c.title OR c.reference_no ILIKE q.pattern OR c.department ILIKE q.pattern
           OR to_tsvector('simple', coalesce(c.title, '') || ' ' || coalesce(c.summary_en, '') || ' ' || coalesce(c.raw_text, '')) @@ q.ts)

    UNION ALL
    SELECT 'notice_item'::text, i.id, i.title,
           i.kind || CASE WHEN i.done THEN ' · done' ELSE '' END || coalesce(' · ' || i.details, ''),
           i.circular_id, i.due_date,
           GREATEST(CASE WHEN i.title ILIKE q.pattern THEN 0.8 ELSE 0 END, word_similarity(q.raw, i.title))::real
    FROM public.circular_items i, q
    WHERE i.user_id = auth.uid() AND (i.title ILIKE q.pattern OR q.raw <% i.title OR i.details ILIKE q.pattern)

    UNION ALL
    SELECT 'document'::text, d.id, d.title,
           d.kind || CASE WHEN d.expires_on IS NOT NULL THEN ' · expires ' || to_char(d.expires_on, 'DD Mon YYYY') ELSE '' END,
           NULL::uuid, d.expires_on,
           GREATEST(CASE WHEN d.title ILIKE q.pattern OR d.kind ILIKE q.pattern THEN 0.85 ELSE 0 END, word_similarity(q.raw, d.title))::real
    FROM public.vault_documents d, q
    WHERE d.user_id = auth.uid() AND (d.title ILIKE q.pattern OR q.raw <% d.title OR d.kind ILIKE q.pattern OR d.notes ILIKE q.pattern)

    UNION ALL
    SELECT 'chat'::text, m.id,
           CASE WHEN m.role = 'user' THEN 'You asked the coach' ELSE 'The coach said' END,
           CASE WHEN m.content ILIKE q.pattern
                THEN substr(m.content, GREATEST(1, strpos(lower(m.content), lower(q.raw)) - 50), 170)
                ELSE left(m.content, 170) END,
           NULL::uuid, (m.created_at AT TIME ZONE me.tz)::date,
           GREATEST(CASE WHEN m.content ILIKE q.pattern THEN 0.5 ELSE 0 END,
                    LEAST(0.45, ts_rank(to_tsvector('simple', m.content), q.ts)))::real
    FROM public.coach_messages m, q, me
    WHERE m.user_id = auth.uid() AND (m.content ILIKE q.pattern OR to_tsvector('simple', m.content) @@ q.ts)
  )
  SELECT kind, id, title, snippet, parent_id, day, score
  FROM hits, q
  WHERE char_length(q.raw) >= 2
  ORDER BY score DESC, day DESC NULLS LAST
  LIMIT LEAST(GREATEST(coalesce(p_limit, 30), 1), 50);
$$;

REVOKE ALL ON FUNCTION public.search_everything(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_everything(TEXT, INTEGER) TO authenticated;
