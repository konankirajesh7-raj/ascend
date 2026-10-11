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
    border: 'border-info/40',
    glow: '',
    text: 'text-info-ink',
  },
  rare: {
    border: 'border-primary/50',
    glow: '',
    text: 'text-primary-ink',
  },
  epic: {
    border: 'border-accent/60',
    glow: '',
    text: 'text-accent-ink',
  },
  legendary: {
    border: 'border-gold',
    glow: '',
    text: 'text-gold-ink',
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
          className="absolute h-1 w-1 rounded-full bg-accent"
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
          <h1 className="text-3xl font-extrabold text-fg">
            <GradientText>
              Achievement Badges
            </GradientText>
          </h1>
          <p className="mt-1 text-sm text-muted">
            Compounding consistency yields legendary trophies.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface px-4 py-2 text-xs font-semibold text-fg">
          <Trophy size={16} className="text-warning-ink" />
          <span>
            {earnedCount} / {BADGE_DEFINITIONS.length} Unlocked
          </span>
        </div>
      </header>

      {error && (
        <GlassCard className="p-4 text-sm text-danger-ink">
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
                ? 'bg-primary text-white shadow-lg shadow-primary/30'
                : 'bg-surface-2 text-muted hover:bg-surface-3 hover:text-fg'
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      {/* Badges Grid */}
      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted">Loading trophies...</div>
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
                    ? `${style.border} ${style.glow} bg-surface shadow-card ${
                        badge.rarity === 'rare' ? 'animate-pulse' : ''
                      } ${badge.rarity === 'legendary' ? 'animate-pulse-glow' : ''}`
                    : 'opacity-40 grayscale hover:opacity-70 hover:grayscale-0'
                }`}
              >
                {isEarned && badge.rarity === 'epic' && <ParticleDrift />}
                {isEarned && badge.rarity === 'legendary' && <Sparkle />}

                <div className="relative mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-2 text-4xl shadow-inner">
                  {badge.icon}
                  {!isEarned && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-overlay text-fg-soft">
                      <Lock size={18} />
                    </div>
                  )}
                </div>

                <h3 className="text-sm font-bold text-fg">{badge.name}</h3>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted">
                  {badge.description}
                </p>

                <div className="mt-3 flex items-center justify-center gap-1.5 border-t border-border pt-2">
                  <span className={`text-[10px] font-bold uppercase tracking-wider ${style.text}`}>
                    {badge.rarity}
                  </span>
                  <span className="text-[10px] text-subtle">•</span>
                  <span className="text-[10px] font-semibold text-warning-ink">
                    +{badge.points_value} XP
                  </span>
                </div>

                {isEarned && (
                  <p className="mt-1 text-[10px] text-subtle">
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
            <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl border border-border bg-surface-2 text-6xl shadow-2xl">
              {selectedBadge.icon}
            </div>

            <div>
              <div className="mb-1 flex items-center justify-center gap-2">
                <span
                  className={`rounded-full bg-surface-3 px-2.5 py-0.5 text-xs font-bold uppercase tracking-wider ${
                    rarityStyles[selectedBadge.rarity].text
                  }`}
                >
                  {selectedBadge.rarity}
                </span>
                <span className="text-xs font-semibold text-warning-ink">
                  +{selectedBadge.points_value} XP
                </span>
              </div>
              <h2 className="text-2xl font-extrabold text-fg">{selectedBadge.name}</h2>
              <p className="mt-1 text-sm text-fg-soft">{selectedBadge.description}</p>
            </div>

            <div className="space-y-2 rounded-xl border border-border bg-surface p-4 text-left text-xs">
              <div className="flex justify-between gap-4">
                <span className="text-muted">Category:</span>
                <span className="font-semibold capitalize text-fg">{selectedBadge.category}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="shrink-0 text-muted">How it&apos;s earned:</span>
                <span className="text-right font-semibold text-fg">{selectedBadge.criteria}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-muted">Status:</span>
                <span
                  className={`flex items-center gap-1 font-semibold ${
                    selectedEarnedAt ? 'text-success-ink' : 'text-warning-ink'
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
                  <span className="text-muted">Date earned:</span>
                  <span className="font-semibold text-fg">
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
                  className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-surface px-3.5 py-1.5 text-xs font-medium text-fg-soft transition-colors hover:bg-surface-3 hover:text-fg"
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
