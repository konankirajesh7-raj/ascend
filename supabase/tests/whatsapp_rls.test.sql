BEGIN;

SELECT plan(37);

SELECT ok(
  (SELECT count(*) = 5
   FROM pg_class
   WHERE relnamespace = 'public'::REGNAMESPACE
     AND relname = ANY (ARRAY[
       'wa_numbers', 'wa_contacts', 'wa_messages', 'wa_webhook_events', 'kb_entries'
     ])),
  'all five Phase E1 tables exist'
);

SELECT ok(
  (SELECT bool_and(relrowsecurity)
   FROM pg_class
   WHERE relnamespace = 'public'::REGNAMESPACE
     AND relname = ANY (ARRAY[
       'wa_numbers', 'wa_contacts', 'wa_messages', 'wa_webhook_events', 'kb_entries'
     ])),
  'RLS is enabled on every Phase E1 public table'
);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'wa_numbers'
    AND policyname = 'wa_numbers_owner_select'
    AND qual ILIKE '%auth.uid%' AND qual ILIKE '%user_id%'
), 'wa_numbers reads are owner-scoped');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'wa_numbers'
    AND policyname = 'wa_numbers_owner_update_settings'
    AND qual ILIKE '%auth.uid%' AND with_check ILIKE '%auth.uid%'
), 'wa_numbers settings updates are owner-scoped in both directions');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'wa_contacts'
    AND policyname = 'wa_contacts_owner_select'
    AND qual ILIKE '%auth.uid%' AND qual ILIKE '%user_id%'
), 'wa_contacts reads are owner-scoped');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'wa_contacts'
    AND policyname = 'wa_contacts_owner_update_preferences'
    AND qual ILIKE '%auth.uid%' AND with_check ILIKE '%auth.uid%'
), 'wa_contacts preference updates cannot reassign ownership');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'wa_messages'
    AND policyname = 'wa_messages_owner_select'
    AND qual ILIKE '%auth.uid%' AND qual ILIKE '%user_id%'
), 'wa_messages reads are owner-scoped');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'kb_entries'
    AND policyname = 'kb_entries_owner_select'
    AND qual ILIKE '%auth.uid%' AND qual ILIKE '%user_id%'
), 'kb_entries reads are owner-scoped');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'kb_entries'
    AND policyname = 'kb_entries_owner_insert'
    AND with_check ILIKE '%auth.uid%' AND with_check ILIKE '%user_id%'
), 'kb_entries inserts are bound to the authenticated owner');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'kb_entries'
    AND policyname = 'kb_entries_owner_update'
    AND qual ILIKE '%auth.uid%' AND with_check ILIKE '%auth.uid%'
), 'kb_entries updates are owner-scoped in both directions');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'kb_entries'
    AND policyname = 'kb_entries_owner_delete'
    AND qual ILIKE '%auth.uid%' AND qual ILIKE '%user_id%'
), 'kb_entries deletes are owner-scoped');

SELECT ok(NOT EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'wa_webhook_events'
), 'raw webhook events have no browser RLS policy');

SELECT ok(
  NOT has_table_privilege('anon', 'public.wa_numbers', 'SELECT'),
  'anon cannot read WhatsApp numbers'
);

SELECT ok(
  NOT has_column_privilege('authenticated', 'public.wa_numbers', 'encrypted_business_token', 'SELECT'),
  'authenticated cannot read encrypted Meta tokens'
);

SELECT ok(
  NOT has_column_privilege('authenticated', 'public.wa_numbers', 'encrypted_business_token', 'UPDATE'),
  'authenticated cannot write encrypted Meta tokens'
);

SELECT ok(
  NOT has_column_privilege('authenticated', 'public.wa_contacts', 'opted_out', 'UPDATE'),
  'only server processing can clear a contact opt-out'
);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_attribute
  WHERE attrelid = 'public.wa_contacts'::REGCLASS
    AND attname = 'last_api_outbound_at'
), 'contact-level API cooldown state exists');

