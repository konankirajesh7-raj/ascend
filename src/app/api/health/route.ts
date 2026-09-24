import { isAnyProviderConfigured } from '@/lib/ai/registry';
import { NextResponse } from 'next/server';

/**
 * Liveness/readiness probe for uptime monitoring (plan P8-17).
 *
 * Deliberately unauthenticated and deliberately terse: it reports whether the
 * process is up and whether its dependencies are *configured and reachable*,
 * without disclosing any value, key, hostname or version that would help an
 * attacker. Checks are boolean only.
 */

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CHECK_TIMEOUT_MS = 3_000;

async function checkSupabase(): Promise<'ok' | 'unreachable' | 'unconfigured'> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return 'unconfigured';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    // A one-row read of `badges`, the only table with a public read policy.
    // This proves PostgREST, the database and RLS are all answering. The REST
    // root (/rest/v1/) looks cheaper but returns 401 on this project, so it
    // reported a perfectly healthy database as unreachable.
    const response = await fetch(`${url}/rest/v1/badges?select=id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    return response.ok ? 'ok' : 'unreachable';
  } catch {
    return 'unreachable';
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const startedAt = Date.now();
  const database = await checkSupabase();

  const checks = {
    database,
    ai: isAnyProviderConfigured() ? 'configured' : 'unconfigured',
    push:
      process.env.VAPID_PRIVATE_KEY && process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
        ? 'configured'
        : 'unconfigured',
    cron: process.env.CRON_SECRET ? 'configured' : 'unconfigured',
  } as const;

  // Only the database can take the service down; the rest degrade gracefully,
  // so they must not trip an uptime alert.
  const healthy = database === 'ok';

  return NextResponse.json(
    {
      status: healthy ? 'healthy' : 'degraded',
      checks,
      latency_ms: Date.now() - startedAt,
      timestamp: new Date().toISOString(),
    },
    {
      status: healthy ? 200 : 503,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    },
  );
}
