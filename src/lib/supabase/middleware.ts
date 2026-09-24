import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/** Remembers, per browser, that this user id has finished the wizard. */
const ONBOARDED_COOKIE = 'ascend-onboarded';
const ONBOARDED_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/goals',
  '/coach',
  '/progress',
  '/badges',
  '/settings',
  '/profile',
  '/inbox',
  '/calendar',
  '/search',
  '/onboarding',
];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
  const supabaseAnonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

  const supabase = createServerClient(
    supabaseUrl,
    supabaseAnonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Cookies this request wants to set on top of the refreshed session ones.
  const extraCookies: { name: string; value: string; maxAge: number }[] = [];

  /**
   * Every response leaving this function has to carry the cookies that
   * `setAll` collected. A bare `NextResponse.redirect(url)` drops them, and
   * with refresh-token rotation on that means the rotated token is spent at
   * Supabase but never handed back to the browser — a login loop.
   */
  const finalize = (response: NextResponse) => {
    if (response !== supabaseResponse) {
      supabaseResponse.cookies.getAll().forEach((cookie) => {
        response.cookies.set(cookie);
      });
    }
    extraCookies.forEach(({ name, value, maxAge }) => {
      response.cookies.set(name, value, {
        maxAge,
        sameSite: 'lax',
        path: '/',
      });
    });
    return response;
  };

  const redirectTo = (url: URL) => finalize(NextResponse.redirect(url));

  let user = null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data?.user ?? null;
  } catch {
    user = null;
  }

  const { pathname, searchParams } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  // Protected routes - redirect to login if not authenticated
  if (!user && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set('redirect', pathname);
    return redirectTo(url);
  }

  if (!user) {
    return finalize(supabaseResponse);
  }

  // Signed in already? Then the sign-in pages have nothing to offer.
  if (pathname === '/login' || pathname === '/signup') {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return redirectTo(url);
  }

  // /reset-password stays reachable while a recovery link is being exchanged:
  // that exchange creates a session, and bouncing the user away at that moment
  // would make the link look broken.
  if (
    pathname === '/reset-password' &&
    !searchParams.has('code') &&
    !searchParams.has('error')
  ) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return redirectTo(url);
  }

  if (!isProtected) {
    return finalize(supabaseResponse);
  }

  const inOnboarding = pathname === '/onboarding' || pathname.startsWith('/onboarding/');
  const completed = await hasCompletedOnboarding(request, supabase, user.id, {
    fromMetadata: user.user_metadata?.onboarding_completed === true,
    remember: () =>
      extraCookies.push({
        name: ONBOARDED_COOKIE,
        value: user.id,
        maxAge: ONBOARDED_COOKIE_MAX_AGE,
      }),
  });

  if (!completed && !inOnboarding) {
    const url = request.nextUrl.clone();
    url.pathname = '/onboarding';
    url.search = '';
    return redirectTo(url);
  }

  if (completed && inOnboarding) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return redirectTo(url);
  }

  return finalize(supabaseResponse);
}

/**
 * Three sources, cheapest first: the JWT's own metadata, a per-user cookie set
 * the first time we looked, then the profiles row. Only a user who has never
 * finished the wizard pays for the query, and they are redirected straight to
 * it anyway.
 */
async function hasCompletedOnboarding(
  request: NextRequest,
  supabase: ReturnType<typeof createServerClient>,
  userId: string,
  options: { fromMetadata: boolean; remember: () => void }
): Promise<boolean> {
  if (options.fromMetadata) return true;
  if (request.cookies.get(ONBOARDED_COOKIE)?.value === userId) return true;

  const { data, error } = await supabase
    .from('profiles')
    .select('onboarding_completed')
    .eq('id', userId)
    .maybeSingle();

  // If the lookup itself failed, let the user through. Trapping someone in the
  // wizard because of a transient database error is the worse failure.
  if (error) return true;

  if (data?.onboarding_completed) {
    options.remember();
    return true;
  }

  return false;
}
