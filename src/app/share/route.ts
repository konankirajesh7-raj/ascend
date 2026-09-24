import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { CircularInputError, MAX_FILES, createCircular } from '@/lib/circulars/server';
import { checkRateLimit, type RateLimitConfig } from '@/lib/utils/rate-limit';
import { sniffFileType } from '@/lib/utils/fileType';

/**
 * Android share target (see manifest.ts): "Share → ASCEND" from WhatsApp, the
 * gallery or a PDF viewer lands here as a form POST. The files go into the
 * student's private storage, the notice is created, and the browser is sent
 * straight to it; reading happens in the background (after the response) and
 * the notice page shows "reading…" until it is done.
 */

// The read runs after the redirect, inside this function's lifetime.
export const maxDuration = 120;

const SHARE_LIMIT: RateLimitConfig = { maxRequests: 12, windowMs: 60 * 60 * 1000 };
// Vercel rejects request bodies over ~4.5 MB before they reach this code;
// WhatsApp images and most notice PDFs are far smaller.
const MAX_BYTES = 4 * 1024 * 1024;
const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function back(request: Request, path: string) {
  // 303: the browser follows with a GET, so a refresh never re-posts the share.
  return NextResponse.redirect(new URL(path, request.url), 303);
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data?.user;
  if (!user) return back(request, '/login?redirect=/inbox');

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return back(request, '/inbox?shared=unreadable');
  }

  if (!checkRateLimit(`circulars:${user.id}`, SHARE_LIMIT).allowed) {
    return back(request, '/inbox?shared=limit');
  }

  const text = ['title', 'text', 'url']
    .map((key) => form.get(key))
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join('\n')
    .trim()
    .slice(0, 30_000);

  const files = form.getAll('files').filter((entry): entry is File => entry instanceof File && entry.size > 0).slice(0, MAX_FILES);
  const paths: string[] = [];
  let total = 0;
  const batch = crypto.randomUUID();
  try {
    for (const [index, file] of files.entries()) {
      total += file.size;
      if (total > MAX_BYTES) return back(request, '/inbox?shared=too-large');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const type = sniffFileType(bytes);
      if (!type || !EXTENSION[type]) return back(request, '/inbox?shared=unsupported');
      const path = `${user.id}/${batch}/${index + 1}.${EXTENSION[type]}`;
      const { error } = await supabase.storage.from('circulars').upload(path, bytes, { contentType: type, upsert: false });
      if (error) throw new Error(`upload failed: ${error.message}`);
      paths.push(path);
    }

    // A shared link or a one-word message is not a notice.
    if (!paths.length && text.length < 20) return back(request, '/inbox?shared=empty');

    const result = await createCircular(
      supabase,
      user.id,
      { paths, text: paths.length ? (text.length >= 20 ? text : null) : text, source: paths.length ? 'upload' : 'whatsapp' },
      { background: true },
    );
    return back(request, `/inbox/${result.id}`);
  } catch (error) {
    if (paths.length) await supabase.storage.from('circulars').remove(paths);
    if (error instanceof CircularInputError) return back(request, '/inbox?shared=unsupported');
    console.error('[share]', error);
    return back(request, '/inbox?shared=failed');
  }
}

/** Opening /share directly (or a share that arrived as GET) goes to the inbox. */
export function GET(request: Request) {
  return back(request, '/inbox');
}
