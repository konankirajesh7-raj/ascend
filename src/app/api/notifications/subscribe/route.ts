import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest, limited } from '../../ai/_utils';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';

const schema = z.object({
  endpoint: z.string().url().max(2048),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.string().min(1).max(512), auth: z.string().min(1).max(512) }),
}).strict();

export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const rateError = limited(auth.user.id, 'notifications', RATE_LIMITS.notifications);
    if (rateError) return rateError;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid push subscription payload' }, { status: 400 });
    }

    const { data: existing, error: lookupError } = await auth.supabase
      .from('push_subscriptions')
      .select('id')
      .eq('user_id', auth.user.id)
      .contains('subscription', { endpoint: parsed.data.endpoint })
      .maybeSingle();

    if (lookupError) return NextResponse.json({ error: 'Database lookup error' }, { status: 500 });

    const query = existing
      ? auth.supabase.from('push_subscriptions').update({ subscription: parsed.data }).eq('id', existing.id)
      : auth.supabase.from('push_subscriptions').insert({ user_id: auth.user.id, subscription: parsed.data });

    const { error } = await query;
    if (error) return NextResponse.json({ error: 'Unable to save subscription' }, { status: 500 });

    return NextResponse.json({ subscribed: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const rateError = limited(auth.user.id, 'notifications-delete', RATE_LIMITS.notifications);
    if (rateError) return rateError;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = z.object({ endpoint: z.string().url().max(2048) }).safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Valid endpoint URL is required' }, { status: 400 });

    const { error } = await auth.supabase
      .from('push_subscriptions')
      .delete()
      .eq('user_id', auth.user.id)
      .contains('subscription', { endpoint: parsed.data.endpoint });

    if (error) return NextResponse.json({ error: 'Unable to remove subscription' }, { status: 500 });

    return NextResponse.json({ subscribed: false });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}