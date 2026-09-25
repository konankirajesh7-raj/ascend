import { NextResponse } from 'next/server';
import { authorizeCron, cronClient } from '@/lib/notifications/cron';
import { dispatchNotification } from '@/lib/notifications/dispatch';
import { loadRecipientMap } from '@/lib/notifications/preferences';
import { checkSource, type NoticeSource } from '@/lib/noticeboard/check';

/**
 * Visits watched notice boards, each at most every six hours, and reads new
 * notices into the students' review queues. Bounded per run — a few boards,
 * one new notice each, 90 seconds — so the hourly dispatch stays well inside
 * its limit; anything left waits for the next hour.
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
    for (const source of sources) {
      if (Date.now() - started > BUDGET_MS) break;
      visited += 1;
      try {
        const result = await checkSource(db, source, { maxImports: 1, deadline: started + BUDGET_MS, statusDb: db });
        imported += result.imported.length;
        const recipient = recipients.get(source.user_id);
        if (recipient && result.imported.length) {
          const first = result.imported[0];
          await dispatchNotification(db, {
            recipient,
            type: 'new_notice',
            title: 'New notice on your college board',
            body: result.imported.length === 1 ? `${first.title} — tap to review its tasks.` : `${result.imported.length} new notices — tap to review.`,
            url: result.imported.length === 1 ? `/inbox/${first.circularId}` : '/inbox',
            data: { circular_id: first.circularId, source_id: source.id },
          });
        }
      } catch (sourceError) {
        console.error('[notice-boards] one board failed:', sourceError instanceof Error ? sourceError.message : sourceError);
      }
    }

    return NextResponse.json({ ok: true, due: sources.length, visited, imported });
  } catch (error) {
    console.error('[notice-boards]', error);
    return NextResponse.json({ error: 'Notice board check failed' }, { status: 500 });
  }
}
