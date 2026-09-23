import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { flushQueuedNotifications } from '@/lib/notifications/dispatch';

/**
 * Second half of quiet-hours enforcement: everything dispatch held back is
 * released here once the user's window has opened.
 */
export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const result = await flushQueuedNotifications(db, { now: new Date() });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Cron job failed' },
      { status: 500 },
    );
  }
}
