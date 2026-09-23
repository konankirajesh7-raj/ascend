let counter = 0;

/**
 * A short unique suffix for a Supabase Realtime channel topic.
 *
 * supabase-js caches channels by topic. Two effect runs that build the same
 * topic therefore share one channel object, and calling `.on()` on a channel
 * that has already been subscribed throws — which in React's double-invoked
 * development effects surfaced as an unhandled rejection that broke client-side
 * navigation. Giving every subscription its own topic removes the collision.
 */
export function channelNonce(): string {
  counter += 1;
  return `${counter}`;
}
