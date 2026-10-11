'use client';

import { useCallback, useMemo } from 'react';
import { Calendar } from 'lucide-react';
import { format, subDays } from 'date-fns';
import GlassCard from '@/components/ui/GlassCard';
import GradientText from '@/components/ui/GradientText';
import ProgressRing3D from '@/components/three/ProgressRing3D';
import StatsOverview from '@/components/dashboard/StatsOverview';
import WeeklyChart from '@/components/dashboard/WeeklyChart';
import { WeekView } from '@/components/dashboard/WeekView';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import AttendanceSummary from '@/components/attendance/AttendanceSummary';
import ScheduleBuilder from '@/components/goals/ScheduleBuilder';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';

export default function ProgressPage() {
  const { stats, tasks: statsTasks, isLoading, error, refresh, applyCompletion } = useProgressStats();
  const { goals } = useGoals();
  const { tasks, completeTask, skipTask } = useTasks();

  const weekly = useMemo(() => {
    const from = format(subDays(new Date(), 6), 'yyyy-MM-dd');
    const to = format(new Date(), 'yyyy-MM-dd');
    const weekTasks = statsTasks.filter((task) => task.scheduled_date >= from && task.scheduled_date <= to);
    const completed = weekTasks.filter((task) => task.status === 'completed').length;
    return {
      total: weekTasks.length,
      completed,
      pct: weekTasks.length ? Math.round((completed / weekTasks.length) * 100) : 0,
    };
  }, [statsTasks]);

  const handleComplete = useCallback(
    async (taskId: string) => {
      const result = await completeTask(taskId);
      applyCompletion(taskId, result);
      return result;
    },
    [completeTask, applyCompletion],
  );
  const handleSkip = useCallback(
    async (taskId: string, reason: string) => {
      await skipTask(taskId, reason);
      await refresh();
    },
    [skipTask, refresh],
  );

  if (isLoading) return <div className="py-12 text-center text-sm text-muted">Loading progress data...</div>;
  if (error) return <div className="py-12 text-center text-sm text-danger-ink">We couldn&apos;t load your progress. Please refresh and try again.</div>;

  const allTimeCompletion = stats.tasksTotal ? Math.round((stats.tasksCompleted / stats.tasksTotal) * 100) : 0;

  return (
    <main className="space-y-8 pb-20">
      <header>
        <h1 className="text-3xl font-extrabold text-fg"><GradientText>Progress &amp; Performance</GradientText></h1>
        <p className="mt-1 text-sm text-muted">Compounding daily routines into measurable, long-term mastery.</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_240px]">
        <StatsOverview />
        <GlassCard className="flex flex-col items-center justify-center p-5 text-center">
          <p className="text-sm font-semibold text-fg">All-time completion</p>
          <ProgressRing3D percentage={allTimeCompletion} size={150} />
          <p className="text-xs text-muted">{stats.tasksCompleted} of {stats.tasksTotal} planned tasks</p>
        </GlassCard>
      </div>

      <AttendanceSummary />

      <section aria-label="Weekly progress" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <WeeklyChart tasks={statsTasks} />
        <WeekView tasks={statsTasks} onCompleteTask={handleComplete} onSkipTask={handleSkip} onChanged={refresh} />
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="space-y-4 lg:col-span-2">
          <div className="flex items-center gap-2 text-xl font-bold text-fg">
            <Calendar size={20} className="text-primary-ink" />
            <h2>Schedule timeline</h2>
            <span className="ml-auto text-xs font-normal text-muted">
              {weekly.total ? `${weekly.completed}/${weekly.total} this week` : 'No tasks this week'}
            </span>
          </div>
          <ScheduleBuilder tasks={tasks} goals={goals} onCompleteTask={handleComplete} onSkipTask={handleSkip} />
        </section>
        <RecentActivity />
      </div>
    </main>
  );
}
