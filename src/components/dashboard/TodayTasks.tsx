'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Target, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import GlassCard from '@/components/ui/GlassCard';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';
import { TaskCard } from '@/components/goals/TaskCard';

export function TodayTasks() {
  const router = useRouter();
  const today = new Date().toISOString().slice(0, 10);
  const { goals } = useGoals();
  const { tasks, isLoading, createTask, completeTask, skipTask } = useTasks(undefined, today);
  const [title, setTitle] = useState('');
  const [goalId, setGoalId] = useState('');
  const [duration, setDuration] = useState('30');
  const [showAdd, setShowAdd] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const activeGoals = goals.filter((g) => g.status === 'active');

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
      toast.success('Task added to today\'s schedule!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create task');
    } finally {
      setIsSubmitting(false);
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
          onClick={() => {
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
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-[#6C63FF]/20 border border-[#6C63FF]/40 px-3 py-1.5 text-xs font-semibold text-[#6C63FF] hover:bg-[#6C63FF]/30 transition-all"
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
          <div className="flex flex-col sm:flex-row gap-2">
            <input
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
              className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white focus:border-[#6C63FF] focus:outline-none w-24"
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
              <span className="text-[11px] text-white/40">Press Add to place in today&apos;s list</span>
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
                className="rounded-xl bg-[#6C63FF] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#5B54E6] disabled:opacity-50 transition-all shadow-md shadow-[#6C63FF]/20"
              >
                {isSubmitting ? 'Adding...' : 'Add Task'}
              </button>
            </div>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="py-8 text-center text-sm text-white/50 animate-pulse">
          Loading your daily tasks...
        </div>
      ) : tasks.length > 0 ? (
        <div className="space-y-3">
          {tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              goalColor={goals.find((g) => g.id === task.goal_id)?.color}
              goalTitle={goals.find((g) => g.id === task.goal_id)?.title}
              onComplete={() => completeTask(task.id)}
              onSkip={(reason) => skipTask(task.id, reason)}
            />
          ))}
        </div>
      ) : (
        <div className="py-10 text-center space-y-3">
          <CheckCircle2 size={36} className="mx-auto text-white/20" />
          <p className="text-sm text-white/60">No tasks scheduled for today yet.</p>
          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setShowAdd(true);
                if (!goalId && activeGoals.length > 0) setGoalId(activeGoals[0].id);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/15 transition-all"
            >
              <Plus size={14} /> Quick Add Routine
            </button>
            <Link
              href="/goals/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C63FF]/20 border border-[#6C63FF]/40 px-3.5 py-1.5 text-xs font-medium text-[#6C63FF] hover:bg-[#6C63FF]/30 transition-all"
            >
              <Target size={14} /> Launch New Goal
            </Link>
          </div>
        </div>
      )}
    </GlassCard>
  );
}
