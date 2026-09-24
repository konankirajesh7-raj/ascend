'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import { toast } from 'sonner';
import { ArrowLeft, ArrowRight, Bell, Check, Loader2, RefreshCw } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { resolveUserFast } from '@/lib/supabase/currentUser';
import { useGoals } from '@/lib/hooks/useGoals';
import { usePushNotifications } from '@/lib/hooks/usePushNotifications';
import GlassCard from '@/components/ui/GlassCard';
import GlowButton from '@/components/ui/GlowButton';
import GradientText from '@/components/ui/GradientText';
import { localDateString } from '@/lib/utils/dates';

// The 3D layer is decorative; keep it out of the first paint and off the server.
const AuthBackground = dynamic(() => import('@/components/three/AuthBackground'), {
  ssr: false,
});

const TONE_SCALE = ['blunt', 'balanced', 'gentle'] as const;
type Tone = (typeof TONE_SCALE)[number];

// Same sample lines as the settings page, so the slider means the same thing
// in both places.
const TONE_PREVIEWS: Record<Tone, string> = {
  blunt:
    '"You dropped 3 evening study blocks this week for the same reason. Stop scheduling slots you know you\'ll skip."',
  balanced:
    '"Evenings aren\'t working well for you this week. Want to shift that block to the afternoon instead of writing it off again?"',
  gentle:
    '"Great job on your morning block yesterday! Evenings seemed a bit packed—let\'s find a time that feels lighter."',
};

const FALLBACK_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Australia/Sydney',
];

interface PlannedTask {
  title: string;
  description: string | null;
  scheduled_date: string;
  scheduled_time: string;
  duration_minutes: number;
  recurrence: 'daily' | 'weekdays' | 'weekly' | 'once';
  recurrence_config: null;
}

const RECURRENCES = ['daily', 'weekdays', 'weekly', 'once'] as const;

function today() {
  return localDateString();
}

/** Turn whatever the model returned into tasks we are willing to insert. */
function readPlan(plan: unknown): PlannedTask[] {
  const raw =
    plan && typeof plan === 'object' && Array.isArray((plan as { tasks?: unknown }).tasks)
      ? ((plan as { tasks: unknown[] }).tasks)
      : [];

  return raw.slice(0, 8).map((entry) => {
    const task = (entry ?? {}) as Record<string, unknown>;
    const recurrence = String(task.recurrence ?? 'daily');
    return {
      title: String(task.title ?? 'Focus block').slice(0, 120),
      description: task.description ? String(task.description).slice(0, 500) : null,
      scheduled_date: String(task.scheduled_date ?? today()).slice(0, 10),
      scheduled_time: String(task.scheduled_time ?? '09:00').slice(0, 5),
      duration_minutes: Number(task.duration_minutes) > 0 ? Number(task.duration_minutes) : 30,
      recurrence: (RECURRENCES as readonly string[]).includes(recurrence)
        ? (recurrence as PlannedTask['recurrence'])
        : 'daily',
      recurrence_config: null,
    };
  });
}

/** Used when the AI is unreachable: a real, editable starting rhythm. */
function starterPlan(goalTitle: string): PlannedTask[] {
  return [
    {
      title: `Daily block: ${goalTitle}`.slice(0, 120),
      description: 'One focused session. Short and repeatable beats long and occasional.',
      scheduled_date: today(),
      scheduled_time: '09:00',
      duration_minutes: 30,
      recurrence: 'daily',
      recurrence_config: null,
    },
    {
      title: `Weekly review: ${goalTitle}`.slice(0, 120),
      description: 'Look at what actually happened this week and adjust next week.',
      scheduled_date: today(),
      scheduled_time: '17:00',
      duration_minutes: 30,
      recurrence: 'weekly',
      recurrence_config: null,
    },
  ];
}

const stepVariants = {
  enter: { opacity: 0, x: 24 },
  center: { opacity: 1, x: 0 },
  exit: { opacity: 0, x: -24 },
};

