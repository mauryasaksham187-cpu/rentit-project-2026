import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

/**
 * Auth Callback Route Handler
 * 
 * Securely handles:
 * 1. Supabase PKCE authorization codes (`?code=...`)
 * 2. Supabase Email OTP verification tokens (`?token_hash=...&type=...`)
 * 3. Provider/Supabase error parameters (`?error=...&error_description=...`)
 * 4. Open-redirect prevention by sanitizing target redirect paths
 */
export async function GET(request) {
  const { searchParams, origin } = new URL(request.url);

  const code = searchParams.get('code');
  const token_hash = searchParams.get('token_hash');
  const type = searchParams.get('type');
  const next = searchParams.get('next') ?? '/products';

  const errorParam = searchParams.get('error');
  const errorCode = searchParams.get('error_code');
  const errorDescription = searchParams.get('error_description');

  // Determine external host if behind proxy/load-balancer
  const forwardedHost = request.headers.get('x-forwarded-host');
  const isLocalEnv = process.env.NODE_ENV === 'development';
  let redirectBase = origin;
  if (!isLocalEnv && forwardedHost) {
    redirectBase = `https://${forwardedHost}`;
  }

  // 1. Handle error parameters returned directly by Supabase
  if (errorParam || errorDescription) {
    const errorRedirect = new URL('/login', redirectBase);
    errorRedirect.searchParams.set('error', errorCode || errorParam || 'auth_callback_failed');
    if (errorDescription) {
      errorRedirect.searchParams.set('error_description', errorDescription);
    }
    return NextResponse.redirect(errorRedirect);
  }

  // 2. Prevent open redirect vulnerability: ensure target path is an internal relative route
  let safeNext = '/products';
  if (next && next.startsWith('/') && !next.startsWith('//') && !next.includes('://')) {
    safeNext = next;
  }

  const supabase = await createClient();

  // 3. Handle PKCE code exchange flow
  if (code) {
    try {
      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

      if (!exchangeError) {
        return NextResponse.redirect(new URL(safeNext, redirectBase));
      }

      console.error('Auth code exchange error:', exchangeError);
      const errorRedirect = new URL('/login', redirectBase);
      errorRedirect.searchParams.set('error', 'code_exchange_failed');
      errorRedirect.searchParams.set(
        'error_description',
        exchangeError.message || 'Verification link is invalid or has expired.'
      );
      return NextResponse.redirect(errorRedirect);
    } catch (err) {
      console.error('Unexpected code exchange exception:', err);
      const errorRedirect = new URL('/login', redirectBase);
      errorRedirect.searchParams.set('error', 'callback_exception');
      errorRedirect.searchParams.set('error_description', 'Authentication service error during code exchange.');
      return NextResponse.redirect(errorRedirect);
    }
  }

  // 4. Handle email OTP / token_hash verification flow (e.g. from Supabase email templates)
  if (token_hash && type) {
    try {
      const { error: verifyError } = await supabase.auth.verifyOtp({
        token_hash,
        type,
      });

      if (!verifyError) {
        return NextResponse.redirect(new URL(safeNext, redirectBase));
      }

      console.error('Token hash verify error:', verifyError);
      const errorRedirect = new URL('/login', redirectBase);
      errorRedirect.searchParams.set('error', 'token_verification_failed');
      errorRedirect.searchParams.set(
        'error_description',
        verifyError.message || 'Verification token is invalid or has expired.'
      );
      return NextResponse.redirect(errorRedirect);
    } catch (err) {
      console.error('Unexpected token verification exception:', err);
      const errorRedirect = new URL('/login', redirectBase);
      errorRedirect.searchParams.set('error', 'callback_exception');
      errorRedirect.searchParams.set('error_description', 'Authentication service error during token verification.');
      return NextResponse.redirect(errorRedirect);
    }
  }

  // 5. If neither code nor token_hash was provided
  const errorRedirect = new URL('/login', redirectBase);
  errorRedirect.searchParams.set('error', 'missing_verification_parameters');
  errorRedirect.searchParams.set(
    'error_description',
    'No valid verification code or token found in the confirmation link.'
  );
  return NextResponse.redirect(errorRedirect);
}
