'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { CheckCircle2, Lock, Share2, Sparkles, Trophy } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import Modal from '@/components/ui/Modal';
import GlowButton from '@/components/ui/GlowButton';
import GradientText from '@/components/ui/GradientText';
import {
  BADGE_CATEGORIES,
  BADGE_DEFINITIONS,
  useEarnedBadges,
  type BadgeDefinition,
} from '@/lib/utils/badges';
import { emitCelebration, type BadgeRarity } from '@/lib/utils/celebrate';

const categories = ['all', ...BADGE_CATEGORIES] as const;

const SEEN_STORAGE_KEY = 'ascend:seen-badges';
const RARITY_ORDER: BadgeRarity[] = ['common', 'rare', 'epic', 'legendary'];

/** Earned rows carry the slug; rarity lives in the display catalogue. */
const rarityOf = (slug: string): BadgeRarity =>
  BADGE_DEFINITIONS.find((item) => item.id === slug)?.rarity ?? 'common';

const rarityStyles: Record<BadgeRarity, { border: string; glow: string; text: string }> = {
  common: {
    border: 'border-blue-500/40',
    glow: 'shadow-[0_0_15px_rgba(59,130,246,0.2)]',
    text: 'text-blue-400',
  },
  rare: {
    border: 'border-purple-500/50',
    glow: 'shadow-[0_0_20px_rgba(168,85,247,0.3)]',
    text: 'text-purple-400',
  },
  epic: {
    border: 'border-orange-500/60',
    glow: 'shadow-[0_0_25px_rgba(249,115,22,0.35)]',
    text: 'text-orange-400',
  },
  legendary: {
    border: 'border-[#FFD700]',
    glow: 'shadow-[0_0_30px_rgba(255,215,0,0.5)]',
    text: 'text-[#FFD700]',
  },
};

function readSeenBadges(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SEEN_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function writeSeenBadges(slugs: string[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(slugs));
  } catch {
    // Private mode / quota — the reveal simply replays next visit.
  }
}

/** Epic tier: a few motes drifting off the badge. */
function ParticleDrift() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
      {[0, 1, 2, 3].map((index) => (
        <motion.span
          key={index}
          className="absolute h-1 w-1 rounded-full bg-orange-300"
          style={{ left: `${18 + index * 21}%`, bottom: '12%' }}
          animate={{ y: [0, -38], opacity: [0, 0.9, 0], scale: [0.6, 1, 0.4] }}
          transition={{
            duration: 2.6,
            repeat: Infinity,
            delay: index * 0.55,
            ease: 'easeOut',
          }}
        />
      ))}
    </span>
  );
}

/** Legendary tier: a slow sparkle orbiting the corner. */
function Sparkle() {
  return (
    <motion.span
      aria-hidden
      className="pointer-events-none absolute right-2 top-2 text-sm"
      animate={{ opacity: [0.3, 1, 0.3], rotate: [0, 20, -12, 0], scale: [0.85, 1.15, 0.85] }}
      transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
    >
      ✦
    </motion.span>
  );
}

