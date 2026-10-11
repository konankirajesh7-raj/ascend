'use client';

import { useMemo } from 'react';
import { CheckCircle2 } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import { useGoals } from '@/lib/hooks/useGoals';
import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { TaskCard } from '@/components/goals/TaskCard';
import { selectTasksForDate } from '@/stores/taskStore';
import type { Task } from '@/types/tasks';

interface TodayTasksProps {
  tasks: Task[];
  isLoading: boolean;
  completeTask: (taskId: string) => Promise<TaskCompletionResult>;
  skipTask: (taskId: string, reason: string) => Promise<void>;
  onTaskCompleted?: (taskId: string, result: TaskCompletionResult) => void;
  onTaskChanged?: () => void;
}

export function TodayTasks({ tasks, isLoading, completeTask, skipTask, onTaskCompleted, onTaskChanged }: TodayTasksProps) {
  const today = useClientToday();
  const { goals } = useGoals();
  const todayTasks = useMemo(
    () => (today ? selectTasksForDate(tasks, today) : []),
    [tasks, today],
  );
  const untimedTasks = todayTasks.filter((task) => !task.scheduled_time && task.status !== 'skipped');

  const renderTask = (task: (typeof todayTasks)[number]) => {
    const goal = goals.find((item) => item.id === task.goal_id);
    return (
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
    );
  };

  return (
    <div className="space-y-4">
      <section aria-labelledby="untimed-tasks-heading">
        <GlassCard className="p-5">
          <div className="mb-4 flex items-center gap-2">
            <CheckCircle2 size={17} className="text-success-ink" />
            <div>
              <h2 id="untimed-tasks-heading" className="text-lg font-semibold text-fg">Tasks without a time</h2>
              <p className="text-xs text-muted">Pick these up whenever you have a window</p>
            </div>
          </div>
          {isLoading || !today ? (
            <div className="h-16 animate-pulse rounded-xl bg-surface-2" aria-label="Loading tasks" />
          ) : untimedTasks.length ? (
            <div className="space-y-3">{untimedTasks.map((task) => <div key={task.id}>{renderTask(task)}</div>)}</div>
          ) : (
            <p className="rounded-xl bg-surface-2 px-4 py-5 text-sm text-muted">
              {todayTasks.length ? 'All untimed tasks are complete.' : 'Nothing else is planned for today.'}
            </p>
          )}
        </GlassCard>
      </section>
    </div>
  );
}

export default TodayTasks;
