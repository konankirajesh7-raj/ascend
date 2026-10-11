import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { decryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { createAdminClient } from '@/lib/supabase/admin';
import { isStrictSameOriginRequest, whatsappServerConfig } from '../../_shared';

export const dynamic = 'force-dynamic';

const idSchema = z.string().uuid();
type Context = { params: Promise<{ id: string }> };
const MEDIA_BATCH_SIZE = 500;
const MAX_MEDIA_BATCHES = 40;

interface WhatsAppNumberRow {
  id: string;
  waba_id: string;
  encrypted_business_token: string;
}

async function routeId(context: Context) {
  return idSchema.safeParse((await context.params).id);
}

async function removeOwnedWhatsAppMedia(
  admin: ReturnType<typeof createAdminClient>,
  userId: string,
  numberId: string,
) {
  for (let batch = 0; batch < MAX_MEDIA_BATCHES; batch += 1) {
    const start = batch * MEDIA_BATCH_SIZE;
    const { data, error } = await admin
      .from('wa_messages')
      .select('media_path')
      .eq('user_id', userId)
      .eq('wa_number_id', numberId)
      .not('media_path', 'is', null)
      .range(start, start + MEDIA_BATCH_SIZE - 1);
    if (error) throw new Error('Could not list WhatsApp media for removal.');

    const paths = [...new Set((data ?? []).map((row) => row.media_path).filter((path): path is string => {
      return typeof path === 'string' && path.startsWith(`${userId}/`) &&
        !path.split('/').some((part) => !part || part === '.' || part === '..');
    }))];
    if ((data ?? []).some((row) => row.media_path && !paths.includes(row.media_path))) {
      throw new Error('WhatsApp media ownership could not be verified.');
    }
    if (paths.length) {
      const { error: removeError } = await admin.storage.from('whatsapp-media').remove(paths);
      if (removeError) throw new Error('Could not remove WhatsApp media.');
    }
    if ((data ?? []).length < MEDIA_BATCH_SIZE) return;
  }
  throw new Error('WhatsApp media cleanup exceeded its safe batch limit.');
}

export async function DELETE(request: Request, context: Context) {
  if (!isStrictSameOriginRequest(request)) {
    return NextResponse.json({ error: 'This request was not allowed.' }, { status: 403 });
  }

  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;
  const parsedId = await routeId(context);
  if (!parsedId.success) return NextResponse.json({ error: 'WhatsApp number not found.' }, { status: 404 });

  try {
    const admin = createAdminClient();
    const { data: account, error: lookupError } = await admin.from('wa_numbers')
      .select('id,waba_id,encrypted_business_token')
      .eq('id', parsedId.data)
      .eq('user_id', auth.user.id)
      .maybeSingle();
    if (lookupError) return NextResponse.json({ error: 'Could not disconnect WhatsApp.' }, { status: 503 });
    if (!account) return NextResponse.json({ error: 'WhatsApp number not found.' }, { status: 404 });

    const row = account as WhatsAppNumberRow;
    try {
      // wa_numbers deletion cascades the message rows, but Storage objects do
      // not cascade. Remove every owner-scoped object before disconnecting.
      await removeOwnedWhatsAppMedia(admin, auth.user.id, row.id);
    } catch {
      return NextResponse.json({ error: 'WhatsApp media could not be removed yet. No connection data was deleted.' }, { status: 503 });
    }

    let unsubscribed = false;
    let otherNumbersRemain = false;
    const config = whatsappServerConfig();
    if (config) {
      const { data: otherNumbers, error: otherLookupError } = await admin.from('wa_numbers')
        .select('id')
        .eq('waba_id', row.waba_id)
        .neq('id', row.id)
        .limit(1);
      if (!otherLookupError && otherNumbers?.length) otherNumbersRemain = true;

      if (!otherNumbersRemain && !otherLookupError) {
        try {
          const accessToken = decryptIntegrationSecret(row.encrypted_business_token);
          const endpoint = new URL(`https://graph.facebook.com/${config.graphApiVersion}/${row.waba_id}/subscribed_apps`);
          const response = await fetch(endpoint, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}` },
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.timeout(15_000),
          });
          const payload = await response.json() as { success?: boolean | string };
          unsubscribed = response.ok && (payload.success === true || payload.success === 'true');
        } catch {
          // Disconnect locally even if Meta is temporarily unavailable; tell the UI to show recovery steps.
        }
      }
    }

    const { data: deleted, error: deleteError } = await admin.from('wa_numbers')
      .delete()
      .eq('id', row.id)
      .eq('user_id', auth.user.id)
      .select('id')
      .maybeSingle();
    if (deleteError) return NextResponse.json({ error: 'Could not disconnect WhatsApp.' }, { status: 503 });
    if (!deleted) return NextResponse.json({ error: 'WhatsApp number not found.' }, { status: 404 });

    return NextResponse.json({
      success: true,
      unsubscribed: otherNumbersRemain || unsubscribed,
      businessAppActionRequired: true,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Could not disconnect WhatsApp.' }, { status: 503 });
  }
}
