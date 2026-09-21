'use client';

import { useMemo, useState } from 'react';
import { Sparkles, Trophy, Lock, CheckCircle2 } from 'lucide-react';
import GlassCard from '@/components/ui/GlassCard';
import Modal from '@/components/ui/Modal';
import GlowButton from '@/components/ui/GlowButton';
import GradientText from '@/components/ui/GradientText';
import BadgeExplosion from '@/components/three/BadgeExplosion';
import { BADGE_DEFINITIONS, type BadgeDefinition } from '@/lib/utils/badges';
import { useProgressStats } from '@/lib/hooks/useProgressStats';

const categories = [
  'all',
  'streak',
  'completion',
  'consistency',
  'milestone',
  'comeback',
  'special',
] as const;

export default function BadgesPage() {
  const [category, setCategory] = useState<(typeof categories)[number]>('all');
  const [selectedBadge, setSelectedBadge] = useState<BadgeDefinition | null>(null);
  const [triggerExplosion, setTriggerExplosion] = useState(false);
  const [explosionRarity, setExplosionRarity] = useState<
    'common' | 'rare' | 'epic' | 'legendary'
  >('common');

  const { stats, isLoading } = useProgressStats();

  const earned = useMemo(() => {
    return new Set(
      BADGE_DEFINITIONS.filter((badge) => {
        const type = badge.requirement.type;
        const value = badge.requirement.value;
        if (type === 'streak') return stats.currentStreak >= Number(value);
        if (type === 'tasks_completed') return stats.tasksCompleted >= Number(value);
        return false;
      }).map((b) => b.id)
    );
  }, [stats]);

  const filteredBadges = BADGE_DEFINITIONS.filter(
    (b) => category === 'all' || b.category === category
  );

  const earnedCount = BADGE_DEFINITIONS.filter((b) => earned.has(b.id)).length;

  const handleOpenBadge = (badge: BadgeDefinition) => {
    setSelectedBadge(badge);
    if (earned.has(badge.id)) {
      setExplosionRarity(badge.rarity.toLowerCase() as 'common' | 'rare' | 'epic' | 'legendary');
      setTriggerExplosion(true);
    }
  };

  const rarityStyles: Record<string, { border: string; glow: string; text: string }> = {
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
      border: 'border-amber-500/60',
      glow: 'shadow-[0_0_25px_rgba(245,158,11,0.35)]',
      text: 'text-amber-400',
    },
    legendary: {
      border: 'border-[#FFD700]',
      glow: 'shadow-[0_0_30px_rgba(255,215,0,0.5)]',
      text: 'text-[#FFD700]',
    },
  };

  return (
    <main className="space-y-6">
      {/* 3D Badge Explosion */}
      <BadgeExplosion
        trigger={triggerExplosion}
        rarity={explosionRarity}
        onComplete={() => setTriggerExplosion(false)}
      />

      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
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
            const isEarned = earned.has(badge.id);
            const style = rarityStyles[badge.rarity.toLowerCase()] || rarityStyles.common;

            return (
              <GlassCard
                key={badge.id}
                onClick={() => handleOpenBadge(badge)}
                className={`p-5 text-center cursor-pointer transition-all duration-300 hover:scale-105 ${
                  isEarned
                    ? `${style.border} ${style.glow} bg-white/[0.07]`
                    : 'opacity-40 grayscale hover:opacity-70 hover:grayscale-0'
                }`}
              >
                <div className="relative mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-black/30 text-4xl shadow-inner">
                  {badge.icon}
                  {!isEarned && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/50 text-white/70">
                      <Lock size={18} />
                    </div>
                  )}
                </div>

                <h3 className="font-bold text-sm text-white">{badge.name}</h3>
                <p className="mt-1 line-clamp-2 text-[11px] text-white/60 leading-relaxed">
                  {badge.description}
                </p>

                <div className="mt-3 flex items-center justify-center gap-1.5 pt-2 border-t border-white/10">
                  <span className={`text-[10px] font-bold uppercase tracking-wider ${style.text}`}>
                    {badge.rarity}
                  </span>
                  <span className="text-[10px] text-white/40">•</span>
                  <span className="text-[10px] font-semibold text-amber-300">
                    +{badge.points_value} XP
                  </span>
                </div>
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
          <div className="text-center space-y-4">
            <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl bg-black/40 text-6xl shadow-2xl border border-white/10">
              {selectedBadge.icon}
            </div>

            <div>
              <div className="flex items-center justify-center gap-2 mb-1">
                <span
                  className={`text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-white/10 ${
                    rarityStyles[selectedBadge.rarity.toLowerCase()]?.text || 'text-white'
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

            <div className="rounded-xl bg-white/5 p-4 text-xs text-left space-y-2 border border-white/10">
              <div className="flex justify-between">
                <span className="text-white/50">Category:</span>
                <span className="font-semibold text-white capitalize">{selectedBadge.category}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">Requirement:</span>
                <span className="font-semibold text-white">
                  {selectedBadge.requirement.type === 'streak'
                    ? `Maintain a ${selectedBadge.requirement.value}-day streak`
                    : selectedBadge.requirement.type === 'tasks_completed'
                    ? `Complete ${selectedBadge.requirement.value} tasks`
                    : `Special milestone`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-white/50">Status:</span>
                <span
                  className={`font-semibold flex items-center gap-1 ${
                    earned.has(selectedBadge.id) ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {earned.has(selectedBadge.id) ? (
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
            </div>

            <div className="flex justify-center pt-2">
              {earned.has(selectedBadge.id) && (
                <GlowButton
                  size="sm"
                  onClick={() => {
                    setExplosionRarity(
                      selectedBadge.rarity.toLowerCase() as
                        | 'common'
                        | 'rare'
                        | 'epic'
                        | 'legendary'
                    );
                    setTriggerExplosion(true);
                  }}
                >
                  <Sparkles size={14} /> Celebrate Trophy
                </GlowButton>
              )}
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}