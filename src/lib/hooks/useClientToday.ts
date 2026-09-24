'use client';

import { useSyncExternalStore } from 'react';
import { localDateString } from '@/lib/utils/dates';

const noSubscription = () => () => undefined;

/**
 * Today ('YYYY-MM-DD') in the browser's timezone — or null on the server and
 * during hydration. The server's clock is UTC: between midnight and 05:30 in
 * India it is still "yesterday" there, and a date rendered on both sides
 * would not match (React error #418). Render a placeholder while it is null.
 */
export function useClientToday(): string | null {
  return useSyncExternalStore(noSubscription, localDateString, () => null);
}
