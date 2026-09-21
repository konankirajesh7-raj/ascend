'use client';

import { useState } from 'react';
import GlassCard from '@/components/ui/GlassCard';
import { useGoals } from '@/lib/hooks/useGoals';
import { useTasks } from '@/lib/hooks/useTasks';
import { TaskCard } from '@/components/goals/TaskCard';

const today = new Date().toISOString().slice(0, 10);

export function TodayTasks() {
  const { goals } = useGoals();
  const { tasks, isLoading, createTask, completeTask, skipTask } = useTasks(undefined, today);
  const [title, setTitle] = useState('');
  const [goalId, setGoalId] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const addTask = async () => {
    if (!title.trim() || !goalId) return;
    await createTask({ goal_id: goalId, title: title.trim(), description: null, scheduled_date: today, scheduled_time: null, duration_minutes: 30, recurrence: 'once', recurrence_config: null });
    setTitle(''); setShowAdd(false);
  };
  return <GlassCard id="today-tasks" className="p-6"><div className="mb-4 flex items-center justify-between"><h2 className="text-xl font-semibold text-white">Today&apos;s tasks</h2><button onClick={() => setShowAdd((value) => !value)} className="text-sm text-primary">+ Quick add</button></div>{showAdd && <div className="mb-4 flex flex-col gap-2 rounded-lg border border-white/10 bg-white/5 p-3 sm:flex-row"><input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Task title" className="flex-1 rounded border border-white/10 bg-black/20 px-3 py-2 text-sm text-white" /><select value={goalId} onChange={(e) => setGoalId(e.target.value)} className="rounded border border-white/10 bg-black/20 px-3 py-2 text-sm text-white"><option value="">Choose goal</option>{goals.filter((goal) => goal.status === 'active').map((goal) => <option key={goal.id} value={goal.id}>{goal.title}</option>)}</select><button onClick={() => void addTask()} className="rounded bg-primary px-3 py-2 text-sm text-white">Add</button></div>}{isLoading ? <p className="text-sm text-white/50">Loading tasks…</p> : tasks.length ? <div className="space-y-3">{tasks.map((task) => <TaskCard key={task.id} task={task} goalColor={goals.find((goal) => goal.id === task.goal_id)?.color} onComplete={() => completeTask(task.id)} onSkip={(reason) => skipTask(task.id, reason)} />)}</div> : <p className="text-sm text-white/50">No tasks scheduled for today.</p>}</GlassCard>;
}
