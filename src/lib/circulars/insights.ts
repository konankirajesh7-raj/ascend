import { addDays, daysBetween, formatDay, isPenalty, isTrackable } from './logic';

/**
 * Views across all of a student's notices: what the coach should know, what
 * money is owed, and how heavy the coming weeks are. Pure functions over rows
 * already loaded, so they are cheap to test and to run anywhere.
 */

export interface InsightNotice {
  id: string;
  title: string;
  status: string;
}

export interface InsightItem {
  id: string;
  circular_id: string;
  kind: string;
  title: string;
  details?: string | null;
  due_date: string | null;
  due_time?: string | null;
  amount: number | null;
  done: boolean;
  task_id?: string | null;
}

const rupees = (amount: number) => `₹${amount.toLocaleString('en-IN')}`;

const NEXT_RANK: Record<string, number> = { action: 0, fee: 1, event: 2, deadline: 3, document: 4 };

function daysWords(days: number) {
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  return `due in ${days} days`;
}

/**
 * One line per live notice for the coach: progress, the next thing due,
 * documents still missing, fees unpaid. Notices waiting for review are
 * flagged so the coach can nudge the student to add them to the plan.
 */
export function noticeLines(notices: InsightNotice[], items: InsightItem[], today: string, max = 6): string[] {
  const live = notices.filter((notice) => notice.status === 'committed' || notice.status === 'ready');
  const lines = live.map((notice) => {
    const own = items.filter((item) => item.circular_id === notice.id);
    const steps = own.filter(isTrackable);
    const done = steps.filter((item) => item.done).length;
    // On the same day, a step to take beats a document (listed under
    // "missing") or a date the notice merely restates.
    const next = own
      .filter((item) => !item.done && item.due_date && !isPenalty(item))
      .sort((a, b) => a.due_date!.localeCompare(b.due_date!) || (NEXT_RANK[a.kind] ?? 9) - (NEXT_RANK[b.kind] ?? 9))[0];
    const documents = own.filter((item) => item.kind === 'document');
    const missing = documents.filter((item) => !item.done).map((item) => item.title);
    const unpaid = own.filter((item) => item.kind === 'fee' && !item.done && !isPenalty(item) && item.amount);

    const parts = [notice.status === 'ready' ? `"${notice.title}" (read but NOT yet added to the plan)` : `"${notice.title}": ${done} of ${steps.length} steps done`];
    if (next) parts.push(`next: ${next.title} — ${formatDay(next.due_date!)}, ${daysWords(daysBetween(today, next.due_date!))}`);
    if (documents.length) {
      parts.push(
        missing.length
          ? `documents ready ${documents.length - missing.length} of ${documents.length} (missing: ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? '…' : ''})`
          : `all ${documents.length} documents ready`,
      );
    }
    if (unpaid.length) parts.push(`unpaid: ${unpaid.map((item) => `${item.title} ${rupees(item.amount!)}`).join(', ')}`);
    const soonest = next?.due_date ?? '9999-12-31';
    return { soonest, line: `- ${parts.join('; ')}` };
  });
  return lines
    .sort((a, b) => a.soonest.localeCompare(b.soonest))
    .slice(0, max)
    .map((entry) => entry.line);
}

export interface FeeRow {
  item: InsightItem;
  notice: string;
  days: number | null;
}

/** Money owed across notices, soonest first, with the fines that apply if late. */
export function feeSummary(notices: InsightNotice[], items: InsightItem[], today: string) {
  const titles = new Map(notices.filter((notice) => notice.status === 'committed').map((notice) => [notice.id, notice.title]));
  const fees = items.filter((item) => item.kind === 'fee' && titles.has(item.circular_id));
  const payable = fees.filter((item) => !isPenalty(item));
  const row = (item: InsightItem): FeeRow => ({
    item,
    notice: titles.get(item.circular_id)!,
    days: item.due_date ? daysBetween(today, item.due_date) : null,
  });
  const unpaid = payable
    .filter((item) => !item.done)
    .map(row)
    .sort((a, b) => (a.item.due_date ?? '9999').localeCompare(b.item.due_date ?? '9999'));
  const paid = payable.filter((item) => item.done).map(row);
  const fines = fees
    .filter((item) => isPenalty(item))
    .map((item) => ({ notice: titles.get(item.circular_id)!, text: item.details || item.title }));
  const sum = (rows: FeeRow[]) => rows.reduce((total, entry) => total + (entry.item.amount ?? 0), 0);
  return {
    unpaid,
    paid,
    fines,
    totalDue: sum(unpaid),
    totalPaid: sum(paid),
    overdue: unpaid.filter((entry) => entry.days !== null && entry.days < 0).length,
  };
}

export type Load = 'free' | 'light' | 'busy' | 'heavy';

export interface RadarWeek {
  start: string;
  end: string;
  deadlines: { title: string; date: string; notice: string | null }[];
  taskMinutes: number;
  load: Load;
}

/**
 * The next few weeks at a glance: deadlines per week plus the hours of
 * planned work, rated so a heavy week shows before it arrives.
 */
export function deadlineRadar(
  deadlines: { title: string; date: string; notice: string | null }[],
  tasks: { scheduled_date: string; duration_minutes: number | null }[],
  today: string,
  weeks = 4,
): RadarWeek[] {
  return Array.from({ length: weeks }, (_, index) => {
    const start = addDays(today, index * 7);
    const end = addDays(start, 6);
    const inWeek = (date: string) => date >= start && date <= end;
    const due = deadlines.filter((entry) => inWeek(entry.date)).sort((a, b) => a.date.localeCompare(b.date));
    const taskMinutes = tasks.filter((task) => inWeek(task.scheduled_date)).reduce((total, task) => total + (task.duration_minutes || 30), 0);
    // Heavy: three separate notices due, eight steps due, or 15+ hours of
    // planned work. Busy: two notices, four steps, or 8+ hours.
    const notices = new Set(due.map((entry) => entry.notice ?? entry.title)).size;
    const load: Load =
      notices >= 3 || due.length >= 8 || taskMinutes >= 15 * 60
        ? 'heavy'
        : notices === 2 || due.length >= 4 || taskMinutes >= 8 * 60
          ? 'busy'
          : due.length || taskMinutes > 0
            ? 'light'
            : 'free';
    return { start, end, deadlines: due, taskMinutes, load };
  });
}
