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
  { table: 'ai_events', column: 'user_id' },
  { table: 'academic_profiles', column: 'user_id' },
  { table: 'routine_blocks', column: 'user_id' },
  { table: 'vault_documents', column: 'user_id' },
  { table: 'circulars', column: 'user_id' },
  { table: 'circular_items', column: 'user_id' },
  { table: 'reminder_log', column: 'user_id' },
  { table: 'notice_sources', column: 'user_id' },
] as const;

/**
 * Deletion order: children before parents. The schema cascades from
 * auth.users -> profiles -> everything else, so this is belt-and-braces, but it
 * also covers `system_audits` whose FK is ON DELETE SET NULL and would otherwise
 * survive the account deletion with the user's IP address still attached.
 */
const DELETE_ORDER = [
  'reminder_log',
  'circular_items',
  'notice_sources',
  'ai_events',
  'vault_documents',
  'routine_blocks',
  'academic_profiles',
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
  'circulars',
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

/** Buckets whose objects live under a `<user id>/` folder (see migration 006). */
const USER_BUCKETS = ['avatars', 'circulars', 'documents'] as const;

/**
 * Recursively lists and removes everything under `<userId>/` in each bucket.
 * Storage has no "delete folder", so this walks it — circulars nest a folder
 * per upload. Returns an error message, or null when everything is gone.
 */
async function removeUserFiles(admin: AdminClient, userId: string): Promise<string | null> {
  for (const bucket of USER_BUCKETS) {
    const paths: string[] = [];
    const pending = [userId];

    while (pending.length > 0) {
      const prefix = pending.pop()!;
      const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
      if (error) {
        // A bucket that doesn't exist yet has nothing of this user's in it.
        if (/not found/i.test(error.message)) break;
        return error.message;
      }
      for (const entry of data ?? []) {
        const path = `${prefix}/${entry.name}`;
        // Folders come back without an id; files have one.
        if (entry.id) paths.push(path);
        else pending.push(path);
      }
    }

    for (let index = 0; index < paths.length; index += 100) {
      const { error } = await admin.storage.from(bucket).remove(paths.slice(index, index + 100));
      if (error) return error.message;
    }
  }
  return null;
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

    // The links seen on a watched notice board belong to the board, not
    // directly to the user.
    const sources = (data.notice_sources as { id: string }[] | undefined) ?? [];
    if (sources.length) {
      const links = await admin.from('notice_source_links').select('*').in('source_id', sources.map((source) => source.id));
      if (links.error && !isMissingRelation(links.error)) {
        return NextResponse.json({ error: 'Could not export notice_source_links.' }, { status: 500 });
      }
      data.notice_source_links = links.data ?? [];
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

    // Files first: once the rows are gone nothing records which objects were
    // this user's, and uploaded circulars and documents are personal data.
    const storageError = await removeUserFiles(admin, user.id);
    if (storageError) {
      return NextResponse.json({ error: 'Account deletion failed. Please try again.' }, { status: 500 });
    }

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
