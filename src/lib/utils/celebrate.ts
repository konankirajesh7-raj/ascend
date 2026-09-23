'use client';

/**
 * Celebration event bus.
 *
 * Task completion happens deep in a card, but the celebrations the plan calls
 * for (LevelUpBlast is a full-screen overlay, BadgeExplosion bursts from the
 * badge) belong at the top of the tree. Rather than thread callbacks through
 * every list and page, completion emits here and <CelebrationLayer> renders.
 */

export type BadgeRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface LevelUpEvent {
  level: number;
}

export interface BadgeUnlockedEvent {
  slug: string;
  name: string;
  points: number;
  rarity: BadgeRarity;
}

interface CelebrationEvents {
  'ascend:level-up': LevelUpEvent;
  'ascend:badge-unlocked': BadgeUnlockedEvent;
}

export function emitCelebration<K extends keyof CelebrationEvents>(
  type: K,
  detail: CelebrationEvents[K],
) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(type, { detail }));
}

export function onCelebration<K extends keyof CelebrationEvents>(
  type: K,
  handler: (detail: CelebrationEvents[K]) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => handler((event as CustomEvent).detail);
  window.addEventListener(type, listener);
  return () => window.removeEventListener(type, listener);
}
