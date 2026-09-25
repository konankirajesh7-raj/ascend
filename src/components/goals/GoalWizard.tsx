'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Calendar,
  Check,
  Dumbbell,
  GraduationCap,
  Briefcase,
  Palette,
  HeartPulse,
  Wallet,
  Users,
  Target,
  Sparkles,
  Trash2,
  Plus,
} from 'lucide-react';
import { toast } from 'sonner';
import GlowButton from '@/components/ui/GlowButton';
import GlassCard from '@/components/ui/GlassCard';
import ParticleAscend from '@/components/three/ParticleAscend';
import type { GoalCategory } from '@/types/goals';
import type { TaskRecurrence } from '@/types/tasks';
import { localDateString } from '@/lib/utils/dates';
import { useClientToday } from '@/lib/hooks/useClientToday';

export interface GoalTaskDraft {
  title: string;
  description: string | null;
  scheduled_date: string;
  scheduled_time: string | null;
  duration_minutes: number;
  recurrence: TaskRecurrence;
  recurrence_config: Record<string, unknown> | null;
}

export interface GoalWizardData {
  title: string;
  description: string;
  category: GoalCategory;
  color: string;
  icon: string;
  target_date: string | null;
  tasks: GoalTaskDraft[];
  ai_generated_plan: Record<string, unknown>;
}

interface GoalWizardProps {
  onSubmit: (data: GoalWizardData) => Promise<void>;
}

const CATEGORIES: { value: GoalCategory; label: string; Icon: typeof Target; defaultColor: string }[] = [
  { value: 'fitness', label: 'Fitness', Icon: Dumbbell, defaultColor: '#FF6B6B' },
  { value: 'education', label: 'Education', Icon: GraduationCap, defaultColor: '#6C63FF' },
  { value: 'career', label: 'Career', Icon: Briefcase, defaultColor: '#00D4FF' },
  { value: 'creative', label: 'Creative', Icon: Palette, defaultColor: '#A855F7' },
  { value: 'health', label: 'Health', Icon: HeartPulse, defaultColor: '#10B981' },
  { value: 'finance', label: 'Finance', Icon: Wallet, defaultColor: '#FFD93D' },
  { value: 'social', label: 'Social', Icon: Users, defaultColor: '#EC4899' },
  { value: 'custom', label: 'Custom', Icon: Target, defaultColor: '#8B5CF6' },
];

const PRESET_COLORS = [
  '#A855F7', // Lavender / Purple
  '#6C63FF', // Electric Violet
  '#00D4FF', // Cyan Pulse
  '#FF6B6B', // Coral Fire
  '#10B981', // Emerald
  '#FFD93D', // Gold Spark
  '#EC4899', // Pink Soft
  '#F97316', // Orange
];

