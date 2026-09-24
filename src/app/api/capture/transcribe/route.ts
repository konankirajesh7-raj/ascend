import { NextResponse } from 'next/server';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { aiErrorResponse, authenticatedRequest, rateLimit, shouldRefund } from '@/app/api/ai/_utils';
import { transcribeVoice } from '@/lib/ai/transcribe';
import { sniffAudioType } from '@/lib/utils/fileType';

export const maxDuration = 60;

const VOICE_LIMIT: RateLimitConfig = { maxRequests: 30, windowMs: 60 * 60 * 1000 };
// About two minutes of Opus; the recorder stops itself at one.
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

/** Voice note → text, for browsers that cannot recognise speech themselves. */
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
    const file = form.get('audio');
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: 'No recording was sent.' }, { status: 400 });
    if (file.size > MAX_AUDIO_BYTES) return NextResponse.json({ error: 'That recording is too long. Keep it under a minute.' }, { status: 413 });
    const data = new Uint8Array(await file.arrayBuffer());
    const mediaType = sniffAudioType(data);
    if (!mediaType) return NextResponse.json({ error: 'That recording could not be read.' }, { status: 415 });
    const language = form.get('language') === 'te' ? 'te' : 'en';

    const limit = rateLimit(user.id, 'voice', VOICE_LIMIT);
    if (limit.blocked) return limit.blocked;
    try {
      const heard = await transcribeVoice({ data, mediaType }, { userId: user.id, language, abortSignal: request.signal });
      if (!heard.text) return NextResponse.json({ error: 'No words were heard. Try again a little closer to the mic.' }, { status: 422 });
      return NextResponse.json({ text: heard.text }, { headers: limit.headers });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      return aiErrorResponse(error);
    }
  } catch (error) {
    console.error('[capture.transcribe]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
