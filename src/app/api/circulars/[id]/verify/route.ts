import { NextResponse } from 'next/server';
import type { RateLimitConfig } from '@/lib/utils/rate-limit';
import type { CircularExtraction } from '@/lib/circulars/schema';
import { aiErrorResponse, authenticatedRequest, rateLimit, shouldRefund } from '@/app/api/ai/_utils';
import { verifyNotice } from '@/lib/ai/resources';

export const maxDuration = 60;

const VERIFY_LIMIT: RateLimitConfig = { maxRequests: 10, windowMs: 60 * 60 * 1000 };

/**
 * "Check online": looks for the notice's key facts on official sites and
 * reports what it found. It never changes the notice or its tasks.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    const { data: circular } = await supabase
      .from('circulars')
      .select('title, department, reference_no, extraction')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!circular) return NextResponse.json({ error: 'Notice not found.' }, { status: 404 });

    const extraction = circular.extraction as CircularExtraction | null;
    const facts = [
      ...(extraction?.deadlines ?? []).map((deadline) => `${deadline.label}: ${deadline.date}${deadline.time ? ` ${deadline.time}` : ''}`),
      ...(extraction?.fees ?? []).map((fee) => `${fee.label}: ₹${fee.amount}`),
      ...(extraction?.eligibility.criteria ?? []),
      ...(extraction?.eligibility.max_family_income ? [`Family income limit: ₹${extraction.eligibility.max_family_income}`] : []),
    ];

    const limit = rateLimit(user.id, 'verify', VERIFY_LIMIT);
    if (limit.blocked) return limit.blocked;
    try {
      const result = await verifyNotice(
        { title: circular.title as string, issuer: (circular.department as string | null) ?? null, reference: (circular.reference_no as string | null) ?? null, facts },
        { userId: user.id, abortSignal: request.signal },
      );
      return NextResponse.json(result, { headers: limit.headers });
    } catch (error) {
      if (shouldRefund(error, request.signal)) limit.refund();
      return aiErrorResponse(error);
    }
  } catch (error) {
    console.error('[circulars.verify]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