SELECT ok((
  SELECT count(*) = 2 FROM pg_attribute
  WHERE attrelid = 'public.wa_contacts'::REGCLASS
    AND attname IN ('api_messages_sent_today', 'api_messages_day_start')
), 'per-contact daily API reservation state exists');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid = 'public.wa_messages'::REGCLASS
    AND conname = 'wa_messages_owner_client_request_key'
    AND contype = 'u'
), 'manual send request IDs have a database uniqueness guard');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_proc p
  WHERE p.oid = 'public.reserve_whatsapp_api_message(uuid,uuid,uuid,timestamptz,boolean)'::REGPROCEDURE
    AND p.prosecdef
    AND array_to_string(p.proconfig, ',') ILIKE '%search_path=pg_catalog, public%'
), 'API capacity reservation is a fixed-search-path SECURITY DEFINER function');

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.reserve_whatsapp_api_message(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE')
  AND has_function_privilege('service_role', 'public.reserve_whatsapp_api_message(uuid,uuid,uuid,timestamptz,boolean)', 'EXECUTE'),
  'only the server role can reserve WhatsApp API sends'
);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_proc p
  WHERE p.oid = 'public.reserve_whatsapp_api_message(uuid,uuid,uuid,timestamptz,boolean)'::REGPROCEDURE
    AND pg_get_functiondef(p.oid) ILIKE '%FOR UPDATE%'
    AND pg_get_functiondef(p.oid) ILIKE '%INTERVAL ''6 seconds''%'
    AND pg_get_functiondef(p.oid) ILIKE '%900%'
    AND pg_get_functiondef(p.oid) ILIKE '%1000%'
    AND pg_get_functiondef(p.oid) ILIKE '%daily_used_count >= 20%'
), 'the reservation serializes sends and enforces cooldown, daily, and free-tier caps');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_proc p
  WHERE p.oid = 'public.reserve_whatsapp_api_message(uuid,uuid,uuid,timestamptz,boolean)'::REGPROCEDURE
    AND pg_get_functiondef(p.oid) ILIKE '%human_until <= p_now%'
    AND pg_get_functiondef(p.oid) ILIKE '%number_row.default_mode = ''ai''%'
), 'an expired human takeover can return to the configured AI default');

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.wa_webhook_events', 'SELECT'),
  'authenticated cannot read raw webhook events'
);

SELECT ok(
  NOT has_table_privilege('authenticated', 'public.wa_webhook_events', 'INSERT'),
  'authenticated cannot write raw webhook events'
);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid = 'public.wa_contacts'::REGCLASS
    AND conname = 'wa_contacts_summary_expiry_pair_check'
), 'stored contact summaries require an expiry timestamp');

SELECT ok(
  has_column_privilege('authenticated', 'public.wa_numbers', 'status', 'SELECT'),
  'authenticated can read non-secret number status'
);

SELECT ok(
  has_table_privilege('authenticated', 'public.wa_messages', 'SELECT'),
  'authenticated has the grant needed to read own messages under RLS'
);

SELECT ok(
  has_column_privilege('service_role', 'public.wa_numbers', 'encrypted_business_token', 'SELECT'),
  'service_role can read the encrypted token for server processing'
);

SELECT ok(
  has_column_privilege('service_role', 'public.wa_numbers', 'encrypted_business_token', 'UPDATE'),
  'service_role can rotate the encrypted token'
);

SELECT ok(
  has_table_privilege('service_role', 'public.wa_webhook_events', 'INSERT'),
  'service_role can persist webhook events'
);

SELECT ok(
  EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'whatsapp-media' AND public = FALSE),
  'whatsapp-media bucket is private'
);

SELECT ok(EXISTS (
  SELECT 1 FROM pg_policies
  WHERE schemaname = 'storage' AND tablename = 'objects'
    AND policyname = 'wa_media_owner_read'
    AND qual ILIKE '%whatsapp-media%'
    AND qual ILIKE '%auth.uid%'
), 'media reads are limited to the owner folder');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_publication_tables
  WHERE pubname = 'supabase_realtime'
    AND schemaname = 'public'
    AND tablename = 'wa_messages'
), 'wa_messages is in supabase_realtime');

SELECT ok(EXISTS (
  SELECT 1
  FROM pg_attrdef d
  JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
  WHERE d.adrelid = 'public.wa_messages'::REGCLASS
    AND a.attname = 'expires_at'
    AND pg_get_expr(d.adbin, d.adrelid) ILIKE '%30 days%'
), 'messages have a 30-day retention deadline');

SELECT ok(EXISTS (
  SELECT 1
  FROM pg_attrdef d
  JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
  WHERE d.adrelid = 'public.wa_webhook_events'::REGCLASS
    AND a.attname = 'expires_at'
    AND pg_get_expr(d.adbin, d.adrelid) ILIKE '%14 days%'
), 'raw webhook events have a 14-day retention deadline');

SELECT ok(EXISTS (
  SELECT 1 FROM pg_attribute
  WHERE attrelid = 'public.kb_entries'::REGCLASS
    AND attname = 'embedding'
    AND atttypid = 'extensions.vector'::REGTYPE
    AND NOT attnotnull
), 'FAQ embeddings are nullable pgvector values');

SELECT * FROM finish();
ROLLBACK;
