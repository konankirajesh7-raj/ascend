import { NextResponse, type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  const origin = request.headers.get('origin');
  let allowedOrigin = request.nextUrl.origin;
  if (process.env.NEXT_PUBLIC_APP_URL) {
    try { allowedOrigin = new URL(process.env.NEXT_PUBLIC_APP_URL).origin; } catch { /* keep request origin */ }
  }
  const isApi = request.nextUrl.pathname.startsWith('/api/');

  if (isApi && origin && origin !== allowedOrigin && origin !== request.nextUrl.origin) {
    return NextResponse.json({ error: 'Origin not allowed' }, { status: 403 });
  }

  if (isApi && request.method === 'OPTIONS') {
    const response = new NextResponse(null, { status: 204 });
    if (origin) response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    response.headers.set('Access-Control-Max-Age', '86400');
    return response;
  }

  const response = await updateSession(request);
  if (isApi && origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
  }
  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|mp4|webm)$).*)',
  ],
};