export default function OnboardingPage() {
  const router = useRouter();
  const supabase = createClient();
  const { createGoal } = useGoals();
  const { permission, subscribed, isPending: isPushPending, subscribe } = usePushNotifications();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [tone, setTone] = useState<Tone>('balanced');
  // Detected once, lazily, so the browser's zone is the initial value rather
  // than a second render triggered from an effect.
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  });
  // Optional: lets college notices be matched to the student from day one.
  const [college, setCollege] = useState('');
  const [program, setProgram] = useState('');
  const [branch, setBranch] = useState('');
  const [yearOfStudy, setYearOfStudy] = useState('');
  const [plan, setPlan] = useState<PlannedTask[] | null>(null);
  const [planSource, setPlanSource] = useState<'ai' | 'starter' | null>(null);
  const [planning, setPlanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const timezones = useMemo(() => {
    try {
      const values = Intl.supportedValuesOf('timeZone');
      return values.length > 0 ? values : FALLBACK_TIMEZONES;
    } catch {
      return FALLBACK_TIMEZONES;
    }
  }, []);

  // Pre-fill from the browser and from whatever the account already knows.
  useEffect(() => {
    void (async () => {
      const data = { user: await resolveUserFast(supabase) };
      const fullName = data.user?.user_metadata?.full_name;
      if (typeof fullName === 'string' && fullName.trim()) setName(fullName.trim());
    })();
  }, [supabase]);

  const buildPlan = async () => {
    if (!goal.trim()) {
      setError('Give the goal a name first — the schedule is built from it.');
      return;
    }
    setError('');
    setPlanning(true);
    try {
      const response = await fetch('/api/ai/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: goal.trim() }),
      });

      if (!response.ok) throw new Error('unavailable');

      const data = (await response.json()) as { plan?: unknown };
      const tasks = readPlan(data.plan);

      if (tasks.length === 0) {
        setPlan(starterPlan(goal.trim()));
        setPlanSource('starter');
        toast.message('The coach could not shape a schedule from that yet.', {
          description: 'Here is a plain starting rhythm you can change later.',
        });
        return;
      }

      setPlan(tasks);
      setPlanSource('ai');
    } catch {
      setPlan(starterPlan(goal.trim()));
      setPlanSource('starter');
      toast.message('Plan generation is unavailable right now.', {
        description: 'Starting you on a simple rhythm instead — edit it any time.',
      });
    } finally {
      setPlanning(false);
    }
  };

  const enableReminders = async () => {
    const result = await subscribe();
    if (result.ok) toast.success('Reminders on.');
    else toast.error(result.reason);
  };

  const finish = async (skip = false) => {
    setBusy(true);
    setError('');

    // Every button on the page is disabled while busy, so every exit path
    // must clear it — the old version left it set on any thrown error and
    // trapped the user on this screen.
    let navigated = false;
    try {
      // Bounded: an unguarded getUser() can hang on supabase-js's Web Lock.
      const user = await resolveUserFast(supabase);
      if (!user) {
        navigated = true;
        router.replace('/login');
        return;
      }

      const response = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: name.trim() || undefined,
          timezone,
          coaching_tone: tone,
          onboarding_completed: true,
        }),
      });

      if (!response.ok) {
        setError('We could not save your setup. Please try again.');
        return;
      }

      // Mirror the flag into the JWT so the proxy can answer "has this user
      // finished onboarding?" without a database round trip on every request.
      try {
        await supabase.auth.updateUser({ data: { onboarding_completed: true } });
      } catch {
        // The profiles row is the source of truth; the proxy falls back to it.
      }

      // Study details are optional and saved even on "Skip for now" if typed.
      if (college.trim() || program.trim() || branch.trim() || yearOfStudy) {
        const { error: studyError } = await supabase.from('academic_profiles').upsert(
          {
            user_id: user.id,
            college: college.trim() || null,
            program: program.trim() || null,
            branch: branch.trim() || null,
            year_of_study: yearOfStudy ? Number(yearOfStudy) : null,
          },
          { onConflict: 'user_id' },
        );
        if (studyError) toast.error('Your study details did not save. Add them later in My profile.');
      }

      if (!skip && goal.trim()) {
        try {
          await createGoal({
            title: goal.trim(),
            description: null,
            category: 'custom',
            color: '#6C63FF',
            icon: 'target',
            target_date: null,
            ai_generated_plan: plan
              ? { generated_at: new Date().toISOString(), source: planSource, tasks_count: plan.length }
              : null,
            tasks: plan ?? [],
          });
        } catch {
          // The account is set up either way; say what did not happen.
          toast.error('Your settings were saved, but the first goal did not save. Add it from Goals.');
        }
      }

      navigated = true;
      router.replace('/dashboard');
    } catch {
      setError('Something went wrong saving your setup. Check your connection and try again.');
    } finally {
      // Stay disabled only while a navigation is actually under way.
      if (!navigated) setBusy(false);
    }
  };

  const canContinue = step !== 2 || !planning;

  return (
    <main className="relative min-h-screen bg-[#0A0A1A] px-4 py-10 text-white">
      <AuthBackground colorShift="cyan" />

      <div className="relative z-10 mx-auto max-w-xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex flex-1 gap-2">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                  n <= step ? 'bg-[#00D4FF]' : 'bg-white/10'
                }`}
              />
            ))}
          </div>
          <p className="text-xs text-white/50">Step {step} of 3</p>
        </div>

        <GlassCard className="p-8" hoverLift={false}>
          <AnimatePresence mode="wait">
            {step === 1 && (
              <motion.section
                key="step-1"
                variants={stepVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                <h1 className="text-3xl font-bold">
                  Welcome to <GradientText from="#00D4FF" to="#6C63FF">ASCEND</GradientText>
                </h1>
                <p className="mt-4 text-white/60">
                  It works in three moves: you name a goal, ASCEND turns it into a schedule, and
                  the coach tells you the truth about what you actually did.
                </p>
                <label className="mt-8 block text-sm text-white/70">
                  What should we call you?
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    maxLength={120}
                    autoFocus
                    className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 p-3 text-white placeholder-white/30 focus:border-[#00D4FF] focus:outline-none"
                    placeholder="Your name"
                  />
                </label>

                <fieldset className="mt-8">
                  <legend className="text-sm text-white/70">Are you a student? (optional)</legend>
                  <p className="mt-1 text-xs text-white/40">
                    Helps ASCEND tell which college notices are meant for you. Your timetable and
                    documents can be added later in My profile.
                  </p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <input
                      aria-label="College"
                      value={college}
                      onChange={(e) => setCollege(e.target.value)}
                      maxLength={200}
                      placeholder="College"
                      className="w-full rounded-lg border border-white/10 bg-white/5 p-3 text-white placeholder-white/30 focus:border-[#00D4FF] focus:outline-none sm:col-span-2"
                    />
                    <input
                      aria-label="Program"
                      value={program}
                      onChange={(e) => setProgram(e.target.value)}
                      maxLength={100}
                      placeholder="Program, e.g. B.Tech"
                      className="w-full rounded-lg border border-white/10 bg-white/5 p-3 text-white placeholder-white/30 focus:border-[#00D4FF] focus:outline-none"
                    />
                    <input
                      aria-label="Branch"
                      value={branch}
                      onChange={(e) => setBranch(e.target.value)}
                      maxLength={100}
                      placeholder="Branch, e.g. CSE"
                      className="w-full rounded-lg border border-white/10 bg-white/5 p-3 text-white placeholder-white/30 focus:border-[#00D4FF] focus:outline-none"
                    />
                    <select
                      aria-label="Year of study"
                      value={yearOfStudy}
                      onChange={(e) => setYearOfStudy(e.target.value)}
                      className="w-full rounded-lg border border-white/10 bg-[#0A0A1A] p-3 text-white focus:border-[#00D4FF] focus:outline-none"
                    >
                      <option value="">Year of study</option>
                      {[1, 2, 3, 4, 5, 6].map((value) => (
                        <option key={value} value={value}>
                          Year {value}
                        </option>
                      ))}
                    </select>
                  </div>
                </fieldset>
              </motion.section>
            )}

            {step === 2 && (
              <motion.section
                key="step-2"
                variants={stepVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                <h1 className="text-3xl font-bold">Your first goal</h1>
                <p className="mt-3 text-white/60">
                  Start with one. A goal you half-mean is a goal you will skip.
                </p>

                <input
                  autoFocus
                  value={goal}
                  onChange={(e) => {
                    setGoal(e.target.value);
                    setPlan(null);
                    setPlanSource(null);
                  }}
                  placeholder="e.g. Run a 5K"
                  maxLength={120}
                  className="mt-6 w-full rounded-lg border border-white/10 bg-white/5 p-3 text-white placeholder-white/30 focus:border-[#00D4FF] focus:outline-none"
                />

                {!plan && (
                  <button
                    type="button"
                    onClick={() => void buildPlan()}
                    disabled={planning || !goal.trim()}
                    className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-50"
                  >
                    {planning ? <Loader2 size={16} className="animate-spin" /> : <ArrowRight size={16} />}
                    {planning ? 'Building your schedule…' : 'Build my schedule'}
                  </button>
                )}

                {plan && (
                  <div className="mt-6">
                    <p className="text-xs uppercase tracking-wider text-white/40">
                      {planSource === 'ai' ? 'Proposed schedule' : 'Starting rhythm'}
                    </p>
                    <ul className="mt-3 space-y-2">
                      {plan.map((task, index) => (
                        <li
                          key={`${task.title}-${index}`}
                          className="rounded-lg border border-white/10 bg-white/5 p-3"
                        >
                          <p className="text-sm font-medium text-white">{task.title}</p>
                          <p className="mt-1 text-xs text-white/50">
                            {task.scheduled_time} · {task.duration_minutes} min · {task.recurrence}
                          </p>
                          {task.description && (
                            <p className="mt-1 text-xs text-white/60">{task.description}</p>
                          )}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 flex flex-wrap gap-3">
                      <span className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#00D4FF]/30 bg-[#00D4FF]/10 px-4 py-2 text-sm text-[#00D4FF]">
                        <Check size={16} /> Looks good — it saves when you finish
                      </span>
                      <button
                        type="button"
                        onClick={() => void buildPlan()}
                        disabled={planning}
                        className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 px-4 py-2 text-sm text-white/70 hover:bg-white/5 disabled:opacity-50"
                      >
                        <RefreshCw size={16} className={planning ? 'animate-spin' : ''} />
                        Regenerate
                      </button>
                    </div>
                  </div>
                )}
              </motion.section>
            )}

            {step === 3 && (
              <motion.section
                key="step-3"
                variants={stepVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25 }}
              >
                <h1 className="text-3xl font-bold">Make ASCEND yours</h1>

                <label htmlFor="onboarding-timezone" className="mt-8 block text-sm text-white/70">
                  Your timezone
                  <input
                    id="onboarding-timezone"
                    list="onboarding-timezone-options"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-white/10 bg-white/5 p-3 text-white focus:border-[#00D4FF] focus:outline-none"
                  />
                  <datalist id="onboarding-timezone-options">
                    {timezones.map((tz) => (
                      <option key={tz} value={tz} />
                    ))}
                  </datalist>
                </label>
                <p className="mt-1 text-xs text-white/40">
                  Detected from your browser. Change it if that is wrong — every reminder time
                  depends on it.
                </p>

                <div className="mt-8">
                  <label htmlFor="onboarding-tone" className="block text-sm text-white/70">
                    Coaching tone
                  </label>
                  <input
                    id="onboarding-tone"
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={TONE_SCALE.indexOf(tone)}
                    onChange={(e) => setTone(TONE_SCALE[Number(e.target.value)])}
                    className="mt-3 w-full accent-[#00D4FF]"
                  />
                  <div className="mt-1 flex justify-between text-xs text-white/40">
                    <span>Blunt</span>
                    <span>Balanced</span>
                    <span>Gentle</span>
                  </div>
                  <div className="mt-3 rounded-lg border border-white/10 bg-white/5 p-3">
                    <p className="text-sm italic leading-relaxed text-white/80">
                      {TONE_PREVIEWS[tone]}
                    </p>
                  </div>
                </div>

                <div className="mt-8">
                  <p className="text-sm text-white/70">Reminders</p>
                  <p className="mt-1 text-xs text-white/40">
                    A nudge when a block is due. Nothing else.
                  </p>
                  <button
                    type="button"
                    onClick={() => void enableReminders()}
                    // Left enabled when unsupported so an iPhone user can tap it
                    // and get the Add-to-Home-Screen instructions.
                    disabled={subscribed || isPushPending}
                    className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm text-white hover:bg-white/10 disabled:opacity-50"
                  >
                    <Bell size={16} />
                    {subscribed
                      ? 'Reminders are on'
                      : isPushPending
                        ? 'Turning on…'
                        : permission === 'unsupported'
                          ? 'How to get reminders here'
                          : 'Enable reminders'}
                  </button>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {error && (
            <p role="alert" className="mt-6 text-sm text-[#F43F5E]">
              {error}
            </p>
          )}

          <div className="mt-10 flex flex-wrap items-center gap-3">
            {step > 1 && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setStep((step - 1) as 1 | 2)}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 text-sm text-white/60 hover:text-white disabled:opacity-50"
              >
                <ArrowLeft size={16} /> Back
              </button>
            )}

            <GlowButton
              loading={busy}
              disabled={!canContinue}
              onClick={() => (step < 3 ? setStep((step + 1) as 2 | 3) : void finish())}
              className="!bg-gradient-to-r !from-[#00D4FF] !to-[#6C63FF]"
            >
              {step < 3 ? 'Continue' : "Let's go"}
              <ArrowRight size={16} />
            </GlowButton>

            <button
              type="button"
              disabled={busy}
              onClick={() => void finish(true)}
              className="inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm text-white/50 hover:text-white disabled:opacity-50"
            >
              Skip for now
            </button>
          </div>
        </GlassCard>
      </div>
    </main>
  );
}
