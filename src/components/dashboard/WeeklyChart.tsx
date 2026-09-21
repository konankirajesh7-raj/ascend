'use client';

import { useMemo } from 'react';
import GlassCard from '@/components/ui/GlassCard';
import { useTasks } from '@/lib/hooks/useTasks';
import { format, subDays, startOfDay } from 'date-fns';

interface WeeklyChartProps {
  className?: string;
}

export function WeeklyChart({ className }: WeeklyChartProps) {
  const { tasks } = useTasks();

  const chartData = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = subDays(startOfDay(new Date()), 6 - i);
      const dateStr = format(d, 'yyyy-MM-dd');
      const dayTasks = tasks.filter((t) => t.scheduled_date === dateStr);
      const completed = dayTasks.filter((t) => t.status === 'completed').length;
      const pct = dayTasks.length > 0 ? Math.round((completed / dayTasks.length) * 100) : 0;

      return {
        dateStr,
        dayName: format(d, 'EEE'),
        dayNumber: format(d, 'd'),
        total: dayTasks.length,
        completed,
        pct: dayTasks.length === 0 ? 0 : pct,
      };
    });

    return days;
  }, [tasks]);

  return (
    <GlassCard className={`p-5 ${className || ''}`}>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-semibold text-white">7-Day Consistency</h3>
          <p className="text-xs text-white/50">Completion rate over the last week</p>
        </div>
        <span className="text-xs text-emerald-400 font-semibold">Live metrics</span>
      </div>

      <div className="flex h-32 items-end justify-between gap-2 pt-4">
        {chartData.map((item, idx) => {
          // Dynamic gradient based on percentage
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
              key={idx}
              className="group relative flex flex-1 flex-col items-center h-full justify-end"
            >
              {/* Tooltip on hover */}
              <div className="absolute -top-9 z-20 hidden rounded-md bg-black/90 px-2 py-1 text-[10px] text-white whitespace-nowrap group-hover:block border border-white/20 pointer-events-none shadow-lg">
                {item.total > 0
                  ? `${item.completed}/${item.total} tasks (${item.pct}%)`
                  : 'No tasks scheduled'}
              </div>

              {/* Glowing Bar */}
              <div
                className={`w-full rounded-t-lg bg-gradient-to-t ${barColor} transition-all duration-500 group-hover:brightness-125`}
                style={{ height: `${barHeight}%` }}
              />

              {/* Day label */}
              <span className="mt-2 text-[10px] font-medium text-white/60">
                {item.dayName}
              </span>
            </div>
          );
        })}
      </div>
    </GlassCard>
  );
}

export default WeeklyChart;
