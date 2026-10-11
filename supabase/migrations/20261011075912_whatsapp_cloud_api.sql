-- Phase E1: owner-scoped WhatsApp Cloud API data, encrypted credentials,
-- private media, and bounded-retention metadata.
--
-- The business token column stores the complete versioned envelope emitted by
-- src/lib/crypto/secretbox.ts (v1.<kid>.<iv>.<ciphertext>.<tag>), never a raw
-- Meta token. Browser roles cannot read or write it; trusted server code uses
-- service_role. Raw webhook payloads are server-only for the same reason.

CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.wa_numbers (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  waba_id                    TEXT NOT NULL CHECK (char_length(waba_id) BETWEEN 1 AND 255),
  phone_number_id             TEXT NOT NULL UNIQUE CHECK (char_length(phone_number_id) BETWEEN 1 AND 255),
  display_phone_number        TEXT NOT NULL CHECK (char_length(display_phone_number) BETWEEN 1 AND 64),
  encrypted_business_token    TEXT NOT NULL
                               CHECK (
                                 char_length(encrypted_business_token) BETWEEN 47 AND 8192
                                 AND encrypted_business_token ~ '^v1\.[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{22}$'
                               ),
  status                      TEXT NOT NULL DEFAULT 'pending'
                               CHECK (status IN ('pending', 'connected', 'disconnected', 'error')),
  api_messages_sent_month     INTEGER NOT NULL DEFAULT 0 CHECK (api_messages_sent_month >= 0),
  api_messages_month_start    DATE NOT NULL DEFAULT
                               (date_trunc('month', now() AT TIME ZONE 'UTC'))::DATE,
  default_mode                TEXT NOT NULL DEFAULT 'ai'
                               CHECK (default_mode IN ('ai', 'human', 'paused')),
  persona                     JSONB NOT NULL DEFAULT '{"name":"ASCEND","tone":"friendly"}'::JSONB
                               CHECK (jsonb_typeof(persona) = 'object' AND octet_length(persona::TEXT) <= 2000),
  share_free_busy             BOOLEAN NOT NULL DEFAULT TRUE,
  share_class_task_names      BOOLEAN NOT NULL DEFAULT TRUE,
  human_takeover_minutes      SMALLINT NOT NULL DEFAULT 120
                               CHECK (human_takeover_minutes BETWEEN 15 AND 1440),
  assistant_signature         TEXT NOT NULL DEFAULT '— assistant'
                               CHECK (char_length(assistant_signature) <= 120),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT wa_numbers_id_user_key UNIQUE (id, user_id)
);

COMMENT ON COLUMN public.wa_numbers.encrypted_business_token IS
  'Full AES-256-GCM v1.kid.iv.ciphertext.tag envelope from secretbox.ts; plaintext tokens are forbidden.';
COMMENT ON COLUMN public.wa_numbers.api_messages_month_start IS
  'UTC month bucket for api_messages_sent_month; the server rolls the count when this date changes.';
COMMENT ON COLUMN public.wa_numbers.persona IS
  'Bounded JSON persona settings; do not put secrets or unrelated profile data here.';

CREATE INDEX IF NOT EXISTS wa_numbers_user_created_idx
  ON public.wa_numbers (user_id, created_at DESC);

