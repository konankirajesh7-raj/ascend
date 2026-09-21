import { NextResponse } from 'next/server';
import { z } from 'zod';
import { generateGemini } from '@/lib/ai/gemini';
import { generateGroq } from '@/lib/ai/groq';
import { planPrompt } from '@/lib/ai/prompts';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';
import { authenticatedRequest, limited } from '../_utils';

const schema = z.object({ title: z.string().trim().min(1).max(200), description: z.string().max(2000).optional(), target_date: z.string().optional() });
export async function POST(request: Request) {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid goal details' }, { status: 400 });
  const rateError = limited(auth.user.id, 'plan', RATE_LIMITS.aiPlanGeneration);
  if (rateError) return rateError;
  try {
    let result;
    try { result = await generateGemini(planPrompt(parsed.data), { timeoutMs: 30_000 }); }
    catch { result = await generateGroq(planPrompt(parsed.data), { timeoutMs: 10_000 }); }
    let plan: unknown = result.text;
    try { plan = JSON.parse(result.text.replace(/^```json\s*|\s*```$/g, '')); } catch { /* preserve text for clients */ }
    return NextResponse.json({ plan, provider: result.provider });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Plan generation unavailable' }, { status: 503 });
  }
}