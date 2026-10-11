'use client';

import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

const noSubscription = () => () => undefined;

/**
 * Renders its children at the end of <body>, outside every card and header.
 * Anything `position: fixed` (a dialog, a full-screen effect) belongs here: an
 * ancestor with a transform, filter or backdrop-filter would otherwise become
 * its containing block and stacking context — clipped, mis-placed, or painted
 * under later content.
 */
export default function Portal({ children }: { children: React.ReactNode }) {
  const mounted = useSyncExternalStore(noSubscription, () => true, () => false);
  if (!mounted) return null;
  return createPortal(children, document.body);
}
