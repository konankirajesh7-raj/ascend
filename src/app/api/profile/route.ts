import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest, limited } from '../ai/_utils';
import { RATE_LIMITS } from '@/lib/utils/rate-limit';

const clockTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a 24-hour HH:MM time');

// profiles.notification_preferences is JSONB and the settings page stores a mix
// of booleans and strings in it (nudge frequency, quiet hours, summary time), so
// a boolean-only record rejected the app's own payload with a 400.
const notificationPreferencesSchema = z
  .object({
    push: z.boolean().optional(),
    email: z.boolean().optional(),
    nudge_frequency: z.enum(['minimal', 'normal', 'aggressive']).optional(),
    quiet_hours_start: clockTime.optional(),
    quiet_hours_end: clockTime.optional(),
    daily_summary_time: clockTime.optional(),
    week_start_day: z.union([z.literal(0), z.literal(1)]).optional(),
  })
  .strict();

const profileSchema = z.object({
  full_name: z.string().trim().min(1).max(120).optional(),
  avatar_url: z.string().url().max(2048).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  coaching_tone: z.enum(['blunt', 'balanced', 'gentle']).optional(),
  notification_preferences: notificationPreferencesSchema.optional(),
  onboarding_completed: z.boolean().optional(),
}).strict();

export async function PATCH(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;

    const rateError = limited(auth.user.id, 'profile', RATE_LIMITS.profileUpdate);
    if (rateError) return rateError;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }

    const parsed = profileSchema.safeParse(body);
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      return NextResponse.json({ error: 'Invalid profile details' }, { status: 400 });
    }

    const { data, error } = await auth.supabase
      .from('profiles')
      .update(parsed.data)
      .eq('id', auth.user.id)
      .select()
      .single();

    if (error) return NextResponse.json({ error: 'Unable to save your preferences.' }, { status: 500 });

    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 });
  }
}
