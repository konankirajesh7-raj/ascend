'use client';

import { useRef, useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, useInView } from 'framer-motion';
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  Camera,
  CheckCircle2,
  FileText,
  Globe,
  IndianRupee,
  Lock,
  MessageCircle,
  Mic,
  Radar,
  Search,
  ShieldCheck,
  Trophy,
} from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GradientText from '@/components/ui/GradientText';
import PixVerseBackground from '@/components/visuals/PixVerseBackground';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

// Three.js stays out of the server render.
const HeroScene = dynamic(() => import('@/components/three/HeroScene'), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-gradient-to-b from-[#0A0A1A] via-[#1a1035] to-[#0A0A1A]" />,
});

function useTypingEffect(text: string, speed = 45, delay = 800) {
  const [displayed, setDisplayed] = useState('');
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStarted(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);

  useEffect(() => {
    if (!started) return;
    let index = 0;
    const interval = setInterval(() => {
      setDisplayed(text.slice(0, index + 1));
      index += 1;
      if (index >= text.length) clearInterval(interval);
    }, speed);
    return () => clearInterval(interval);
  }, [started, text, speed]);

  return displayed;
}

function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const ref = useRef(null);
  const inView = useInView(ref, { once: true, margin: '-80px' });
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: 32 }}
      animate={inView ? { opacity: 1, y: 0 } : { opacity: 0, y: 32 }}
      transition={{ duration: 0.55, delay, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}

// ─── The story: Information → Action → Tracking ─────────────
const STEPS = [
  {
    word: 'Information',
    color: '#A855F7',
    icon: FileText,
    title: 'Any notice, any form',
    body: 'A 4-page PDF, a photo of the notice board, a WhatsApp forward, or your college’s notices page. ASCEND reads the deadlines, documents, fees, eligibility and who it is for — each fact with the page it came from, in English and తెలుగు.',
  },
  {
    word: 'Action',
    color: '#64FFDA',
    icon: CalendarClock,
    title: '“You have 4 tasks”',
    body: 'Every step becomes a task, planned in your free time before its deadline — around the classes on your own timetable. Check the list, change anything, tap Add. Nothing is saved until you do.',
  },
  {
    word: 'Tracking',
    color: '#FFD93D',
    icon: Radar,
    title: 'Nothing slips',
    body: 'A checklist per notice, a deadline calendar, reminders 7, 3 and 1 day before, a fee tracker and a four-week deadline radar. Your coach knows what is due and which papers are still missing.',
  },
] as const;

/** An illustration of the review screen, using the sample scholarship circular's steps. */
function ReviewMock() {
  const rows = [
    { title: 'Apply online on the ePASS portal', when: 'Mon · 17:00', due: 'due Sat', tone: 'text-amber-200' },
    { title: 'Pay the processing fee — ₹100', when: 'Mon · 17:30', due: 'due Sat', tone: 'text-amber-200' },
    { title: 'Print and submit with documents', when: 'Fri · 17:00', due: 'due Wed', tone: 'text-white/50' },
    { title: 'Biometric authentication', when: 'Thu · 10:00', due: 'Seminar Hall 1', tone: 'text-white/50' },
  ];
  return (
    <GlassCard className="p-5 md:p-6" hoverLift={false}>
      <p className="text-[11px] font-semibold uppercase tracking-widest text-[#64FFDA]">Post-Matric Scholarship 2026-27 · 4 pages</p>
      <p className="mt-2 text-2xl font-extrabold text-white">
        You have <span className="text-[#64FFDA]">4</span> tasks
      </p>
      <p className="mb-4 text-xs text-white/50">Planned in your free time, before each deadline.</p>
      <ul className="space-y-2">
        {rows.map((row) => (
          <li key={row.title} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
            <CheckCircle2 size={18} className="flex-shrink-0 text-[#64FFDA]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-white">{row.title}</span>
              <span className="text-[11px] text-white/55">
                {row.when} · <span className={row.tone}>{row.due}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-[11px] text-white/40">Documents: 3 of 10 already in your vault · Eligibility: you qualify</p>
    </GlassCard>
  );
}

const FEATURES: { icon: ComponentType<{ size?: number; style?: CSSProperties }>; color: string; title: string; body: string }[] = [
  { icon: Camera, color: '#A855F7', title: 'Photo, PDF, WhatsApp, notice board', body: 'Snap a board with several notices and each becomes its own. Share straight from WhatsApp, or let ASCEND watch your college’s notices page.' },
  { icon: CalendarClock, color: '#64FFDA', title: 'Planned around your timetable', body: 'Photograph your class timetable once. Every task lands in real free time — evenings first — and a deadline that is too close is flagged.' },
  { icon: Mic, color: '#00D4FF', title: 'Add tasks by typing, voice or photo', body: '“Submit lab record by Friday 5pm” — typed, spoken in English or Telugu, or a photo of your to-do list. Press Ctrl+K anywhere.' },
  { icon: MessageCircle, color: '#FF6B6B', title: 'A coach that knows your notices', body: '“Scholarship form due in 3 days — 7 of 10 papers still missing.” It proposes tasks as cards you confirm; it never changes your plan behind your back.' },
  { icon: Search, color: '#FFD93D', title: 'Search everything, find resources', body: 'Find any notice, task or document in a keystroke — typos forgiven. Look up free study resources for a topic, and check a notice against official sites.' },
  { icon: Trophy, color: '#34D399', title: 'Rewarded for finishing on time', body: 'Points, streaks and badges like Deadline Slayer and Early Filer — for the work that actually has a deadline.' },
];

const TRUST = [
  { icon: Lock, title: 'Yours alone', body: 'Row-level security on every table and private file storage. Search and the coach only ever see your own data.' },
  { icon: ShieldCheck, title: 'Notices are data', body: 'Text inside a notice can’t instruct the AI. Nothing is written until you confirm the list.' },
  { icon: Globe, title: 'Checked, not guessed', body: '“Check online” compares a notice with official sources and says when it can’t confirm it.' },
  { icon: BellRing, title: 'Reminders that respect you', body: 'A morning plan at 7, reminders before deadlines, and quiet hours that are actually quiet.' },
];

export default function LandingPage() {
  const { reducedMotion } = useVisualPreferences();
  const subheadline = useTypingEffect('Upload a circular. Get your tasks. Never miss a deadline.');

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0A0A1A]">
      {/* ─── HERO ─────────────────────────────────────── */}
      <section className="relative flex min-h-screen flex-col items-center justify-center px-4 text-center">
        <PixVerseBackground className="z-0" />
        <HeroScene className="z-0" particleCount={500} />
        <div className="absolute inset-0 z-[1] bg-gradient-to-b from-transparent via-[#0A0A1A]/30 to-[#0A0A1A]" />

        <motion.div
          className="relative z-10 mx-auto max-w-4xl"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.8, delay: reducedMotion ? 0 : 0.2 }}
        >
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.3em] text-[#64FFDA]">Information → Action → Tracking</p>
          <h1 className="mb-6 text-4xl font-extrabold leading-tight tracking-tight md:text-7xl">
            <GradientText shimmer>College notices,</GradientText>
            <br />
            <span className="text-white">turned into a plan you follow.</span>
          </h1>

          <p className="mx-auto mb-4 min-h-14 max-w-2xl text-lg text-[#94A3B8] md:min-h-8 md:text-xl">
            {subheadline}
            <span className="animate-pulse">|</span>
          </p>

          <p className="mx-auto mb-10 max-w-xl text-base text-[#94A3B8]/70">
            ASCEND reads the circular you would rather not, pulls out every deadline, document and fee, and fits the work into your week — then
            keeps you on it with reminders, a checklist and an honest AI coach.
          </p>

          <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
            <Link
              href="/signup"
              className="glow-violet inline-flex items-center gap-2 rounded-xl bg-[#6C63FF] px-8 py-4 text-lg font-semibold text-white transition-all duration-300 hover:scale-105 hover:bg-[#5B54E6] active:scale-100"
            >
              Try it with a sample notice
              <ArrowRight size={20} />
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-8 py-4 text-lg font-medium text-white/70 transition-all duration-300 hover:border-white/20 hover:bg-white/10 hover:text-white"
            >
              Sign in
            </Link>
          </div>

          <p className="mt-6 text-sm text-[#94A3B8]/60">Free · English and తెలుగు · Works on your phone</p>
        </motion.div>

        <motion.div
          className="absolute bottom-8 z-10"
          animate={reducedMotion ? undefined : { y: [0, 8, 0] }}
          transition={reducedMotion ? undefined : { duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        >
          <div className="flex h-10 w-6 items-start justify-center rounded-full border-2 border-white/20 p-2">
            <div className="h-1.5 w-1.5 rounded-full bg-white/40" />
          </div>
        </motion.div>
      </section>

      {/* ─── THE STORY ────────────────────────────────── */}
      <section className="relative px-4 py-24">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-14 text-center">
            <p className="mb-4 text-sm font-semibold uppercase tracking-widest text-[#6C63FF]">How it works</p>
            <h2 className="text-3xl font-bold text-white md:text-5xl">
              From a notice to <GradientText>done</GradientText>, in three steps.
            </h2>
          </Reveal>

          <div className="grid items-start gap-10 lg:grid-cols-2">
            <ol className="space-y-5">
              {STEPS.map((step, index) => (
                <Reveal key={step.word} delay={index * 0.12}>
                  <li className="flex gap-4">
                    <span
                      className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl"
                      style={{ background: `${step.color}20`, border: `1px solid ${step.color}40` }}
                    >
                      <step.icon size={22} style={{ color: step.color }} />
                    </span>
                    <span>
                      <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: step.color }}>
                        {index + 1}. {step.word}
                      </span>
                      <span className="mt-1 block text-xl font-semibold text-white">{step.title}</span>
                      <span className="mt-1 block leading-relaxed text-[#94A3B8]">{step.body}</span>
                    </span>
                  </li>
                </Reveal>
              ))}
            </ol>
            <Reveal delay={0.2}>
              <ReviewMock />
            </Reveal>
          </div>
        </div>
      </section>

      {/* ─── FEATURES ─────────────────────────────────── */}
      <section className="relative px-4 py-16">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-12 text-center">
            <h2 className="text-3xl font-bold text-white md:text-4xl">
              Built for the way <GradientText>college actually works</GradientText>
            </h2>
          </Reveal>
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature, index) => (
              <Reveal key={feature.title} delay={(index % 3) * 0.1}>
                <GlassCard className="h-full p-6" hoverLift>
                  <div
                    className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl"
                    style={{ background: `${feature.color}20`, border: `1px solid ${feature.color}30` }}
                  >
                    <feature.icon size={22} style={{ color: feature.color }} />
                  </div>
                  <h3 className="mb-2 text-lg font-semibold text-white">{feature.title}</h3>
                  <p className="leading-relaxed text-[#94A3B8]">{feature.body}</p>
                </GlassCard>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ─── TRUST ────────────────────────────────────── */}
      <section className="relative px-4 py-16">
        <div className="mx-auto max-w-5xl">
          <Reveal className="mb-10 text-center">
            <h2 className="text-2xl font-bold text-white md:text-3xl">
              Your notices, <GradientText>handled carefully</GradientText>
            </h2>
          </Reveal>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map(({ icon: Icon, title, body }, index) => (
              <Reveal key={title} delay={index * 0.08}>
                <GlassCard className="h-full p-5" hoverLift>
                  <Icon size={22} className="mb-2 text-[#64FFDA]" />
                  <p className="text-sm font-semibold text-white">{title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">{body}</p>
                </GlassCard>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ─── CTA ──────────────────────────────────────── */}
      <section className="relative px-4 py-24">
        <div className="mx-auto max-w-2xl text-center">
          <Reveal>
            <h2 className="mb-6 text-3xl font-bold md:text-5xl">
              Next circular? <GradientText shimmer>Handled.</GradientText>
            </h2>
            <p className="mb-10 text-lg leading-relaxed text-[#94A3B8]">
              Sign up, tap “Try a sample 4-page scholarship circular”, and watch it become tasks, a calendar and a checklist in under a minute.
            </p>
            <Link
              href="/signup"
              className="glow-violet inline-flex items-center gap-2 rounded-xl bg-[#6C63FF] px-10 py-5 text-lg font-semibold text-white transition-all duration-300 hover:scale-105 hover:bg-[#5B54E6] active:scale-100"
            >
              Get started free
              <ArrowRight size={20} />
            </Link>
            <p className="mt-6 flex items-center justify-center gap-2 text-xs text-[#94A3B8]/60">
              <IndianRupee size={12} /> No payment, ever needed for the core features
            </p>
          </Reveal>
        </div>
      </section>

      {/* ─── FOOTER ───────────────────────────────────── */}
      <footer className="border-t border-white/5 px-4 py-12">
        <div className="mx-auto max-w-6xl">
          <div className="mb-8 grid gap-8 md:grid-cols-3">
            <div>
              <div className="mb-3 text-xl font-extrabold">
                <GradientText>ASCEND</GradientText>
              </div>
              <p className="text-sm leading-relaxed text-[#94A3B8]">College notices turned into action — planned, reminded and tracked.</p>
            </div>
            <div>
              <h4 className="mb-3 text-sm font-semibold text-white">Product</h4>
              <ul className="space-y-2 text-sm text-[#94A3B8]">
                <li>
                  <Link href="/signup" className="transition-colors hover:text-white">
                    Get started
                  </Link>
                </li>
                <li>
                  <Link href="/login" className="transition-colors hover:text-white">
                    Sign in
                  </Link>
                </li>
              </ul>
            </div>
            <div>
              <h4 className="mb-3 text-sm font-semibold text-white">Inside</h4>
              <ul className="space-y-2 text-sm text-[#94A3B8]">
                <li>Notice reader and planner</li>
                <li>Deadline calendar and radar</li>
                <li>Voice and photo capture</li>
                <li>AI coach and search</li>
              </ul>
            </div>
          </div>
          <div className="flex flex-col items-center justify-between gap-4 border-t border-white/5 pt-8 md:flex-row">
            <p className="text-sm text-[#94A3B8]">&copy; {new Date().getFullYear()} Ascend.</p>
            <div className="flex gap-6 text-sm text-[#94A3B8]">
              <Link href="/privacy" className="transition-colors hover:text-white">
                Privacy Policy
              </Link>
              <Link href="/terms" className="transition-colors hover:text-white">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </main>
  );
}
