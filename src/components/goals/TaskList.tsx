'use client';

import type { TaskCompletionResult } from '@/lib/hooks/useTasks';
import { useState } from 'react';
import { CheckCircle2, Clock, Plus } from 'lucide-react';
import TaskCard from '@/components/goals/TaskCard';
import type { Task } from '@/types/tasks';

interface TaskListProps {
  tasks: Task[];
  goalColor?: string;
  goalTitle?: string;
  onCompleteTask: (taskId: string) => Promise<TaskCompletionResult | void>;
  onSkipTask: (taskId: string, reason: string) => Promise<void>;
  onQuickAdd?: (title: string, duration: number) => Promise<void>;
  isLoading?: boolean;
}

export function TaskList({
  tasks,
  goalColor = '#A855F7',
  goalTitle,
  onCompleteTask,
  onSkipTask,
  onQuickAdd,
  isLoading = false,
}: TaskListProps) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed' | 'skipped'>('all');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDuration, setQuickDuration] = useState(30);
  const [isAdding, setIsAdding] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);

  const filteredTasks = tasks.filter((t) => {
    if (filter === 'pending') return t.status === 'pending';
    if (filter === 'completed') return t.status === 'completed';
    if (filter === 'skipped') return t.status === 'skipped' || t.status === 'missed';
    return true;
  });

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim() || !onQuickAdd) return;
    setIsAdding(true);
    try {
      await onQuickAdd(quickTitle.trim(), quickDuration);
      setQuickTitle('');
      setShowAddForm(false);
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 rounded-xl bg-white/5 p-1 border border-white/10">
          {(['all', 'pending', 'completed', 'skipped'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setFilter(status)}
              className={`rounded-lg px-3 py-1 text-xs font-medium capitalize transition-colors ${
                filter === status
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              {status}
            </button>
          ))}
        </div>

        {onQuickAdd && !showAddForm && (
          <button
            type="button"
            onClick={() => setShowAddForm(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/25 transition-all"
          >
            <Plus size={14} /> Quick Task
          </button>
        )}
      </div>

      {/* Quick Add Inline Form (P3-14) */}
      {showAddForm && (
        <form
          onSubmit={handleQuickAdd}
          className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white">Add Task</span>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-white/50 hover:text-white"
            >
              Cancel
            </button>
          </div>
          <input
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="What needs to be done?"
            required
            className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-primary focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2 text-xs text-white/60">
              <Clock size={12} />
              <span>Minutes:</span>
              <input
                type="number"
                min="5"
                max="240"
                value={quickDuration}
                onChange={(e) => setQuickDuration(Number(e.target.value))}
                className="w-16 rounded bg-black/40 border border-white/10 px-2 py-1 text-white text-center"
              />
            </div>
            <button
              type="submit"
              disabled={!quickTitle.trim() || isAdding}
              className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {isAdding ? 'Adding...' : 'Add to Schedule'}
            </button>
          </div>
        </form>
      )}

      {/* Task List */}
      {isLoading ? (
        <div className="py-8 text-center text-sm text-white/50">Loading tasks...</div>
      ) : filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 p-8 text-center">
          <CheckCircle2 className="mx-auto mb-2 text-white/20" size={32} />
          <p className="text-sm text-white/60">No tasks found in this view.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              goalColor={goalColor}
              goalTitle={goalTitle}
              onComplete={() => onCompleteTask(task.id)}
              onSkip={(reason) => onSkipTask(task.id, reason)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default TaskList;
