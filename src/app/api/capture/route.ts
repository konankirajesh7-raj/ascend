import { NextResponse } from 'next/server';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { aiErrorResponse, authenticatedRequest, rateLimit, shouldRefund } from '@/app/api/ai/_utils';
import { planCapture } from '@/lib/capture/server';
import { sniffFileType } from '@/lib/utils/fileType';

// A photo is read (up to 50 s with a busy vision model) and then structured
// (up to 45 s): both must fit, or the platform cuts the request off.
export const maxDuration = 120;

const CAPTURE_LIMIT: RateLimitConfig = { maxRequests: 40, windowMs: 60 * 60 * 1000 };
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_TEXT = 4000;
const IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Reads typed, spoken (already transcribed) or photographed tasks and places
 * them in the student's week. Saves nothing — the list comes back for review.
 * JSON `{ text }`, or multipart with `text` and/or `image`.
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    let text: string | null = null;
    let image: { data: Uint8Array; mediaType: string } | null = null;
    const type = request.headers.get('content-type') ?? '';
    try {
      if (type.startsWith('multipart/form-data')) {
        const form = await request.formData();
        const caption = form.get('text');
        text = typeof caption === 'string' ? caption : null;
        const file = form.get('image');
        if (file instanceof File && file.size > 0) {
          if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: 'That photo is over 4 MB. Try a smaller one.' }, { status: 413 });
          const data = new Uint8Array(await file.arrayBuffer());
          const mediaType = sniffFileType(data);
          if (mediaType === 'image/heic') {
            return NextResponse.json({ error: 'HEIC photos cannot be read yet. Take a screenshot, or switch the camera to JPG.' }, { status: 415 });
          }
          if (!mediaType || !IMAGES.has(mediaType)) return NextResponse.json({ error: 'Only JPG, PNG or WebP photos can be read.' }, { status: 415 });
          image = { data, mediaType };
        }
      } else {
        const body = (await request.json()) as { text?: unknown };
        text = typeof body.text === 'string' ? body.text : null;
      }
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }

    text = text?.trim() || null;
    if (!text && !image) return NextResponse.json({ error: 'Type a task, speak, or add a photo.' }, { status: 400 });
    if (text && text.length > MAX_TEXT) return NextResponse.json({ error: 'That is too long. Add a few tasks at a time.' }, { status: 400 });

    const limit = rateLimit(user.id, 'capture', CAPTURE_LIMIT);
    if (limit.blocked) return limit.blocked;

    try {
      const plan = await planCapture(supabase, user.id, { text, image }, request.signal);
      // Rules-only reads cost nothing and do not count.
      if (plan.reader === 'rules') limit.refund();
      return NextResponse.json(plan, { headers: limit.headers });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      return aiErrorResponse(error);
    }
  } catch (error) {
    console.error('[capture]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
