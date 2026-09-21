'use client';

import GlassCard from '@/components/ui/GlassCard';
import type { Task } from '@/types/tasks';

export function WeekView({ tasks }: { tasks: Task[] }) {
  const start = new Date(); start.setDate(start.getDate() - start.getDay());
  const days = Array.from({ length: 7 }, (_, index) => { const date = new Date(start); date.setDate(start.getDate() + index); return date; });
  return <GlassCard className="p-5"><div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-semibold">Week overview</h2><span className="text-xs text-white/50">Completion heatmap</span></div><div className="grid grid-cols-7 gap-2">{days.map((date) => {
    const key = date.toISOString().slice(0, 10); const dayTasks = tasks.filter((task) => task.scheduled_date === key); const completed = dayTasks.filter((task) => task.status === 'completed').length; const percent = dayTasks.length ? Math.round(completed / dayTasks.length * 100) : 0;
    const color = percent === 100 ? 'bg-amber-400/80' : percent >= 50 ? 'bg-emerald-400/70' : percent > 0 ? 'bg-emerald-900' : 'bg-white/10';
    return <div key={key} title={`${dayTasks.length} tasks · ${percent}% complete`} className="text-center"><div className={`mx-auto mb-2 aspect-square rounded-lg ${color} transition-colors`}><span className="sr-only">{percent}% complete</span></div><p className="text-[10px] text-white/50">{date.toLocaleDateString(undefined, { weekday: 'short' })}</p><p className="text-xs font-medium">{percent}%</p></div>;
  })}</div></GlassCard>;
}
