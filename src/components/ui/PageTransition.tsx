'use client';

import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { usePathname } from 'next/navigation';

type Direction = 'up' | 'down' | 'left' | 'right' | 'none';

interface PageTransitionProps {
  children: React.ReactNode;
  className?: string;
  /** Where the incoming page enters from. Defaults to 'up'. */
  direction?: Direction;
  /**
   * Overrides the key the exit animation is tracked by. Defaults to the current
   * pathname, which is what a single shared wrapper in the dashboard layout
   * wants.
   */
  transitionKey?: string;
}

const offsets: Record<Direction, { x: number; y: number }> = {
  up: { x: 0, y: 8 },
  down: { x: 0, y: -8 },
  left: { x: 24, y: 0 },
  right: { x: -24, y: 0 },
  none: { x: 0, y: 0 },
};

export default function PageTransition({
  children,
  className,
  direction = 'up',
  transitionKey,
}: PageTransitionProps) {
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const key = transitionKey ?? pathname;
  const { x, y } = offsets[direction];

  if (reducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    // The key is what makes the exit animation possible at all: without it
    // AnimatePresence sees the same child on every route and only ever plays
    // the enter half of the cross-fade.
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={key}
        className={className}
        initial={{ opacity: 0, x, y }}
        animate={{ opacity: 1, x: 0, y: 0 }}
        exit={{ opacity: 0, x: -x, y: -y }}
        transition={{ duration: 0.3, ease: 'easeInOut' }}
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}
