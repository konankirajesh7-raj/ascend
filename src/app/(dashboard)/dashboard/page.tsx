'use client';

import React, { Suspense, useMemo } from 'react';
import Link from 'next/link';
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
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useUser } from '@/lib/hooks/useUser';
import { Sparkles, ArrowRight, CheckCircle2 } from 'lucide-react';
import dynamic from 'next/dynamic';

const DashboardAmbient = dynamic(() => import('@/components/three/DashboardAmbient'), {
  ssr: false,
});

export default function DashboardPage() {
  const { user, isLoading } = useUser();
  const { tasks } = useProgressStats();

  const todayStr = new Date().toISOString().slice(0, 10);
  const todayTasks = useMemo(() => {
    return tasks.filter((t) => t.scheduled_date === todayStr);
  }, [tasks, todayStr]);

  const todayCompleted = useMemo(() => {
    return todayTasks.filter((t) => t.status === 'completed').length;
  }, [todayTasks]);

  const todayCompletionPct = useMemo(() => {
    if (todayTasks.length === 0) return 0;
    return Math.round((todayCompleted / todayTasks.length) * 100);
  }, [todayCompleted, todayTasks.length]);

  return (
    <PageTransition className="relative min-h-screen w-full pb-20 pt-6 px-4 md:px-8 max-w-7xl mx-auto flex flex-col gap-8">
      {/* 3D ambient background */}
      <div className="fixed inset-0 z-[-1] pointer-events-none">
        <Suspense fallback={null}>
          <DashboardAmbient />
        </Suspense>
      </div>

      {/* Greeting & AI Coach Banner */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight text-white">
            Welcome back,{' '}
            {isLoading ? (
              <span className="inline-block w-32 h-8 bg-white/10 rounded animate-pulse align-middle" />
            ) : (
              <GradientText from="#6C63FF" to="#00D4FF">
                {user?.user_metadata?.full_name?.split(' ')[0] || 'Achiever'}
              </GradientText>
            )}
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            Turn intention into daily execution. Your coach is keeping you honest.
          </p>
        </div>

        {/* AI Coach Teaser Card */}
        <Link
          href="/coach"
          className="group flex items-center gap-3 rounded-2xl border border-[#64FFDA]/30 bg-[#64FFDA]/10 px-4 py-2.5 backdrop-blur-md transition-all hover:bg-[#64FFDA]/20 hover:border-[#64FFDA]/50"
        >
          <div className="rounded-xl bg-[#64FFDA]/20 p-2 text-[#64FFDA]">
            <Sparkles size={18} />
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#64FFDA]">
              <span>Coach Insight</span>
              <ArrowRight size={12} className="group-hover:translate-x-1 transition-transform" />
            </div>
            <p className="text-xs text-white/80 line-clamp-1">
              {todayCompletionPct === 100 && todayTasks.length > 0
                ? 'Flawless execution today. Keep your momentum.'
                : todayTasks.length === 0
                ? 'No tasks scheduled yet. Launch a routine.'
                : `${todayCompleted} of ${todayTasks.length} done. Finish strong today.`}
            </p>
          </div>
        </Link>
      </header>

      {/* Top Stats Row (Levels, StreakFlame, Points, Completed) */}
      <section>
        <StatsOverview />
      </section>

      {/* Today's Focus Hero with 3D ProgressRing & Today's Tasks */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: 3D Today Progress Ring + Task Cards */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          {/* Today Overview Card with 3D Ring */}
          <GlassCard className="p-6 flex flex-col sm:flex-row items-center justify-between gap-6 border-l-4 border-l-[#6C63FF]">
            <div className="space-y-2 text-center sm:text-left">
              <span className="text-xs font-semibold uppercase tracking-wider text-purple-400">
                Today&apos;s Focus
              </span>
              <h2 className="text-2xl font-bold text-white">Daily Execution Ring</h2>
              <p className="text-xs text-white/60 max-w-sm">
                {todayTasks.length > 0
                  ? `You have completed ${todayCompleted} out of ${todayTasks.length} scheduled routines today.`
                  : 'Add routines to activate your daily progress torus.'}
              </p>
              <div className="pt-2 flex items-center gap-2 justify-center sm:justify-start text-xs font-medium text-emerald-400">
                <CheckCircle2 size={14} />
                <span>{todayCompletionPct}% Day Complete</span>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center">
              <ProgressRing3D
                percentage={todayCompletionPct}
                color="#6C63FF"
                size={140}
              />
            </div>
          </GlassCard>

          {/* Today Tasks List */}
          <TodayTasks />
        </div>

        {/* Right Col: Goal Progress & Weekly 7-Day Consistency Chart */}
        <div className="flex flex-col gap-6">
          <GoalProgress />
          <WeeklyChart />
        </div>
      </section>

      {/* Week Overview Heatmap */}
      <section>
        <WeekView tasks={tasks} />
      </section>

      {/* Bottom Grid: Quick Actions & Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 flex flex-col justify-start">
          <h2 className="text-xl font-bold text-white mb-4">Quick Actions</h2>
          <QuickActions />
        </div>
        <div>
          <h2 className="text-xl font-bold text-white mb-4">Recent Activity</h2>
          <RecentActivity />
        </div>
      </section>
    </PageTransition>
  );
}