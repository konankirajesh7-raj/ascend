'use client';

import { useRef, useEffect, useState, type ComponentType, type CSSProperties } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { motion, useInView } from 'framer-motion';
import {
  Target,
  Brain,
  Zap,
  Calendar,
  TrendingUp,
  Shield,
  ChevronRight,
  Star,

  ArrowRight,
} from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import GradientText from '@/components/ui/GradientText';
import AnimatedCounter from '@/components/ui/AnimatedCounter';
import PixVerseBackground from '@/components/visuals/PixVerseBackground';
import { useVisualPreferences } from '@/lib/hooks/useVisualPreferences';

// Dynamically import HeroScene to avoid SSR issues with Three.js
const HeroScene = dynamic(() => import('@/components/three/HeroScene'), {
  ssr: false,
  loading: () => <div className="absolute inset-0 bg-gradient-to-b from-[#0A0A1A] via-[#1a1035] to-[#0A0A1A]" />,
});

// ─── Typing animation hook ─────────────────────────────────
function useTypingEffect(text: string, speed = 50, delay = 1000) {
  const [displayed, setDisplayed] = useState('');
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setStarted(true), delay);
    return () => clearTimeout(timer);
  }, [delay]);

  useEffect(() => {
    if (!started) return;
    let idx = 0;
    const interval = setInterval(() => {
      setDisplayed(text.slice(0, idx + 1));
      idx++;
      if (idx >= text.length) clearInterval(interval);
    }, speed);
    return () => clearInterval(interval);
  }, [started, text, speed]);

  return displayed;
}

// ─── Scroll-triggered section wrapper ───────────────────────
function AnimatedSection({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: '-100px' });

  return (
    <motion.div
      ref={ref}
      className={className}
      initial={{ opacity: 0, y: 40 }}
      animate={isInView ? { opacity: 1, y: 0 } : { opacity: 0, y: 40 }}
      transition={{ duration: 0.6, delay, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}

// ─── Feature Card ───────────────────────────────────────────
function FeatureCard({
  icon: Icon,
  title,
  description,
  color,
  delay,
}: {
  icon: ComponentType<{ size?: number; style?: CSSProperties }>;
  title: string;
  description: string;
  color: string;
  delay: number;
}) {
  return (
    <AnimatedSection delay={delay}>
      <GlassCard className="p-8 h-full" hoverLift>
        <div
          className="w-12 h-12 rounded-xl flex items-center justify-center mb-5"
          style={{ background: `${color}20`, border: `1px solid ${color}30` }}
        >
          <Icon size={24} style={{ color }} />
        </div>
        <h3 className="text-xl font-semibold mb-3 text-white">{title}</h3>
        <p className="text-[#94A3B8] leading-relaxed">{description}</p>
      </GlassCard>
    </AnimatedSection>
  );
}

// ─── Feature Showcase Row ───────────────────────────────────
function FeatureShowcase({
  title,
  description,
  features,
  reverse = false,
  accentColor,
  emoji,
}: {
  title: string;
  description: string;
  features: string[];
  reverse?: boolean;
  accentColor: string;
  emoji: string;
}) {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: '-100px' });

  return (
    <motion.div
      ref={ref}
      className={`flex flex-col ${
        reverse ? 'md:flex-row-reverse' : 'md:flex-row'
      } items-center gap-12 md:gap-16`}
      initial={{ opacity: 0, x: reverse ? 40 : -40 }}
      animate={isInView ? { opacity: 1, x: 0 } : { opacity: 0, x: reverse ? 40 : -40 }}
      transition={{ duration: 0.7, ease: 'easeOut' }}
    >
      {/* Text side */}
      <div className="flex-1">
        <div className="text-4xl mb-4">{emoji}</div>
        <h3 className="text-2xl md:text-3xl font-bold mb-4 text-white">{title}</h3>
        <p className="text-[#94A3B8] text-lg mb-6 leading-relaxed">{description}</p>
        <ul className="space-y-3">
          {features.map((f, i) => (
            <li key={i} className="flex items-center gap-3 text-[#94A3B8]">
              <ChevronRight size={16} style={{ color: accentColor }} className="flex-shrink-0" />
              <span>{f}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Visual side */}
      <div className="flex-1 w-full">
        <GlassCard className="p-6 md:p-8" hoverLift={false}>
          <div
            className="w-full aspect-video rounded-xl flex items-center justify-center"
            style={{ background: `${accentColor}08`, border: `1px solid ${accentColor}15` }}
          >
            <span className="text-6xl">{emoji}</span>
          </div>
        </GlassCard>
      </div>
    </motion.div>
  );
}

// ─── Stat Counter ───────────────────────────────────────────
function StatCounter({
  value,
  label,
  suffix = '+',
  delay,
}: {
  value: number;
  label: string;
  suffix?: string;
  delay: number;
}) {
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true });

  return (
    <div ref={ref} className="text-center">
      <div className="text-3xl md:text-4xl font-extrabold text-white mb-2">
        {isInView ? (
          <>
            <AnimatedCounter value={value} duration={2000 + delay * 500} />
            {suffix}
          </>
        ) : (
          `0${suffix}`
        )}
      </div>
      <p className="text-sm text-[#94A3B8]">{label}</p>
    </div>
  );
}

