-- Phase 2: who the student is, how their week runs, and the papers they hold.
--
-- academic_profiles  one row per user — used to decide whether a circular
--                    applies to them (year, branch, section) and to judge
--                    eligibility (CGPA, residence, scholarship).
-- routine_blocks     the weekly timetable (classes, commute, meals, sleep,
--                    study windows) that tasks are scheduled around.
-- vault_documents    certificates and IDs, so a circular's "required
--                    documents" can be ticked off from what is already here.
--
-- All three are private to their owner, exported and deleted with the account.

CREATE TABLE IF NOT EXISTS public.academic_profiles (
  user_id        UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  college        TEXT CHECK (char_length(college) <= 200),
  university     TEXT CHECK (char_length(university) <= 200),
  program        TEXT CHECK (char_length(program) <= 100),
  branch         TEXT CHECK (char_length(branch) <= 100),
  year_of_study  SMALLINT CHECK (year_of_study BETWEEN 1 AND 6),
  semester       SMALLINT CHECK (semester BETWEEN 1 AND 12),
  section        TEXT CHECK (char_length(section) <= 20),
  roll_number    TEXT CHECK (char_length(roll_number) <= 40),
  cgpa           NUMERIC(4, 2) CHECK (cgpa BETWEEN 0 AND 10),
  residence      TEXT CHECK (residence IN ('hostel', 'day_scholar')),
  scholarship    TEXT CHECK (char_length(scholarship) <= 200),
  -- Circular summaries are written in English plus this language when set.
  summary_language TEXT NOT NULL DEFAULT 'en' CHECK (summary_language IN ('en', 'te')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS update_academic_profiles_updated_at ON public.academic_profiles;
CREATE TRIGGER update_academic_profiles_updated_at
  BEFORE UPDATE ON public.academic_profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.routine_blocks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  -- 0 = Sunday … 6 = Saturday, matching JavaScript's getDay().
  weekday     SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time  TIME NOT NULL,
  end_time    TIME NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'class'
    CHECK (kind IN ('class', 'lab', 'commute', 'meal', 'sleep', 'study', 'work', 'exercise', 'other')),
  label       TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
  location    TEXT CHECK (char_length(location) <= 120),
  source      TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'timetable_photo')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Overnight blocks (sleep 23:00–06:00) are stored as two blocks, one per day,
  -- so every block is a simple same-day interval.
  CHECK (end_time > start_time)
);

CREATE INDEX IF NOT EXISTS routine_blocks_user_day_idx ON public.routine_blocks (user_id, weekday, start_time);

CREATE TABLE IF NOT EXISTS public.vault_documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN (
                'aadhaar', 'pan', 'passport_photo', 'college_id', 'marksheet_10', 'marksheet_12',
                'semester_marksheet', 'transfer_certificate', 'bonafide', 'income_certificate',
                'caste_certificate', 'residence_certificate', 'bank_passbook', 'fee_receipt', 'other')),
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  -- Storage object path in the private 'documents' bucket: "<user id>/<file>".
  file_path   TEXT CHECK (file_path IS NULL OR split_part(file_path, '/', 1) = user_id::TEXT),
  mime_type   TEXT,
  size_bytes  INTEGER CHECK (size_bytes IS NULL OR size_bytes BETWEEN 1 AND 10485760),
  issued_on   DATE,
  expires_on  DATE,
  notes       TEXT CHECK (char_length(notes) <= 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (expires_on IS NULL OR issued_on IS NULL OR expires_on >= issued_on)
);

CREATE INDEX IF NOT EXISTS vault_documents_user_idx ON public.vault_documents (user_id, kind);

DROP TRIGGER IF EXISTS update_vault_documents_updated_at ON public.vault_documents;
CREATE TRIGGER update_vault_documents_updated_at
  BEFORE UPDATE ON public.vault_documents
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

ALTER TABLE public.academic_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.routine_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vault_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own academic profile" ON public.academic_profiles;
CREATE POLICY "Users manage own academic profile" ON public.academic_profiles
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users manage own routine" ON public.routine_blocks;
CREATE POLICY "Users manage own routine" ON public.routine_blocks
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users manage own documents" ON public.vault_documents;
CREATE POLICY "Users manage own documents" ON public.vault_documents
  FOR ALL TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Replacing the whole routine (e.g. after reviewing a timetable photo) is one
-- atomic step: the old week is never half-deleted.
CREATE OR REPLACE FUNCTION public.replace_routine(p_blocks JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_count INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF jsonb_typeof(p_blocks) <> 'array' OR jsonb_array_length(p_blocks) > 200 THEN
    RAISE EXCEPTION 'expected an array of at most 200 blocks';
  END IF;

  DELETE FROM public.routine_blocks WHERE user_id = v_uid;

  INSERT INTO public.routine_blocks (user_id, weekday, start_time, end_time, kind, label, location, source)
  SELECT v_uid,
         (b ->> 'weekday')::SMALLINT,
         (b ->> 'start_time')::TIME,
         (b ->> 'end_time')::TIME,
         COALESCE(b ->> 'kind', 'class'),
         b ->> 'label',
         NULLIF(b ->> 'location', ''),
         COALESCE(b ->> 'source', 'manual')
  FROM jsonb_array_elements(p_blocks) AS b;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_routine(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.replace_routine(JSONB) TO authenticated;
