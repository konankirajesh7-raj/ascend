'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useAuthStore } from '@/stores/authStore';
import type {
  AcademicProfile,
  AcademicProfileInput,
  DocumentKind,
  RoutineBlock,
  RoutineBlockDraft,
  VaultDocument,
} from '@/types/profile';

/**
 * Reads and writes the student's academic profile, weekly routine and
 * documents vault. Everything goes straight to Supabase under RLS; every load
 * ends in finally so a stuck request can never leave a spinner up.
 */

function useCurrentUserId() {
  const supabase = useMemo(() => createClient(), []);
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

  const resolve = useCallback(async () => {
    if (user) return user.id;
    const found = await resolveUserFast(supabase);
    if (found) setUser(found);
    return found?.id ?? null;
  }, [setUser, supabase, user]);

  return { supabase, userId: user?.id ?? null, resolve };
}

/* -------------------------------------------------------------------------- */

export function useAcademicProfile() {
  const { supabase, userId, resolve } = useCurrentUserId();
  const [profile, setProfile] = useState<AcademicProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Loading starts true; a reload keeps showing the current data meanwhile.
  const load = useCallback(async () => {
    try {
      const id = await resolve();
      if (!id) return;
      const { data, error } = await supabase.from('academic_profiles').select('*').eq('user_id', id).maybeSingle();
      if (error) throw error;
      setProfile((data as AcademicProfile | null) ?? null);
    } catch (error) {
      console.error('Could not load the academic profile:', error);
    } finally {
      setIsLoading(false);
    }
  }, [resolve, supabase]);

  useEffect(() => {
    // Deferred a tick so no state update runs inside the effect body
    // (same pattern as useSummaries / useNotifications).
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, userId]);

  const save = useCallback(
    async (input: AcademicProfileInput) => {
      const id = await resolve();
      if (!id) throw new Error('You need to be signed in.');
      const payload = {
        ...input,
        // Compact onboarding predates term settings. Preserve any values it
        // does not collect instead of resetting them during its upsert.
        term_start: input.term_start !== undefined ? input.term_start : profile?.term_start ?? null,
        term_end: input.term_end !== undefined ? input.term_end : profile?.term_end ?? null,
        attendance_threshold: input.attendance_threshold ?? profile?.attendance_threshold ?? 75,
      };
      const { data, error } = await supabase
        .from('academic_profiles')
        .upsert({ ...payload, user_id: id }, { onConflict: 'user_id' })
        .select()
        .single();
      if (error) throw new Error(error.message.includes('check') ? 'One of the values is out of range.' : 'Could not save your profile.');
      setProfile(data as AcademicProfile);
      return data as AcademicProfile;
    },
    [profile, resolve, supabase],
  );

  return { profile, isLoading, save, reload: load };
}

/* -------------------------------------------------------------------------- */

export function useRoutine() {
  const { supabase, userId, resolve } = useCurrentUserId();
  const [blocks, setBlocks] = useState<RoutineBlock[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Loading starts true; a reload keeps showing the current data meanwhile.
  const load = useCallback(async () => {
    try {
      const id = await resolve();
      if (!id) return;
      const { data, error } = await supabase
        .from('routine_blocks')
        .select('*')
        .eq('user_id', id)
        .order('weekday')
        .order('start_time');
      if (error) throw error;
      setBlocks((data ?? []) as RoutineBlock[]);
    } catch (error) {
      console.error('Could not load the routine:', error);
    } finally {
      setIsLoading(false);
    }
  }, [resolve, supabase]);

  useEffect(() => {
    // Deferred a tick so no state update runs inside the effect body
    // (same pattern as useSummaries / useNotifications).
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, userId]);

  /** Replaces the whole week in one transaction (see replace_routine). */
  const replaceAll = useCallback(
    async (drafts: RoutineBlockDraft[]) => {
      const { error } = await supabase.rpc('replace_routine', {
        p_blocks: drafts.map((draft) => ({
          weekday: draft.weekday,
          start_time: draft.start_time,
          end_time: draft.end_time,
          kind: draft.kind,
          label: draft.label.trim(),
          location: draft.location?.trim() || null,
          source: draft.source ?? 'manual',
        })),
      });
      if (error) throw new Error('Could not save your routine. Check that every block ends after it starts.');
      await load();
    },
    [load, supabase],
  );

  return { blocks, isLoading, replaceAll, reload: load };
}

/* -------------------------------------------------------------------------- */

const BUCKET = 'documents';
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/heic', 'image/heif'];

export interface DocumentInput {
  kind: DocumentKind;
  title: string;
  issued_on: string | null;
  expires_on: string | null;
  notes: string | null;
}

export function useDocuments() {
  const { supabase, userId, resolve } = useCurrentUserId();
  const [documents, setDocuments] = useState<VaultDocument[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Loading starts true; a reload keeps showing the current data meanwhile.
  const load = useCallback(async () => {
    try {
      const id = await resolve();
      if (!id) return;
      const { data, error } = await supabase
        .from('vault_documents')
        .select('*')
        .eq('user_id', id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      setDocuments((data ?? []) as VaultDocument[]);
    } catch (error) {
      console.error('Could not load documents:', error);
    } finally {
      setIsLoading(false);
    }
  }, [resolve, supabase]);

  useEffect(() => {
    // Deferred a tick so no state update runs inside the effect body
    // (same pattern as useSummaries / useNotifications).
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load, userId]);

  /**
   * The file goes straight from the browser to private storage (never through
   * our server, which has a ~4.5 MB body limit), then the row is written. If
   * the row fails, the uploaded file is removed again.
   */
  const add = useCallback(
    async (input: DocumentInput, file: File | null) => {
      const id = await resolve();
      if (!id) throw new Error('You need to be signed in.');

      let path: string | null = null;
      if (file) {
        if (file.size > MAX_DOCUMENT_BYTES) throw new Error('Files must be under 10 MB.');
        if (!DOCUMENT_TYPES.includes(file.type)) throw new Error('Upload a PDF or a photo (JPG, PNG, WebP, HEIC).');
        const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
        path = `${id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from(BUCKET)
          .upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) throw new Error('The file could not be uploaded. Try again.');
      }

      const { data, error } = await supabase
        .from('vault_documents')
        .insert({
          user_id: id,
          kind: input.kind,
          title: input.title.trim(),
          issued_on: input.issued_on || null,
          expires_on: input.expires_on || null,
          notes: input.notes?.trim() || null,
          file_path: path,
          mime_type: file?.type ?? null,
          size_bytes: file?.size ?? null,
        })
        .select()
        .single();
      if (error) {
        if (path) await supabase.storage.from(BUCKET).remove([path]);
        throw new Error('The document could not be saved. Check the dates.');
      }
      setDocuments((current) => [data as VaultDocument, ...current]);
      return data as VaultDocument;
    },
    [resolve, supabase],
  );

  const remove = useCallback(
    async (document: VaultDocument) => {
      const { error } = await supabase.from('vault_documents').delete().eq('id', document.id);
      if (error) throw new Error('Could not delete that document.');
      if (document.file_path) await supabase.storage.from(BUCKET).remove([document.file_path]);
      setDocuments((current) => current.filter((item) => item.id !== document.id));
    },
    [supabase],
  );

  /** A short-lived link, so a private file is never exposed by a lasting URL. */
  const openFile = useCallback(
    async (document: VaultDocument) => {
      if (!document.file_path) return null;
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(document.file_path, 60);
      if (error || !data?.signedUrl) throw new Error('Could not open that file.');
      return data.signedUrl;
    },
    [supabase],
  );

  return { documents, isLoading, add, remove, openFile, reload: load };
}