DROP TRIGGER IF EXISTS update_wa_numbers_updated_at ON public.wa_numbers;
CREATE TRIGGER update_wa_numbers_updated_at
  BEFORE UPDATE ON public.wa_numbers
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.wa_contacts (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wa_number_id             UUID NOT NULL,
  wa_id                    TEXT NOT NULL CHECK (char_length(wa_id) BETWEEN 1 AND 255),
  name                     TEXT CHECK (name IS NULL OR char_length(name) <= 320),
  auto_reply               BOOLEAN NOT NULL DEFAULT FALSE,
  mode                     TEXT NOT NULL DEFAULT 'ai'
                             CHECK (mode IN ('ai', 'human', 'paused')),
  human_until              TIMESTAMPTZ,
  language                 TEXT CHECK (language IS NULL OR language IN ('en', 'te', 'hi')),
  opted_out                BOOLEAN NOT NULL DEFAULT FALSE,
  last_inbound_at          TIMESTAMPTZ,
  last_api_outbound_at     TIMESTAMPTZ,
  api_messages_sent_today  INTEGER NOT NULL DEFAULT 0 CHECK (api_messages_sent_today >= 0),
  api_messages_day_start   DATE NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::DATE,
  running_summary          TEXT CHECK (running_summary IS NULL OR char_length(running_summary) <= 4000),
  summary_expires_at       TIMESTAMPTZ,
  trusted_for_notices      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT wa_contacts_number_owner_fkey
    FOREIGN KEY (wa_number_id, user_id)
    REFERENCES public.wa_numbers (id, user_id) ON DELETE CASCADE,
  CONSTRAINT wa_contacts_number_wa_id_key UNIQUE (wa_number_id, wa_id),
  CONSTRAINT wa_contacts_id_owner_number_key UNIQUE (id, user_id, wa_number_id),
  CONSTRAINT wa_contacts_opted_out_no_autoreply_check CHECK (NOT opted_out OR NOT auto_reply),
  CONSTRAINT wa_contacts_human_until_check CHECK (human_until IS NULL OR mode = 'human'),
  CONSTRAINT wa_contacts_summary_expiry_pair_check
    CHECK ((running_summary IS NULL) = (summary_expires_at IS NULL))
);

CREATE INDEX IF NOT EXISTS wa_contacts_owner_number_updated_idx
  ON public.wa_contacts (user_id, wa_number_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS wa_contacts_number_inbound_idx
  ON public.wa_contacts (wa_number_id, last_inbound_at DESC NULLS LAST);

DROP TRIGGER IF EXISTS update_wa_contacts_updated_at ON public.wa_contacts;
CREATE TRIGGER update_wa_contacts_updated_at
  BEFORE UPDATE ON public.wa_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.wa_messages (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wa_number_id          UUID NOT NULL,
  wa_contact_id         UUID NOT NULL,
  wamid                 TEXT NOT NULL CHECK (char_length(wamid) BETWEEN 1 AND 255),
  client_request_id     UUID,
  direction             TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  origin                TEXT NOT NULL
                          CHECK (origin IN ('contact', 'your_phone', 'ascend_ai', 'ascend_manual')),
  message_type          TEXT NOT NULL
                          CHECK (message_type IN (
                            'text', 'image', 'document', 'audio', 'video', 'sticker',
                            'location', 'contacts', 'interactive', 'reaction', 'unknown'
                          )),
  body                  TEXT CHECK (body IS NULL OR char_length(body) <= 32768),
  media_path            TEXT CHECK (
                          media_path IS NULL
                          OR (
                            char_length(media_path) BETWEEN 1 AND 1024
                            AND media_path LIKE user_id::TEXT || '/%'
                          )
                        ),
  status                TEXT NOT NULL DEFAULT 'received'
                          CHECK (status IN ('draft', 'queued', 'received', 'sent', 'delivered', 'read', 'failed')),
  status_error_code     TEXT CHECK (status_error_code IS NULL OR char_length(status_error_code) <= 64),
  status_error          TEXT CHECK (status_error IS NULL OR char_length(status_error) <= 500),
  occurred_at           TIMESTAMPTZ NOT NULL,
  ai_model              TEXT CHECK (ai_model IS NULL OR char_length(ai_model) <= 128),
  ai_confidence         NUMERIC(4, 3) CHECK (ai_confidence IS NULL OR ai_confidence BETWEEN 0 AND 1),
  ai_intent             TEXT CHECK (ai_intent IS NULL OR char_length(ai_intent) <= 120),
  needs_approval        BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at            TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days'),
  CONSTRAINT wa_messages_number_owner_fkey
    FOREIGN KEY (wa_number_id, user_id)
    REFERENCES public.wa_numbers (id, user_id) ON DELETE CASCADE,
  CONSTRAINT wa_messages_contact_owner_number_fkey
    FOREIGN KEY (wa_contact_id, user_id, wa_number_id)
    REFERENCES public.wa_contacts (id, user_id, wa_number_id) ON DELETE CASCADE,
  CONSTRAINT wa_messages_number_wamid_key UNIQUE (wa_number_id, wamid),
  CONSTRAINT wa_messages_owner_client_request_key UNIQUE (user_id, client_request_id),
  CONSTRAINT wa_messages_direction_origin_check CHECK (
    (origin = 'contact' AND direction = 'inbound')
    OR (origin <> 'contact' AND direction = 'outbound')
  )
);

COMMENT ON TABLE public.wa_messages IS
  'WhatsApp conversation metadata and content, visible only to its owner; expires_at supports the 30-day purge.';
COMMENT ON COLUMN public.wa_messages.media_path IS
  'Private whatsapp-media object path prefixed by user_id; remove the object before purging the expired message.';
COMMENT ON COLUMN public.wa_messages.expires_at IS
  'Fixed 30-day retention deadline from insertion; status updates must not extend it.';
COMMENT ON COLUMN public.wa_messages.status_error IS
  'Sanitized, bounded provider error only; never store message bodies or raw webhook payloads here.';

CREATE INDEX IF NOT EXISTS wa_messages_owner_contact_time_idx
  ON public.wa_messages (user_id, wa_contact_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS wa_messages_number_time_idx
  ON public.wa_messages (wa_number_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS wa_messages_expiry_idx
  ON public.wa_messages (expires_at);
CREATE INDEX IF NOT EXISTS wa_messages_media_expiry_idx
  ON public.wa_messages (expires_at)
  WHERE media_path IS NOT NULL;

DROP TRIGGER IF EXISTS update_wa_messages_updated_at ON public.wa_messages;
CREATE TRIGGER update_wa_messages_updated_at
  BEFORE UPDATE ON public.wa_messages
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.wa_webhook_events (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wa_number_id          UUID NOT NULL,
  dedupe_key            TEXT NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 255),
  event_type            TEXT NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 120),
  raw_payload           JSONB NOT NULL
                          CHECK (
                            jsonb_typeof(raw_payload) = 'object'
                            AND octet_length(raw_payload::TEXT) <= 1000000
                          ),
  processing_status     TEXT NOT NULL DEFAULT 'pending'
                          CHECK (processing_status IN ('pending', 'processing', 'processed', 'failed')),
  processing_attempts   INTEGER NOT NULL DEFAULT 0 CHECK (processing_attempts >= 0),
  processed_at          TIMESTAMPTZ,
  last_error            TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at            TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '14 days'),
  CONSTRAINT wa_webhook_events_number_owner_fkey
    FOREIGN KEY (wa_number_id, user_id)
    REFERENCES public.wa_numbers (id, user_id) ON DELETE CASCADE,
  CONSTRAINT wa_webhook_events_number_dedupe_key UNIQUE (wa_number_id, dedupe_key)
);

