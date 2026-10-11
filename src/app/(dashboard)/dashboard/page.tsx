'use client';

import { useCallback } from 'react';
import { format, parseISO } from 'date-fns';
import PageTransition from '@/components/ui/PageTransition';
import GradientText from '@/components/ui/GradientText';
import { TodayPlan } from '@/components/dashboard/TodayPlan';
import { TodayTasks } from '@/components/dashboard/TodayTasks';
import { QuickAddFab } from '@/components/dashboard/QuickAddFab';
import SetupChecklist from '@/components/today/SetupChecklist';
import TodayTour from '@/components/today/TodayTour';
import TodayStats from '@/components/today/TodayStats';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useTasks } from '@/lib/hooks/useTasks';
import { useUser } from '@/lib/hooks/useUser';
import { useClientToday } from '@/lib/hooks/useClientToday';
import type { TaskCompletionResult } from '@/lib/hooks/useTasks';

export default function DashboardPage() {
  const { user, isLoading: userLoading } = useUser();
  const { refresh, applyCompletion } = useProgressStats();
  const today = useClientToday();
  const taskState = useTasks(undefined, today ?? '');

  const handleTaskCompleted = useCallback(
    (taskId: string, result: TaskCompletionResult) => applyCompletion(taskId, result),
    [applyCompletion],
  );
  const handleTaskChanged = useCallback(() => {
    void refresh();
  }, [refresh]);

  const firstName = user?.user_metadata?.full_name?.split(' ')[0] || 'Achiever';

  return (
    <PageTransition className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-5 px-4 pb-24 pt-6 md:px-8">
      <div data-tour="today-overview" className="space-y-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary-ink">
              {today ? format(parseISO(today), 'EEEE, MMMM d') : 'Your day'}
            </p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-fg md:text-4xl">
              Today{userLoading ? '' : `, `}
              {!userLoading && <GradientText>{firstName}</GradientText>}
            </h1>
          </div>
        </header>
        <TodayPlan
          tasks={taskState.tasks}
          completeTask={taskState.completeTask}
          skipTask={taskState.skipTask}
          onTaskCompleted={handleTaskCompleted}
          onTaskChanged={handleTaskChanged}
        />
      </div>

      <SetupChecklist />

      <TodayTasks
        tasks={taskState.tasks}
        isLoading={taskState.isLoading}
        completeTask={taskState.completeTask}
        skipTask={taskState.skipTask}
        onTaskCompleted={handleTaskCompleted}
        onTaskChanged={handleTaskChanged}
      />

      <TodayStats />

      <QuickAddFab />
      <TodayTour />
    </PageTransition>
  );
}