// ─── Testimonial Card ───────────────────────────────────────
function TestimonialCard({
  quote,
  name,
  role,
  delay,
}: {
  quote: string;
  name: string;
  role: string;
  delay: number;
}) {
  return (
    <AnimatedSection delay={delay}>
      <GlassCard className="p-6 h-full flex flex-col" hoverLift>
        <div className="flex gap-1 mb-4">
          {[1, 2, 3, 4, 5].map((i) => (
            <Star key={i} size={16} className="text-[#FFD93D] fill-[#FFD93D]" />
          ))}
        </div>
        <p className="text-white/80 italic flex-1 leading-relaxed">&ldquo;{quote}&rdquo;</p>
        <div className="mt-4 pt-4 border-t border-white/5">
          <p className="font-semibold text-white text-sm">{name}</p>
          <p className="text-[#94A3B8] text-xs">{role}</p>
        </div>
      </GlassCard>
    </AnimatedSection>
  );
}

// ═══════════════════════════════════════════════════════════
// MAIN LANDING PAGE
// ═══════════════════════════════════════════════════════════
export default function LandingPage() {
  const { reducedMotion } = useVisualPreferences();
  const subheadline = useTypingEffect(
    'Set goals. Build habits. Get honest AI coaching. Level up.',
    40,
    800
  );

  return (
    <main className="relative min-h-screen bg-[#0A0A1A] overflow-hidden">
      {/* ─── HERO SECTION ──────────────────────────────── */}
      <section className="relative flex flex-col items-center justify-center min-h-screen px-4 text-center">
        <PixVerseBackground className="z-0" />
        {/* 3D Scene */}
        <HeroScene className="z-0" particleCount={500} />

        {/* Gradient overlay for readability */}
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#0A0A1A]/30 to-[#0A0A1A] z-[1]" />

        {/* Content */}
        <motion.div
          className="relative z-10 max-w-4xl mx-auto"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reducedMotion ? 0 : 0.8, delay: reducedMotion ? 0 : 0.2 }}
        >
          <h1 className="text-5xl md:text-7xl font-extrabold mb-6 leading-tight tracking-tight">
            <GradientText shimmer>Turn Goals into Action.</GradientText>
            <br />
            <span className="text-white">Level Up Your Life.</span>
          </h1>

          <p className="text-lg md:text-xl text-[#94A3B8] max-w-2xl mx-auto mb-4 h-8">
            {subheadline}
            <span className="animate-pulse">|</span>
          </p>

          <p className="text-base text-[#94A3B8]/60 max-w-xl mx-auto mb-10">
            Ascend pairs your goals with an AI coach that gives it to you straight,
            a points-and-levels system that rewards consistency, and a schedule that
            adapts when life gets in the way.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 px-8 py-4 text-lg font-semibold text-white bg-[#6C63FF] rounded-xl hover:bg-[#5B54E6] transition-all duration-300 glow-violet hover:scale-105 active:scale-100"
            >
              Start Your Ascent
              <ArrowRight size={20} />
            </Link>

            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-8 py-4 text-lg font-medium text-white/70 hover:text-white bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 hover:border-white/20 transition-all duration-300"
            >
              Sign In
            </Link>
          </div>

          <p className="mt-6 text-sm text-[#94A3B8]/50">
            Free to use · No credit card required
          </p>
        </motion.div>

        {/* Scroll indicator */}
        <motion.div
          className="absolute bottom-8 z-10"
          animate={reducedMotion ? undefined : { y: [0, 8, 0] }}
          transition={reducedMotion ? undefined : { duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        >
          <div className="w-6 h-10 rounded-full border-2 border-white/20 flex items-start justify-center p-2">
            <div className="w-1.5 h-1.5 rounded-full bg-white/40" />
          </div>
        </motion.div>
      </section>

      {/* ─── HOW IT WORKS — FEATURE GRID ───────────── */}
      <section className="relative py-24 px-4">
        <div className="max-w-6xl mx-auto">
          <AnimatedSection className="text-center mb-16">
            <p className="text-sm font-semibold tracking-widest text-[#6C63FF] uppercase mb-4">
              How It Works
            </p>
            <h2 className="text-3xl md:text-5xl font-bold text-white">
              Three layers. <GradientText>One system.</GradientText>
            </h2>
          </AnimatedSection>

          <div className="grid md:grid-cols-3 gap-8">
            <FeatureCard
              icon={Target}
              title="Set Your Goals"
              description="Tell Ascend what you want to achieve. Our AI breaks it down into a realistic weekly schedule of daily tasks — no blank-page paralysis."
              color="#A855F7"
              delay={0}
            />
            <FeatureCard
              icon={Brain}
              title="AI Coach Has Your Back"
              description="Your coach compares what you said you wanted against what you actually did — and says it straight. No empty cheerleading."
              color="#64FFDA"
              delay={0.15}
            />
            <FeatureCard
              icon={Zap}
              title="Level Up"
              description="Earn points for every task, build streaks, unlock badges, and climb from Beginner to Ascended. Consistency is rewarded."
              color="#FFD93D"
              delay={0.3}
            />
          </div>
        </div>
      </section>

      {/* ─── FEATURE SHOWCASES ─────────────────────── */}
      <section className="relative py-16 px-4">
        <div className="max-w-6xl mx-auto space-y-32">
          <FeatureShowcase
            title="Goals → Schedule → Action"
            description="Every task stays visibly connected to the goal it serves. The AI generates a weekly plan based on your goal, and you approve or edit before launch."
            features={[
              'AI-generated weekly and daily schedules',
              'Color-coded tasks by goal',
              'Drag-to-reschedule on desktop',
              'Calendar and timeline views',
            ]}
            accentColor="#A855F7"
            emoji="🎯"
          />

          <FeatureShowcase
            title="An AI Coach That Says It Straight"
            description="When you skip a task three times in a row, the coach doesn't let it slide. It names the pattern, asks why, and proposes a schedule change."
            features={[
              'Skip pattern detection and follow-up',
              'Timetable adjustment proposals',
              'Honest daily and weekly summaries',
              'Configurable tone: blunt ↔ balanced ↔ gentle',
            ]}
            reverse
            accentColor="#64FFDA"
            emoji="🤖"
          />

          <FeatureShowcase
            title="Points, Levels & Badges"
            description="Every completed task earns points. Build streaks for multipliers. Hit milestones to unlock badges from Common to Legendary."
            features={[
              '10 levels from Beginner to Ascended ✨',
              'Streak multipliers up to 3×',
              '15 unique badges across 6 categories',
              '3D celebration animations',
            ]}
            accentColor="#FFD93D"
            emoji="⚡"
          />

          <FeatureShowcase
            title="Stay on Track — Everywhere"
            description="Push notifications remind you before tasks, warn you about streak-ending days, and celebrate your wins. Smart nudges adapt to your patterns."
            features={[
              'Browser push notifications',
              'Smart nudge escalation',
              'Quiet hours respect',
              'PWA — add to home screen',
            ]}
            reverse
            accentColor="#FF6B6B"
            emoji="📱"
          />
        </div>
      </section>

      {/* ─── SOCIAL PROOF ──────────────────────────── */}
      <section className="relative py-24 px-4">
        <div className="max-w-6xl mx-auto">
          {/* Stats */}
          <AnimatedSection className="mb-20">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-8 md:gap-12">
              <StatCounter value={10000} label="Goals tracked" delay={0} />
              <StatCounter value={500000} label="Tasks completed" delay={1} />
              <StatCounter value={50000} label="Badges unlocked" delay={2} />
              <StatCounter value={98} label="Uptime" suffix="%" delay={3} />
            </div>
          </AnimatedSection>

          {/* Testimonials */}
          <AnimatedSection className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold text-white">
              What <GradientText>users</GradientText> are saying
            </h2>
          </AnimatedSection>

          <div className="grid md:grid-cols-3 gap-6">
            <TestimonialCard
              quote="The AI coach actually called me out on skipping my evening study blocks. Uncomfortable? Yes. Effective? Absolutely. I passed my certification on the first try."
              name="Priya K."
              role="Software Engineer"
              delay={0}
            />
            <TestimonialCard
              quote="I've tried every habit tracker out there. Ascend is the first one where I can see how each daily task connects to my actual goals. The schedule adjustments are genius."
              name="Marcus T."
              role="Fitness Coach"
              delay={0.15}
            />
            <TestimonialCard
              quote="The streak system is addictive in the best way. I went from exercising twice a week to a 45-day streak. The level-up animations make my day."
              name="Sara L."
              role="Graduate Student"
              delay={0.3}
            />
          </div>
        </div>
      </section>

      {/* ─── TECH HIGHLIGHTS ───────────────────────── */}
      <section className="relative py-16 px-4">
        <div className="max-w-4xl mx-auto">
          <AnimatedSection className="text-center mb-12">
            <h2 className="text-2xl md:text-3xl font-bold text-white mb-4">
              Built with <GradientText>modern tech</GradientText>
            </h2>
          </AnimatedSection>

          <AnimatedSection delay={0.2}>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { icon: Shield, label: 'Secure by default', desc: 'Row-level security' },
                { icon: Zap, label: 'Lightning fast', desc: 'Edge-deployed' },
                { icon: Calendar, label: 'Smart schedules', desc: 'AI-generated' },
                { icon: TrendingUp, label: 'Real insights', desc: 'Data-grounded' },
              ].map(({ icon: Icon, label, desc }) => (
                <GlassCard key={label} className="p-4 text-center" hoverLift>
                  <Icon size={24} className="mx-auto mb-2 text-[#6C63FF]" />
                  <p className="text-sm font-semibold text-white">{label}</p>
                  <p className="text-xs text-[#94A3B8]">{desc}</p>
                </GlassCard>
              ))}
            </div>
          </AnimatedSection>
        </div>
      </section>

      {/* ─── CTA SECTION ───────────────────────────── */}
      <section className="relative py-24 px-4">
        <div className="max-w-2xl mx-auto text-center">
          <AnimatedSection>
            <h2 className="text-3xl md:text-5xl font-bold mb-6">
              Ready to{' '}
              <GradientText shimmer>Ascend</GradientText>
              ?
            </h2>
            <p className="text-lg text-[#94A3B8] mb-10 leading-relaxed">
              Stop drifting. Start building the habits that actually move you toward your goals.
              Your AI coach is waiting.
            </p>
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 px-10 py-5 text-lg font-semibold text-white bg-[#6C63FF] rounded-xl hover:bg-[#5B54E6] transition-all duration-300 glow-violet hover:scale-105 active:scale-100"
            >
              Get Started Free
              <ArrowRight size={20} />
            </Link>
          </AnimatedSection>
        </div>
      </section>

      {/* ─── FOOTER ────────────────────────────────── */}
      <footer className="border-t border-white/5 py-12 px-4">
        <div className="max-w-6xl mx-auto">
          <div className="grid md:grid-cols-4 gap-8 mb-8">
            {/* Brand */}
            <div>
              <div className="text-xl font-extrabold mb-3">
                <GradientText>ASCEND</GradientText>
              </div>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                Turn goals into daily action. Level up your life with honest AI coaching.
              </p>
            </div>

            {/* Product */}
            <div>
              <h4 className="font-semibold text-white mb-3 text-sm">Product</h4>
              <ul className="space-y-2 text-sm text-[#94A3B8]">
                <li><Link href="/signup" className="hover:text-white transition-colors">Get Started</Link></li>
                <li><Link href="/login" className="hover:text-white transition-colors">Sign In</Link></li>
                <li><span className="opacity-50">Pricing (Coming Soon)</span></li>
              </ul>
            </div>

            {/* Features */}
            <div>
              <h4 className="font-semibold text-white mb-3 text-sm">Features</h4>
              <ul className="space-y-2 text-sm text-[#94A3B8]">
                <li>AI Coach</li>
                <li>Goal Builder</li>
                <li>Points & Levels</li>
                <li>Smart Notifications</li>
              </ul>
            </div>

            {/* Social */}
            <div>
              <h4 className="font-semibold text-white mb-3 text-sm">Connect</h4>
              <div className="flex gap-3">
                <a
                  href="https://x.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Follow ASCEND on X"
                  className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10 transition-all"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                </a>
                <a
                  href="https://github.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="ASCEND GitHub repository"
                  className="w-9 h-9 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/10 transition-all"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.374 0 0 5.373 0 12c0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.509 11.509 0 0112 5.803c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576C20.566 21.797 24 17.3 24 12c0-6.627-5.373-12-12-12z"/></svg>
                </a>
              </div>
            </div>
          </div>

          <div className="border-t border-white/5 pt-8 flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-sm text-[#94A3B8]">
              &copy; {new Date().getFullYear()} Ascend. All rights reserved.
            </p>
            <div className="flex gap-6 text-sm text-[#94A3B8]">
              <Link href="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link>
              <Link href="/terms" className="hover:text-white transition-colors">Terms of Service</Link>
            </div>
          </div>
        </div>
      </footer>
    </main>
  );
}
