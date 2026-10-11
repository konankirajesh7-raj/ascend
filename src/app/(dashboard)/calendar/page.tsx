'use client';

import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarPlus, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import PageTransition from '@/components/ui/PageTransition';
import DeadlineRadar from '@/components/circulars/DeadlineRadar';
import { PRIORITY_STYLE, dueLabel } from '@/components/circulars/bits';
import { toastError, toastSuccess } from '@/components/ui/toast';
import AttendanceClassList from '@/components/attendance/AttendanceClassList';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { addDays, buildIcs, clashes, escalate, formatDay } from '@/lib/circulars/logic';
import type { Priority } from '@/lib/circulars/schema';
import { CardSkeleton } from '@/components/ui/Skeletons';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { classesForDate, isWithinTerm, useAttendance, type ClassSession } from '@/lib/hooks/useAttendance';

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

function weekFor(date: string) {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const monday = addDays(date, -((weekday + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

/** Waits for the browser's date, so the server (UTC) and the client never render different days. */
export default function CalendarPage() {
  const today = useClientToday();
  if (!today) {
    return (
      <PageTransition className="min-h-screen bg-bg p-4 md:p-8">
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
  const [view, setView] = useState<'month' | 'week' | 'day'>('month');
  const [deadlines, setDeadlines] = useState<Deadline[]>([]);
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [loading, setLoading] = useState(true);
  const [extraClassOpen, setExtraClassOpen] = useState(false);
  const [extraLabel, setExtraLabel] = useState('');
  const [extraStart, setExtraStart] = useState('09:00');
  const [extraEnd, setExtraEnd] = useState('10:00');
  const [extraLocation, setExtraLocation] = useState('');
  const [savingException, setSavingException] = useState(false);
  const attendance = useAttendance();

  const grid = useMemo(() => gridFor(month), [month]);
  const week = useMemo(() => weekFor(selected), [selected]);
  const classesOn = (date: string) => classesForDate(date, attendance.routine, attendance.exceptions, attendance.term);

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

  const moveSelected = (days: number) => {
    const next = addDays(selected, days);
    setSelected(next);
    if (next.slice(0, 7) !== month.slice(0, 7)) setMonth(monthStart(next));
  };

  const addHoliday = async () => {
    if (!window.confirm(`Add ${formatDay(selected)} as a holiday? Classes on that date will be hidden.`)) return;
    setSavingException(true);
    try {
      await attendance.addException({ exception_date: selected, kind: 'holiday', label: 'Holiday' });
      toastSuccess(`${formatDay(selected)} added as a holiday.`);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not add the holiday.');
    } finally {
      setSavingException(false);
    }
  };

  const addExtraClass = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!extraLabel.trim() || extraStart >= extraEnd) {
      toastError('Add a class name and an end time after the start time.');
      return;
    }
    setSavingException(true);
    try {
      await attendance.addException({
        exception_date: selected,
        kind: 'extra_class',
        label: extraLabel.trim(),
        start_time: extraStart,
        end_time: extraEnd,
        location: extraLocation.trim() || null,
      });
      toastSuccess('Extra class added to your calendar.');
      setExtraLabel('');
      setExtraLocation('');
      setExtraClassOpen(false);
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'Could not add the extra class.');
    } finally {
      setSavingException(false);
    }
  };

  const cancelClass = async (date: string, session: ClassSession) => {
    if (!session.routine_block_id) return;
    await attendance.addException({
      exception_date: date,
      kind: 'cancelled',
      routine_block_id: session.routine_block_id,
      label: session.label,
    });
  };

  const selectedIsHoliday = attendance.exceptions.some((exception) => exception.exception_date === selected && exception.kind === 'holiday');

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
    <PageTransition className="min-h-screen bg-bg p-4 md:p-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold text-fg">Calendar</h1>
            <p className="mt-1 text-sm text-muted">Your classes, college deadlines, and planned work.</p>
          </div>
          <button type="button" onClick={exportAll} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border px-3 text-sm text-fg-soft hover:bg-surface-3">
            <CalendarPlus size={16} /> Export to calendar app
          </button>
        </header>

        <DeadlineRadar />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Calendar view" className="inline-flex rounded-xl border border-border bg-surface p-1">
            {(['month', 'week', 'day'] as const).map((mode) => (
              <button key={mode} type="button" onClick={() => setView(mode)} aria-pressed={view === mode} className={`min-h-9 rounded-lg px-3 text-xs font-semibold capitalize transition ${view === mode ? 'bg-primary text-white' : 'text-muted hover:bg-surface-3 hover:text-fg'}`}>
                {mode}
              </button>
            ))}
          </div>
          {view !== 'month' && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => moveSelected(view === 'week' ? -7 : -1)} className="rounded-lg p-2 text-fg-soft hover:bg-surface-3" aria-label={view === 'week' ? 'Previous week' : 'Previous day'}>
                <ChevronLeft size={18} />
              </button>
              <span className="min-w-36 text-center text-sm font-semibold text-fg">
                {view === 'week' ? `${formatDay(week[0])} – ${formatDay(week[6])}` : formatDay(selected)}
              </span>
              <button type="button" onClick={() => moveSelected(view === 'week' ? 7 : 1)} className="rounded-lg p-2 text-fg-soft hover:bg-surface-3" aria-label={view === 'week' ? 'Next week' : 'Next day'}>
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </div>

        {warnings.map((warning) => (
          <div key={warning.from} role="alert" className="flex items-start gap-2 rounded-2xl border border-warning/30 bg-warning/10 p-3 text-sm text-warning-ink">
            <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
            <span>
              <b>{warning.titles.length} notices fall due between {formatDay(warning.from)} and {formatDay(warning.to)}</b> — {warning.titles.join(', ')}. Start the earliest ones now.
            </span>
          </div>
        ))}

        {view === 'month' && <section className="rounded-2xl border border-border bg-surface p-3 md:p-4">
          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-lg p-2 text-fg-soft hover:bg-surface-3" aria-label="Previous month">
              <ChevronLeft size={18} />
            </button>
            <p className="text-base font-semibold text-fg">
              {new Date(`${month}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </p>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-lg p-2 text-fg-soft hover:bg-surface-3" aria-label="Next month">
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium uppercase text-subtle">
            {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {grid.map((date) => {
              const inMonth = date.slice(0, 7) === month.slice(0, 7);
              const due = deadlinesOn(date);
              const work = plannedOn(date);
              const classCount = classesOn(date).length;
              const isSelected = date === selected;
              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => setSelected(date)}
                  aria-pressed={isSelected}
                  aria-label={`${formatDay(date)}: ${due.length} deadlines, ${work.length} planned, ${classCount} classes`}
                  className={`flex min-h-16 flex-col items-stretch gap-1 rounded-lg border p-1 text-left md:min-h-24 md:p-1.5 ${
                    isSelected ? 'border-primary/60 bg-primary/10' : 'border-border bg-surface-2 hover:border-border-strong'
                  } ${inMonth ? '' : 'opacity-40'}`}
                >
                  <span className={`text-xs ${date === today ? 'inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary font-bold text-white' : 'text-fg-soft'}`}>
                    {Number(date.slice(8))}
                  </span>
                  <span className="hidden flex-col gap-0.5 md:flex">
                    {due.slice(0, 2).map((deadline) => (
                      <span key={deadline.id} className="truncate rounded px-1 text-[10px] font-medium text-white" style={{ background: PRIORITY_STYLE[deadline.priority].dot }}>
                        {deadline.title}
                      </span>
                    ))}
                    {due.length > 2 && <span className="text-[10px] text-muted">+{due.length - 2} more</span>}
                  </span>
                  <span className="flex flex-wrap gap-0.5 md:hidden">
                    {due.map((deadline) => (
                      <span key={deadline.id} className="h-1.5 w-1.5 rounded-full" style={{ background: PRIORITY_STYLE[deadline.priority].dot }} />
                    ))}
                  </span>
                  {work.length > 0 && <span className="mt-auto text-[10px] text-subtle">{work.length} planned</span>}
                  {classCount > 0 && <span className="text-[10px] text-primary-ink">{classCount} {classCount === 1 ? 'class' : 'classes'}</span>}
                </button>
              );
            })}
          </div>
        </section>}

        {view !== 'month' && (
          <section className="space-y-4 rounded-2xl border border-border bg-surface p-3 md:p-4" aria-labelledby="timetable-heading">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 id="timetable-heading" className="text-lg font-bold text-fg">Classes</h2>
                <p className="text-xs text-muted">
                  {attendance.term.term_start && attendance.term.term_end
                    ? `Term ${formatDay(attendance.term.term_start)} – ${formatDay(attendance.term.term_end)}`
                    : 'Your weekly timetable, with dated changes.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedIsHoliday ? (
                  <span className="inline-flex min-h-10 items-center rounded-xl bg-warning/10 px-3 text-xs font-medium text-warning-ink">Holiday · no classes</span>
                ) : (
                  <button type="button" disabled={savingException} onClick={() => void addHoliday()} className="min-h-10 rounded-xl border border-border px-3 text-xs font-semibold text-fg-soft hover:bg-surface-3 disabled:opacity-50">
                    {savingException ? 'Saving…' : `Mark ${formatDay(selected)} as holiday`}
                  </button>
                )}
                <button type="button" disabled={savingException || selectedIsHoliday || !isWithinTerm(selected, attendance.term)} onClick={() => setExtraClassOpen((open) => !open)} className="min-h-10 rounded-xl bg-primary px-3 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50">
                  {extraClassOpen ? 'Close extra class' : 'Add extra class'}
                </button>
              </div>
            </div>

            {extraClassOpen && (
              <form onSubmit={(event) => void addExtraClass(event)} className="grid gap-3 rounded-xl border border-border bg-surface-2 p-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-xs text-muted sm:col-span-2 lg:col-span-2">
                  Class name
                  <input required maxLength={120} value={extraLabel} onChange={(event) => setExtraLabel(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg" placeholder="e.g. Data Structures" />
                </label>
                <label className="text-xs text-muted">
                  Starts
                  <input required type="time" value={extraStart} onChange={(event) => setExtraStart(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg" />
                </label>
                <label className="text-xs text-muted">
                  Ends
                  <input required type="time" value={extraEnd} onChange={(event) => setExtraEnd(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg" />
                </label>
                <label className="text-xs text-muted">
                  Location
                  <input maxLength={120} value={extraLocation} onChange={(event) => setExtraLocation(event.target.value)} className="mt-1 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg" placeholder="Optional" />
                </label>
                <div className="flex items-end sm:col-span-2 lg:col-span-5">
                  <button type="submit" disabled={savingException} className="min-h-10 rounded-xl bg-primary px-4 text-xs font-semibold text-white disabled:opacity-50">{savingException ? 'Saving…' : `Save class on ${selected}`}</button>
                </div>
              </form>
            )}

            {attendance.isLoading ? (
              <p className="text-sm text-muted" role="status">Loading timetable…</p>
            ) : attendance.error ? (
              <p className="text-sm text-danger-ink" role="alert">Timetable and attendance could not be loaded.</p>
            ) : (
              <div className={view === 'week' ? 'grid gap-3 md:grid-cols-2 xl:grid-cols-3' : 'space-y-3'}>
                {(view === 'week' ? week : [selected]).map((date) => (
                  <section key={date} className={`min-w-0 space-y-2 rounded-xl border p-3 ${date === selected ? 'border-primary/40 bg-primary/5' : 'border-border bg-surface-2'}`}>
                    {view === 'week' ? (
                      <button type="button" onClick={() => setSelected(date)} className="text-left text-sm font-semibold text-fg hover:text-primary-ink">{formatDay(date)}{date === today ? ' · Today' : ''}</button>
                    ) : (
                      <h3 className="text-sm font-semibold text-fg">{formatDay(date)}{date === today ? ' · Today' : ''}</h3>
                    )}
                    <AttendanceClassList
                      date={date}
                      today={today}
                      sessions={classesOn(date)}
                      marks={attendance.marks}
                      onMark={attendance.markAttendance}
                      onCancelClass={(session) => cancelClass(date, session)}
                    />
                  </section>
                ))}
              </div>
            )}
          </section>
        )}

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">{formatDay(selected)}</h2>
          {view === 'month' && (
            <button type="button" onClick={() => setView('day')} className="text-xs font-semibold text-primary-ink hover:underline">
              See classes and manage this day →
            </button>
          )}
          {loading && <Loader2 size={16} className="animate-spin text-muted" />}
          {!loading && !deadlinesOn(selected).length && !plannedOn(selected).length && <p className="text-sm text-subtle">Nothing due or planned.</p>}
          {deadlinesOn(selected).map((deadline) => (
            <Link key={deadline.id} href={`/inbox/${deadline.circular_id}`} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2.5 hover:bg-surface-3">
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ background: PRIORITY_STYLE[deadline.priority].dot }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-fg">{deadline.title}</span>
                <span className="block truncate text-xs text-muted">{deadline.circular}{deadline.time ? ` · ${deadline.time}` : ''}</span>
              </span>
              <span className="text-[11px] text-warning-ink">{dueLabel(deadline.date, today)}</span>
            </Link>
          ))}
          {plannedOn(selected).map((task) => (
            <Link key={task.id} href={`/goals/${task.goal_id}`} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2 text-sm text-fg-soft hover:bg-surface-2">
              <span className="w-12 text-xs tabular-nums text-subtle">{task.time ?? 'any'}</span>
              <span className="min-w-0 flex-1 truncate">{task.title}</span>
            </Link>
          ))}
        </section>

        <section className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Coming up</h2>
          {!loading && !upcoming.length && (
            <p className="text-sm text-subtle">
              No deadlines yet. <Link href="/inbox" className="text-primary-ink underline-offset-2 hover:underline">Add a college notice</Link>.
            </p>
          )}
          <ul className="space-y-1.5">
            {upcoming.slice(0, 20).map((deadline) => {
              const label = dueLabel(deadline.date, today);
              return (
                <li key={deadline.id}>
                  <Link href={`/inbox/${deadline.circular_id}`} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-3 py-2 hover:bg-surface-2">
                    <span className="w-20 flex-shrink-0 text-xs text-muted">{formatDay(deadline.date)}</span>
                    <span className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: PRIORITY_STYLE[deadline.priority].dot }} />
                    <span className="min-w-0 flex-1 truncate text-sm text-fg">{deadline.title}</span>
                    <span className={`text-[11px] ${label?.includes('late') ? 'text-danger-ink' : 'text-muted'}`}>{label}</span>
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