export default function BadgesPage() {
  const [category, setCategory] = useState<(typeof categories)[number]>('all');
  const [selectedBadge, setSelectedBadge] = useState<BadgeDefinition | null>(null);

  const { earnedBySlug, earned, isLoading, error, evaluate } = useEarnedBadges();
  const hasEvaluated = useRef(false);
  const hasRevealed = useRef(false);

  // Opening the page is a natural moment to let Postgres re-check the rules —
  // the awarder is idempotent, so this only ever surfaces genuinely new badges.
  useEffect(() => {
    if (hasEvaluated.current) return;
    hasEvaluated.current = true;

    void (async () => {
      const awarded = await evaluate();
      for (const badge of awarded) {
        const definition = BADGE_DEFINITIONS.find((item) => item.id === badge.slug);
        emitCelebration('ascend:badge-unlocked', {
          slug: badge.slug,
          name: badge.name,
          points: badge.points,
          rarity: definition?.rarity ?? 'common',
        });
      }
    })();
  }, [evaluate]);

  // "3D reveal on first view after earning": anything earned that this browser
  // has not shown yet gets one explosion, at the rarest tier in the batch.
  useEffect(() => {
    if (isLoading || hasRevealed.current || earned.length === 0) return;

    const seen = readSeenBadges();
    const unseen = earned.filter((row) => !seen.includes(row.slug));
    if (unseen.length === 0) return;

    hasRevealed.current = true;

    // Announce the rarest of the batch through the shared celebration bus, so
    // the single <CelebrationLayer> in the dashboard layout renders it. The
    // page used to own a second BadgeExplosion, which double-fired.
    const rarest = [...unseen].sort(
      (a, b) =>
        RARITY_ORDER.indexOf(rarityOf(b.slug)) - RARITY_ORDER.indexOf(rarityOf(a.slug)),
    )[0];

    const definition = BADGE_DEFINITIONS.find((item) => item.id === rarest.slug);
    emitCelebration('ascend:badge-unlocked', {
      slug: rarest.slug,
      name: definition?.name ?? 'New badge',
      points: definition?.points_value ?? 0,
      rarity: rarityOf(rarest.slug),
    });

    writeSeenBadges([...seen, ...unseen.map((row) => row.slug)]);
  }, [earned, isLoading]);

  const filteredBadges = useMemo(
    () => BADGE_DEFINITIONS.filter((b) => category === 'all' || b.category === category),
    [category]
  );

  const earnedCount = useMemo(
    () => BADGE_DEFINITIONS.filter((b) => earnedBySlug.has(b.id)).length,
    [earnedBySlug]
  );

  const handleOpenBadge = (badge: BadgeDefinition) => {
    setSelectedBadge(badge);
  };

  const shareBadge = async (badge: BadgeDefinition) => {
    const text = `Unlocked "${badge.name}" on ASCEND — ${badge.criteria}.`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: badge.name, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      toast.success('Copied to your clipboard');
    } catch {
      // Cancelled share or no clipboard permission — nothing worth alarming over.
    }
  };

  const selectedEarnedAt = selectedBadge ? earnedBySlug.get(selectedBadge.id) : undefined;

  return (
    <main className="space-y-6">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-3xl font-extrabold text-white">
            <GradientText from="#F59E0B" to="#EF4444">
              Achievement Badges
            </GradientText>
          </h1>
          <p className="mt-1 text-sm text-white/60">
            Compounding consistency yields legendary trophies.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white">
          <Trophy size={16} className="text-amber-400" />
          <span>
            {earnedCount} / {BADGE_DEFINITIONS.length} Unlocked
          </span>
        </div>
      </header>

      {error && (
        <GlassCard className="p-4 text-sm text-red-200">
          Your trophy case couldn&apos;t be loaded. Everything below shows as locked until it is.
        </GlassCard>
      )}

      {/* Category filter tabs */}
      <div className="flex flex-wrap gap-2">
        {categories.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setCategory(item)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition-all ${
              category === item
                ? 'bg-[#6C63FF] text-white shadow-lg shadow-[#6C63FF]/30'
                : 'bg-white/5 text-white/60 hover:bg-white/10 hover:text-white'
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      {/* Badges Grid */}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-white/50">Loading trophies...</div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filteredBadges.map((badge) => {
            const earnedAt = earnedBySlug.get(badge.id);
            const isEarned = earnedAt !== undefined;
            const style = rarityStyles[badge.rarity];

            return (
              <GlassCard
                key={badge.id}
                onClick={() => handleOpenBadge(badge)}
                className={`relative cursor-pointer p-5 text-center transition-all duration-300 hover:scale-105 ${
                  isEarned
                    ? `${style.border} ${style.glow} bg-white/[0.07] ${
                        badge.rarity === 'rare' ? 'animate-pulse' : ''
                      } ${badge.rarity === 'legendary' ? 'animate-pulse-glow' : ''}`
                    : 'opacity-40 grayscale hover:opacity-70 hover:grayscale-0'
                }`}
              >
                {isEarned && badge.rarity === 'epic' && <ParticleDrift />}
                {isEarned && badge.rarity === 'legendary' && <Sparkle />}

                <div className="relative mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-black/30 text-4xl shadow-inner">
                  {badge.icon}
                  {!isEarned && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/50 text-white/70">
                      <Lock size={18} />
                    </div>
                  )}
                </div>

                <h3 className="text-sm font-bold text-white">{badge.name}</h3>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-white/60">
                  {badge.description}
                </p>

                <div className="mt-3 flex items-center justify-center gap-1.5 border-t border-white/10 pt-2">
                  <span className={`text-[10px] font-bold uppercase tracking-wider ${style.text}`}>
                    {badge.rarity}
                  </span>
                  <span className="text-[10px] text-white/40">•</span>
                  <span className="text-[10px] font-semibold text-amber-300">
                    +{badge.points_value} XP
                  </span>
                </div>

                {isEarned && (
                  <p className="mt-1 text-[10px] text-white/40">
                    {format(new Date(earnedAt), 'd MMM yyyy')}
                  </p>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* Badge Detail Modal (P5-10) */}
      {selectedBadge && (
        <Modal
          isOpen={Boolean(selectedBadge)}
          onClose={() => setSelectedBadge(null)}
          title="Trophy Details"
        >
          <div className="space-y-4 text-center">
            <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl border border-white/10 bg-black/40 text-6xl shadow-2xl">
              {selectedBadge.icon}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-center gap-2">
                <span
                  className={`rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
                    rarityStyles[selectedBadge.rarity].text
                  }`}
                >
                  {selectedBadge.rarity}
                </span>
                <span className="text-xs font-semibold text-amber-300">
                  +{selectedBadge.points_value} XP
                </span>
              </div>
              <h2 className="text-2xl font-extrabold text-white">{selectedBadge.name}</h2>
              <p className="mt-1 text-sm text-white/70">{selectedBadge.description}</p>
            </div>

            <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-4 text-left text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-white/50">Category:</span>
                <span className="font-semibold capitalize text-white">{selectedBadge.category}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-white/50">How it&apos;s earned:</span>
                <span className="text-right font-semibold text-white">{selectedBadge.criteria}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-white/50">Status:</span>
                <span
                  className={`flex items-center gap-1 font-semibold ${
                    selectedEarnedAt ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {selectedEarnedAt ? (
                    <>
                      <CheckCircle2 size={13} /> Unlocked
                    </>
                  ) : (
                    <>
                      <Lock size={13} /> Locked
                    </>
                  )}
                </span>
              </div>
              {selectedEarnedAt && (
                <div className="flex justify-between gap-4">
                  <span className="text-white/50">Date earned:</span>
                  <span className="font-semibold text-white">
                    {format(new Date(selectedEarnedAt), 'PPP')}
                  </span>
                </div>
              )}
            </div>

            {selectedEarnedAt && (
              <div className="flex justify-center gap-2 pt-2">
                <GlowButton
                  size="sm"
                  onClick={() =>
                    emitCelebration('ascend:badge-unlocked', {
                      slug: selectedBadge.id,
                      name: selectedBadge.name,
                      points: selectedBadge.points_value,
                      rarity: selectedBadge.rarity,
                    })
                  }
                >
                  <Sparkles size={14} /> Celebrate Trophy
                </GlowButton>
                <button
                  type="button"
                  onClick={() => void shareBadge(selectedBadge)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Share2 size={14} /> Share
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </main>
  );
}
