import { NextResponse } from 'next/server';
import { authenticatedRequest } from '@/app/api/ai/_utils';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await authenticatedRequest();
  if ('response' in auth) return auth.response;

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from('wa_numbers')
      .select('id,display_phone_number,status')
      .eq('user_id', auth.user.id)
      .order('id', { ascending: true });
    if (error) {
      return NextResponse.json({ error: 'WhatsApp connections are not available right now.' }, { status: 503 });
    }

    return NextResponse.json({
      accounts: (data ?? []).map((account) => ({
        id: account.id,
        display_phone_number: account.display_phone_number,
        status: account.status,
      })),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'WhatsApp connections are not available right now.' }, { status: 503 });
  }
}
