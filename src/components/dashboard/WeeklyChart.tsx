'use client';

import { useMemo } from 'react';
import dynamic from 'next/dynamic';
import { format, parseISO, subDays, startOfDay } from 'date-fns';
import GlassCard from '@/components/ui/GlassCard';
import { useProgressStats } from '@/lib/hooks/useProgressStats';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';
import { useClientToday } from '@/lib/hooks/useClientToday';
import { heatmapColor, type HeatmapDay } from '@/components/dashboard/WeeklyHeatmap3D';
import type { Task } from '@/types/tasks';

// Three.js only loads when the viewer actually gets the 3D branch.
const WeeklyHeatmap3D = dynamic(() => import('@/components/dashboard/WeeklyHeatmap3D'), {
  ssr: false,
});

interface WeeklyChartProps {
  className?: string;
  /** Optional override; defaults to the caller-independent progress snapshot. */
  tasks?: Task[];
}

export function WeeklyChart({ className, tasks: tasksProp }: WeeklyChartProps) {
  // This used to call useTasks() unfiltered. On the dashboard that fought with
  // TodayTasks' date-filtered useTasks() over the same zustand task store and
  // both lists flickered. The progress snapshot is never filtered, so reading
  // it here leaves TodayTasks as the only writer to the task store.
  const { tasks: statsTasks } = useProgressStats();
  const tasks = tasksProp ?? statsTasks;
  const { mounted, isMobile, reducedMotion } = useVisualPreferences();

  // The week ends on the browser's today; the server (UTC) can be a day
  // behind India, so until the client knows its date every bar is blank.
  const today = useClientToday();

  const chartData = useMemo<HeatmapDay[]>(() => {
    if (!today) {
      return Array.from({ length: 7 }, (_, i) => ({ dateStr: `day-${i}`, dayName: '', total: 0, completed: 0, pct: 0 }));
    }
    return Array.from({ length: 7 }, (_, i) => {
      const day = subDays(startOfDay(parseISO(today)), 6 - i);
      const dateStr = format(day, 'yyyy-MM-dd');
      const dayTasks = tasks.filter((t) => t.scheduled_date === dateStr);
      const completed = dayTasks.filter((t) => t.status === 'completed').length;

      return {
        dateStr,
        dayName: format(day, 'EEE'),
        total: dayTasks.length,
        completed,
        pct: dayTasks.length > 0 ? Math.round((completed / dayTasks.length) * 100) : 0,
      };
    });
  }, [tasks, today]);

  const weekPct = useMemo(() => {
    const total = chartData.reduce((sum, day) => sum + day.total, 0);
    const completed = chartData.reduce((sum, day) => sum + day.completed, 0);
    return total > 0 ? Math.round((completed / total) * 100) : 0;
  }, [chartData]);

  const use3D = mounted && !reducedMotion && !isMobile;

  return (
    <GlassCard className={`p-5 ${className || ''}`}>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-white">7-Day Consistency</h3>
          <p className="text-xs text-white/50">Completion rate over the last week</p>
        </div>
        <span className="text-xs font-semibold text-emerald-400">{weekPct}% this week</span>
      </div>

      {use3D ? (
        <WeeklyHeatmap3D days={chartData} isMobile={isMobile} />
      ) : (
        <div className="flex h-32 items-end justify-between gap-2 pt-4">
          {chartData.map((item) => {
            const barHeight = Math.max(item.pct, 8);
            const barColor =
              item.pct >= 80
                ? 'from-amber-400 to-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.4)]'
                : item.pct >= 50
                ? 'from-emerald-400 to-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.3)]'
                : item.total > 0
                ? 'from-purple-500/70 to-purple-600/70'
                : 'from-white/10 to-white/10';

            return (
              <div
                key={item.dateStr}
                className="group relative flex h-full flex-1 flex-col items-center justify-end"
              >
                <div className="pointer-events-none absolute -top-9 z-20 hidden whitespace-nowrap rounded-md border border-white/20 bg-black/90 px-2 py-1 text-[10px] text-white shadow-lg group-hover:block">
                  {item.total > 0
                    ? `${item.completed}/${item.total} tasks (${item.pct}%)`
                    : 'No tasks scheduled'}
                </div>

                <div
                  className={`w-full rounded-t-lg bg-gradient-to-t ${barColor} transition-all duration-500 group-hover:brightness-125`}
                  style={{ height: `${barHeight}%` }}
                />

                <span className="mt-2 text-[10px] font-medium text-white/60">{item.dayName}</span>
                {/* Touch screens can't hover, so the tooltip above never shows
                    there; print the count under the bar instead. */}
                <span className="text-[9px] tabular-nums text-white/45 [@media(hover:hover)]:hidden">
                  {item.total > 0 ? `${item.completed}/${item.total}` : '–'}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="mt-4 flex items-center justify-center gap-3 border-t border-white/10 pt-3 text-[10px] text-white/45">
        {[
          { label: 'None', pct: 0, total: 0 },
          { label: 'Partial', pct: 20, total: 1 },
          { label: '50%+', pct: 60, total: 1 },
          { label: '80%+', pct: 90, total: 1 },
        ].map((entry) => (
          <span key={entry.label} className="flex items-center gap-1">
            <span
              className="inline-block h-2 w-2 rounded-sm"
              style={{ backgroundColor: heatmapColor(entry.pct, entry.total) }}
            />
            {entry.label}
          </span>
        ))}
      </div>
    </GlassCard>
  );
}

export default WeeklyChart;
