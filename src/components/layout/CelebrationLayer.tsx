'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { toast } from 'sonner';
import { onCelebration, type BadgeRarity } from '@/lib/utils/celebrate';

// Both are heavy Three.js scenes that only ever run for a few seconds, so they
// are code-split out of the dashboard's shared chunk (plan P7-15).
const LevelUpBlast = dynamic(() => import('@/components/three/LevelUpBlast'), { ssr: false });
const BadgeExplosion = dynamic(() => import('@/components/three/BadgeExplosion'), { ssr: false });

interface PendingBadge {
  /** Unique per queue entry — the React key, so each entry remounts. */
  id: number;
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
  const nextId = useRef(0);
  const queuedSlugs = useRef(new Set<string>());

  useEffect(() => {
    const offLevel = onCelebration('ascend:level-up', ({ level: next }) => {
      setLevel(next);
    });

    const offBadge = onCelebration('ascend:badge-unlocked', (badge) => {
      // The badges page re-announces unseen badges, so the same slug can arrive
      // while it is still queued; celebrate it once. Tracked in a ref because
      // a setState updater may not run until the next render.
      if (queuedSlugs.current.has(badge.slug)) return;
      queuedSlugs.current.add(badge.slug);
      nextId.current += 1;
      const entry = { ...badge, id: nextId.current };
      setBadgeQueue((queue) => [...queue, entry]);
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
          // Keyed by queue entry, not slug: with a slug key, a repeated badge
          // reused the finished explosion, which never completed again and
          // stalled every celebration queued behind it.
          key={currentBadge.id}
          trigger
          rarity={currentBadge.rarity}
          onComplete={() => {
            queuedSlugs.current.delete(currentBadge.slug);
            setBadgeQueue((queue) => queue.slice(1));
          }}
        />
      )}
    </>
  );
}
