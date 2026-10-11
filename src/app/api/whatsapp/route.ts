import { NextResponse } from 'next/server';
import { authenticatedWhatsAppRequest, serverError } from './_utils';

export async function GET() {
  try {
    const auth = await authenticatedWhatsAppRequest('numbers');
    if ('response' in auth) return auth.response;

    const { data, error } = await auth.supabase
      .from('wa_numbers')
      .select(
        'id, display_phone_number, status, api_messages_sent_month, api_messages_month_start, default_mode, persona, share_free_busy, share_class_task_names, human_takeover_minutes, assistant_signature',
      )
      .eq('user_id', auth.user.id)
      .eq('status', 'connected')
      .order('created_at', { ascending: true })
      .limit(10);

    if (error) return serverError();
    return NextResponse.json({ numbers: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return serverError();
  }
}
