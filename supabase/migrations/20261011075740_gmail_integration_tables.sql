-- Phase D2: private Gmail connection credentials and metadata-only messages.
-- The encrypted token is written/read only by trusted server code. The browser
-- receives explicit SELECT grants for the non-secret account columns only.

CREATE TABLE IF NOT EXISTS public.email_accounts (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  email                   TEXT NOT NULL
                            CHECK (email = lower(btrim(email)) AND char_length(email) BETWEEN 3 AND 320),
  -- Versioned AES-GCM envelope (including nonce and authentication tag); never plaintext.
  encrypted_refresh_token TEXT NOT NULL
                            CHECK (char_length(encrypted_refresh_token) BETWEEN 1 AND 8192),
  refresh_token_key_id    TEXT NOT NULL
                            CHECK (char_length(refresh_token_key_id) BETWEEN 1 AND 64),
  history_id              TEXT,
  -- Gmail's page token is only a short-lived cursor used while draining one
  -- bounded history page; it is server-only and never returned to the browser.
  history_page_token      TEXT CHECK (history_page_token IS NULL OR char_length(history_page_token) <= 4096),
  -- A large history response is drained in small id batches before its cursor advances.
  history_pending_ids     TEXT[] NOT NULL DEFAULT '{}'::TEXT[]
                            CHECK (cardinality(history_pending_ids) <= 100000),
  filter                  JSONB NOT NULL DEFAULT '{"college_domains":[]}'::JSONB
                            CHECK (
                              jsonb_typeof(filter) = 'object'
                              AND length(filter::TEXT) <= 4000
                              AND (
                                NOT (filter ? 'college_domains')
                                OR (
                                  jsonb_typeof(filter->'college_domains') = 'array'
                                  AND jsonb_array_length(filter->'college_domains') <= 20
                                )
                              )
                            ),
  status                  TEXT NOT NULL DEFAULT 'active'
                            CHECK (status IN ('active', 'paused', 'needs_reauth', 'error')),
  last_sync_at            TIMESTAMPTZ,
  last_sync_attempt_at    TIMESTAMPTZ,
  last_error              TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  -- A claim token plus an expiry makes claim/release safe when a lease expires
  -- and another cron/manual worker claims the account before the first returns.
  sync_lock_token         UUID,
  sync_lock_until         TIMESTAMPTZ,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT email_accounts_user_email_key UNIQUE (user_id, email),
  CONSTRAINT email_accounts_id_user_key UNIQUE (id, user_id),
  CONSTRAINT email_accounts_sync_lock_pair_check
    CHECK ((sync_lock_token IS NULL) = (sync_lock_until IS NULL))
);

COMMENT ON COLUMN public.email_accounts.encrypted_refresh_token IS
  'Authenticated-encryption envelope only; raw OAuth refresh tokens must never be stored here.';
COMMENT ON COLUMN public.email_accounts.refresh_token_key_id IS
  'Identifier for the server-side encryption key version used by encrypted_refresh_token.';
COMMENT ON COLUMN public.email_accounts.filter IS
  'Per-account Gmail filters; college_domains, when present, is an array of selected college domains.';
COMMENT ON COLUMN public.email_accounts.sync_lock_token IS
  'Unique worker claim token; release/update only when this token still owns the sync lease.';
COMMENT ON COLUMN public.email_accounts.sync_lock_until IS
  'Expiry for the current cron/manual sync lease.';

CREATE INDEX IF NOT EXISTS email_accounts_sync_due_idx
  ON public.email_accounts (sync_lock_until NULLS FIRST, last_sync_attempt_at NULLS FIRST, last_sync_at NULLS FIRST)
  WHERE status = 'active';

