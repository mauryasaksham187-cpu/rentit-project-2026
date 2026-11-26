import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { connection } from 'next/server';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { ShieldAlert, ArrowLeft, Loader2 } from 'lucide-react';

export const instant = false;

async function AdminAuthGuard({ children }) {
  // Indicate to Next.js Cache Components that authentication must be evaluated at request time
  await connection();

  const supabase = await createClient();

  // 1. Authoritative server-side session verification
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect('/login?redirect=/admin');
  }

  // 2. Authoritative role check from public.profiles
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, full_name, role')
    .eq('id', user.id)
    .single();

  // 3. Deny access if profile not found or role is not admin
  if (profileError || !profile || profile.role !== 'admin') {
    return (
      <div className="min-h-[80vh] flex items-center justify-center py-16 px-4 sm:px-6">
        <div className="max-w-lg w-full rounded-3xl border border-rose-200 bg-white p-8 sm:p-10 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 mb-6">
            <ShieldAlert className="h-8 w-8" />
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-800 mb-3">
            Access Denied • 403 Forbidden
          </span>

          <h1 className="text-2xl font-bold tracking-tight text-[#231C18]">
            Administrator Privileges Required
          </h1>

          <p className="mt-3 text-sm text-[#7E6C61] leading-relaxed">
            You are signed in as <strong className="text-[#231C18]">{user.email}</strong>, but this account does not have administrator permissions.
          </p>

          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-left text-xs text-amber-900 leading-relaxed">
            <strong className="block font-bold text-amber-950 mb-1">
              Need administrator access?
            </strong>
            Contact the system administrator or promote your account using the verified SQL bootstrap procedure in the Supabase SQL Editor.
          </div>

          <div className="mt-8 flex justify-center">
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#E07A5F] px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              Return to Homepage
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // 4. Authorized admin: render children
  return <>{children}</>;
}

export default function AdminLayout({ children }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-[80vh] flex flex-col items-center justify-center py-20 px-4">
          <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
          <p className="text-sm font-semibold text-[#5C4D44]">Verifying administrator credentials...</p>
        </div>
      }
    >
      <AdminAuthGuard>{children}</AdminAuthGuard>
    </Suspense>
  );
}
