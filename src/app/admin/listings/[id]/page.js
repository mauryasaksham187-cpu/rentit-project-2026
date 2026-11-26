import { Suspense } from 'react';
import { notFound, redirect } from 'next/navigation';
import { connection } from 'next/server';
import { getAdminListingById, verifyAdminSession } from '@/lib/supabase/admin';
import ListingReviewClient from './ListingReviewClient';
import { Loader2, ShieldAlert } from 'lucide-react';
import Link from 'next/link';

export const instant = false;

async function ListingReviewLoader({ params }) {
  await connection();
  const { id } = await params;

  // 1. Authoritative server-side verification of admin privileges
  try {
    await verifyAdminSession();
  } catch (authErr) {
    redirect('/admin');
  }

  // 2. Fetch listing details and PostgreSQL audit logs
  let data = null;
  try {
    data = await getAdminListingById(id);
  } catch (err) {
    console.error('Error querying admin listing details:', err);
    notFound();
  }

  if (!data?.listing) {
    notFound();
  }

  return (
    <ListingReviewClient
      initialListing={data.listing}
      initialAuditLogs={data.auditLogs}
    />
  );
}

export default function AdminListingDetailPage({ params }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FDF9F6] flex flex-col items-center justify-center py-20 px-4">
          <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
          <p className="text-sm font-semibold text-[#5C4D44]">Loading listing inspection data...</p>
        </div>
      }
    >
      <ListingReviewLoader params={params} />
    </Suspense>
  );
}
