'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { BookOpen, CalendarClock, ChevronDown, ChevronRight, Clock3, Loader2, MapPin, RotateCcw, Sparkles } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import { loadDayPlan } from '@/lib/plan/load';
import { nowNext, type DayPlan, type TimelineEntry } from '@/lib/plan/today';
import { getLocalTime } from '@/lib/notifications/time';
import { fromMinutes, toMinutes } from '@/lib/profile/routine';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useCaptureStore } from '@/stores/captureStore';
import { useTaskStore } from '@/stores/taskStore';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { useCircularList } from '@/lib/hooks/useCirculars';
import { useGoals } from '@/lib/hooks/useGoals';
import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import { TaskCard } from '@/components/goals/TaskCard';
import type { Task } from '@/types/tasks';

interface TodayPlanProps {
  tasks: Task[];
  completeTask: (taskId: string) => Promise<TaskCompletionResult>;
  skipTask: (taskId: string, reason: string) => Promise<void>;
  onTaskCompleted?: (taskId: string, result: TaskCompletionResult) => void;
  onTaskChanged?: () => void;
}

function dueWords(days: number) {
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

function reviewLabel(status: string) {
  if (status === 'processing') return 'Reading';
  if (status === 'failed') return 'Could not read';
  return 'Review needed';
}

function clockLabel(value: string) {
  const [hourText, minuteText] = value.split(':');
  const hour = Number(hourText);
  if (!Number.isFinite(hour) || !minuteText) return value.slice(0, 5);
  return `${hour % 12 || 12}:${minuteText.slice(0, 2)} ${hour >= 12 ? 'PM' : 'AM'}`;
}

function entrySummary(entry: TimelineEntry | null, label: 'Now' | 'Next') {
  if (!entry) return null;
  if (entry.type === 'class') return `${label} · ${entry.label} at ${clockLabel(entry.start)}`;
  if (entry.type === 'task') return `${label} · ${entry.label} at ${clockLabel(entry.start)}`;
  if (entry.type === 'free') return `${label} · Free until ${clockLabel(entry.end)}`;
  return null;
}

export function TodayPlan({ tasks, completeTask, skipTask, onTaskCompleted, onTaskChanged }: TodayPlanProps) {
  const today = useClientToday();
  const updateTask = useTaskStore((state) => state.updateTask);
  const showCapture = useCaptureStore((state) => state.show);
  const { circulars, isLoading: reviewsLoading } = useCircularList();
  const { goals } = useGoals();
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [showFullTimeline, setShowFullTimeline] = useState(false);
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [nowMinutes, setNowMinutes] = useState(0);

  const load = useCallback(async () => {
    if (!today) return;
    const supabase = createClient();
    const user = await resolveUserFast(supabase);
    if (!user) return;
    const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', user.id).maybeSingle();
    const tz = (profile?.timezone as string | null) ?? 'Asia/Kolkata';
    setTimezone(tz);
    setNowMinutes(getLocalTime(new Date(), tz).minutesOfDay);
    try {
      setPlan(await loadDayPlan(supabase, user.id, today, getLocalTime(new Date(), tz).minutesOfDay));
    } catch (error) {
      console.warn('[today-plan] could not load:', error);
    }
  }, [today]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load, tasks]);

  useEffect(() => {
    const updateClock = () => setNowMinutes(getLocalTime(new Date(), timezone).minutesOfDay);
    updateClock();
    const timer = window.setInterval(updateClock, 60_000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  const visibleTimeline = useMemo(() => {
    if (!plan) return [];
    return plan.timeline
      .map((entry) => entry.type === 'now' ? { ...entry, at: fromMinutes(nowMinutes) } : entry)
      .sort((a, b) => {
        const time = (entry: TimelineEntry) => entry.type === 'now' ? entry.at : entry.type === 'deadline' ? '23:59' : entry.start;
        const rank = (entry: TimelineEntry) => entry.type === 'now' ? 0 : entry.type === 'free' ? 1 : 2;
        return a.date.localeCompare(b.date) || time(a).localeCompare(time(b)) || rank(a) - rank(b);
      });
  }, [nowMinutes, plan]);
  const upcomingTimeline = useMemo(() => {
    if (!plan) return [];
    return visibleTimeline.filter((entry) => {
      if (entry.type === 'deadline') return entry.date >= plan.today;
      if (entry.type === 'now') return entry.date === plan.today;
      if (entry.date !== plan.today) return entry.date > plan.today;
      return (toMinutes(entry.end) ?? -1) > nowMinutes;
    });
  }, [nowMinutes, plan, visibleTimeline]);
  const timelineEntries = showFullTimeline ? visibleTimeline : upcomingTimeline.slice(0, 5);
  const nowNextSummary = useMemo(() => {
    if (!plan) return 'Checking your schedule';
    const snapshot = { ...plan, nowMinutes };
    const { now, next } = nowNext(snapshot);
    return [entrySummary(now, 'Now') ?? 'Nothing scheduled right now', entrySummary(next, 'Next')]
      .filter(Boolean)
      .join(' · ');
  }, [nowMinutes, plan]);
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const goalById = useMemo(() => new Map(goals.map((goal) => [goal.id, goal])), [goals]);

  const reviewItems = useMemo(
    () => circulars.filter((item) => ['ready', 'processing', 'failed'].includes(item.status)).slice(0, 3),
    [circulars],
  );

  const moveToToday = async (task: DayPlan['carryOver'][number]['task'], slot: string) => {
    if (!plan) return;
    setMoving(task.id);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('tasks')
        .update({ scheduled_date: plan.today, scheduled_time: slot, status: 'pending' })
        .eq('id', task.id)
        .in('status', ['pending', 'missed'])
        .select('*')
        .maybeSingle();
      if (error || !data) throw new Error('That task could not be moved. It may have changed — refresh and try again.');
      updateTask(task.id, data as unknown as Partial<Task>);
      toastSuccess(`Moved “${task.title}” to today at ${slot}`);
      await load();
    } catch (error) {
      toastError(error instanceof Error ? error.message : 'That task could not be moved.');
    } finally {
      setMoving(null);
    }
  };

  if (!plan) {
    return <section className="h-28 animate-pulse rounded-2xl border border-border bg-surface-2" aria-label="Loading today’s plan" />;
  }

  const hasNeedsYou = reviewItems.length > 0 || plan.dueSoon.length > 0 || plan.carryOver.length > 0;

  return (
    <section className="space-y-4 rounded-2xl border border-primary/20 bg-surface p-4 shadow-sm md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-primary-ink">
            <CalendarClock size={14} /> Your plan
          </p>
          <p className="mt-1 truncate text-sm font-medium text-fg-soft" title={plan.headline}>{plan.headline}</p>
          <span className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold text-fg-soft">
            <Clock3 size={13} className="shrink-0 text-primary-ink" />
            <span className="truncate">{nowNextSummary}</span>
          </span>
        </div>
        <button
          type="button"
          data-tour="today-add"
          onClick={() => showCapture('type')}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-sm font-semibold text-white transition hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <Sparkles size={14} /> Add
        </button>
      </div>

      <div className="border-t border-border pt-3">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-fg">Needs you</h2>
          {hasNeedsYou && <span className="text-xs text-muted">{reviewItems.length + plan.dueSoon.length + plan.carryOver.length}</span>}
        </div>
        {reviewsLoading && !reviewItems.length ? (
          <p className="py-2 text-xs text-muted">Checking for items to review…</p>
        ) : !hasNeedsYou ? (
          <p className="rounded-xl bg-surface-2 px-3 py-3 text-sm text-muted">Nothing urgent right now.</p>
        ) : (
          <div className="space-y-2">
            {reviewItems.map((item) => (
              <Link key={item.id} href={`/inbox/${item.id}`} className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 hover:border-primary/40">
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{item.title}</span>
                <span className="shrink-0 text-[11px] text-warning-ink">{reviewLabel(item.status)}</span>
                <ChevronRight size={15} className="shrink-0 text-subtle" />
              </Link>
            ))}
            {plan.dueSoon.slice(0, 3).map(({ item, days }) => (
              <Link key={item.id} href={`/inbox/${item.circular_id}`} className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2 hover:border-primary/40">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg">{item.title}</span>
                  <span className={`text-[11px] ${days <= 1 ? 'text-danger-ink' : 'text-warning-ink'}`}>
                    {dueWords(days)}{item.notice ? ` · ${item.notice}` : ''}
                  </span>
                </span>
                <ChevronRight size={15} className="shrink-0 text-subtle" />
              </Link>
            ))}
            {plan.carryOver.slice(0, 2).map(({ task, slot }) => (
              <div key={task.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface-2 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-sm text-fg">Catch up: {task.title}</span>
                {slot ? (
                  <button type="button" onClick={() => void moveToToday(task, slot)} disabled={moving === task.id} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-primary/40 px-2 text-xs font-medium text-primary-ink hover:bg-primary/10 disabled:opacity-50">
                    {moving === task.id ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
                    Today {slot}
                  </button>
                ) : <span className="shrink-0 text-[11px] text-muted">No free slot</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <section data-tour="today-timeline" aria-labelledby="today-timeline-heading" className="border-t border-border pt-3">
        <div className="mb-3 flex items-center gap-2">
          <Clock3 size={16} className="text-primary-ink" aria-hidden="true" />
          <h2 id="today-timeline-heading" className="text-sm font-semibold text-fg">Timeline</h2>
          {upcomingTimeline.length > 5 && (
            <button
              type="button"
              aria-expanded={showFullTimeline}
              onClick={() => setShowFullTimeline((value) => !value)}
              className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-medium text-primary-ink hover:bg-primary/10"
            >
              {showFullTimeline ? 'Show next up' : `Show full day (${upcomingTimeline.length})`}
              <ChevronDown size={14} className={`transition-transform ${showFullTimeline ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          )}
        </div>
        <ol className="space-y-2">
          {timelineEntries.map((entry) => {
            const key = entry.type === 'now'
              ? `now-${entry.date}`
              : 'id' in entry
                ? `${entry.type}-${entry.date}-${entry.id}`
                : `${entry.type}-${entry.date}-${entry.start}`;

            if (entry.type === 'now') {
              return (
                <li key={key} aria-label={`Current time ${clockLabel(entry.at)}`} className="flex min-h-7 items-center gap-3">
                  <time className="w-16 shrink-0 text-xs font-bold tabular-nums text-primary-ink">{clockLabel(entry.at)}</time>
                  <span className="h-px flex-1 bg-primary/50" aria-hidden="true" />
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-primary-ink">Now</span>
                </li>
              );
            }

            if (entry.type === 'class') {
              return (
                <li key={key} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2 rounded-xl bg-surface-2 px-3 py-2.5">
                  <time className="pt-0.5 text-xs font-semibold tabular-nums text-muted">{clockLabel(entry.start)}</time>
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-fg">
                      <BookOpen size={14} className="shrink-0 text-info-ink" aria-hidden="true" />
                      {entry.label}
                      <span className="shrink-0 text-[10px] font-medium uppercase text-muted">{entry.kind === 'lab' ? 'Lab' : 'Class'}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      Until {clockLabel(entry.end)}{entry.location ? <span className="ml-2 inline-flex items-center gap-1"><MapPin size={11} aria-hidden="true" />{entry.location}</span> : null}
                    </p>
                  </div>
                </li>
              );
            }

            if (entry.type === 'task') {
              const task = taskById.get(entry.id);
              const goal = task?.goal_id ? goalById.get(task.goal_id) : undefined;
              return (
                <li key={key} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2">
                  <time className="pt-3 text-xs font-semibold tabular-nums text-muted">{clockLabel(entry.start)}</time>
                  <div className="min-w-0">
                    {task ? (
                      <TaskCard
                        task={task}
                        goalColor={goal?.color}
                        goalTitle={goal?.title}
                        onComplete={async () => {
                          const result = await completeTask(task.id);
                          onTaskCompleted?.(task.id, result);
                          return result;
                        }}
                        onSkip={async (reason) => {
                          await skipTask(task.id, reason);
                          onTaskChanged?.();
                        }}
                      />
                    ) : (
                      <p className="rounded-xl bg-surface-2 px-3 py-3 text-sm text-fg">{entry.label}</p>
                    )}
                  </div>
                </li>
              );
            }

            if (entry.type === 'free') {
              return (
                <li key={key} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2 rounded-xl border border-dashed border-border px-3 py-2.5">
                  <time className="pt-0.5 text-xs font-medium tabular-nums text-muted">{clockLabel(entry.start)}</time>
                  <p className="min-w-0 text-sm text-fg-soft">Free until {clockLabel(entry.end)} <span className="text-xs text-muted">· {entry.suggestion}</span></p>
                </li>
              );
            }

            return (
              <li key={key} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-2 rounded-xl bg-warning/10 px-3 py-2.5">
                <span className="text-xs font-medium text-warning-ink">{entry.date === today ? 'Today' : entry.date}</span>
                <p className="min-w-0 truncate text-sm text-fg"><span className="mr-1 text-xs font-semibold text-warning-ink">Deadline</span>{entry.label}</p>
              </li>
            );
          })}
        </ol>
      </section>
    </section>
  );
}
