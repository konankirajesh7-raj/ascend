import { NextResponse } from 'next/server';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { aiErrorResponse, authenticatedRequest, rateLimit, shouldRefund } from '@/app/api/ai/_utils';
import { readPhoto } from '@/lib/ai/capture';
import { sniffFileType } from '@/lib/utils/fileType';

export const maxDuration = 60;

const PHOTO_LIMIT: RateLimitConfig = { maxRequests: 30, windowMs: 60 * 60 * 1000 };
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Photo → text, for a photo attached in the coach chat. Saves nothing. */
export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { user } = auth;

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
    }
    const file = form.get('image');
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: 'No photo was sent.' }, { status: 400 });
    if (file.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: 'That photo is over 4 MB. Try a smaller one.' }, { status: 413 });
    const data = new Uint8Array(await file.arrayBuffer());
    const mediaType = sniffFileType(data);
    if (mediaType === 'image/heic') {
      return NextResponse.json({ error: 'HEIC photos cannot be read yet. Take a screenshot, or switch the camera to JPG.' }, { status: 415 });
    }
    if (!mediaType || !IMAGES.has(mediaType)) return NextResponse.json({ error: 'Only JPG, PNG or WebP photos can be read.' }, { status: 415 });

    const limit = rateLimit(user.id, 'photo', PHOTO_LIMIT);
    if (limit.blocked) return limit.blocked;
    try {
      const text = await readPhoto({ data, mediaType }, { userId: user.id, abortSignal: request.signal });
      if (!text) return NextResponse.json({ error: 'Nothing could be read in that photo.' }, { status: 422 });
      return NextResponse.json({ text }, { headers: limit.headers });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      return aiErrorResponse(error);
    }
  } catch (error) {
    console.error('[capture.read]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
