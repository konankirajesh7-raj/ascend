import type { SupabaseClient, User } from '@supabase/supabase-js';

/**
 * Resolve the signed-in user without ever hanging.
 *
 * supabase-js serialises auth and token refresh behind a Web Lock. When the app
 * is open in more than one tab, or a refresh stalls, `auth.getUser()` can sit
 * unresolved indefinitely. Every data hook awaited it before touching its
 * loading flag, so a single stuck lock left the whole app on "Loading…" with no
 * error and no recovery — which reads to the user as dead navigation.
 *
 * This races the call against a timeout and swallows failures, so callers get a
 * definite answer and can always clear their loading state.
 */
const DEFAULT_TIMEOUT_MS = 2_500;

export async function resolveUser(
  supabase: SupabaseClient,
  options: { timeoutMs?: number } = {},
): Promise<User | null> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    const result = await Promise.race([
      supabase.auth.getUser().then((response) => response.data?.user ?? null),
      timeout,
    ]);
    return result ?? null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The session's cached user, which is synchronous and never takes the lock,
 * falling back to a bounded `getUser()`. Prefer this on read paths: the cached
 * value is good enough to scope a query, and RLS is what actually enforces
 * ownership server-side.
 */
export async function resolveUserFast(
  supabase: SupabaseClient,
  options: { timeoutMs?: number } = {},
): Promise<User | null> {
  try {
    const { data } = await Promise.race([
      supabase.auth.getSession(),
      new Promise<{ data: { session: null } }>((resolve) =>
        setTimeout(() => resolve({ data: { session: null } }), 1_000),
      ),
    ]);
    if (data?.session?.user) return data.session.user;
  } catch {
    // Fall through to the bounded getUser below.
  }
  return resolveUser(supabase, options);
}