COMMENT ON TABLE public.wa_webhook_events IS
  'Server-only idempotency and retry queue. Raw payloads are retained for at most 14 days by expires_at.';
COMMENT ON COLUMN public.wa_webhook_events.last_error IS
  'Sanitized, bounded processing error only; never copy message text, tokens, or raw payloads into this field.';

CREATE INDEX IF NOT EXISTS wa_webhook_events_pending_idx
  ON public.wa_webhook_events (created_at)
  WHERE processing_status IN ('pending', 'failed');
CREATE INDEX IF NOT EXISTS wa_webhook_events_expiry_idx
  ON public.wa_webhook_events (expires_at);

CREATE TABLE IF NOT EXISTS public.kb_entries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  question        TEXT NOT NULL CHECK (char_length(question) BETWEEN 1 AND 2000),
  answer          TEXT NOT NULL CHECK (char_length(answer) BETWEEN 1 AND 8000),
  language        TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'te', 'hi')),
  tags            TEXT[] NOT NULL DEFAULT '{}'::TEXT[] CHECK (cardinality(tags) <= 20),
  embedding       extensions.vector,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.kb_entries.embedding IS
  'Optional pgvector embedding; dimension is deliberately unpinned until the Phase E agent selects an embedding model.';

CREATE INDEX IF NOT EXISTS kb_entries_owner_updated_idx
  ON public.kb_entries (user_id, updated_at DESC);

