import { after, NextResponse } from 'next/server';
import { authenticatedRequest, rateLimit } from '@/app/api/ai/_utils';
import { syncGmailAccount } from '@/lib/gmail/sync';
import { isSameOriginRequest } from '@/lib/gmail/request';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'This request was not allowed.' }, { status: 403 });
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  const { id } = await context.params;
  const limit = rateLimit(auth.user.id, 'gmail-sync', { maxRequests: 6, windowMs: 60 * 60 * 1000 });
  if (limit.blocked) return limit.blocked;

  try {
    const admin = createAdminClient();
    const { data: account, error } = await admin.from('email_accounts')
      .select('id,status')
      .eq('id', id)
      .eq('user_id', auth.user.id)
      .maybeSingle();
    if (error) {
      limit.refund();
      return NextResponse.json({ error: 'Gmail accounts are not available right now.' }, { status: 503 });
    }
    if (!account) {
      limit.refund();
      return NextResponse.json({ error: 'Gmail account not found.' }, { status: 404 });
    }
    if (account.status !== 'active') {
      limit.refund();
      return NextResponse.json({ error: 'Reconnect this Gmail account before syncing.' }, { status: 409 });
    }
    after(async () => {
      try {
        await syncGmailAccount(admin, auth.user.id, id, { reason: 'manual', processLimit: 2 });
      } catch {
        // The next scheduled run will retry; never log mailbox content/tokens.
      }
    });
    return NextResponse.json({ queued: true }, { status: 202, headers: limit.headers });
  } catch {
    limit.refund();
    return NextResponse.json({ error: 'Could not request a Gmail sync.' }, { status: 503 });
  }
}
