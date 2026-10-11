import { NextResponse } from 'next/server';
import { OVER_BUDGET_NOTE, autoReadBudget } from '@/lib/ai/budget';
import { autoPlanMany } from '@/lib/autoplan/run';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { checkSource, type NoticeSource } from '@/lib/noticeboard/check';

/**
 * Visits watched notice boards, each at most every six hours, and reads new
 * notices: the ones the planner is sure about go into the student's plan
 * (with Undo), the rest into their review queue. Bounded per run — a few
 * boards, one new notice each, 90 seconds — so the hourly dispatch stays well
 * inside its limit; anything left waits for the next hour.
 */

const EVERY_MS = 6 * 3_600_000;
const BOARDS_PER_RUN = 6;
const BUDGET_MS = 90_000;

export async function GET(request: Request) {
  try {
    const denied = authorizeCron(request);
    if (denied) return denied;

    const db = cronClient();
    if (!db) return NextResponse.json({ error: 'Database service unavailable' }, { status: 500 });

    const started = Date.now();
    const cutoff = new Date(started - EVERY_MS).toISOString();
    const { data, error } = await db
      .from('notice_sources')
      .select('id, user_id, url, baseline_done, imported_count')
      .eq('enabled', true)
      .or(`last_checked_at.is.null,last_checked_at.lt.${cutoff}`)
      .order('last_checked_at', { ascending: true, nullsFirst: true })
      .limit(BOARDS_PER_RUN);
    if (error) throw error;

    const sources = (data ?? []) as NoticeSource[];
    const recipients = await loadRecipientMap(db, sources.map((source) => source.user_id));

    let visited = 0;
    let imported = 0;
    let planned = 0;
    for (const source of sources) {
      if (Date.now() - started > BUDGET_MS) break;
      visited += 1;
      try {
        // Nobody asked for this read, so it yields once the student's AI use
        // for the day is high. Stamped as visited, so the board goes to the
        // back of the queue and is tried again in six hours.
        const budget = await autoReadBudget(db, source.user_id);
        if (!budget.allowed) {
          await db.from('notice_sources').update({ last_checked_at: new Date().toISOString(), last_status: OVER_BUDGET_NOTE }).eq('id', source.id);
          continue;
        }
        const result = await checkSource(db, source, { maxImports: 1, deadline: started + BUDGET_MS, statusDb: db });
        imported += result.imported.length;
        if (!result.imported.length) continue;
        const recipient = recipients.get(source.user_id);

        // A board the student chose to watch is a trusted source: a notice
        // the planner is sure about goes straight into their plan (it sends
        // its own "added — undo" notification). The rest wait for review.
        const plan = await autoPlanMany(
          db,
          source.user_id,
          result.imported.map((notice) => notice.circularId),
          { trusted: true, via: 'your college notice board', recipient },
        );
        planned += plan.added.length;

        // Anything the planner skipped (a read that failed, say) still shows
        // up in the Inbox, so the student hears about it here too.
        const handled = new Set(plan.added.map((notice) => notice.circularId));
        const waiting = result.imported.filter((notice) => !handled.has(notice.circularId));
        if (recipient && waiting.length) {
          const first = waiting[0];
          const reason = plan.waiting.find((notice) => notice.circularId === first.circularId)?.reason;
          await dispatchNotification(db, {
            recipient,
            type: 'new_notice',
            title: 'New notice on your college board',
            body:
              waiting.length === 1
                ? `${first.title} — ${reason ? `${reason} ` : ''}Tap to review its tasks.`.slice(0, 300)
                : `${waiting.length} new notices — tap to review.`,
            url: waiting.length === 1 ? `/inbox/${first.circularId}` : '/inbox',
            data: { circular_id: first.circularId, source_id: source.id },
          });
        }
      } catch (sourceError) {
        console.error('[notice-boards] one board failed:', sourceError instanceof Error ? sourceError.message : sourceError);
      }
    }

    return NextResponse.json({ ok: true, due: sources.length, visited, imported, planned });
  } catch (error) {
    console.error('[notice-boards]', error);
    return NextResponse.json({ error: 'Notice board check failed' }, { status: 500 });
  }
}
