import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const requestedNext = searchParams.get('next');
  const next =
    requestedNext &&
    requestedNext.startsWith('/') &&
    !requestedNext.startsWith('//') &&
    !requestedNext.includes('\\')
      ? requestedNext
      : '/dashboard';

  const error = searchParams.get('error');
  const errorDescription = searchParams.get('error_description');

  const errorUrl = new URL('/auth-error', origin);
  errorUrl.searchParams.set('error', error ?? 'auth_callback_error');
  errorUrl.searchParams.set(
    'error_description',
    errorDescription ?? 'We could not complete authentication. Please try again.'
  );

  if (!code || error) {
    return NextResponse.redirect(errorUrl);
  }

  try {
    const supabase = await createClient();
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      errorUrl.searchParams.set('error', 'auth_callback_error');
      errorUrl.searchParams.set('error_description', exchangeError.message);
      return NextResponse.redirect(errorUrl);
    }

    // A brand-new account has nothing on the dashboard yet, so send it to the
    // wizard instead — unless the user was deep-linking somewhere specific
    // (P1-10, P7-02). The proxy enforces the same rule on every later request.
    let destination = next;
    const { data: userData } = await supabase.auth.getUser();
    const user = userData?.user;

    if (user) {
      const completedInMetadata = user.user_metadata?.onboarding_completed === true;
      if (!completedInMetadata) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('onboarding_completed')
          .eq('id', user.id)
          .maybeSingle();
        if (!profile?.onboarding_completed) destination = '/onboarding';
      }
    }

    return NextResponse.redirect(new URL(destination, origin));
  } catch (err) {
    errorUrl.searchParams.set('error', 'auth_callback_exception');
    errorUrl.searchParams.set(
      'error_description',
      err instanceof Error ? err.message : 'Unexpected authentication error'
    );
    return NextResponse.redirect(errorUrl);
  }
}
