import { NextResponse } from 'next/server';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
const PAGE_SIZE = 50;

export async function GET(request: Request) {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;

  const rawOffset = new URL(request.url).searchParams.get('offset') ?? '0';
  if (!/^\d{1,8}$/.test(rawOffset)) return NextResponse.json({ error: 'Invalid page offset.' }, { status: 400 });
  const offset = Number(rawOffset);
  if (!Number.isSafeInteger(offset)) return NextResponse.json({ error: 'Invalid page offset.' }, { status: 400 });

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from('email_accounts')
      .select('id,email,filter,status,last_sync_at,last_error,created_at,sync_lock_token')
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) return NextResponse.json({ error: 'Gmail accounts are not available right now.' }, { status: 503 });
    const rows = data ?? [];
    return NextResponse.json({
      accounts: rows.map((account) => ({
        id: account.id,
        email: account.email,
        filter: account.filter ?? { primary: true, college_domains: [] },
        status: account.status,
        last_synced_at: account.last_sync_at,
        last_error: account.last_error,
        syncing: account.sync_lock_token !== null,
      })),
      next_offset: rows.length === PAGE_SIZE ? offset + PAGE_SIZE : null,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Gmail accounts are not available right now.' }, { status: 503 });
  }
}
