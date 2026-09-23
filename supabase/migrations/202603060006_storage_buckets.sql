-- Migration: 006_storage_buckets
-- Description: Create the storage buckets the app depends on, with policies.
--
-- The Settings avatar upload wrote to an 'avatars' bucket that no migration
-- ever created, so it always failed with "Bucket not found". The circular
-- inbox and the documents vault need private buckets of their own.
--
-- Every object lives under a folder named after its owner's user id
-- (e.g. "<uid>/1716...png"), which is what the policies below key on.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', TRUE, 2 * 1024 * 1024,
    ARRAY['image/png', 'image/jpeg', 'image/webp']),
  ('circulars', 'circulars', FALSE, 25 * 1024 * 1024,
    ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif', 'text/plain']),
  ('documents', 'documents', FALSE, 10 * 1024 * 1024,
    ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'])
ON CONFLICT (id) DO UPDATE SET
  public             = EXCLUDED.public,
  file_size_limit    = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- avatars: anyone can read (they are shown as profile pictures); only the
-- owner can write inside their own folder.
DROP POLICY IF EXISTS "avatars are publicly readable" ON storage.objects;
CREATE POLICY "avatars are publicly readable" ON storage.objects
  FOR SELECT USING (bucket_id = 'avatars');

DROP POLICY IF EXISTS "users manage their own avatar" ON storage.objects;
CREATE POLICY "users manage their own avatar" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::TEXT)
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::TEXT);

-- circulars / documents: private to their owner entirely.
DROP POLICY IF EXISTS "users manage their own circular files" ON storage.objects;
CREATE POLICY "users manage their own circular files" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'circulars' AND (storage.foldername(name))[1] = auth.uid()::TEXT)
  WITH CHECK (bucket_id = 'circulars' AND (storage.foldername(name))[1] = auth.uid()::TEXT);

DROP POLICY IF EXISTS "users manage their own documents" ON storage.objects;
CREATE POLICY "users manage their own documents" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'documents' AND (storage.foldername(name))[1] = auth.uid()::TEXT)
  WITH CHECK (bucket_id = 'documents' AND (storage.foldername(name))[1] = auth.uid()::TEXT);
