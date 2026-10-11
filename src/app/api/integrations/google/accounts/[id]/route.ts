import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { decryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { revokeGoogleToken } from '@/lib/gmail/google';
import { isSameOriginRequest } from '@/lib/gmail/request';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const domain = z.string().trim().toLowerCase()
  .transform((value) => value.replace(/^@/, '').replace(/^\*\./, ''))
  .pipe(z.string().max(253).regex(/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/));

const filterSchema = z.object({
  primary: z.boolean().default(true),
  college_domains: z.array(domain).max(20).default([]),
}).strict();

const bodySchema = z.object({ filter: filterSchema }).strict();
const idSchema = z.string().uuid();
type Context = { params: Promise<{ id: string }> };

async function routeId(context: Context) {
  const { id } = await context.params;
  return idSchema.safeParse(id);
}

export async function PATCH(request: Request, context: Context) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'This request was not allowed.' }, { status: 403 });
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  const parsedId = await routeId(context);
  if (!parsedId.success) return NextResponse.json({ error: 'Gmail account not found.' }, { status: 404 });

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) return NextResponse.json({ error: 'Check the Gmail filter settings and try again.' }, { status: 400 });

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from('email_accounts')
      .update({ filter: parsed.data.filter })
      .eq('id', parsedId.data)
      .eq('user_id', auth.user.id)
      .select('id')
      .maybeSingle();
    if (error) return NextResponse.json({ error: 'Could not save Gmail filters.' }, { status: 503 });
    if (!data) return NextResponse.json({ error: 'Gmail account not found.' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: 'Could not save Gmail filters.' }, { status: 503 });
  }
}

export async function DELETE(request: Request, context: Context) {
  if (!isSameOriginRequest(request)) return NextResponse.json({ error: 'This request was not allowed.' }, { status: 403 });
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  const parsedId = await routeId(context);
  if (!parsedId.success) return NextResponse.json({ error: 'Gmail account not found.' }, { status: 404 });

  try {
    const admin = createAdminClient();
    const { data: account, error: lookupError } = await admin.from('email_accounts')
      .select('id,encrypted_refresh_token')
      .eq('id', parsedId.data)
      .eq('user_id', auth.user.id)
      .maybeSingle();
    if (lookupError) return NextResponse.json({ error: 'Could not disconnect Gmail.' }, { status: 503 });
    if (!account) return NextResponse.json({ error: 'Gmail account not found.' }, { status: 404 });

    let revoked = false;
    try {
      const token = decryptIntegrationSecret(account.encrypted_refresh_token as string);
      revoked = await revokeGoogleToken(token);
    } catch {
      // Still erase the local credential and stop future syncs; surface failed
      // Google revocation so the user can remove access from Google Account.
    }

    const { error: messagesError } = await admin.from('email_messages')
      .delete().eq('account_id', parsedId.data).eq('user_id', auth.user.id);
    if (messagesError) return NextResponse.json({ error: 'Could not disconnect Gmail.' }, { status: 503 });
    const { error: deleteError } = await admin.from('email_accounts')
      .delete().eq('id', parsedId.data).eq('user_id', auth.user.id);
    if (deleteError) return NextResponse.json({ error: 'Could not disconnect Gmail.' }, { status: 503 });

    return NextResponse.json({ success: true, revoked });
  } catch {
    return NextResponse.json({ error: 'Could not disconnect Gmail.' }, { status: 503 });
  }
}
