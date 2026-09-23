'use client';

import { useCallback, useMemo } from 'react';
import { format, subDays } from 'date-fns';
import { Trophy, Flame, CheckCircle2, TrendingUp, Calendar } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import ProgressBar from '@/components/ui/ProgressBar';
import AnimatedCounter from '@/components/ui/AnimatedCounter';
import GradientText from '@/components/ui/GradientText';
import { WeekView } from '@/components/dashboard/WeekView';
import WeeklyChart from '@/components/dashboard/WeeklyChart';
import ScheduleBuilder from '@/components/goals/ScheduleBuilder';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';
import { getLevelForPoints, getProgressToNextLevel } from '@/lib/utils/levels';

export default function ProgressPage() {
  const { stats, tasks: statsTasks, isLoading, error, refresh, applyCompletion } = useProgressStats();
  const { goals } = useGoals();
  const { tasks, completeTask, skipTask } = useTasks();

  // The last seven scheduled days — the number the plan's "weekly consistency"
  // actually means, as opposed to an all-time rate that barely moves.
  const weekly = useMemo(() => {
    const from = format(subDays(new Date(), 6), 'yyyy-MM-dd');
    const to = format(new Date(), 'yyyy-MM-dd');
    const weekTasks = statsTasks.filter(
      (task) => task.scheduled_date >= from && task.scheduled_date <= to
    );
    const completed = weekTasks.filter((task) => task.status === 'completed').length;
    return {
      total: weekTasks.length,
      completed,
      pct: weekTasks.length > 0 ? Math.round((completed / weekTasks.length) * 100) : 0,
    };
  }, [statsTasks]);

  const handleComplete = useCallback(
    async (taskId: string) => {
      const result = await completeTask(taskId);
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

  if (isLoading) {
    return <div className="py-12 text-center text-sm text-white/50">Loading progress data...</div>;
  }

  if (error) {
    return (
      <div className="py-12 text-center text-sm text-red-300">
        We couldn&apos;t load your progress. Please refresh and try again.
      </div>
    );
  }

  const levelInfo = getLevelForPoints(stats.totalPoints);
  const nextLevelProgress = getProgressToNextLevel(stats.totalPoints);

  return (
    <main className="space-y-8 pb-20">
      <header>
        <h1 className="text-3xl font-extrabold text-white">
          <GradientText from="#F59E0B" to="#10B981">
            Progress &amp; Performance
          </GradientText>
        </h1>
        <p className="mt-1 text-sm text-white/60">
          Compounding daily routines into measurable, long-term mastery.
        </p>
      </header>

      {/* KPI Cards Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <GlassCard className="p-5">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-purple-400">
            <Trophy size={14} /> Total XP
          </div>
          <p className="text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.totalPoints} />
          </p>
          <p className="mt-1 text-xs text-white/50">+{stats.weeklyPoints} this week</p>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-400">
            <Flame size={14} /> Longest Streak
          </div>
          <p className="text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.longestStreak} />
            <span className="ml-1 text-sm font-normal text-white/60">days</span>
          </p>
          <p className="mt-1 text-xs text-white/50">Current: {stats.currentStreak} days</p>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400">
            <CheckCircle2 size={14} /> Tasks Completed
          </div>
          <p className="text-3xl font-extrabold text-white">
            <AnimatedCounter value={stats.tasksCompleted} />
          </p>
          <p className="mt-1 text-xs text-white/50">Out of {stats.tasksTotal} planned</p>
        </GlassCard>

        <GlassCard className="p-5">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-400">
            <TrendingUp size={14} /> Consistency
          </div>
          <p className="text-3xl font-extrabold text-white">{weekly.pct}%</p>
          <p className="mt-1 text-xs text-white/50">
            {weekly.total > 0
              ? `${weekly.completed} of ${weekly.total} tasks this week · ${
                  stats.tasksTotal > 0
                    ? Math.round((stats.tasksCompleted / stats.tasksTotal) * 100)
                    : 0
                }% all-time`
              : 'Nothing scheduled in the last 7 days'}
          </p>
        </GlassCard>
      </div>

      {/* Level Banner */}
      <GlassCard className="p-6 md:p-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-white/50">
                Level {stats.currentLevel}
              </span>
              <span
                className="rounded-full px-2 py-0.5 text-xs font-bold uppercase tracking-wider"
                style={{ backgroundColor: `${levelInfo.color}33`, color: levelInfo.color }}
              >
                {levelInfo.name}
              </span>
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white md:text-3xl">Path to Next Rank</h2>
            <p className="mt-1 text-xs text-white/60">
              {nextLevelProgress.needed > 0
                ? `Earn ${nextLevelProgress.needed - nextLevelProgress.current} more XP to reach the next tier.`
                : 'Top tier reached. Everything from here is maintenance.'}
            </p>
          </div>

          <div className="text-right">
            <span className="text-2xl font-bold text-white">{nextLevelProgress.percentage}%</span>
          </div>
        </div>

        <div className="mt-5">
          <ProgressBar value={nextLevelProgress.percentage} color={levelInfo.color} showLabel />
        </div>
      </GlassCard>

      {/* 7-Day Consistency Bar Chart & Heatmap */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <WeeklyChart />
        <WeekView
          tasks={statsTasks}
          onCompleteTask={handleComplete}
          onSkipTask={handleSkip}
          onChanged={refresh}
        />
      </div>

      {/* Interactive Week/Day Schedule Builder */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 text-xl font-bold text-white">
          <Calendar size={20} className="text-[#6C63FF]" />
          <h2>Schedule Timeline</h2>
        </div>
        <ScheduleBuilder
          tasks={tasks}
          goals={goals}
          onCompleteTask={handleComplete}
          onSkipTask={handleSkip}
        />
      </div>
    </main>
  );
}
