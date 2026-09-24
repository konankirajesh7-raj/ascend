-- Phase 6.1: search everything the student has — goals, tasks, notices and
-- their items, documents, coach chats — in one call.
--
-- Titles match by substring or fuzzily (pg_trgm word similarity, so
-- "scolarship" still finds "Scholarship"); a notice also matches on its full
-- text. SECURITY INVOKER: it runs under the caller's RLS, and every branch
-- filters on auth.uid() as well.

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE INDEX IF NOT EXISTS goals_title_trgm ON public.goals USING gin (title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS tasks_title_trgm ON public.tasks USING gin (title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS circulars_title_trgm ON public.circulars USING gin (title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS circular_items_title_trgm ON public.circular_items USING gin (title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS vault_documents_title_trgm ON public.vault_documents USING gin (title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS circulars_fts ON public.circulars
  USING gin (to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(summary_en, '') || ' ' || coalesce(raw_text, '')));
CREATE INDEX IF NOT EXISTS coach_messages_fts ON public.coach_messages USING gin (to_tsvector('simple', content));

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
      FROM public.tasks t, q
      WHERE t.user_id = auth.uid() AND (t.title ILIKE q.pattern OR q.raw <% t.title)
      ORDER BY lower(t.title), (t.status = 'pending' AND t.scheduled_date >= CURRENT_DATE) DESC, abs(t.scheduled_date - CURRENT_DATE)
    ) task_hits

    UNION ALL
    SELECT 'notice'::text, c.id, c.title,
           CASE
             WHEN c.title ILIKE q.pattern OR q.raw <% c.title THEN left(coalesce(c.summary_en, c.department, ''), 160)
             ELSE ts_headline('simple', coalesce(c.raw_text, c.summary_en, ''), q.ts,
                              'MaxWords=22, MinWords=8, MaxFragments=1, StartSel=«, StopSel=»')
           END,
           NULL::uuid, coalesce(c.issued_on, c.created_at::date),
           GREATEST(CASE WHEN c.title ILIKE q.pattern THEN 0.95 ELSE 0 END,
                    word_similarity(q.raw, c.title),
                    CASE WHEN c.reference_no ILIKE q.pattern OR c.department ILIKE q.pattern THEN 0.7 ELSE 0 END,
                    LEAST(0.6, ts_rank(to_tsvector('simple', coalesce(c.title, '') || ' ' || coalesce(c.summary_en, '') || ' ' || coalesce(c.raw_text, '')), q.ts)))::real
    FROM public.circulars c, q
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
           NULL::uuid, m.created_at::date,
           GREATEST(CASE WHEN m.content ILIKE q.pattern THEN 0.5 ELSE 0 END,
                    LEAST(0.45, ts_rank(to_tsvector('simple', m.content), q.ts)))::real
    FROM public.coach_messages m, q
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
