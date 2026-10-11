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
import { GET as circularReminders } from '../circular-reminders/route';
import { GET as morningPlan } from '../morning-plan/route';
import { GET as noticeBoards } from '../notice-boards/route';
import { GET as gmailSync } from '../gmail/route';
import { GET as whatsappRetention } from '../whatsapp-retention/route';
import { GET as whatsappReplay } from '../whatsapp-replay/route';

/**
 * Runs background jobs in one pass, grouped into tiers.
 *
 * Vercel's Hobby plan allows only one daily cron, so the real schedule comes
 * from Supabase pg_cron (migration 007), which calls this route with
 * `?tier=frequent` every 10 minutes and `?tier=hourly` every hour. The Vercel
 * daily cron calls it with no tier and runs everything as a backup — every
 * job is idempotent, so an overlapping run changes nothing.
 *
 * - frequent: time-critical — a reminder is only useful in its 15-minute window.
 * - hourly: jobs that select the users whose *local* hour has just arrived.
 *
 * Order matters: reminders and misses are settled before the summaries that
 * report on them, and the queue is flushed last so anything queued by this run
 * goes out in the same pass.
 */

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Tier = 'frequent' | 'hourly';

const JOBS = [
  ['task-reminder', taskReminder, 'frequent'],
  ['gmail-sync', gmailSync, 'frequent'],
  ['whatsapp-replay', whatsappReplay, 'frequent'],
  ['whatsapp-retention', whatsappRetention, 'hourly'],
  ['missed-tasks', missedTasks, 'hourly'],
  ['streak-check', streakCheck, 'hourly'],
  ['nudge', nudge, 'hourly'],
  ['coach-checkin', coachCheckin, 'hourly'],
  ['daily-summary', dailySummary, 'hourly'],
  ['weekly-summary', weeklySummary, 'hourly'],
  ['circular-reminders', circularReminders, 'hourly'],
  ['morning-plan', morningPlan, 'hourly'],
  // Last: it reads notices with AI and has its own time budget.
  ['notice-boards', noticeBoards, 'hourly'],
  ['flush-queue', flushQueue, 'frequent'],
] as const satisfies ReadonlyArray<
  readonly [string, (request: Request) => Promise<Response>, Tier]
>;

function selectJobs(request: Request) {
  const tier = new URL(request.url).searchParams.get('tier');
  if (tier === 'frequent' || tier === 'hourly') {
    return JOBS.filter(([, , jobTier]) => jobTier === tier);
  }
  return JOBS;
}

export async function GET(request: Request) {
  const denied = authorizeCron(request);
  if (denied) return denied;

  const started = Date.now();
  const results: Record<string, unknown> = {};

  const jobs = selectJobs(request);

  for (const [name, handler] of jobs) {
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
    { ran: jobs.length, failed, ms: Date.now() - started, results },
    { status: failed > 0 && failed === jobs.length ? 500 : 200 },
  );
}
