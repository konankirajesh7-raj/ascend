'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarPlus, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import DeadlineRadar from '@/components/circulars/DeadlineRadar';
import { PRIORITY_STYLE, dueLabel } from '@/components/circulars/bits';
import { toastError } from '@/components/ui/toast';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { addDays, buildIcs, clashes, escalate, formatDay } from '@/lib/circulars/logic';
import type { Priority } from '@/lib/circulars/schema';
import { CardSkeleton } from '@/components/ui/Skeletons';
import { useClientToday } from '@/lib/hooks/useClientToday';

interface Deadline {
  id: string;
  circular_id: string;
  circular: string;
  title: string;
  date: string;
  time: string | null;
  kind: string;
  priority: Priority;
}

interface Planned {
  id: string;
  title: string;
  date: string;
  time: string | null;
  goal_id: string;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
function shiftMonth(start: string, delta: number) {
  const value = new Date(`${start}T00:00:00Z`);
  value.setUTCMonth(value.getUTCMonth() + delta);
  return value.toISOString().slice(0, 10);
}

/** The 6×7 grid of dates covering a month, starting on Monday. */
function gridFor(start: string) {
  const first = new Date(`${start}T00:00:00Z`);
  const offset = (first.getUTCDay() + 6) % 7;
  const from = addDays(start, -offset);
  return Array.from({ length: 42 }, (_, index) => addDays(from, index));
}

/** Waits for the browser's date, so the server (UTC) and the client never render different days. */
export default function CalendarPage() {
  const today = useClientToday();
  if (!today) {
    return (
      <PageTransition className="min-h-screen bg-[#0A192F] p-4 md:p-8">
        <div className="mx-auto max-w-5xl">
          <CardSkeleton />
        </div>
      </PageTransition>
    );
  }
  return <CalendarView today={today} />;
}

function CalendarView({ today }: { today: string }) {
  const [month, setMonth] = useState(monthStart(today));
  const [selected, setSelected] = useState(today);
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [loading, setLoading] = useState(true);

  const grid = useMemo(() => gridFor(month), [month]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const supabase = createClient();
        const user = await resolveUserFast(supabase);
        if (!user) return;
        const from = grid[0] < today ? grid[0] : addDays(today, -7);
        const to = grid[41] > addDays(today, 60) ? grid[41] : addDays(today, 60);
        const [{ data: items }, { data: circulars }, { data: tasks }] = await Promise.all([
          supabase
            .from('circular_items')
            .select('id, circular_id, title, due_date, due_time, kind')
            .eq('user_id', user.id)
            .eq('done', false)
            .in('kind', ['deadline', 'action', 'fee', 'event'])
            .gte('due_date', from)
            .lte('due_date', to),
          supabase.from('circulars').select('id, title, priority').eq('user_id', user.id).eq('status', 'committed'),
          supabase
            .from('tasks')
            .select('id, title, scheduled_date, scheduled_time, goal_id')
            .eq('user_id', user.id)
            .eq('status', 'pending')
            .gte('scheduled_date', grid[0])
            .lte('scheduled_date', grid[41])
            .limit(1000),
        ]);
        if (cancelled) return;
        const byId = new Map(((circulars ?? []) as { id: string; title: string; priority: Priority | null }[]).map((row) => [row.id, row]));
        setDeadlines(
          ((items ?? []) as { id: string; circular_id: string; title: string; due_date: string; due_time: string | null; kind: string }[])
            .filter((item) => byId.has(item.circular_id))
            .map((item) => {
              const circular = byId.get(item.circular_id)!;
              return {
                id: item.id,
                circular_id: item.circular_id,
                circular: circular.title,
                title: item.title,
                date: item.due_date,
                time: item.due_time?.slice(0, 5) ?? null,
                kind: item.kind,
                priority: escalate(circular.priority ?? 'medium', item.due_date, today),
              };
            }),
        );
        setPlanned(
          ((tasks ?? []) as { id: string; title: string; scheduled_date: string; scheduled_time: string | null; goal_id: string }[]).map((task) => ({
            id: task.id,
            title: task.title,
            date: task.scheduled_date,
            time: task.scheduled_time?.slice(0, 5) ?? null,
            goal_id: task.goal_id,
          })),
        );
      } catch (error) {
        console.error('Could not load the calendar:', error);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [grid, today]);

  // A notice's "last date" line restates the date of the step due that day;
  // drop it when such a step exists. Separate steps on one day all stay.
  const entries = useMemo(() => {
    const stepDays = new Set(deadlines.filter((d) => d.kind !== 'deadline').map((d) => `${d.circular_id}:${d.date}`));
    return deadlines.filter((d) => d.kind !== 'deadline' || !stepDays.has(`${d.circular_id}:${d.date}`));
  }, [deadlines]);

  const deadlinesOn = (date: string) => entries.filter((deadline) => deadline.date === date);
  const plannedOn = (date: string) => planned.filter((task) => task.date === date);
  const upcoming = entries.filter((deadline) => deadline.date >= addDays(today, -3)).sort((a, b) => a.date.localeCompare(b.date));
  const warnings = clashes(upcoming.filter((d) => d.date >= today).map((d) => ({ date: d.date, title: d.circular, group: d.circular_id })));

  const exportAll = () => {
    if (!upcoming.length) {
      toastError('No upcoming deadlines to export.');
      return;
    }
    const ics = buildIcs('ASCEND deadlines', upcoming.map((d) => ({ id: d.id, title: `${d.title} (${d.circular})`, date: d.date, time: d.time })));
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'ascend-deadlines.ics';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <PageTransition className="min-h-screen bg-[#0A192F] p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold text-white">Deadline calendar</h1>
            <p className="mt-1 text-sm text-white/60">Every deadline from your college notices, and the work planned for it.</p>
          </div>
          <button type="button" onClick={exportAll} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 px-3 text-sm text-white/85 hover:bg-white/10">
            <CalendarPlus size={16} /> Export to calendar app
          </button>
        </header>

        <DeadlineRadar />

        {warnings.map((warning) => (
          <div key={warning.from} role="alert" className="flex items-start gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-3 text-sm text-amber-100">
            <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
            <span>
              <b>{warning.titles.length} notices fall due between {formatDay(warning.from)} and {formatDay(warning.to)}</b> — {warning.titles.join(', ')}. Start the earliest ones now.
            </span>
          </div>
        ))}

        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 md:p-4">
          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg p-2 text-white/70 hover:bg-white/10" aria-label="Previous month">
              <ChevronLeft size={18} />
            </button>
            <p className="text-base font-semibold text-white">
              {new Date(`${month}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </p>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-lg p-2 text-white/70 hover:bg-white/10" aria-label="Next month">
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium uppercase text-white/40">
            {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {grid.map((date) => {
              const inMonth = date.slice(0, 7) === month.slice(0, 7);
              const due = deadlinesOn(date);
              const work = plannedOn(date);
              const isSelected = date === selected;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setSelected(date)}
                  aria-pressed={isSelected}
                  aria-label={`${formatDay(date)}: ${due.length} deadlines, ${work.length} planned`}
                  className={`flex min-h-16 flex-col items-stretch gap-1 rounded-lg border p-1 text-left md:min-h-24 md:p-1.5 ${
                    isSelected ? 'border-[#64FFDA]/60 bg-[#64FFDA]/10' : 'border-white/5 bg-black/10 hover:border-white/20'
                  } ${inMonth ? '' : 'opacity-40'}`}
                >
                  <span className={`text-xs ${date === today ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#64FFDA] font-bold text-[#0A192F]' : 'text-white/70'}`}>
                    {Number(date.slice(8))}
                  </span>
                  <span className="hidden flex-col gap-0.5 md:flex">
                    {due.slice(0, 2).map((deadline) => (
                      <span key={deadline.id} className="truncate rounded px-1 text-[10px] font-medium text-[#0A192F]" style={{ background: PRIORITY_STYLE[deadline.priority].dot }}>
                        {deadline.title}
                      </span>
                    ))}
                    {due.length > 2 && <span className="text-[10px] text-white/50">+{due.length - 2} more</span>}
                  </span>
                  <span className="flex flex-wrap gap-0.5 md:hidden">
                    {due.map((deadline) => (
                      <span key={deadline.id} className="h-1.5 w-1.5 rounded-full" style={{ background: PRIORITY_STYLE[deadline.priority].dot }} />
                    ))}
                  </span>
                  {work.length > 0 && <span className="mt-auto text-[10px] text-white/40">{work.length} planned</span>}
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-white/60">{formatDay(selected)}</h2>
          {loading && <Loader2 size={16} className="animate-spin text-white/50" />}
          {!loading && !deadlinesOn(selected).length && !plannedOn(selected).length && <p className="text-sm text-white/40">Nothing due or planned.</p>}
          {deadlinesOn(selected).map((deadline) => (
            <Link key={deadline.id} href={`/inbox/${deadline.circular_id}`} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 hover:bg-white/[0.07]">
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: PRIORITY_STYLE[deadline.priority].dot }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-white">{deadline.title}</span>
                <span className="block truncate text-xs text-white/45">{deadline.circular}{deadline.time ? ` · ${deadline.time}` : ''}</span>
              </span>
              <span className="text-[11px] text-amber-200">{dueLabel(deadline.date, today)}</span>
            </Link>
          ))}
          {plannedOn(selected).map((task) => (
            <Link key={task.id} href={`/goals/${task.goal_id}`} className="flex items-center gap-3 rounded-xl bg-white/[0.02] px-3 py-2 text-sm text-white/70 hover:bg-white/[0.05]">
              <span className="w-12 text-xs tabular-nums text-white/40">{task.time ?? 'any'}</span>
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
            </Link>
          ))}
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-white/60">Coming up</h2>
          {!loading && !upcoming.length && (
            <p className="text-sm text-white/40">
              No deadlines yet. <Link href="/inbox" className="text-[#64FFDA] underline-offset-2 hover:underline">Add a college notice</Link>.
            </p>
          )}
          <ul className="space-y-1.5">
            {upcoming.slice(0, 20).map((deadline) => {
              const label = dueLabel(deadline.date, today);
              return (
                <li key={deadline.id}>
                  <Link href={`/inbox/${deadline.circular_id}`} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 hover:bg-white/[0.06]">
                    <span className="w-20 flex-shrink-0 text-xs text-white/60">{formatDay(deadline.date)}</span>
                    <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: PRIORITY_STYLE[deadline.priority].dot }} />
                    <span className="min-w-0 flex-1 truncate text-sm text-white">{deadline.title}</span>
                    <span className={`text-[11px] ${label?.includes('late') ? 'text-red-300' : 'text-white/45'}`}>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </PageTransition>
  );
}