DROP TRIGGER IF EXISTS update_kb_entries_updated_at ON public.kb_entries;
CREATE TRIGGER update_kb_entries_updated_at
  BEFORE UPDATE ON public.kb_entries
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Reserve monthly API capacity and the six-second contact interval atomically
-- before a Cloud API request. Row locks serialize concurrent webhook sends for
-- the same number/contact; failed network attempts remain conservatively
-- counted so a retry can never exceed the user's free-only budget.
CREATE OR REPLACE FUNCTION public.reserve_whatsapp_api_message(
  p_user_id UUID,
  p_number_id UUID,
  p_contact_id UUID,
  p_now TIMESTAMPTZ,
  p_automatic BOOLEAN
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  number_row public.wa_numbers%ROWTYPE;
  contact_row public.wa_contacts%ROWTYPE;
  month_bucket DATE;
  used_count INTEGER;
  day_bucket DATE;
  daily_used_count INTEGER;
  message_limit INTEGER;
BEGIN
  IF p_user_id IS NULL OR p_number_id IS NULL OR p_contact_id IS NULL
     OR p_now IS NULL OR p_automatic IS NULL THEN
    RETURN 'number_unavailable';
  END IF;

  SELECT * INTO number_row
  FROM public.wa_numbers
  WHERE id = p_number_id AND user_id = p_user_id AND status = 'connected'
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'number_unavailable'; END IF;

  SELECT * INTO contact_row
  FROM public.wa_contacts
  WHERE id = p_contact_id AND user_id = p_user_id AND wa_number_id = p_number_id
  FOR UPDATE;
  IF NOT FOUND OR contact_row.opted_out THEN RETURN 'number_unavailable'; END IF;
  IF p_automatic AND (
    NOT contact_row.auto_reply
    OR (
      contact_row.mode <> 'ai'
      AND NOT (
        contact_row.mode = 'human'
        AND contact_row.human_until IS NOT NULL
        AND contact_row.human_until <= p_now
        AND number_row.default_mode = 'ai'
      )
    )
    OR (contact_row.human_until IS NOT NULL AND contact_row.human_until > p_now)
  ) THEN
    RETURN 'number_unavailable';
  END IF;

  IF contact_row.last_api_outbound_at IS NOT NULL
     AND contact_row.last_api_outbound_at > p_now - INTERVAL '6 seconds' THEN
    RETURN 'pair_cooldown';
  END IF;

  day_bucket := (p_now AT TIME ZONE 'UTC')::DATE;
  IF contact_row.api_messages_day_start > day_bucket THEN
    RETURN 'daily_contact_cap';
  END IF;
  daily_used_count := CASE
    WHEN contact_row.api_messages_day_start = day_bucket THEN contact_row.api_messages_sent_today
    ELSE 0
  END;
  IF daily_used_count >= 20 THEN RETURN 'daily_contact_cap'; END IF;

  month_bucket := date_trunc('month', p_now AT TIME ZONE 'UTC')::DATE;
  IF number_row.api_messages_month_start > month_bucket THEN
    RETURN 'monthly_free_tier_cap';
  END IF;
  used_count := CASE
    WHEN number_row.api_messages_month_start = month_bucket THEN number_row.api_messages_sent_month
    ELSE 0
  END;
  message_limit := CASE WHEN p_automatic THEN 900 ELSE 1000 END;
  IF used_count >= message_limit THEN RETURN 'monthly_free_tier_cap'; END IF;

  UPDATE public.wa_numbers
  SET api_messages_sent_month = used_count + 1,
      api_messages_month_start = month_bucket
  WHERE id = p_number_id AND user_id = p_user_id;
  UPDATE public.wa_contacts
  SET last_api_outbound_at = p_now,
      api_messages_sent_today = daily_used_count + 1,
      api_messages_day_start = day_bucket,
      mode = CASE
        WHEN NOT p_automatic THEN 'human'
        WHEN mode = 'human' AND human_until IS NOT NULL AND human_until <= p_now THEN 'ai'
        ELSE mode
      END,
      human_until = CASE
        WHEN p_automatic AND mode = 'human' AND human_until IS NOT NULL AND human_until <= p_now THEN NULL
        WHEN p_automatic THEN human_until
        ELSE p_now + make_interval(mins => number_row.human_takeover_minutes)
      END
  WHERE id = p_contact_id AND user_id = p_user_id AND wa_number_id = p_number_id;
  RETURN 'reserved';
END;
$$;

REVOKE ALL PRIVILEGES ON FUNCTION public.reserve_whatsapp_api_message(UUID, UUID, UUID, TIMESTAMPTZ, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_whatsapp_api_message(UUID, UUID, UUID, TIMESTAMPTZ, BOOLEAN)
  TO service_role;

-- RLS is enabled on every new exposed-schema table. Browser access is owner
-- scoped; credentials and raw webhook events remain server-only.
ALTER TABLE public.wa_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kb_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wa_numbers_owner_select ON public.wa_numbers;
CREATE POLICY wa_numbers_owner_select ON public.wa_numbers
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS wa_numbers_owner_update_settings ON public.wa_numbers;
CREATE POLICY wa_numbers_owner_update_settings ON public.wa_numbers
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS wa_contacts_owner_select ON public.wa_contacts;
CREATE POLICY wa_contacts_owner_select ON public.wa_contacts
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS wa_contacts_owner_update_preferences ON public.wa_contacts;
CREATE POLICY wa_contacts_owner_update_preferences ON public.wa_contacts
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS wa_messages_owner_select ON public.wa_messages;
CREATE POLICY wa_messages_owner_select ON public.wa_messages
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Do not add authenticated policies to raw events: no browser role receives
-- table privileges, including SELECT. service_role bypasses RLS server-side.

DROP POLICY IF EXISTS kb_entries_owner_select ON public.kb_entries;
CREATE POLICY kb_entries_owner_select ON public.kb_entries
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS kb_entries_owner_insert ON public.kb_entries;
CREATE POLICY kb_entries_owner_insert ON public.kb_entries
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS kb_entries_owner_update ON public.kb_entries;
CREATE POLICY kb_entries_owner_update ON public.kb_entries
  FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS kb_entries_owner_delete ON public.kb_entries;
CREATE POLICY kb_entries_owner_delete ON public.kb_entries
  FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Remove any ambient table grants before granting exactly what the UI uses.
REVOKE ALL PRIVILEGES ON TABLE public.wa_numbers
  FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, user_id, waba_id, phone_number_id, display_phone_number, status,
  api_messages_sent_month, api_messages_month_start, default_mode, persona,
  share_free_busy, share_class_task_names, human_takeover_minutes,
  assistant_signature, created_at, updated_at
) ON TABLE public.wa_numbers TO authenticated;
GRANT UPDATE (
  default_mode, persona, share_free_busy, share_class_task_names,
  human_takeover_minutes, assistant_signature
) ON TABLE public.wa_numbers TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.wa_numbers TO service_role;

REVOKE ALL PRIVILEGES ON TABLE public.wa_contacts
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wa_contacts TO authenticated;
GRANT UPDATE (
  auto_reply, mode, human_until, language, trusted_for_notices
) ON TABLE public.wa_contacts TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.wa_contacts TO service_role;

REVOKE ALL PRIVILEGES ON TABLE public.wa_messages
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wa_messages TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.wa_messages TO service_role;

REVOKE ALL PRIVILEGES ON TABLE public.wa_webhook_events
  FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.wa_webhook_events TO service_role;

REVOKE ALL PRIVILEGES ON TABLE public.kb_entries
  FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, user_id, question, answer, language, tags, created_at, updated_at)
  ON TABLE public.kb_entries TO authenticated;
GRANT INSERT (user_id, question, answer, language, tags)
  ON TABLE public.kb_entries TO authenticated;
GRANT UPDATE (question, answer, language, tags)
  ON TABLE public.kb_entries TO authenticated;
GRANT DELETE ON TABLE public.kb_entries TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.kb_entries TO service_role;

-- Server-created media uses a user-id first path segment. Authenticated users
-- can only read their own objects; uploads, changes, and deletes stay server-only.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'whatsapp-media',
  'whatsapp-media',
  FALSE,
  50 * 1024 * 1024,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
    'application/pdf', 'application/octet-stream', 'text/plain',
    'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/amr', 'audio/aac',
    'video/mp4', 'video/3gpp',
    'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]::TEXT[]
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = FALSE,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS wa_media_owner_read ON storage.objects;
CREATE POLICY wa_media_owner_read ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'whatsapp-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
  );

-- Publication changes belong to the publication itself (not the locked
-- realtime schema). Guard the membership query so this remains rerunnable.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1
       FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'wa_messages'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.wa_messages;
  END IF;
END;
$$;