DROP TRIGGER IF EXISTS update_email_accounts_updated_at ON public.email_accounts;
CREATE TRIGGER update_email_accounts_updated_at
  BEFORE UPDATE ON public.email_accounts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.email_messages (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id        UUID NOT NULL,
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  gmail_message_id  TEXT NOT NULL CHECK (char_length(gmail_message_id) BETWEEN 1 AND 255),
  thread_id         TEXT CHECK (thread_id IS NULL OR char_length(thread_id) <= 255),
  sender_email      TEXT CHECK (sender_email IS NULL OR char_length(sender_email) <= 320),
  sender_name       TEXT CHECK (sender_name IS NULL OR char_length(sender_name) <= 320),
  subject           TEXT CHECK (subject IS NULL OR char_length(subject) <= 2000),
  received_at       TIMESTAMPTZ NOT NULL,
  label_ids         TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  is_unread         BOOLEAN NOT NULL DEFAULT FALSE,
  has_attachments   BOOLEAN NOT NULL DEFAULT FALSE,
  verdict           TEXT NOT NULL DEFAULT 'pending'
                      CHECK (verdict IN ('pending', 'actionable', 'processing', 'not_actionable', 'review')),
  processing_started_at TIMESTAMPTZ,
  notice_id         UUID REFERENCES public.circulars(id) ON DELETE SET NULL,
  triaged_at        TIMESTAMPTZ,
  last_error        TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  synced_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT email_messages_account_message_key UNIQUE (account_id, gmail_message_id),
  CONSTRAINT email_messages_account_owner_fkey
    FOREIGN KEY (account_id, user_id)
    REFERENCES public.email_accounts (id, user_id)
    ON DELETE CASCADE
);

COMMENT ON TABLE public.email_messages IS
  'Gmail headers, bounded triage, and sync metadata only. Do not add message body, snippet, or OAuth token fields.';
COMMENT ON COLUMN public.email_messages.last_error IS
  'Sanitized, bounded triage/sync error summary; never store message content or credentials here.';

CREATE INDEX IF NOT EXISTS email_messages_user_received_idx
  ON public.email_messages (user_id, received_at DESC);
CREATE INDEX IF NOT EXISTS email_messages_user_verdict_received_idx
  ON public.email_messages (user_id, verdict, received_at DESC);
CREATE INDEX IF NOT EXISTS email_messages_account_received_idx
  ON public.email_messages (account_id, received_at DESC);

ALTER TABLE public.email_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_accounts_owner_read ON public.email_accounts;
CREATE POLICY email_accounts_owner_read ON public.email_accounts
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS email_messages_owner_read ON public.email_messages;
CREATE POLICY email_messages_owner_read ON public.email_messages
  FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- Clear table-level/default grants first, then grant only the account metadata
-- needed by the signed-in UI. In particular, authenticated cannot SELECT the
-- ciphertext/key id and cannot INSERT, UPDATE, or DELETE either table.
REVOKE ALL PRIVILEGES ON TABLE public.email_accounts
  FROM PUBLIC, anon, authenticated;
REVOKE SELECT (encrypted_refresh_token, refresh_token_key_id)
  ON TABLE public.email_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  user_id,
  email,
  history_id,
  filter,
  status,
  last_sync_at,
  last_error,
  created_at,
  updated_at
) ON TABLE public.email_accounts TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.email_accounts TO service_role;

REVOKE ALL PRIVILEGES ON TABLE public.email_messages
  FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id,
  account_id,
  user_id,
  gmail_message_id,
  thread_id,
  sender_email,
  sender_name,
  subject,
  received_at,
  label_ids,
  is_unread,
  has_attachments,
  verdict,
  notice_id,
  triaged_at,
  processing_started_at,
  last_error,
  synced_at
) ON TABLE public.email_messages TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.email_messages TO service_role;

-- Gmail imports create circulars through the same source field as other
-- automated notice sources. Drop/recreate keeps this migration rerunnable.
ALTER TABLE public.circulars
  DROP CONSTRAINT IF EXISTS circulars_source_check;
ALTER TABLE public.circulars
  ADD CONSTRAINT circulars_source_check
  CHECK (source IN ('upload', 'paste', 'whatsapp', 'notice_board', 'sample', 'gmail'));
