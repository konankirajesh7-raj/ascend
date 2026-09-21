'use client';

import GlassCard from '@/components/ui/GlassCard';
import ProgressBar from '@/components/ui/ProgressBar';
import { useGoals } from '@/lib/hooks/useGoals';

export function GoalProgress() {
  const { goals, isLoading } = useGoals();
  const activeGoals = goals.filter((goal) => goal.status === 'active').slice(0, 3);
  return <GlassCard className="p-6"><h2 className="mb-4 text-lg font-semibold text-white">Goal progress</h2>{isLoading ? <p className="text-sm text-white/50">Loading…</p> : activeGoals.length ? <div className="space-y-4">{activeGoals.map((goal) => <div key={goal.id}><p className="mb-2 text-sm text-white/70">{goal.title}</p><ProgressBar value={goal.progress_pct} color={goal.color} showLabel /></div>)}</div> : <p className="text-sm text-white/50">Create a goal to see progress here.</p>}</GlassCard>;
}
