import { updateSession } from '@/lib/supabase/middleware';

/**
 * Next.js 16 Proxy convention (formerly middleware).
 * Refreshes auth sessions and skips non-session machine endpoints (webhooks & cron).
 */
export async function proxy(request) {
  return await updateSession(request);
}

export default proxy;

export const config = {
  matcher: [
    /*
     * Match all request paths except for:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - api/webhooks/* (Razorpay signed webhooks; no user session cookies)
     * - api/cron/* (Bearer CRON_SECRET scheduled jobs; no user session cookies)
     * - static asset extensions (.svg, .png, .jpg, .jpeg, .gif, .webp)
     */
    '/((?!_next/static|_next/image|favicon.ico|api/webhooks/|api/cron/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
