import { NextResponse } from 'next/server';
import { detectSkipPatterns, phraseSkipPattern } from '@/lib/ai/coach';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import { aiErrorResponse, authenticatedRequest, loadContext, rateLimit } from '../_utils';

/**
 * Reading patterns is cheap — detection is pure computation and only the top
 * few are sent through Groq — so this gets its own generous bucket rather than
 * eating into the user's 30 chat messages an hour.
 */
const PATTERNS_LIMIT: RateLimitConfig = { maxRequests: 60, windowMs: 60 * 60 * 1000 };

/** Only the patterns a user is likely to act on are worth a model round-trip. */
const PHRASED_COUNT = 3;

export async function GET() {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const limit = rateLimit(auth.user.id, 'patterns', PATTERNS_LIMIT);
    if (limit.blocked) return limit.blocked;

    const context = await loadContext(auth.supabase, auth.user.id);
    const patterns = detectSkipPatterns(context.tasks);

    const phrased = await Promise.all(
      patterns.map(async (pattern, index) =>
        index < PHRASED_COUNT
          ? { ...pattern, message: await phraseSkipPattern(pattern, context.tone) }
          : pattern,
      ),
    );

    return NextResponse.json({ patterns: phrased }, { headers: limit.headers });
  } catch (error) {
    return aiErrorResponse(error, 'Could not read your skip patterns');
  }
}
