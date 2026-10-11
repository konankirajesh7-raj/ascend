import { NextResponse } from 'next/server';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { whatsappSetupStatus } from '../_shared';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;

  return NextResponse.json(whatsappSetupStatus(), {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
