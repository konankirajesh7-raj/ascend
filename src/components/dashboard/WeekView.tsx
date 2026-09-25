'use client';

import { useMemo, useState } from 'react';
import { addDays, format, parseISO, startOfWeek } from 'date-fns';
import { toast } from 'sonner';
import { CalendarDays, GripVertical } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import { TaskCard } from '@/components/goals/TaskCard';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useGoals } from '@/lib/hooks/useGoals';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { useTaskStore } from '@/stores/taskStore';
import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import type { Task } from '@/types/tasks';

interface WeekViewProps {
  tasks: Task[];
  onCompleteTask?: (taskId: string) => Promise<TaskCompletionResult | void>;
  onSkipTask?: (taskId: string, reason: string) => Promise<void>;
  /** Invoked after a drag-reschedule so the owner can refetch its snapshot. */
  onChanged?: () => void;
}

function fillFor(pct: number, total: number) {
  if (total === 0) return 'bg-white/10';
  if (pct === 100) return 'bg-amber-400/85';
  if (pct >= 50) return 'bg-emerald-400/75';
  if (pct > 0) return 'bg-emerald-800/70';
  return 'bg-white/10';
}

export function WeekView({ tasks, onCompleteTask, onSkipTask, onChanged }: WeekViewProps) {
  const supabase = createClient();
  const { goals } = useGoals();
  const { isMobile } = useVisualPreferences();
  const updateTaskInStore = useTaskStore((state) => state.updateTask);

  const [expanded, setExpanded] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const [isRescheduling, setIsRescheduling] = useState(false);

  // Monday-first, matching ScheduleBuilder. The previous implementation built
  // its keys with toISOString(), which is UTC and put the whole grid a day out
  // for anyone west of Greenwich.
  // The browser's date, not the server's: on the UTC server it can still be
  // yesterday in India, and a grid built from it would not hydrate. Until the
  // browser knows its date a placeholder is shown instead (below).
  const today = useClientToday();
  const weekStart = useMemo(() => startOfWeek(today ? parseISO(today) : new Date(0), { weekStartsOn: 1 }), [today]);

  const days = useMemo(
    () =>
      Array.from({ length: 7 }, (_, index) => {
        const date = addDays(weekStart, index);
        const key = format(date, 'yyyy-MM-dd');
        const dayTasks = tasks.filter((task) => task.scheduled_date === key);
        const completed = dayTasks.filter((task) => task.status === 'completed').length;
        return {
          date,
          key,
          tasks: dayTasks,
          completed,
          pct: dayTasks.length ? Math.round((completed / dayTasks.length) * 100) : 0,
        };
      }),
    [tasks, weekStart]
  );

  const expandedDay = days.find((day) => day.key === expanded) ?? null;

  /**
   * Desktop drag-to-reschedule. Written here rather than in useTasks because
   * the hook is shared with other packages; the store is still updated so any
   * mounted list reflects the move immediately.
   */
  const rescheduleTask = async (taskId: string, nextDate: string) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || task.scheduled_date === nextDate) return;

    setIsRescheduling(true);
    try {
      const user = await resolveUserFast(supabase);
      if (!user) throw new Error('You must be signed in to reschedule a task');

      const { error } = await supabase
        .from('tasks')
        .update({ scheduled_date: nextDate })
        .eq('id', taskId)
        .eq('user_id', user.id);

      if (error) throw error;

      updateTaskInStore(taskId, { scheduled_date: nextDate });
      onChanged?.();
      toast.success(`Moved to ${format(new Date(`${nextDate}T00:00:00`), 'EEEE')}`, {
        description: task.title,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not move that task');
    } finally {
      setIsRescheduling(false);
      setDragOverKey(null);
    }
  };

  if (!today) {
    return (
      <GlassCard className="p-5">
        <div className="h-44 animate-pulse rounded-xl bg-white/5" aria-hidden="true" />
      </GlassCard>
    );
  }

  return (
    <GlassCard className="p-5">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">Week overview</h2>
          <p className="text-xs text-white/50">
            {isMobile ? 'Tap a day to see its tasks' : 'Click a day to expand, drag a task to move it'}
          </p>
        </div>
        <span className="text-xs text-white/50">Completion heatmap</span>
      </div>

      <div className="grid grid-cols-7 gap-2">
        {days.map((day) => {
          const isToday = day.key === today;
          const isOpen = expanded === day.key;
          const isDropTarget = dragOverKey === day.key;

          return (
            <button
              key={day.key}
              type="button"
              onClick={() => setExpanded(isOpen ? null : day.key)}
              aria-expanded={isOpen}
              aria-label={`${format(day.date, 'EEEE')}: ${day.completed} of ${day.tasks.length} tasks complete`}
              onDragOver={
                isMobile
                  ? undefined
                  : (event) => {
                      event.preventDefault();
                      setDragOverKey(day.key);
                    }
              }
              onDragLeave={isMobile ? undefined : () => setDragOverKey(null)}
              onDrop={
                isMobile
                  ? undefined
                  : (event) => {
                      event.preventDefault();
                      const taskId = event.dataTransfer.getData('text/ascend-task-id');
                      if (taskId) void rescheduleTask(taskId, day.key);
                    }
              }
              className={`rounded-xl p-1 text-center transition-all ${
                isOpen ? 'bg-white/10' : 'hover:bg-white/5'
              } ${isDropTarget ? 'ring-2 ring-[#6C63FF]' : ''}`}
            >
              <div
                className={`mx-auto mb-2 aspect-square rounded-lg transition-colors ${fillFor(
                  day.pct,
                  day.tasks.length
                )} ${isToday ? 'ring-2 ring-white/60' : ''}`}
              />
              <p className="text-[10px] text-white/50">{format(day.date, 'EEE')}</p>
              <p className="text-xs font-medium text-white">{day.pct}%</p>
            </button>
          );
        })}
      </div>

      {expandedDay && (
        <div className="mt-5 border-t border-white/10 pt-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CalendarDays size={15} className="text-[#6C63FF]" />
              {format(expandedDay.date, 'EEEE, d MMM')}
            </div>
            <span className="text-xs text-white/50">
              {expandedDay.tasks.length > 0
                ? `${expandedDay.completed} of ${expandedDay.tasks.length} done`
                : 'Nothing scheduled'}
            </span>
          </div>

          {expandedDay.tasks.length === 0 ? (
            <p className="py-4 text-center text-sm text-white/50">
              No routines booked for this day yet.
            </p>
          ) : (
            <div className={`space-y-3 ${isRescheduling ? 'opacity-60' : ''}`}>
              {expandedDay.tasks.map((task) => {
                const goal = goals.find((item) => item.id === task.goal_id);
                const card = (
                  <TaskCard
                    task={task}
                    goalColor={goal?.color}
                    goalTitle={goal?.title}
                    onComplete={async () => {
                      if (!onCompleteTask) return;
                      return onCompleteTask(task.id);
                    }}
                    onSkip={async (reason) => {
                      if (!onSkipTask) return;
                      await onSkipTask(task.id, reason);
                    }}
                  />
                );

                if (isMobile) return <div key={task.id}>{card}</div>;

                return (
                  <div
                    key={task.id}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/ascend-task-id', task.id);
                      event.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragEnd={() => setDragOverKey(null)}
                    className="group relative cursor-grab active:cursor-grabbing"
                  >
                    <GripVertical
                      size={14}
                      className="pointer-events-none absolute -left-4 top-1/2 -translate-y-1/2 text-white/20 opacity-0 transition-opacity group-hover:opacity-100"
                    />
                    {card}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </GlassCard>
  );
}

export default WeekView;
