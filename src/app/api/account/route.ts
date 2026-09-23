import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRateLimit, RATE_LIMITS } from '@/lib/utils/rate-limit';

type AdminClient = ReturnType<typeof createAdminClient>;
type QueryError = { code?: string; message?: string } | null;

/**
 * Every table that holds data belonging to the signed-in user, with the column
 * that ties a row to them. Migration 002 added seven more tables than the
 * original export covered, so a GDPR export that stopped at the first nine was
 * incomplete and the delete path left those rows behind if a future table ever
 * loses its ON DELETE CASCADE.
 *
 * `milestones` is the one exception: it hangs off goals, not off the user, so it
 * is fetched by goal id (see `fetchMilestones`).
 */
const USER_TABLES = [
  { table: 'profiles', column: 'id' },
  { table: 'goals', column: 'user_id' },
  { table: 'tasks', column: 'user_id' },
  { table: 'user_stats', column: 'user_id' },
  { table: 'user_badges', column: 'user_id' },
  { table: 'coach_messages', column: 'user_id' },
  { table: 'summaries', column: 'user_id' },
  { table: 'notifications', column: 'user_id' },
  { table: 'push_subscriptions', column: 'user_id' },
  { table: 'chat_sessions', column: 'user_id' },
  { table: 'chat_messages', column: 'user_id' },
  { table: 'user_analytics', column: 'user_id' },
  { table: 'system_audits', column: 'user_id' },
  { table: 'app_notifications', column: 'user_id' },
  { table: 'notification_preferences', column: 'user_id' },
] as const;

/**
 * Deletion order: children before parents. The schema cascades from
 * auth.users -> profiles -> everything else, so this is belt-and-braces, but it
 * also covers `system_audits` whose FK is ON DELETE SET NULL and would otherwise
 * survive the account deletion with the user's IP address still attached.
 */
const DELETE_ORDER = [
  'chat_messages',
  'chat_sessions',
  'user_analytics',
  'app_notifications',
  'notification_preferences',
  'system_audits',
  'coach_messages',
  'summaries',
  'notifications',
  'push_subscriptions',
  'user_badges',
  'tasks',
  'goals',
  'user_stats',
] as const;

/** A table the live database has not been migrated to yet — skip, don't fail. */
function isMissingRelation(error: QueryError) {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    /does not exist|could not find the table/i.test(error.message ?? '')
  );
}

async function fetchGoalIds(admin: AdminClient, userId: string) {
  const { data, error } = await admin.from('goals').select('id').eq('user_id', userId);
  if (error && !isMissingRelation(error)) throw new Error('Could not read your goals.');
  return (data ?? []).map((row) => row.id as string);
}

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user } = {}, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'You must be signed in.' }, { status: 401 });
    const rate = checkRateLimit(`account-export:${user.id}`, RATE_LIMITS.accountExport);
    if (!rate.allowed) return NextResponse.json({ error: 'Too many export requests.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rate.resetIn / 1000)) } });

    const admin = createAdminClient();
    const data: Record<string, unknown> = {
      exported_at: new Date().toISOString(),
      user: {
        id: user.id,
        email: user.email,
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at ?? null,
        identities: (user.identities ?? []).map((identity) => ({
          provider: identity.provider,
          created_at: identity.created_at ?? null,
          last_sign_in_at: identity.last_sign_in_at ?? null,
        })),
      },
    };

    for (const { table, column } of USER_TABLES) {
      const result = await admin.from(table).select('*').eq(column, user.id);
      if (result.error) {
        if (isMissingRelation(result.error)) continue;
        return NextResponse.json({ error: `Could not export ${table}.` }, { status: 500 });
      }
      data[table] = result.data;
    }

    try {
      const goalIds = await fetchGoalIds(admin, user.id);
      if (goalIds.length > 0) {
        const milestones = await admin.from('milestones').select('*').in('goal_id', goalIds);
        if (milestones.error && !isMissingRelation(milestones.error)) {
          return NextResponse.json({ error: 'Could not export milestones.' }, { status: 500 });
        }
        data.milestones = milestones.data ?? [];
      } else {
        data.milestones = [];
      }
    } catch {
      return NextResponse.json({ error: 'Could not export milestones.' }, { status: 500 });
    }

    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: { 'Content-Type': 'application/json', 'Content-Disposition': 'attachment; filename="ascend-data.json"' },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Account export failed' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request body' }, { status: 400 });
    }
    const parsed = z.object({ confirmation: z.literal('DELETE') }).strict().safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Type DELETE to confirm.' }, { status: 400 });
    const supabase = await createClient();
    const { data: { user } = {}, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'You must be signed in.' }, { status: 401 });
    const rate = checkRateLimit(`account-delete:${user.id}`, RATE_LIMITS.accountDelete);
    if (!rate.allowed) return NextResponse.json({ error: 'Too many deletion attempts.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rate.resetIn / 1000)) } });

    const admin = createAdminClient();

    // Milestones are reachable only through goals, so they have to go before the
    // goals rows that identify them.
    const goalIds = await fetchGoalIds(admin, user.id);
    if (goalIds.length > 0) {
      const milestones = await admin.from('milestones').delete().in('goal_id', goalIds);
      if (milestones.error && !isMissingRelation(milestones.error)) {
        return NextResponse.json({ error: 'Account deletion failed. Please try again.' }, { status: 500 });
      }
    }

    for (const table of DELETE_ORDER) {
      const result = await admin.from(table).delete().eq('user_id', user.id);
      if (result.error && !isMissingRelation(result.error)) {
        return NextResponse.json({ error: 'Account deletion failed. Please try again.' }, { status: 500 });
      }
    }

    const profileDelete = await admin.from('profiles').delete().eq('id', user.id);
    if (profileDelete.error && !isMissingRelation(profileDelete.error)) {
      return NextResponse.json({ error: 'Account deletion failed. Please try again.' }, { status: 500 });
    }

    // Removes the auth record and revokes every refresh token the user holds.
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) return NextResponse.json({ error: 'Account deletion failed. Please try again.' }, { status: 500 });

    try {
      await supabase.auth.signOut({ scope: 'global' });
    } catch {
      // The account is already gone; clearing the local cookie is best-effort.
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Account deletion failed' }, { status: 500 });
  }
}
