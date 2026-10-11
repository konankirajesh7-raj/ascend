import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { encryptIntegrationSecret } from '@/lib/crypto/secretbox';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  isMetaId,
  isStrictSameOriginRequest,
  validateOAuthStateCookie,
  whatsappServerConfig,
  WHATSAPP_STATE_COOKIE,
  WHATSAPP_STATE_COOKIE_PATH,
} from '../_shared';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const bodySchema = z.object({
  code: z.string().trim().min(1).max(4096),
  state: z.string().regex(/^[A-Za-z0-9_-]{40,64}$/),
  wabaId: z.string().refine(isMetaId),
  phoneNumberId: z.string().refine(isMetaId),
}).strict();

interface GraphErrorPayload {
  error?: { code?: number; message?: string };
}

interface GraphPhone {
  id?: string;
  display_phone_number?: string;
  verified_name?: string;
}

interface GraphPhoneList {
  data?: GraphPhone[];
  error?: GraphErrorPayload['error'];
}

interface GraphTokenResponse {
  access_token?: string;
  error?: GraphErrorPayload['error'];
}

async function parseGraphResponse<T>(response: Response): Promise<T | null> {
  try {
    return await response.json() as T;
  } catch {
    return null;
  }
}

function result(body: Record<string, unknown>, status: number) {
  const response = NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
  response.cookies.set(WHATSAPP_STATE_COOKIE, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: WHATSAPP_STATE_COOKIE_PATH,
    maxAge: 0,
  });
  return response;
}

async function readBoundedJson(request: Request): Promise<unknown | null> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) return null;
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > 8192 || !request.body) return null;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 8192) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  try {
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  } catch {
    return null;
  }
}

async function graphRequest<T>(url: URL, token: string, method: 'GET' | 'POST' | 'DELETE' = 'GET') {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  const payload = await parseGraphResponse<T & GraphErrorPayload>(response);
  if (!response.ok || !payload) throw new Error('Meta could not complete the WhatsApp connection.');
  return payload;
}

function graphUrl(version: string, path: string) {
  return new URL(`https://graph.facebook.com/${version}/${path}`);
}

export async function POST(request: Request) {
  if (!isStrictSameOriginRequest(request)) {
    return NextResponse.json({ error: 'This request was not allowed.' }, { status: 403 });
  }

  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;

  const config = whatsappServerConfig();
  if (!config) return NextResponse.json({ error: 'WhatsApp is not configured yet.' }, { status: 503 });

  const input = bodySchema.safeParse(await readBoundedJson(request));
  if (!input.success) return NextResponse.json({ error: 'The WhatsApp connection response was invalid.' }, { status: 400 });

  const jar = await cookies();
  if (!validateOAuthStateCookie(
    jar.get(WHATSAPP_STATE_COOKIE)?.value,
    input.data.state,
    auth.user.id,
  )) {
    return result({ error: 'The connection expired or could not be verified. Please try again.' }, 403);
  }

  try {
    const tokenUrl = graphUrl(config.graphApiVersion, 'oauth/access_token');
    tokenUrl.searchParams.set('client_id', config.appId);
    tokenUrl.searchParams.set('client_secret', config.appSecret);
    tokenUrl.searchParams.set('code', input.data.code);
    const tokenResponse = await fetch(tokenUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
    const tokenPayload = await parseGraphResponse<GraphTokenResponse>(tokenResponse);
    const accessToken = tokenPayload?.access_token;
    if (!tokenResponse.ok || typeof accessToken !== 'string' || accessToken.length < 16 || accessToken.length > 8192) {
      return result({ error: 'Meta could not complete the WhatsApp connection. Please try again.' }, 502);
    }

    const phoneUrl = graphUrl(config.graphApiVersion, `${input.data.wabaId}/phone_numbers`);
    phoneUrl.searchParams.set('fields', 'id,display_phone_number,verified_name');
    phoneUrl.searchParams.set('limit', '200');
    const phonePayload = await graphRequest<GraphPhoneList>(phoneUrl, accessToken);
    const selectedPhone = phonePayload.data?.find((phone) => phone.id === input.data.phoneNumberId);
    if (!selectedPhone || typeof selectedPhone.display_phone_number !== 'string' || selectedPhone.display_phone_number.length > 40) {
      return result({ error: 'Meta did not confirm the selected number belongs to this WhatsApp account.' }, 400);
    }

    const admin = createAdminClient();
    const { data: existingNumber, error: numberLookupError } = await admin.from('wa_numbers')
      .select('id,user_id')
      .eq('phone_number_id', input.data.phoneNumberId)
      .maybeSingle();
    if (numberLookupError) throw new Error('WhatsApp storage is not ready.');
    if (existingNumber && existingNumber.user_id !== auth.user.id) {
      return result({ error: 'This WhatsApp number is already connected to another ASCEND account.' }, 409);
    }

    const { data: existingWaba, error: wabaLookupError } = await admin.from('wa_numbers')
      .select('id')
      .eq('waba_id', input.data.wabaId)
      .limit(1);
    if (wabaLookupError) throw new Error('WhatsApp storage is not ready.');

    const subscriptionUrl = graphUrl(config.graphApiVersion, `${input.data.wabaId}/subscribed_apps`);
    const subscription = await graphRequest<{ success?: boolean }>(subscriptionUrl, accessToken, 'POST');
    if (subscription.success !== true) {
      throw new Error('Meta did not confirm the WhatsApp account subscription.');
    }

    const encryptedToken = encryptIntegrationSecret(accessToken);
    const connection = {
      user_id: auth.user.id,
      waba_id: input.data.wabaId,
      phone_number_id: input.data.phoneNumberId,
      display_phone_number: selectedPhone.display_phone_number,
      encrypted_business_token: encryptedToken,
      status: 'connected',
    };
    // Never use an unconditional upsert here: two accounts can race past the
    // ownership read, and ON CONFLICT could transfer the saved token/number.
    // Updates are owner-filtered; new connections use INSERT and let the
    // unique phone_number_id constraint choose exactly one winner.
    const { data: saved, error: saveError } = existingNumber
      ? await admin.from('wa_numbers').update(connection)
          .eq('id', existingNumber.id)
          .eq('user_id', auth.user.id)
          .select('id')
          .maybeSingle()
      : await admin.from('wa_numbers').insert(connection).select('id').single();

    if (saveError || !saved) {
      const { data: currentOwner, error: currentOwnerError } = await admin.from('wa_numbers')
        .select('id,user_id')
        .eq('phone_number_id', input.data.phoneNumberId)
        .maybeSingle();
      if (!currentOwnerError && currentOwner?.user_id === auth.user.id) {
        // A concurrent signup by the same owner won the unique insert.
        return result({ success: true, accountId: currentOwner.id, alreadyConnected: true }, 200);
      }
      if (!currentOwnerError && currentOwner && currentOwner.user_id !== auth.user.id) {
        return result({ error: 'This WhatsApp number is already connected to another ASCEND account.' }, 409);
      }
      if (!currentOwnerError && !currentOwner && !existingWaba?.length) {
        try {
          await graphRequest<{ success?: boolean | string }>(subscriptionUrl, accessToken, 'DELETE');
        } catch {
          // The user can remove the app under Meta Business settings if rollback failed.
        }
      }
      throw new Error('WhatsApp connection could not be saved.');
    }

    return result({ success: true, accountId: saved.id, alreadyConnected: Boolean(existingNumber) }, 200);
  } catch {
    return result({ error: 'WhatsApp could not be connected. Check the Meta app setup and try again.' }, 503);
  }
}