export function GoalWizard({ onSubmit }: GoalWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<GoalCategory>('education');
  const [color, setColor] = useState('#6C63FF');
  const [icon, setIcon] = useState('graduation-cap');
  const [targetDate, setTargetDate] = useState('');
  const [tasks, setTasks] = useState<GoalTaskDraft[]>([]);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);

  const today = localDateString();
  // For the date picker's minimum, which the server renders too: the
  // browser's date only (see useClientToday).
  const clientToday = useClientToday();

  // AI Plan Generation
  const handleGenerateAiPlan = async () => {
    if (!title.trim()) {
      toast.error('Please enter a goal title first');
      return;
    }

    setIsGeneratingAi(true);
    try {
      const response = await fetch('/api/ai/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          description: description || undefined,
          target_date: targetDate || undefined,
        }),
      });

      if (!response.ok) {
        throw new Error('Could not generate plan from AI');
      }

      const data = await response.json();
      const plan = data.plan;

      let generatedTasks: GoalTaskDraft[] = [];

      if (plan && Array.isArray(plan.tasks)) {
        generatedTasks = plan.tasks.map((t: Record<string, unknown>) => ({
          title: String(t.title || 'Focus block'),
          description: t.description ? String(t.description) : null,
          scheduled_date: String(t.scheduled_date || today),
          scheduled_time: t.scheduled_time ? String(t.scheduled_time) : '09:00',
          duration_minutes: Number(t.duration_minutes) || 30,
          recurrence: (['daily', 'weekdays', 'weekly', 'once'].includes(String(t.recurrence))
            ? t.recurrence
            : 'daily') as TaskRecurrence,
          recurrence_config: null,
        }));
      }

      if (generatedTasks.length === 0) {
        // Fallback default tasks if AI returned plain text or unstructured JSON
        generatedTasks = [
          {
            title: `Kickoff: ${title}`,
            description: 'Set up initial materials and schedule regular time',
            scheduled_date: today,
            scheduled_time: '09:00',
            duration_minutes: 30,
            recurrence: 'once',
            recurrence_config: null,
          },
          {
            title: `Daily action for ${title}`,
            description: 'Consistent focused execution block',
            scheduled_date: today,
            scheduled_time: '18:00',
            duration_minutes: 45,
            recurrence: 'daily',
            recurrence_config: null,
          },
          {
            title: `Weekly review for ${title}`,
            description: 'Evaluate progress and refine next steps',
            scheduled_date: today,
            scheduled_time: '17:00',
            duration_minutes: 30,
            recurrence: 'weekly',
            recurrence_config: null,
          },
        ];
      }

      setTasks(generatedTasks);
      toast.success('AI created your personalized schedule!', {
        description: `Generated ${generatedTasks.length} action blocks`,
      });
    } catch {
      toast.error('AI plan generation unavailable, added starting template');
      setTasks([
        {
          title: `Daily ${title}`,
          description: 'Daily consistency block',
          scheduled_date: today,
          scheduled_time: '09:00',
          duration_minutes: 30,
          recurrence: 'daily',
          recurrence_config: null,
        },
      ]);
    } finally {
      setIsGeneratingAi(false);
    }
  };

  const handleAddTask = () => {
    setTasks((prev) => [
      ...prev,
      {
        title: `Task #${prev.length + 1} for ${title || 'Goal'}`,
        description: null,
        scheduled_date: today,
        scheduled_time: '10:00',
        duration_minutes: 30,
        recurrence: 'daily',
        recurrence_config: null,
      },
    ]);
  };

  const updateTask = (index: number, updates: Partial<GoalTaskDraft>) => {
    setTasks((prev) => prev.map((t, i) => (i === index ? { ...t, ...updates } : t)));
  };

  const removeTask = (index: number) => {
    setTasks((prev) => prev.filter((_, i) => i !== index));
  };

  const handleFinalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      setStep((step + 1) as 2 | 3);
      return;
    }

    setIsSubmitting(true);
    try {
      await onSubmit({
        title,
        description,
        category,
        color,
        icon,
        target_date: targetDate || null,
        tasks,
        ai_generated_plan: {
          generated_at: new Date().toISOString(),
          tasks_count: tasks.length,
        },
      });
      setShowCelebration(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative">
      {showCelebration && <ParticleAscend color={color} count={80} duration={3000} />}

      {/* Step Indicator */}
      <div className="mb-8">
        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-white/50 mb-2">
          <span className={step >= 1 ? 'text-primary' : ''}>1. Define</span>
          <span className={step >= 2 ? 'text-primary' : ''}>2. Schedule</span>
          <span className={step === 3 ? 'text-primary' : ''}>3. Review & Launch</span>
        </div>
        <div className="flex gap-2">
          {[1, 2, 3].map((num) => (
            <div
              key={num}
              className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${
                num <= step ? 'bg-primary shadow-[0_0_10px_rgba(168,85,247,0.5)]' : 'bg-white/10'
              }`}
            />
          ))}
        </div>
      </div>

      <form onSubmit={handleFinalSubmit}>
        <AnimatePresence mode="wait">
          {/* Step 1: Define Goal */}
          {step === 1 && (
            <motion.div
              key="step1"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              transition={{ duration: 0.3 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-bold text-white">What is your goal?</h2>
                <p className="text-sm text-white/60">
                  Be specific. Clear goals make consistent execution effortless.
                </p>
              </div>

              {/* Title */}
              <div>
                <label className="block text-sm font-medium text-white/80 mb-2">
                  Goal Title <span className="text-red-400">*</span>
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Master Cloud Architecture, Run 10K, Learn Italian"
                  required
                  maxLength={120}
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white placeholder:text-white/30 focus:border-primary focus:outline-none"
                />
              </div>

              {/* Description */}
              <div>
                <label className="block text-sm font-medium text-white/80 mb-2">
                  Why does this matter to you? (Optional)
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What will success look like? What is the core reason you want this?"
                  rows={3}
                  className="w-full rounded-xl border border-white/15 bg-white/5 px-4 py-3 text-white placeholder:text-white/30 focus:border-primary focus:outline-none"
                />
              </div>

              {/* Category */}
              <div>
                <label className="block text-sm font-medium text-white/80 mb-2">Category</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {CATEGORIES.map(({ value, label, Icon, defaultColor }) => {
                    const isSelected = category === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          setCategory(value);
                          setColor(defaultColor);
                          setIcon(value);
                        }}
                        className={`flex items-center gap-2 rounded-xl border p-3 text-sm transition-all ${
                          isSelected
                            ? 'border-primary bg-primary/20 text-white shadow-[0_0_15px_rgba(168,85,247,0.3)]'
                            : 'border-white/10 bg-white/5 text-white/70 hover:border-white/20 hover:bg-white/10'
                        }`}
                      >
                        <Icon size={18} style={{ color: isSelected ? '#fff' : defaultColor }} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Accent Color & Target Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-white/80 mb-2">Theme Color</label>
                  <div className="flex items-center gap-2">
                    {PRESET_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setColor(c)}
                        aria-label={`Select color ${c}`}
                        className={`h-7 w-7 rounded-full transition-transform ${
                          color === c ? 'scale-125 ring-2 ring-white' : 'hover:scale-110'
                        }`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-white/80 mb-2">Target Date</label>
                  <input
                    type="date"
                    min={clientToday ?? undefined}
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-sm text-white focus:border-primary focus:outline-none"
                  />
                </div>
              </div>
            </motion.div>
          )}

          {/* Step 2: AI Schedule Breakdown */}
          {step === 2 && (
            <motion.div
              key="step2"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              transition={{ duration: 0.3 }}
              className="space-y-6"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-white">Build Your Action Schedule</h2>
                  <p className="text-sm text-white/60">
                    Break &quot;{title}&quot; into recurring routines and daily tasks.
                  </p>
                </div>

                <GlowButton
                  type="button"
                  size="sm"
                  onClick={handleGenerateAiPlan}
                  loading={isGeneratingAi}
                  glowColor="rgba(100, 255, 218, 0.4)"
                >
                  <Bot size={16} /> Generate with AI
                </GlowButton>
              </div>

              {tasks.length === 0 ? (
                <GlassCard className="p-8 text-center border-dashed">
                  <Sparkles className="mx-auto mb-3 text-primary animate-pulse" size={32} />
                  <h3 className="font-semibold text-white">Let AI build your weekly timetable</h3>
                  <p className="mt-1 text-xs text-white/60 max-w-sm mx-auto leading-relaxed">
                    Click &quot;Generate with AI&quot; to receive tailored daily slots, or manually add your own
                    tasks below.
                  </p>
                  <div className="mt-5 flex justify-center gap-3">
                    <button
                      type="button"
                      onClick={handleGenerateAiPlan}
                      className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white shadow-lg shadow-primary/30"
                    >
                      Use AI Generator
                    </button>
                    <button
                      type="button"
                      onClick={handleAddTask}
                      className="rounded-xl border border-white/15 px-4 py-2 text-xs text-white/80 hover:bg-white/5"
                    >
                      Add Manually
                    </button>
                  </div>
                </GlassCard>
              ) : (
                <div className="space-y-3">
                  {tasks.map((task, index) => (
                    <div
                      key={index}
                      className="rounded-xl border border-white/10 bg-white/5 p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <input
                          value={task.title}
                          onChange={(e) => updateTask(index, { title: e.target.value })}
                          placeholder="Task title"
                          required
                          className="flex-1 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-sm text-white font-medium focus:border-primary focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => removeTask(index)}
                          className="text-white/40 hover:text-red-400 p-1"
                          aria-label="Remove task"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                        <div>
                          <label className="text-[10px] uppercase text-white/50 mb-1 block">
                            Recurrence
                          </label>
                          <select
                            value={task.recurrence}
                            onChange={(e) =>
                              updateTask(index, { recurrence: e.target.value as TaskRecurrence })
                            }
                            className="w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-white"
                          >
                            <option value="daily">Daily</option>
                            <option value="weekdays">Weekdays (Mon-Fri)</option>
                            <option value="weekly">Weekly</option>
                            <option value="once">One-time</option>
                          </select>
                        </div>

                        <div>
                          <label className="text-[10px] uppercase text-white/50 mb-1 block">
                            Preferred Time
                          </label>
                          <input
                            type="time"
                            value={task.scheduled_time || ''}
                            onChange={(e) =>
                              updateTask(index, { scheduled_time: e.target.value || null })
                            }
                            className="w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-white"
                          />
                        </div>

                        <div>
                          <label className="text-[10px] uppercase text-white/50 mb-1 block">
                            Duration
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min="5"
                              max="300"
                              value={task.duration_minutes}
                              onChange={(e) =>
                                updateTask(index, { duration_minutes: Number(e.target.value) })
                              }
                              className="w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-white"
                            />
                            <span className="text-white/50">min</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={handleAddTask}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-primary/40 p-3 text-xs font-semibold text-primary hover:bg-primary/10 transition-colors"
                  >
                    <Plus size={14} /> Add Another Task
                  </button>
                </div>
              )}
            </motion.div>
          )}

          {/* Step 3: Review & Launch */}
          {step === 3 && (
            <motion.div
              key="step3"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              transition={{ duration: 0.3 }}
              className="space-y-6"
            >
              <div>
                <h2 className="text-2xl font-bold text-white">Ready to Ascend?</h2>
                <p className="text-sm text-white/60">
                  Review your goal structure. Once launched, your coach will track every block.
                </p>
              </div>

              <GlassCard
                className="p-6 space-y-4"
                style={{ borderLeftColor: color, borderLeftWidth: 4 }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white/10"
                    style={{ color }}
                  >
                    {category}
                  </span>
                  {targetDate && (
                    <span className="flex items-center gap-1 text-xs text-white/60">
                      <Calendar size={13} /> Target: {targetDate}
                    </span>
                  )}
                </div>

                <h3 className="text-2xl font-bold text-white">{title}</h3>
                {description && <p className="text-sm text-white/70">{description}</p>}

                <div className="pt-3 border-t border-white/10">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-white/50 mb-3">
                    Scheduled Routines ({tasks.length})
                  </h4>
                  <div className="space-y-2">
                    {tasks.map((task, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between rounded-lg bg-black/20 p-2.5 text-xs text-white/80"
                      >
                        <div className="flex items-center gap-2">
                          <Check size={14} className="text-emerald-400" />
                          <span className="font-medium text-white">{task.title}</span>
                        </div>
                        <div className="flex items-center gap-3 text-white/50">
                          <span className="capitalize">{task.recurrence}</span>
                          <span>•</span>
                          <span>{task.duration_minutes}m</span>
                          <span>•</span>
                          <span>{task.scheduled_time || 'Anytime'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </GlassCard>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Navigation buttons */}
        <div className="mt-8 flex items-center justify-between pt-4 border-t border-white/10">
          {step > 1 ? (
            <button
              type="button"
              onClick={() => setStep((step - 1) as 1 | 2)}
              className="inline-flex items-center gap-2 text-sm text-white/70 hover:text-white"
            >
              <ArrowLeft size={16} /> Back
            </button>
          ) : (
            <span />
          )}

          {step < 3 ? (
            <GlowButton
              type="button"
              onClick={() => {
                if (step === 1 && !title.trim()) {
                  toast.error('Please enter a goal title before continuing');
                  return;
                }
                if (step === 2 && tasks.length === 0) {
                  // Ensure at least one default routine is created so the user is ready to launch
                  setTasks([
                    {
                      title: `Daily focus: ${title}`,
                      description: 'Daily consistent routine block',
                      scheduled_date: today,
                      scheduled_time: '09:00',
                      duration_minutes: 30,
                      recurrence: 'daily',
                      recurrence_config: null,
                    },
                  ]);
                }
                setStep((step + 1) as 2 | 3);
              }}
            >
              Continue <ArrowRight size={16} />
            </GlowButton>
          ) : (
            <GlowButton
              type="submit"
              disabled={isSubmitting}
              loading={isSubmitting}
              glowColor="rgba(168, 85, 247, 0.4)"
            >
              <Check size={18} /> Launch Goal
            </GlowButton>
          )}
        </div>
      </form>
    </div>
  );
}

export default GoalWizard;
