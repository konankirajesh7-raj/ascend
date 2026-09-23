'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { format } from 'date-fns';
import { Plus, Target, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import GlassCard from '@/components/ui/GlassCard';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks, type TaskCompletionResult } from '@/lib/hooks/useTasks';
import { TaskCard } from '@/components/goals/TaskCard';
import { onQuickAdd } from '@/components/dashboard/QuickAddFab';
import { selectTasksForDate } from '@/stores/taskStore';

interface TodayTasksProps {
  /**
   * Receives the authoritative numbers `complete_task` returned, so the owner
   * can settle its stats without a second round-trip.
   */
  onTaskCompleted?: (taskId: string, result: TaskCompletionResult) => void;
  /** Called after a create or skip, which have no result payload to fold in. */
  onTaskChanged?: () => void;
}

export function TodayTasks({ onTaskCompleted, onTaskChanged }: TodayTasksProps) {
  const router = useRouter();
  // date-fns formats in local time; toISOString() is UTC and put the whole list
  // on the wrong day for anyone with a negative offset late in the evening.
  const today = format(new Date(), 'yyyy-MM-dd');
  const { goals } = useGoals();
  const { tasks, isLoading, createTask, completeTask, skipTask } = useTasks(undefined, today);
  const [title, setTitle] = useState('');
  const [goalId, setGoalId] = useState('');
  const [duration, setDuration] = useState('30');
  const [showAdd, setShowAdd] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  const activeGoals = useMemo(() => goals.filter((g) => g.status === 'active'), [goals]);

  // The task store is shared, so filter to this component's own scope rather
  // than trusting that nothing else wrote to it.
  const todayTasks = useMemo(() => selectTasksForDate(tasks, today), [tasks, today]);

  useEffect(() => {
    return onQuickAdd(() => {
      setShowAdd(true);
      setGoalId((current) => current || activeGoals[0]?.id || '');
      window.setTimeout(() => titleRef.current?.focus(), 80);
    });
  }, [activeGoals]);

  const addTask = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!title.trim()) {
      toast.error('Please enter a routine title');
      return;
    }
    if (!goalId) {
      toast.error('Please choose a goal to anchor this routine');
      return;
    }

    setIsSubmitting(true);
    try {
      await createTask({
        goal_id: goalId,
        title: title.trim(),
        description: null,
        scheduled_date: today,
        scheduled_time: null,
        duration_minutes: Number(duration) || 30,
        recurrence: 'once',
        recurrence_config: null,
      });
      setTitle('');
      setShowAdd(false);
      onTaskChanged?.();
      toast.success('Task added to today\'s schedule!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setIsSubmitting(false);
    }
  };

  const openAddForm = () => {
    if (activeGoals.length === 0) {
      toast.info('Create a goal first to attach tasks to', {
        action: {
          label: 'New Goal',
          onClick: () => {
            router.push('/goals/new');
          },
        },
      });
    }
    setShowAdd((prev) => !prev);
    if (!goalId && activeGoals.length > 0) {
      setGoalId(activeGoals[0].id);
    }
  };

  return (
    <GlassCard id="today-tasks" className="p-6">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white">Today&apos;s Routines</h2>
          <p className="text-xs text-white/50">Scheduled action blocks for today</p>
        </div>

        <button
          type="button"
          onClick={openAddForm}
          className="inline-flex items-center gap-1 rounded-xl border border-[#6C63FF]/40 bg-[#6C63FF]/20 px-3 py-1.5 text-xs font-semibold text-[#6C63FF] transition-all hover:bg-[#6C63FF]/30"
        >
          <Plus size={14} />
          <span>{showAdd ? 'Close' : 'Quick Add'}</span>
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={addTask}
          className="mb-5 flex flex-col gap-2.5 rounded-xl border border-white/10 bg-white/5 p-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={titleRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What routine are you committing to?"
              className="flex-1 rounded-xl border border-white/10 bg-black/40 px-3.5 py-2 text-sm text-white placeholder:text-white/40 focus:border-[#6C63FF] focus:outline-none"
              autoFocus
            />

            <select
              value={goalId}
              onChange={(e) => setGoalId(e.target.value)}
              className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#6C63FF] focus:outline-none"
            >
              {activeGoals.length === 0 ? (
                <option value="">No active goals available</option>
              ) : (
                <>
                  <option value="">Select Goal</option>
                  {activeGoals.map((goal) => (
                    <option key={goal.id} value={goal.id}>
                      {goal.title}
                    </option>
                  ))}
                </>
              )}
            </select>

            <select
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-24 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#6C63FF] focus:outline-none"
            >
              <option value="15">15m</option>
              <option value="30">30m</option>
              <option value="45">45m</option>
              <option value="60">60m</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-1">
            {activeGoals.length === 0 ? (
              <Link href="/goals/new" className="text-xs text-[#A855F7] hover:underline">
                + Create a goal first to link tasks
              </Link>
            ) : (
              <span className="text-[11px] text-white/40">
                Press Add to place in today&apos;s list
              </span>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-xl px-3 py-1.5 text-xs text-white/50 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-xl bg-[#6C63FF] px-4 py-1.5 text-xs font-semibold text-white shadow-md shadow-[#6C63FF]/20 transition-all hover:bg-[#5B54E6] disabled:opacity-50"
              >
                {isSubmitting ? 'Adding...' : 'Add Task'}
              </button>
            </div>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="animate-pulse py-8 text-center text-sm text-white/50">
          Loading your daily tasks...
        </div>
      ) : todayTasks.length > 0 ? (
        <div className="space-y-3">
          {todayTasks.map((task) => {
            const goal = goals.find((g) => g.id === task.goal_id);
            return (
              <TaskCard
                key={task.id}
                task={task}
                goalColor={goal?.color}
                goalTitle={goal?.title}
                onComplete={async () => {
                  // The RPC result carries the authoritative points, streak and
                  // level, so the card can celebrate without a second round-trip.
                  const result = await completeTask(task.id);
                  onTaskCompleted?.(task.id, result);
                  return result;
                }}
                onSkip={async (reason) => {
                  await skipTask(task.id, reason);
                  onTaskChanged?.();
                }}
              />
            );
          })}
        </div>
      ) : (
        <div className="space-y-3 py-10 text-center">
          <CheckCircle2 size={36} className="mx-auto text-white/20" />
          <p className="text-sm text-white/60">No tasks scheduled for today yet.</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setShowAdd(true);
                if (!goalId && activeGoals.length > 0) setGoalId(activeGoals[0].id);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white transition-all hover:bg-white/15"
            >
              <Plus size={14} /> Quick Add Routine
            </button>
            <Link
              href="/goals/new"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#6C63FF]/40 bg-[#6C63FF]/20 px-3.5 py-1.5 text-xs font-medium text-[#6C63FF] transition-all hover:bg-[#6C63FF]/30"
            >
              <Target size={14} /> Launch New Goal
            </Link>
          </div>
        </div>
      )}
    </GlassCard>
  );
}

export default TodayTasks;
