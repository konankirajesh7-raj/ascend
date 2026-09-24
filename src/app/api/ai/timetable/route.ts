import { NextResponse } from 'next/server';
import { extractTimetable } from '@/lib/ai/timetable';
import { aiFailure } from '@/lib/ai/run';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { authenticatedRequest, rateLimit, shouldRefund } from '../_utils';

// Reading a dense timetable can take a while when the vision models are busy.
export const maxDuration = 120;

const TIMETABLE_LIMIT: RateLimitConfig = { maxRequests: 10, windowMs: 60 * 60 * 1000 };

// Under Vercel's ~4.5 MB request limit; the browser shrinks photos first.
const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

/** Magic bytes, so a renamed file of another type is refused. */
function sniff(bytes: Uint8Array): string | null {
  const starts = (...sig: number[]) => sig.every((value, index) => bytes[index] === value);
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf';
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  return null;
}

/** Reads a timetable photo or PDF and returns routine blocks for review. Saves nothing. */
export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const length = Number(request.headers.get('content-length') ?? 0);
    if (length > MAX_BYTES + 64 * 1024) {
      return NextResponse.json({ error: 'That file is too large. Use a photo or PDF under 4 MB.' }, { status: 413 });
    }

    let file: File | null = null;
    try {
      const form = await request.formData();
      const entry = form.get('file');
      file = entry instanceof File ? entry : null;
    } catch {
      return NextResponse.json({ error: 'Send the timetable as a file.' }, { status: 400 });
    }
    if (!file || file.size === 0) return NextResponse.json({ error: 'Choose a timetable photo or PDF.' }, { status: 400 });
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ error: 'That file is too large. Use a photo or PDF under 4 MB.' }, { status: 413 });
    }

    const data = new Uint8Array(await file.arrayBuffer());
    const mediaType = sniff(data);
    if (!mediaType || !ALLOWED.has(mediaType)) {
      return NextResponse.json({ error: 'Only JPG, PNG, WebP photos or PDF files can be read.' }, { status: 415 });
    }

    const limit = rateLimit(auth.user.id, 'timetable', TIMETABLE_LIMIT);
    if (limit.blocked) return limit.blocked;

    try {
      const result = await extractTimetable({ data, mediaType }, { userId: auth.user.id });
      return NextResponse.json(
        { blocks: result.drafts, notes: result.object.notes, provider: result.provider },
        { headers: limit.headers },
      );
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      const failure = aiFailure(error);
      const message =
        failure.status === 503
          ? 'The timetable reader is overloaded right now. Please try again in a minute — or add your classes by hand below.'
          : failure.message;
      return NextResponse.json({ error: message }, { status: failure.status });
    }
  } catch (error) {
    console.error('[timetable]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
