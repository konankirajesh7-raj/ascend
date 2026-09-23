'use client';

import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import { useState } from 'react';
import { format, addDays, startOfWeek, isSameDay } from 'date-fns';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import TaskCard from '@/components/goals/TaskCard';
import type { Task } from '@/types/tasks';
import type { Goal } from '@/types/goals';

interface ScheduleBuilderProps {
  tasks: Task[];
  goals: Goal[];
  onCompleteTask: (taskId: string) => Promise<TaskCompletionResult | void>;
  onSkipTask: (taskId: string, reason: string) => Promise<void>;
}

export function ScheduleBuilder({
  tasks,
  goals,
  onCompleteTask,
  onSkipTask,
}: ScheduleBuilderProps) {
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [weekStart, setWeekStart] = useState<Date>(startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [viewMode, setViewMode] = useState<'week' | 'day'>('week');

  const daysOfWeek = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const goalMap = new Map(goals.map((g) => [g.id, g]));

  const getTasksForDate = (date: Date) => {
    const dateStr = format(date, 'yyyy-MM-dd');
    return tasks.filter((t) => t.scheduled_date === dateStr);
  };

  const selectedDateTasks = getTasksForDate(selectedDate);

  const prevWeek = () => setWeekStart(addDays(weekStart, -7));
  const nextWeek = () => setWeekStart(addDays(weekStart, 7));

  return (
    <div className="space-y-6">
      {/* View Switcher & Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={prevWeek}
            aria-label="Previous week"
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/70 hover:bg-white/10 hover:text-white"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="text-sm font-semibold text-white px-2">
            {format(weekStart, 'MMM d')} – {format(addDays(weekStart, 6), 'MMM d, yyyy')}
          </span>
          <button
            type="button"
            onClick={nextWeek}
            aria-label="Next week"
            className="rounded-xl border border-white/10 bg-white/5 p-2 text-white/70 hover:bg-white/10 hover:text-white"
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
          <button
            type="button"
            onClick={() => setViewMode('week')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold ${
              viewMode === 'week' ? 'bg-primary text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            Week Grid
          </button>
          <button
            type="button"
            onClick={() => setViewMode('day')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold ${
              viewMode === 'day' ? 'bg-primary text-white' : 'text-white/60 hover:text-white'
            }`}
          >
            Day Timeline
          </button>
        </div>
      </div>

      {/* Week Selector Ribbon */}
      <div className="grid grid-cols-7 gap-1.5 md:gap-3">
        {daysOfWeek.map((day) => {
          const isSelected = isSameDay(day, selectedDate);
          const isToday = isSameDay(day, new Date());
          const count = getTasksForDate(day).length;

          return (
            <button
              key={day.toISOString()}
              type="button"
              onClick={() => {
                setSelectedDate(day);
                if (viewMode === 'week') setViewMode('day');
              }}
              className={`flex flex-col items-center rounded-2xl p-2.5 md:p-3 transition-all ${
                isSelected
                  ? 'border-2 border-primary bg-primary/20 text-white shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                  : 'border border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:bg-white/10'
              }`}
            >
              <span className="text-[10px] uppercase tracking-wider opacity-60">
                {format(day, 'EEE')}
              </span>
              <span className={`text-base md:text-lg font-bold my-0.5 ${isToday ? 'text-[#64FFDA]' : ''}`}>
                {format(day, 'd')}
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                  count > 0 ? 'bg-white/20 text-white font-medium' : 'opacity-40'
                }`}
              >
                {count} {count === 1 ? 'task' : 'tasks'}
              </span>
            </button>
          );
        })}
      </div>

      {/* View Content */}
      {viewMode === 'week' ? (
        <div className="grid gap-4 md:grid-cols-7">
          {daysOfWeek.map((day) => {
            const dayTasks = getTasksForDate(day);
            return (
              <GlassCard key={day.toISOString()} className="p-3 min-h-[160px] flex flex-col">
                <p className="text-xs font-semibold text-white/70 mb-2 border-b border-white/10 pb-1">
                  {format(day, 'EEE, MMM d')}
                </p>
                <div className="space-y-1.5 flex-1 overflow-y-auto">
                  {dayTasks.map((t) => {
                    const goal = goalMap.get(t.goal_id);
                    return (
                      <div
                        key={t.id}
                        className="rounded-lg p-2 text-xs text-white/90 bg-white/5 border border-white/10"
                        style={{ borderLeftColor: goal?.color || '#A855F7', borderLeftWidth: 3 }}
                      >
                        <p className="font-medium truncate">{t.title}</p>
                        <p className="text-[10px] text-white/50">{t.scheduled_time || 'Anytime'}</p>
                      </div>
                    );
                  })}
                  {dayTasks.length === 0 && (
                    <p className="text-[11px] text-white/30 italic text-center py-4">No tasks</p>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      ) : (
        /* Day Timeline View */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-white">
              Schedule for {format(selectedDate, 'EEEE, MMMM d, yyyy')}
            </h3>
            <span className="text-xs text-white/50">{selectedDateTasks.length} tasks planned</span>
          </div>

          {selectedDateTasks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/10 p-12 text-center text-white/50">
              <CalendarIcon className="mx-auto mb-2 opacity-30" size={36} />
              <p>No tasks scheduled for this day.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedDateTasks.map((task) => {
                const goal = goalMap.get(task.goal_id);
                return (
                  <TaskCard
                    key={task.id}
                    task={task}
                    goalColor={goal?.color}
                    goalTitle={goal?.title}
                    onComplete={() => onCompleteTask(task.id)}
                    onSkip={(reason) => onSkipTask(task.id, reason)}
                  />
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ScheduleBuilder;
