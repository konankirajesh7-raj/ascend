import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { checkRateLimit, RATE_LIMITS } from '@/lib/utils/rate-limit';

const tables = ['profiles', 'goals', 'tasks', 'user_stats', 'user_badges', 'coach_messages', 'summaries', 'notifications', 'push_subscriptions'] as const;

export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user } = {}, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return NextResponse.json({ error: 'You must be signed in.' }, { status: 401 });
    const rate = checkRateLimit(`account-export:${user.id}`, RATE_LIMITS.accountExport);
    if (!rate.allowed) return NextResponse.json({ error: 'Too many export requests.' }, { status: 429, headers: { 'Retry-After': String(Math.ceil(rate.resetIn / 1000)) } });
    const admin = createAdminClient();
    const data: Record<string, unknown> = { exported_at: new Date().toISOString(), user: { id: user.id, email: user.email, created_at: user.created_at } };
    for (const table of tables) {
      const result = await admin.from(table).select('*').eq(table === 'profiles' ? 'id' : 'user_id', user.id);
      if (result.error) return NextResponse.json({ error: `Could not export ${table}.` }, { status: 500 });
      data[table] = result.data;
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
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) return NextResponse.json({ error: 'Account deletion failed. Please try again.' }, { status: 500 });
    await supabase.auth.signOut();
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Account deletion failed' }, { status: 500 });
  }
}
