import { NextResponse } from 'next/server';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  try {
    const admin = createAdminClient();
    const { count: accountCount, error: accountError } = await admin.from('email_accounts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', auth.user.id);
    if (accountError) return NextResponse.json({ error: 'Gmail inbox is not available right now.' }, { status: 503 });

    const { data, error } = await admin.from('email_messages')
      .select('id,account_id,gmail_message_id,sender_email,sender_name,subject,received_at,verdict,notice_id,has_attachments,is_unread')
      .eq('user_id', auth.user.id)
      .in('verdict', ['pending', 'actionable', 'processing', 'review'])
      .order('received_at', { ascending: false })
      .limit(50);
    if (error) return NextResponse.json({ error: 'Gmail inbox is not available right now.' }, { status: 503 });

    const accountIds = [...new Set((data ?? []).map((row) => row.account_id as string))];
    const { data: accounts, error: accountsError } = accountIds.length
      ? await admin.from('email_accounts').select('id,email').eq('user_id', auth.user.id).in('id', accountIds)
      : { data: [], error: null };
    if (accountsError) return NextResponse.json({ error: 'Gmail inbox is not available right now.' }, { status: 503 });
    const accountEmails = new Map(accounts.map((account) => [account.id as string, account.email as string]));
    const messages = (data ?? []).map((row) => {
      const email = accountEmails.get(row.account_id as string) ?? '';
      const messageId = row.gmail_message_id as string;
      const url = new URL('https://mail.google.com/mail/u/0/');
      if (email) url.searchParams.set('authuser', email);
      url.hash = 'all/' + encodeURIComponent(messageId);
      return {
        id: row.id,
        account_email: email,
        gmail_message_id: messageId,
        sender_email: row.sender_email,
        sender_name: row.sender_name,
        subject: row.subject,
        received_at: row.received_at,
        verdict: row.verdict,
        notice_id: row.notice_id,
        has_attachments: row.has_attachments,
        is_unread: row.is_unread,
        gmail_url: url.toString(),
      };
    });
    return NextResponse.json({ accounts: accountCount ?? 0, messages }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Gmail inbox is not available right now.' }, { status: 503 });
  }
}
