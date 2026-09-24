import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { PRIORITIES } from '@/lib/circulars/schema';
import { RECURRENCES } from '@/lib/capture/parse';
import { saveCapture } from '@/lib/capture/server';

const bodySchema = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string().trim().min(1, 'Every task needs a title.').max(120),
        date: z.string().max(10),
        time: z.string().max(8).nullable(),
        due_date: z.string().max(10).nullable(),
        minutes: z.number().min(5).max(480),
        priority: z.enum(PRIORITIES),
        recurrence: z.enum(RECURRENCES),
        goal_id: z.string().uuid().nullable(),
      }),
    )
    .min(1, 'Nothing to add.')
    .max(20, 'Add up to 20 tasks at a time.'),
});

/** Saves the captured tasks the student checked, all together or not at all. */
export async function POST(request: Request) {
  try {
    const auth = await authenticatedRequest();
    if ('response' in auth) return auth.response;
    const { supabase, user } = auth;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid tasks' }, { status: 400 });

    const result = await saveCapture(supabase, user.id, parsed.data.tasks);
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    return NextResponse.json({ tasks: result.tasks });
  } catch (error) {
    console.error('[capture.save]', error);
    return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
