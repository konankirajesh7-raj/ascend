import { NextResponse } from 'next/server';
import { authorizeCron } from '@/lib/notifications/cron';

import { GET as taskReminder } from '../task-reminder/route';
import { GET as flushQueue } from '../flush-queue/route';
import { GET as missedTasks } from '../missed-tasks/route';
import { GET as streakCheck } from '../streak-check/route';
import { GET as nudge } from '../nudge/route';
import { GET as coachCheckin } from '../coach-checkin/route';
import { GET as dailySummary } from '../daily-summary/route';
import { GET as weeklySummary } from '../weekly-summary/route';

/**
 * Runs every background job in one pass.
 *
 * Vercel's Hobby plan allows only a small number of once-per-day cron jobs, so
 * the plan's eight separate schedules cannot be registered there. This route
 * lets a single daily trigger drive all of them. The individual routes stay
 * callable and keep their own schedules in `vercel.pro.json` — on Pro, use
 * those instead, because per-user timezone selection only works properly when
 * the hourly jobs actually run hourly.
 *
 * Order matters: reminders and misses are settled before the summaries that
 * report on them, and the queue is flushed last so anything queued by this run
 * goes out in the same pass.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const JOBS = [
  ['task-reminder', taskReminder],
  ['missed-tasks', missedTasks],
  ['streak-check', streakCheck],
  ['nudge', nudge],
  ['coach-checkin', coachCheckin],
  ['daily-summary', dailySummary],
  ['weekly-summary', weeklySummary],
  ['flush-queue', flushQueue],
] as const satisfies ReadonlyArray<readonly [string, (request: Request) => Promise<Response>]>;

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const started = Date.now();
  const results: Record<string, unknown> = {};

  for (const [name, handler] of JOBS) {
    const jobStarted = Date.now();
    try {
      const response = await handler(request);
      const body: unknown = await response.json().catch(() => null);
      results[name] = {
        ok: response.ok,
        status: response.status,
        ms: Date.now() - jobStarted,
        ...(body && typeof body === 'object' ? body : {}),
      };
    } catch (error) {
      // One failing job must not stop the rest — a Gemini outage should not
      // also cost the user their streak check.
      results[name] = {
        ok: false,
        ms: Date.now() - jobStarted,
        error: error instanceof Error ? error.message : 'Job threw',
      };
      console.error(`[cron/dispatch] ${name} failed:`, error);
    }
  }

  const failed = Object.values(results).filter(
    (result) => typeof result === 'object' && result !== null && (result as { ok?: boolean }).ok === false,
  ).length;

  return NextResponse.json(
    { ran: JOBS.length, failed, ms: Date.now() - started, results },
    { status: failed === JOBS.length ? 500 : 200 },
  );
}
