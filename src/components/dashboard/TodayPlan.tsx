'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarClock, ChevronRight, Clock, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { toastError, toastSuccess } from '@/components/ui/toast';
import { loadDayPlan } from '@/lib/plan/load';
import type { DayPlan } from '@/lib/plan/today';
import { getLocalTime } from '@/lib/notifications/time';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useCaptureStore } from '@/stores/captureStore';
import { useTaskStore } from '@/stores/taskStore';
import type { Task } from '@/types/tasks';

/**
 * "Today's plan": the headline for the day, notice deadlines that are close,
 * tasks that slipped (with a one-tap move into free time today) and the free
 * time that is left. Rebuilt whenever the task list changes.
 */

function dueWords(days: number) {
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

export function TodayPlan() {
  const tasks = useTaskStore((state) => state.tasks);
  const updateTask = useTaskStore((state) => state.updateTask);
  const showCapture = useCaptureStore((state) => state.show);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    const user = await resolveUserFast(supabase);
    if (!user) return;
    const { data: profile } = await supabase.from('profiles').select('timezone').eq('id', user.id).maybeSingle();
    const local = getLocalTime(new Date(), (profile?.timezone as string | null) ?? 'Asia/Kolkata');
    try {
      setPlan(await loadDayPlan(supabase, user.id, local.date, local.minutesOfDay));
    } catch (error) {
      console.warn('[today-plan] could not load:', error);
    }
  }, []);

  // The store changes when a task is ticked, added or moved: rebuild then.
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load, tasks]);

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
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'That task could not be moved.');
    } finally {
      setMoving(null);
    }
  };

  if (!plan) return null;

  return (
    <section aria-labelledby="today-plan-heading" className="rounded-2xl border border-[#64FFDA]/25 bg-[#64FFDA]/[0.04] p-4 md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p id="today-plan-heading" className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#64FFDA]">
            <CalendarClock size={14} /> Today&apos;s plan
          </p>
          <p className="mt-1 text-base font-semibold leading-snug text-white md:text-lg">{plan.headline}</p>
        </div>
        <button
          type="button"
          onClick={() => showCapture('type')}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#64FFDA]/40 px-3 text-xs font-semibold text-[#64FFDA] hover:bg-[#64FFDA]/10"
        >
          <Sparkles size={13} /> Add tasks
        </button>
      </div>

      {(plan.dueSoon.length > 0 || plan.carryOver.length > 0 || plan.free.length > 0) && (
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          {plan.dueSoon.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-white/50">Notice deadlines</p>
              {plan.dueSoon.slice(0, 3).map(({ item, days }) => (
                <Link
                  key={item.id}
                  href={`/inbox/${item.circular_id}`}
                  className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm hover:border-[#64FFDA]/40"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-white">{item.title}</span>
                    <span className={`text-[11px] ${days <= 1 ? 'text-red-300' : 'text-amber-200'}`}>
                      {dueWords(days)}
                      {item.notice ? ` · ${item.notice}` : ''}
                    </span>
                  </span>
                  <ChevronRight size={15} className="flex-shrink-0 text-white/30" />
                </Link>
              ))}
            </div>
          )}

          {plan.carryOver.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-white/50">Slipped — catch up</p>
              {plan.carryOver.slice(0, 3).map(({ task, slot }) => (
                <div key={task.id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-white">{task.title}</span>
                  {slot ? (
                    <button
                      type="button"
                      onClick={() => void moveToToday(task, slot)}
                      disabled={moving === task.id}
                      className="inline-flex min-h-9 flex-shrink-0 items-center gap-1 rounded-lg border border-[#64FFDA]/40 px-2 text-xs font-medium text-[#64FFDA] hover:bg-[#64FFDA]/10 disabled:opacity-50"
                    >
                      {moving === task.id ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />} Today {slot}
                    </button>
                  ) : (
                    <span className="text-[11px] text-white/45">No free time today</span>
                  )}
                </div>
              ))}
            </div>
          )}

          {plan.free.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-white/50">Free time left</p>
              <div className="flex flex-wrap gap-1.5">
                {plan.free.slice(0, 4).map((window) => (
                  <span key={window.start} className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-xs text-white/75">
                    <Clock size={11} className="text-[#64FFDA]" /> {window.start}–{window.end}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
