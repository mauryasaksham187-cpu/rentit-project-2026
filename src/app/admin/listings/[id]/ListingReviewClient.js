'use client';

import { useState, useTransition } from 'react';
import Link from 'next/image';
import NextLink from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  XCircle,
  Clock,
  MapPin,
  IndianRupee,
  ShieldCheck,
  ShieldAlert,
  Sparkles,
  PackageCheck,
  Sliders,
  User,
  Mail,
  Phone,
  Calendar,
  AlertTriangle,
  Loader2,
  Power,
  Archive,
  ExternalLink,
  Check,
  X,
  FileText,
} from 'lucide-react';
import {
  approveListingAction,
  rejectListingAction,
  suspendListingAction,
  reactivateListingAction,
  archiveListingAction,
} from '@/lib/supabase/admin';
import Badge from '@/components/ui/Badge';

export default function ListingReviewClient({ initialListing, initialAuditLogs }) {
  const router = useRouter();

  const [listing, setListing] = useState(initialListing);
  const [auditLogs, setAuditLogs] = useState(initialAuditLogs || []);

  // Image Gallery Selection
  const allImages = Array.isArray(listing.images) && listing.images.length > 0
    ? listing.images.slice().sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
    : [{ image_url: listing.primary_image_url, is_primary: true }];
  const [selectedImage, setSelectedImage] = useState(
    allImages.find((img) => img.is_primary)?.image_url || allImages[0]?.image_url || listing.primary_image_url
  );

  // Modals
  const [showApproveModal, setShowApproveModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState(null);
  const [errorMessage, setErrorMessage] = useState(null);
  const [isPending, startTransition] = useTransition();

  const formatDate = (iso) => {
    if (!iso) return 'N/A';
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'N/A';
    }
  };

  // Approve
  const handleApprove = () => {
    setErrorMessage(null);
    startTransition(async () => {
      try {
        const res = await approveListingAction(listing.id);
        setListing((prev) => ({ ...prev, status: 'approved', is_active: true, approved_at: new Date().toISOString() }));
        setShowApproveModal(false);
        setFeedbackMessage(res.message);
        router.refresh();
      } catch (err) {
        setErrorMessage(err.message || 'Approval failed.');
      }
    });
  };

  // Reject
  const handleReject = () => {
    if (!rejectionReason.trim() || rejectionReason.trim().length < 5) {
      setErrorMessage('Please provide a constructive rejection reason (min 5 characters).');
      return;
    }
    setErrorMessage(null);
    startTransition(async () => {
      try {
        const res = await rejectListingAction(listing.id, rejectionReason);
        setListing((prev) => ({
          ...prev,
          status: 'rejected',
          admin_notes: rejectionReason.trim(),
          is_active: false,
        }));
        setShowRejectModal(false);
        setFeedbackMessage(res.message);
        router.refresh();
      } catch (err) {
        setErrorMessage(err.message || 'Rejection failed.');
      }
    });
  };

  // Suspend
  const handleSuspend = () => {
    if (!confirm('Suspend this listing from public searches?')) return;
    startTransition(async () => {
      try {
        const res = await suspendListingAction(listing.id, 'Suspended by admin review');
        setListing((prev) => ({ ...prev, is_active: false }));
        setFeedbackMessage(res.message);
        router.refresh();
      } catch (err) {
        setErrorMessage(err.message || 'Suspension failed.');
      }
    });
  };

  // Reactivate
  const handleReactivate = () => {
    startTransition(async () => {
      try {
        const res = await reactivateListingAction(listing.id);
        setListing((prev) => ({ ...prev, is_active: true }));
        setFeedbackMessage(res.message);
        router.refresh();
      } catch (err) {
        setErrorMessage(err.message || 'Reactivation failed.');
      }
    });
  };

  // Archive
  const handleArchive = () => {
    if (!confirm('Archive this listing?')) return;
    startTransition(async () => {
      try {
        const res = await archiveListingAction(listing.id);
        setListing((prev) => ({ ...prev, status: 'archived', is_active: false }));
        setFeedbackMessage(res.message);
        router.refresh();
      } catch (err) {
        setErrorMessage(err.message || 'Archive failed.');
      }
    });
  };

  const isPendingReview = listing.status === 'pending';
  const isApproved = listing.status === 'approved';
  const isRejected = listing.status === 'rejected';

  return (
    <div className="min-h-screen bg-[#FDF9F6] pb-24 pt-6">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Navigation Breadcrumb */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <NextLink
            href="/admin?tab=pending"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5C4D44] hover:text-[#E07A5F] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Moderation Queue
          </NextLink>

          <div className="flex items-center gap-2">
            <span className="text-xs text-[#8A776D]">Listing ID:</span>
            <code className="rounded-md bg-white border border-[#F4DDD0] px-2 py-0.5 font-mono text-[11px] text-[#231C18]">
              {listing.id}
            </code>
          </div>
        </div>

        {/* Feedback Banners */}
        {feedbackMessage && (
          <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs sm:text-sm font-semibold text-emerald-900 flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <span>{feedbackMessage}</span>
            </div>
            <button onClick={() => setFeedbackMessage(null)} className="text-emerald-700 hover:text-emerald-900 cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {errorMessage && (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm font-semibold text-rose-900 flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-600" />
              <span>{errorMessage}</span>
            </div>
            <button onClick={() => setErrorMessage(null)} className="text-rose-700 hover:text-rose-900 cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Decision Action Bar (Sticky at Top) */}
        <div className="mb-8 rounded-3xl border border-[#F4DDD0] bg-white p-5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            {isPendingReview && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1 text-xs font-bold text-amber-800">
                <Clock className="h-3.5 w-3.5 text-amber-600 animate-pulse" />
                Moderation Status: Pending Review
              </span>
            )}
            {isApproved && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-1 text-xs font-bold text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Live on Marketplace
              </span>
            )}
            {isRejected && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1 text-xs font-bold text-rose-800">
                <XCircle className="h-3.5 w-3.5 text-rose-600" />
                Rejected
              </span>
            )}
            {listing.status === 'archived' && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-stone-100 px-3.5 py-1 text-xs font-bold text-stone-700">
                Archived
              </span>
            )}

            {isApproved && (
              <span className={`text-xs font-semibold ${listing.is_active ? 'text-emerald-700' : 'text-zinc-500'}`}>
                • {listing.is_active ? 'Active' : 'Suspended'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isPendingReview && (
              <>
                <button
                  type="button"
                  onClick={() => setShowApproveModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#E07A5F] px-6 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer"
                >
                  <Check className="h-4 w-4" />
                  Approve Listing
                </button>
                <button
                  type="button"
                  onClick={() => setShowRejectModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-5 py-2.5 text-xs sm:text-sm font-bold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                  Reject Listing
                </button>
              </>
            )}

            {isApproved && (
              <>
                <NextLink
                  href={`/products/${listing.id}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-white px-4 py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#E07A5F]" />
                  View Live
                </NextLink>

                <button
                  type="button"
                  onClick={listing.is_active ? handleSuspend : handleReactivate}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-white px-4 py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] cursor-pointer"
                >
                  <Power className="h-3.5 w-3.5" />
                  {listing.is_active ? 'Suspend from Catalog' : 'Reactivate'}
                </button>

                <button
                  type="button"
                  onClick={handleArchive}
                  className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-500 hover:text-stone-800 hover:bg-stone-50 cursor-pointer"
                >
                  <Archive className="h-3.5 w-3.5" />
                  Archive
                </button>
              </>
            )}

            {isRejected && (
              <button
                type="button"
                onClick={() => setShowApproveModal(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-6 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 transition-all cursor-pointer"
              >
                <Check className="h-4 w-4" />
                Re-evaluate & Approve
              </button>
            )}
          </div>
        </div>

        {/* Rejection Note Warning (if already rejected) */}
        {isRejected && listing.admin_notes && (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-xs sm:text-sm text-rose-900 leading-relaxed">
            <strong className="block font-bold mb-1">Previous Rejection Reason:</strong>
            {listing.admin_notes}
          </div>
        )}

        {/* Main Details Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left Column: Media Gallery & Highlights (2 columns) */}
          <div className="lg:col-span-2 space-y-6">
            {/* Gallery Card */}
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-4">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#8A776D]">
                Uploaded Photos ({allImages.length})
              </h2>

              {/* Main Image Frame */}
              <div className="relative aspect-video w-full rounded-2xl overflow-hidden border border-[#F4DDD0] bg-[#FAF2EC]">
                {selectedImage ? (
                  <Image
                    src={selectedImage}
                    alt={listing.title}
                    fill
                    className="object-contain"
                    unoptimized
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-[#8A776D]">
                    No image uploaded
                  </div>
                )}
              </div>

              {/* Thumbnail Strip */}
              {allImages.length > 1 && (
                <div className="flex gap-3 overflow-x-auto pb-2">
                  {allImages.map((img, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedImage(img.image_url)}
                      className={`relative h-18 w-18 shrink-0 rounded-xl overflow-hidden border transition-all cursor-pointer ${
                        selectedImage === img.image_url
                          ? 'border-[#E07A5F] ring-2 ring-[#E07A5F]'
                          : 'border-[#F4DDD0] opacity-75 hover:opacity-100'
                      }`}
                    >
                      <Image
                        src={img.image_url}
                        alt="Thumbnail"
                        fill
                        className="object-cover"
                        unoptimized
                      />
                      {img.is_primary && (
                        <div className="absolute bottom-0 inset-x-0 bg-[#E07A5F] text-[9px] font-bold text-white text-center py-0.5">
                          Cover
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Description & Overview */}
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 sm:p-8 shadow-xs space-y-5">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="rounded-md bg-[#FAF2EC] px-2.5 py-0.5 text-xs font-bold text-[#A44C34]">
                    {listing.category?.name || 'Equipment'}
                  </span>
                  <span className="rounded-md bg-white border border-[#F4DDD0] px-2.5 py-0.5 text-xs font-semibold text-[#5C4D44]">
                    Condition: {listing.condition}
                  </span>
                  <span className="text-xs text-[#8A776D]">
                    Submitted {formatDate(listing.created_at)}
                  </span>
                </div>

                <h1 className="text-xl sm:text-2xl font-extrabold text-[#231C18]">
                  {listing.title}
                </h1>
                {listing.tagline && (
                  <p className="mt-1 text-sm font-medium text-[#7E6C61]">
                    {listing.tagline}
                  </p>
                )}
              </div>

              <div className="border-t border-[#F4DDD0]/60 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D] mb-2">
                  Description
                </h3>
                <p className="text-xs sm:text-sm text-[#5C4D44] whitespace-pre-line leading-relaxed">
                  {listing.description}
                </p>
              </div>

              {/* Highlights */}
              {Array.isArray(listing.highlights) && listing.highlights.length > 0 && (
                <div className="border-t border-[#F4DDD0]/60 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D] mb-2.5">
                    Key Highlights
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {listing.highlights.map((h, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] py-1 px-3 text-xs font-medium text-[#231C18]"
                      >
                        <Sparkles className="h-3 w-3 text-[#E07A5F]" />
                        {h}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Box Contents */}
              {Array.isArray(listing.box_contents) && listing.box_contents.length > 0 && (
                <div className="border-t border-[#F4DDD0]/60 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D] mb-2.5">
                    What&apos;s Included In The Box
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {listing.box_contents.map((item, i) => (
                      <div
                        key={i}
                        className="flex items-center gap-2 rounded-xl border border-[#F4DDD0] bg-[#FAF2EC]/50 px-3 py-2 text-[#231C18]"
                      >
                        <PackageCheck className="h-3.5 w-3.5 text-[#E07A5F]" />
                        <span>{item}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Technical Specifications */}
              {listing.specs && Object.keys(listing.specs).length > 0 && (
                <div className="border-t border-[#F4DDD0]/60 pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D] mb-2.5">
                    Technical Specifications
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {Object.entries(listing.specs).map(([k, v]) => (
                      <div
                        key={k}
                        className="rounded-xl border border-[#F4DDD0] bg-white p-2.5"
                      >
                        <span className="text-[#8A776D] font-semibold">{k}:</span>{' '}
                        <span className="font-bold text-[#231C18]">{v}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Audit History Card */}
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#F4DDD0]/60">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D]">
                  Administrative Decision Trail ({auditLogs.length})
                </h3>
                <span className="text-[11px] text-[#8A776D]">PostgreSQL Audit Table</span>
              </div>

              {auditLogs.length === 0 ? (
                <p className="text-xs text-[#8A776D]">No prior administrative actions taken on this listing.</p>
              ) : (
                <div className="space-y-2">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border border-[#F4DDD0] bg-[#FAF2EC]/40 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between font-bold text-[#231C18]">
                        <span>{log.action}</span>
                        <span className="text-[10px] text-[#8A776D] font-normal">{formatDate(log.created_at)}</span>
                      </div>
                      <p className="text-[11px] text-[#5C4D44]">
                        Admin: {log.admin?.full_name || log.admin?.email || 'Admin'}
                      </p>
                      {log.details?.reason && (
                        <p className="text-[11px] text-rose-800">
                          <strong>Reason:</strong> {log.details.reason}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Pricing, Location, Owner Profile (1 column) */}
          <div className="space-y-6">
            {/* Pricing Card */}
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D]">
                Pricing & Escrow Terms
              </h3>

              <div className="space-y-3">
                <div className="flex items-center justify-between pb-2 border-b border-[#F4DDD0]/60 text-xs">
                  <span className="text-[#5C4D44]">Daily Rental Rate:</span>
                  <strong className="text-base font-bold text-[#E07A5F]">₹{listing.daily_price}/day</strong>
                </div>

                <div className="flex items-center justify-between pb-2 border-b border-[#F4DDD0]/60 text-xs">
                  <span className="text-[#5C4D44]">Weekly Rate (7 days):</span>
                  <span className="font-semibold text-[#231C18]">
                    {listing.weekly_price ? `₹${listing.weekly_price}` : 'Standard daily * 7'}
                  </span>
                </div>

                <div className="flex items-center justify-between pb-2 border-b border-[#F4DDD0]/60 text-xs">
                  <span className="text-[#5C4D44]">Monthly Rate (30 days):</span>
                  <span className="font-semibold text-[#231C18]">
                    {listing.monthly_price ? `₹${listing.monthly_price}` : 'Standard daily * 30'}
                  </span>
                </div>

                <div className="flex items-center justify-between pb-2 border-b border-[#F4DDD0]/60 text-xs">
                  <span className="text-[#5C4D44]">Refundable Deposit:</span>
                  <strong className="text-sm font-bold text-[#231C18]">₹{listing.security_deposit}</strong>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#5C4D44]">Rental Duration:</span>
                  <span className="text-[#231C18]">
                    {listing.min_rental_days || 1} to {listing.max_rental_days || 30} days
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC] p-3 text-[11px] text-[#5C4D44] flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-[#E07A5F] shrink-0 mt-0.5" />
                <span>Protected by RentIt TrustShield escrow on payment handover.</span>
              </div>
            </div>

            {/* Location Card */}
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D]">
                Equipment Location
              </h3>

              <div className="flex items-center gap-2 text-xs font-bold text-[#231C18]">
                <MapPin className="h-4 w-4 text-[#E07A5F]" />
                <span>{listing.area}, {listing.city}</span>
              </div>

              {listing.postal_code && (
                <p className="text-xs text-[#8A776D]">
                  Postal PIN: <strong>{listing.postal_code}</strong>
                </p>
              )}

              <p className="text-xs text-[#5C4D44]">
                State: <strong>{listing.state || 'Haryana'}</strong>
              </p>
            </div>

            {/* Owner Profile Card (Privileged Admin View) */}
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#F4DDD0]/60">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#8A776D]">
                  Host Identity
                </h3>
                <span className="rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold">
                  {listing.owner?.is_verified ? 'Verified Host' : 'Registered Member'}
                </span>
              </div>

              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E07A5F] text-white font-bold text-base shadow-xs">
                  {(listing.owner?.full_name?.[0] || 'H').toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-bold text-[#231C18] truncate">
                    {listing.owner?.full_name || 'Host Profile'}
                  </h4>
                  <p className="text-xs text-[#8A776D] truncate">
                    Owner ID: {listing.owner?.id?.slice(0, 8)}...
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs pt-2">
                <div className="flex items-center gap-2 text-[#5C4D44]">
                  <Mail className="h-3.5 w-3.5 text-[#8A776D]" />
                  <span className="truncate">{listing.owner?.email || 'No email on record'}</span>
                </div>

                <div className="flex items-center gap-2 text-[#5C4D44]">
                  <Phone className="h-3.5 w-3.5 text-[#8A776D]" />
                  <span>{listing.owner?.phone || 'Phone unverified'}</span>
                </div>

                <div className="flex items-center gap-2 text-[#5C4D44]">
                  <Calendar className="h-3.5 w-3.5 text-[#8A776D]" />
                  <span>Joined {formatDate(listing.owner?.created_at)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── APPROVE MODAL ── */}
      {showApproveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#231C18]/50 backdrop-blur-xs animate-fade-in">
          <div className="max-w-md w-full rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-4">
              <CheckCircle2 className="h-6 w-6" />
            </div>

            <h3 className="text-lg font-bold text-[#231C18]">
              Publish Listing Live?
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-[#7E6C61] leading-relaxed">
              Confirm approval for <strong>&quot;{listing.title}&quot;</strong>. It will immediately appear in public search and category feeds.
            </p>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowApproveModal(false)}
                disabled={isPending}
                className="rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleApprove}
                disabled={isPending}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#E07A5F] px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer disabled:opacity-50"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Approving...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Confirm Approval</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── REJECT MODAL ── */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#231C18]/50 backdrop-blur-xs animate-fade-in">
          <div className="max-w-md w-full rounded-3xl border border-rose-200 bg-white p-6 shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 mb-4">
              <XCircle className="h-6 w-6" />
            </div>

            <h3 className="text-lg font-bold text-[#231C18]">
              Reject Listing
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-[#7E6C61] leading-relaxed">
              Provide feedback for the owner explaining what needs to be changed before re-submitting.
            </p>

            <div className="mt-4">
              <label className="block text-xs font-bold text-[#5C4D44] mb-1.5">
                Rejection Reason <span className="text-rose-600">*</span>
              </label>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                rows={3}
                placeholder="e.g. Please provide photos with serial number visible, or clarify the lens included..."
                className="w-full rounded-xl border border-rose-200 bg-white p-3 text-xs text-[#231C18] focus:border-rose-500 focus:outline-none"
                required
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                disabled={isPending}
                className="rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReject}
                disabled={isPending || rejectionReason.trim().length < 5}
                className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition-all cursor-pointer disabled:opacity-50"
              >
                {isPending ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Rejecting...</span>
                  </>
                ) : (
                  <>
                    <X className="h-3.5 w-3.5" />
                    <span>Confirm Rejection</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
