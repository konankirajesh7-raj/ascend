import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { extractCircular, type CircularFile } from '@/lib/ai/circular';
import { AIUnavailableError } from '@/lib/ai/run';
import { appliesToMe } from '@/lib/circulars/logic';
import { getLocalTime } from '@/lib/notifications/time';
import { sniffFileType } from '@/lib/utils/fileType';
import type { AcademicProfile } from '@/types/profile';

/**
 * Server-side steps shared by the create and retry routes: fetch the student's
 * files from private storage (under their own RLS), read any PDF text layer,
 * run the extraction, and record the result on the circular row.
 */

type Db = SupabaseClient;

export const BUCKET = 'circulars';
export const MAX_FILES = 8;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const READABLE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

export class CircularInputError extends Error {}

export async function loadFiles(db: Db, paths: string[]): Promise<CircularFile[]> {
  const files: CircularFile[] = [];
  let total = 0;
  for (const path of paths) {
    const { data, error } = await db.storage.from(BUCKET).download(path);
    if (error || !data) throw new CircularInputError('One of the files could not be read. Upload it again.');
    const bytes = new Uint8Array(await data.arrayBuffer());
    total += bytes.byteLength;
    if (total > MAX_TOTAL_BYTES) throw new CircularInputError('Those files are over 20 MB together. Upload fewer pages at a time.');
    const type = sniffFileType(bytes);
    if (type === 'image/heic') {
      throw new CircularInputError('HEIC photos cannot be read yet. Take a screenshot of the notice, or switch the camera to JPG.');
    }
    if (!type || !READABLE.has(type)) throw new CircularInputError('Only PDF, JPG, PNG or WebP files can be read.');
    files.push({ data: bytes, mediaType: type });
  }
  return files;
}

/** The PDF's own text, page by page — lets a text-only model step in if vision fails. */
export async function pdfText(files: CircularFile[]): Promise<string | null> {
  const pdfs = files.filter((file) => file.mediaType === 'application/pdf');
  if (!pdfs.length) return null;
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pages: string[] = [];
    for (const file of pdfs) {
      // unpdf transfers the buffer to its worker; give it a copy.
      const pdf = await getDocumentProxy(file.data.slice());
      const { text } = await extractText(pdf, { mergePages: false });
      pages.push(...text.slice(0, 30));
    }
    const joined = pages.map((page, index) => `--- Page ${index + 1} ---\n${page.trim()}`).join('\n');
    // A scanned PDF has pages but next to no text: not worth sending.
    return joined.replace(/--- Page \d+ ---/g, '').trim().length > 200 ? joined.slice(0, 60_000) : null;
  } catch (error) {
    console.warn('[circulars] could not read the PDF text layer:', error instanceof Error ? error.message : error);
    return null;
  }
}

export function contentHash(files: CircularFile[], text: string | null) {
  const hash = createHash('sha256');
  for (const file of files) hash.update(file.data);
  if (text && !files.length) hash.update(text.trim());
  return hash.digest('hex');
}

/**
 * Runs the AI read for one circular row and writes the outcome. Never throws
 * for AI trouble: the row ends 'ready' or 'failed' with a message the student
 * can act on, so the page never waits on a row stuck in 'processing'.
 */
export async function processCircular(
  db: Db,
  userId: string,
  circular: { id: string; files: CircularFile[]; text: string | null },
  abortSignal?: AbortSignal,
) {
  const [{ data: profile }, { data: academic }] = await Promise.all([
    db.from('profiles').select('timezone').eq('id', userId).maybeSingle(),
    db.from('academic_profiles').select('*').eq('user_id', userId).maybeSingle(),
  ]);
  const today = getLocalTime(new Date(), (profile?.timezone as string | null) ?? 'Asia/Kolkata').date;
  const student = (academic as AcademicProfile | null) ?? null;

  try {
    const { extraction, provider, model } = await extractCircular(
      { files: circular.files, text: circular.text },
      { userId, today, telugu: student?.summary_language === 'te', abortSignal },
    );

    if (!extraction.is_notice) {
      await db
        .from('circulars')
        .update({ status: 'failed', error: 'This does not look like a college notice. Check the file and try again.', provider, model })
        .eq('id', circular.id);
      return;
    }

    // A corrigendum names the notice it revises; link the newest match.
    let supersedes: string | null = null;
    if (extraction.revises) {
      const needle = extraction.revises.toLowerCase();
      const { data: earlier } = await db
        .from('circulars')
        .select('id, title, reference_no')
        .eq('user_id', userId)
        .neq('id', circular.id)
        .in('status', ['ready', 'committed'])
        .order('created_at', { ascending: false })
        .limit(50);
      const match = (earlier ?? []).find(
        (row) =>
          (row.reference_no && needle.includes(String(row.reference_no).toLowerCase())) ||
          needle.includes(String(row.title).toLowerCase()) ||
          String(row.title).toLowerCase().includes(needle),
      );
      supersedes = (match?.id as string | undefined) ?? null;
    }

    await db
      .from('circulars')
      .update({
        status: 'ready',
        title: extraction.title,
        issued_on: extraction.issued_on,
        reference_no: extraction.reference_no,
        department: extraction.department,
        summary_en: extraction.summary || null,
        summary_te: extraction.summary_te,
        priority: extraction.priority,
        applies_to_me: appliesToMe(extraction.audience, student).verdict,
        extraction,
        provider,
        model,
        error: null,
        supersedes_id: supersedes,
      })
      .eq('id', circular.id);
  } catch (error) {
    const message =
      error instanceof AIUnavailableError
        ? 'The notice reader is overloaded right now. Tap "Read again" in a minute.'
        : 'Something went wrong while reading this notice. Tap "Read again".';
    if (!(error instanceof AIUnavailableError)) console.error('[circulars] extraction failed:', error);
    await db.from('circulars').update({ status: 'failed', error: message }).eq('id', circular.id);
  }
}
