'use client';

import React, { useCallback, useMemo } from 'react';
import { format } from 'date-fns';
import PageTransition from '@/components/ui/PageTransition';
import GradientText from '@/components/ui/GradientText';
import GlassCard from '@/components/ui/GlassCard';
import ProgressRing3D from '@/components/three/ProgressRing3D';
import StatsOverview from '@/components/dashboard/StatsOverview';
import { TodayTasks } from '@/components/dashboard/TodayTasks';
import { GoalProgress } from '@/components/dashboard/GoalProgress';
import WeeklyChart from '@/components/dashboard/WeeklyChart';
import { QuickActions } from '@/components/dashboard/QuickActions';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import { WeekView } from '@/components/dashboard/WeekView';
import { CoachTeaser } from '@/components/dashboard/CoachTeaser';
import { QuickAddFab } from '@/components/dashboard/QuickAddFab';
import { TodayPlan } from '@/components/dashboard/TodayPlan';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useTasks } from '@/lib/hooks/useTasks';
import { useUser } from '@/lib/hooks/useUser';
import { useTaskStore, selectTasksForDate } from '@/stores/taskStore';
import { CheckCircle2 } from 'lucide-react';

export default function DashboardPage() {
  const { user, isLoading } = useUser();
  const { tasks: allTasks, refresh, applyCompletion } = useProgressStats();

  // Local calendar day. toISOString() is UTC and rolled the dashboard over to
  // "tomorrow" in the evening for anyone west of Greenwich.
  const todayStr = format(new Date(), 'yyyy-MM-dd');

  // Same filter TodayTasks uses, so the two share one fetch and one store slice
  // instead of overwriting each other. Reading the store directly is what makes
  // the ring move the instant a card is ticked off.
  const { completeTask, skipTask } = useTasks(undefined, todayStr);
  const storeTasks = useTaskStore((state) => state.tasks);

  const todayTasks = useMemo(
    () => selectTasksForDate(storeTasks, todayStr),
    [storeTasks, todayStr]
  );

  const todayCompleted = useMemo(
    () => todayTasks.filter((t) => t.status === 'completed').length,
    [todayTasks]
  );

  const todayCompletionPct = useMemo(() => {
    if (todayTasks.length === 0) return 0;
    return Math.round((todayCompleted / todayTasks.length) * 100);
  }, [todayCompleted, todayTasks.length]);

  const handleComplete = useCallback(
    async (taskId: string) => {
      const result = await completeTask(taskId);
      // The RPC already returned the new totals — fold them in rather than
      // firing another round of queries.
      applyCompletion(taskId, result);
      return result;
    },
    [completeTask, applyCompletion]
  );

  const handleSkip = useCallback(
    async (taskId: string, reason: string) => {
      await skipTask(taskId, reason);
      await refresh();
    },
    [skipTask, refresh]
  );

  return (
    <PageTransition className="relative mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-8 px-4 pb-20 pt-6 md:px-8">
      {/* Greeting & AI Coach Banner */}
      <header className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            Welcome back,{' '}
            {isLoading ? (
              <span className="inline-block h-8 w-32 animate-pulse rounded bg-white/10 align-middle" />
            ) : (
              <GradientText from="#6C63FF" to="#00D4FF">
                {user?.user_metadata?.full_name?.split(' ')[0] || 'Achiever'}
              </GradientText>
            )}
          </h1>
          <p className="mt-1 text-sm text-gray-400">
            Turn intention into daily execution. Your coach is keeping you honest.
          </p>
        </div>

        <CoachTeaser completed={todayCompleted} total={todayTasks.length} />
      </header>

      {/* The day at a glance: headline, close deadlines, slipped tasks, free time */}
      <TodayPlan />

      {/* Stats panel: level, streak, XP, completion, weekly consistency, badges */}
      <section>
        <StatsOverview />
      </section>

      {/* Today's Focus Hero with 3D ProgressRing & Today's Tasks */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col gap-6 lg:col-span-2">
          <GlassCard className="flex flex-col items-center justify-between gap-6 border-l-4 border-l-[#6C63FF] p-6 sm:flex-row">
            <div className="space-y-2 text-center sm:text-left">
              <span className="text-xs font-semibold uppercase tracking-wider text-purple-400">
                Today&apos;s Focus
              </span>
              <h2 className="text-2xl font-bold text-white">Daily Execution Ring</h2>
              <p className="max-w-sm text-xs text-white/60">
                {todayTasks.length > 0
                  ? `You have completed ${todayCompleted} out of ${todayTasks.length} scheduled routines today.`
                  : 'Add routines to activate your daily progress torus.'}
              </p>
              <div className="flex items-center justify-center gap-2 pt-2 text-xs font-medium text-emerald-400 sm:justify-start">
                <CheckCircle2 size={14} />
                <span>{todayCompletionPct}% Day Complete</span>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center">
              <ProgressRing3D percentage={todayCompletionPct} color="#6C63FF" size={140} />
            </div>
          </GlassCard>

          <TodayTasks onTaskCompleted={applyCompletion} onTaskChanged={refresh} />
        </div>

        <div className="flex flex-col gap-6">
          <GoalProgress />
          <WeeklyChart />
        </div>
      </section>

      {/* Week Overview Heatmap */}
      <section>
        <WeekView
          tasks={allTasks}
          onCompleteTask={handleComplete}
          onSkipTask={handleSkip}
          onChanged={refresh}
        />
      </section>

      {/* Bottom Grid: Quick Actions & Recent Activity */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="flex flex-col justify-start lg:col-span-2">
          <h2 className="mb-4 text-xl font-bold text-white">Quick Actions</h2>
          <QuickActions />
        </div>
        <div>
          <h2 className="mb-4 text-xl font-bold text-white">Recent Activity</h2>
          <RecentActivity />
        </div>
      </section>

      <QuickAddFab />
    </PageTransition>
  );
}
