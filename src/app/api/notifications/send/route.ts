import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest, limited } from '../../ai/_utils';
import { sendPush } from '@/lib/notifications/push';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';

const schema = z.object({
  userId: z.string().uuid().optional(), type: z.string().min(1).max(64),
  title: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(1000),
  data: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const rateError = limited(auth.user.id, 'notifications-send', RATE_LIMITS.notifications);
    if (rateError) return rateError;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid notification payload' }, { status: 400 });
    }

    const userId = parsed.data.userId ?? auth.user.id;
    if (userId !== auth.user.id) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { data: notification, error } = await auth.supabase.from('notifications').insert({
      user_id: userId,
      type: parsed.data.type,
      title: parsed.data.title,
      body: parsed.data.body,
      data: parsed.data.data ?? null,
    }).select().single();

    if (error) return NextResponse.json({ error: 'Unable to create notification' }, { status: 500 });

    try {
      const push = await sendPush(auth.supabase, userId, { title: parsed.data.title, body: parsed.data.body });
      if (push.sent > 0 && notification?.id) {
        await auth.supabase.from('notifications').update({ push_sent: true }).eq('id', notification.id);
      }
      return NextResponse.json({ notification, push });
    } catch {
      return NextResponse.json({ notification, push: { sent: 0, failed: 0 } });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}