-- Phase 6.4: watch a college's public notice board.
--
-- notice_sources       one row per board page a student watches (at most 3)
-- notice_source_links  every link already seen on it, so each notice is
--                      imported once. The first check only records what is
--                      there (the baseline); later checks import what is new.

CREATE TABLE IF NOT EXISTS public.notice_sources (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  url             TEXT NOT NULL CHECK (url ~ '^https://' AND char_length(url) <= 500),
  label           TEXT CHECK (char_length(label) <= 80),
  enabled         BOOLEAN NOT NULL DEFAULT true,
  baseline_done   BOOLEAN NOT NULL DEFAULT false,
  last_checked_at TIMESTAMPTZ,
  last_status     TEXT CHECK (char_length(last_status) <= 200),
  imported_count  INTEGER NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, url)
);

CREATE INDEX IF NOT EXISTS notice_sources_due_idx ON public.notice_sources (last_checked_at NULLS FIRST) WHERE enabled;

CREATE TABLE IF NOT EXISTS public.notice_source_links (
  source_id   UUID NOT NULL REFERENCES public.notice_sources(id) ON DELETE CASCADE,
  link_hash   TEXT NOT NULL CHECK (char_length(link_hash) = 32),
  url         TEXT NOT NULL CHECK (char_length(url) <= 1000),
  title       TEXT CHECK (char_length(title) <= 200),
  circular_id UUID REFERENCES public.circulars(id) ON DELETE SET NULL,
  seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, link_hash)
);

ALTER TABLE public.notice_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notice_source_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notice_sources_own" ON public.notice_sources;
CREATE POLICY "notice_sources_own" ON public.notice_sources
  FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "notice_source_links_own" ON public.notice_source_links;
CREATE POLICY "notice_source_links_own" ON public.notice_source_links
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.notice_sources s WHERE s.id = source_id AND s.user_id = (SELECT auth.uid())))
  WITH CHECK (EXISTS (SELECT 1 FROM public.notice_sources s WHERE s.id = source_id AND s.user_id = (SELECT auth.uid())));

-- At most three boards per student: enough for a college, a university and a
-- department; few enough that the scheduled checks stay polite.
CREATE OR REPLACE FUNCTION public.limit_notice_sources()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF (SELECT count(*) FROM public.notice_sources WHERE user_id = NEW.user_id) >= 3 THEN
    RAISE EXCEPTION 'notice_sources_limit' USING ERRCODE = 'P0001', HINT = 'At most three notice boards can be watched.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notice_sources_limit ON public.notice_sources;
CREATE TRIGGER notice_sources_limit BEFORE INSERT ON public.notice_sources
  FOR EACH ROW EXECUTE FUNCTION public.limit_notice_sources();
