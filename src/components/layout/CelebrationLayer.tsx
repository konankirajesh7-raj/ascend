'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import { onCelebration, type BadgeRarity } from '@/lib/utils/celebrate';

// Both are heavy Three.js scenes that only ever run for a few seconds, so they
// are code-split out of the dashboard's shared chunk (plan P7-15).
const LevelUpBlast = dynamic(() => import('@/components/three/LevelUpBlast'), { ssr: false });
const BadgeExplosion = dynamic(() => import('@/components/three/BadgeExplosion'), { ssr: false });

interface PendingBadge {
  slug: string;
  name: string;
  points: number;
  rarity: BadgeRarity;
}

/**
 * App-wide celebration host. Mounted once in the dashboard layout so that a
 * task completed anywhere — a card, the goal detail page, the week view — can
 * trigger the plan's LevelUpBlast (P5-06) and BadgeExplosion (P5-07).
 */
export default function CelebrationLayer() {
  const [level, setLevel] = useState<number | null>(null);
  const [badgeQueue, setBadgeQueue] = useState<PendingBadge[]>([]);

  useEffect(() => {
    const offLevel = onCelebration('ascend:level-up', ({ level: next }) => {
      setLevel(next);
    });

    const offBadge = onCelebration('ascend:badge-unlocked', (badge) => {
      setBadgeQueue((queue) => [...queue, badge]);
      toast.success(`Badge unlocked — ${badge.name}!`, {
        description: `+${badge.points} XP`,
      });
    });

    return () => {
      offLevel();
      offBadge();
    };
  }, []);

  const currentBadge = badgeQueue[0];

  return (
    <>
      {level !== null && (
        <LevelUpBlast trigger level={level} onComplete={() => setLevel(null)} />
      )}

      {currentBadge && (
        <BadgeExplosion
          key={currentBadge.slug}
          trigger
          rarity={currentBadge.rarity}
          onComplete={() => setBadgeQueue((queue) => queue.slice(1))}
        />
      )}
    </>
  );
}
