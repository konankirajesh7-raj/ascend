'use client';

import { useState, type FormEvent } from 'react';
import GlowButton from '@/components/ui/GlowButton';
import { ArrowLeft, ArrowRight, Check, Dumbbell, GraduationCap, Briefcase, Palette, HeartPulse, Wallet, Users, Target } from 'lucide-react';
import type { GoalCategory } from '@/types/goals';
import type { TaskRecurrence } from '@/types/tasks';

export interface GoalTaskDraft {
  title: string;
  description: string | null;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes: number;
  recurrence: TaskRecurrence;
  recurrence_config: Record<string, unknown> | null;
}

export interface GoalFormData {
  title: string;
  description: string;
  category: GoalCategory;
  color: string;
  icon: string;
  target_date: string | null;
  tasks: GoalTaskDraft[];
  ai_generated_plan: Record<string, unknown>;
}

interface GoalFormProps {
  onSubmit: (data: GoalFormData) => void | Promise<void>;
}

const categories: { value: GoalCategory; label: string; Icon: typeof Target }[] = [
  { value: 'fitness', label: 'Fitness', Icon: Dumbbell }, { value: 'education', label: 'Education', Icon: GraduationCap },
  { value: 'career', label: 'Career', Icon: Briefcase }, { value: 'creative', label: 'Creative', Icon: Palette },
  { value: 'health', label: 'Health', Icon: HeartPulse }, { value: 'finance', label: 'Finance', Icon: Wallet },
  { value: 'social', label: 'Social', Icon: Users }, { value: 'custom', label: 'Custom', Icon: Target },
];

const today = new Date().toISOString().slice(0, 10);

export function GoalForm({ onSubmit }: GoalFormProps) {
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GoalCategory>('custom');
  const [color, setColor] = useState('#A855F7');
  const [icon, setIcon] = useState('target');
  const [targetDate, setTargetDate] = useState('');
  const [tasks, setTasks] = useState<GoalTaskDraft[]>([]);
  const [busy, setBusy] = useState(false);

  const addSuggestedTask = () => setTasks((current) => [...current, {
    title: `${title || 'Work'} — first step`, description: null, scheduled_date: today, scheduled_time: null,
    duration_minutes: 30, recurrence: 'daily', recurrence_config: null,
  }]);
  const updateTask = (index: number, updates: Partial<GoalTaskDraft>) => setTasks((current) => current.map((task, i) => i === index ? { ...task, ...updates } : task));
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (step < 3) { setStep(step + 1); return; }
    setBusy(true);
    try {
      await onSubmit({ title, description, category, color, icon, target_date: targetDate || null, tasks, ai_generated_plan: { source: 'goal-builder', generated_at: new Date().toISOString() } });
    } finally { setBusy(false); }
  };

  return <form onSubmit={submit} className="space-y-6">
    <div className="flex items-center gap-2">{[1, 2, 3].map((number) => <div key={number} className={`h-2 flex-1 rounded-full ${number <= step ? 'bg-primary' : 'bg-white/10'}`} />)}</div>
    {step === 1 && <section className="space-y-5">
      <div><h2 className="text-xl font-semibold text-white">Define your goal</h2><p className="text-sm text-white/60">Make the destination clear.</p></div>
      <label className="block text-sm text-white/70">Goal title<input value={title} onChange={(e) => setTitle(e.target.value)} required className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-white outline-none focus:border-primary" /></label>
      <label className="block text-sm text-white/70">Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-white outline-none focus:border-primary" /></label>
      <div><p className="mb-2 text-sm text-white/70">Category</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{categories.map(({ value, label, Icon }) => <button type="button" key={value} onClick={() => { setCategory(value); setIcon(value); }} className={`flex items-center gap-2 rounded-lg border p-2 text-sm ${category === value ? 'border-primary bg-primary/20 text-white' : 'border-white/10 text-white/60'}`}><Icon size={16} />{label}</button>)}</div></div>
      <div className="flex items-center gap-4"><label className="text-sm text-white/70">Accent <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="ml-2 h-8 w-12 cursor-pointer rounded bg-transparent" /></label><label className="flex-1 text-sm text-white/70">Target date<input type="date" min={today} value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className="mt-2 block w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-white" /></label></div>
    </section>}
    {step === 2 && <section className="space-y-5">
      <div><h2 className="text-xl font-semibold text-white">Build your schedule</h2><p className="text-sm text-white/60">Start with a suggested daily action, then shape it to fit your week.</p></div>
      {tasks.map((task, index) => <div key={`${task.title}-${index}`} className="space-y-2 rounded-lg border border-white/10 bg-white/5 p-3"><input value={task.title} onChange={(e) => updateTask(index, { title: e.target.value })} required className="w-full rounded border border-white/10 bg-black/20 px-2 py-2 text-white" /><div className="grid grid-cols-3 gap-2"><input type="date" value={task.scheduled_date} onChange={(e) => updateTask(index, { scheduled_date: e.target.value })} className="rounded border border-white/10 bg-black/20 px-2 py-2 text-white" /><input type="time" value={task.scheduled_time ?? ''} onChange={(e) => updateTask(index, { scheduled_time: e.target.value || null })} className="rounded border border-white/10 bg-black/20 px-2 py-2 text-white" /><select value={task.recurrence} onChange={(e) => updateTask(index, { recurrence: e.target.value as TaskRecurrence })} className="rounded border border-white/10 bg-black/20 px-2 py-2 text-white"><option value="once">Once</option><option value="daily">Daily</option><option value="weekdays">Weekdays</option><option value="weekly">Weekly</option><option value="custom">Custom</option></select></div><div className="flex justify-between text-xs text-white/60"><label>Minutes <input type="number" min="5" value={task.duration_minutes} onChange={(e) => updateTask(index, { duration_minutes: Number(e.target.value) })} className="ml-1 w-16 rounded bg-black/20 px-2 py-1 text-white" /></label><button type="button" onClick={() => setTasks((current) => current.filter((_, i) => i !== index))} className="text-red-300">Remove</button></div></div>)}
      <button type="button" onClick={addSuggestedTask} className="rounded-lg border border-dashed border-primary/50 px-4 py-2 text-sm text-primary">+ Add scheduled task</button>
    </section>}
    {step === 3 && <section className="space-y-4"><h2 className="text-xl font-semibold text-white">Review & launch</h2><div className="rounded-lg border border-white/10 bg-white/5 p-4"><p className="text-lg text-white">{title}</p><p className="mt-1 text-sm text-white/60">{description || 'No description'}</p><p className="mt-3 text-xs uppercase tracking-wider text-white/40">{category} · {tasks.length} task{tasks.length === 1 ? '' : 's'}</p>{tasks.map((task, i) => <p key={i} className="mt-2 text-sm text-white/70">✓ {task.title} · {task.recurrence}</p>)}</div></section>}
    <div className="flex justify-between">{step > 1 ? <button type="button" onClick={() => setStep(step - 1)} className="inline-flex items-center gap-2 text-sm text-white/60"><ArrowLeft size={16} /> Back</button> : <span />}{step < 3 ? <GlowButton type="submit" disabled={!title}>Continue <ArrowRight size={16} /></GlowButton> : <GlowButton type="submit" disabled={busy}><Check size={16} /> {busy ? 'Launching…' : 'Launch goal'}</GlowButton>}</div>
  </form>;
}
