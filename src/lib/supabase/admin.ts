import { createClient } from '@supabase/supabase-js';

/**
 * Service-role client for server-only work (cron jobs, admin writes).
 *
 * This deliberately throws rather than falling back to the anon key. The
 * previous fallback meant a missing SUPABASE_SERVICE_ROLE_KEY produced a
 * client that silently lacked the privileges every caller assumes, so cron
 * jobs failed against RLS with confusing empty results instead of a clear
 * configuration error.
 */
export function createAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL is not set — cannot create an admin client.');
  }
  if (!serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not set — cannot create an admin client.');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/** True when the service-role credentials needed by cron routes are present. */
export function isAdminConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
