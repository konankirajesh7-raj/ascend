import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateGemini } from '@/lib/ai/gemini';
import { generateGroq } from '@/lib/ai/groq';
import { parseJsonResponse } from '@/lib/ai/adjustment';
import { planPrompt } from '@/lib/ai/prompts';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { aiErrorResponse, authenticatedRequest, rateLimit } from '../_utils';

const schema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  target_date: z.string().optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid goal details. Title is required (1-200 characters).' }, { status: 400 });
    }

    const limit = rateLimit(auth.user.id, 'plan', RATE_LIMITS.aiPlanGeneration);
    if (limit.blocked) return limit.blocked;

    try {
      const prompt = planPrompt(parsed.data);
      let result;
      try {
        result = await generateGemini(prompt, { timeoutMs: 30_000 });
      } catch {
        result = await generateGroq(prompt, { timeoutMs: 10_000 });
      }

      // Keep the raw text when the model did not return usable JSON — the
      // wizard shows it rather than silently dropping the plan.
      const plan = parseJsonResponse(result.text) ?? result.text;

      return NextResponse.json(
        { plan, provider: result.provider, usage: result.usage },
        { headers: limit.headers },
      );
    } catch (error) {
      return aiErrorResponse(error, 'Plan generation unavailable');
    }
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    );
  }
}
