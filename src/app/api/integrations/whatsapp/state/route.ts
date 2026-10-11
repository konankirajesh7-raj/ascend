import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import {
  createOAuthStateCookie,
  isStrictSameOriginRequest,
  WHATSAPP_STATE_COOKIE,
  WHATSAPP_STATE_COOKIE_PATH,
  WHATSAPP_STATE_MAX_AGE_SECONDS,
  whatsappSetupStatus,
} from '../_shared';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  if (!isStrictSameOriginRequest(request)) {
    return NextResponse.json({ error: 'This request was not allowed.' }, { status: 403 });
  }

  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;

  if (!whatsappSetupStatus().configured) {
    return NextResponse.json({ error: 'WhatsApp is not configured yet.' }, { status: 503 });
  }

  const state = randomBytes(32).toString('base64url');
  const response = NextResponse.json({ state }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
  response.cookies.set(WHATSAPP_STATE_COOKIE, createOAuthStateCookie(state, auth.user.id), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: WHATSAPP_STATE_COOKIE_PATH,
    maxAge: WHATSAPP_STATE_MAX_AGE_SECONDS,
  });
  return response;
}
