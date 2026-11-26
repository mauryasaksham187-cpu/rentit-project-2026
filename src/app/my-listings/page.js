'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Layers,
  Plus,
  Camera,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Eye,
  Trash2,
  Power,
  MapPin,
  IndianRupee,
  ShieldCheck,
  Loader2,
  ArrowRight,
  ExternalLink,
  RefreshCw,
  Calendar,
  Truck,
  Copy,
  Check,
  X,
  AlertCircle,
  UserCheck,
  FileText,
  MessageSquare,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  getOwnerListings,
  toggleListingActive,
  deleteOwnerListing,
} from '@/lib/supabase/listings';
import {
  getOwnerBookings,
  updateBookingStatus,
} from '@/lib/supabase/bookings';
import Badge from '@/components/ui/Badge';
import BookingChatDrawer from '@/components/booking/BookingChatDrawer';

// Helper: Format human date
function formatHumanDate(dateStr) {
  if (!dateStr) return '';
  try {
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length === 3) {
      const [y, m, d] = parts.map(Number);
      const date = new Date(y, m - 1, d);
      return date.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    }
    return new Date(dateStr).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

// Booking status configs
const bookingStatusConfig = {
  pending: {
    label: 'Pending Host Approval',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    icon: Clock,
  },
  awaiting_payment: {
    label: 'Awaiting Renter Payment',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    dotClass: 'bg-orange-500',
    icon: IndianRupee,
  },
  confirmed: {
    label: 'Confirmed • Awaiting Handover',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    dotClass: 'bg-blue-500',
    icon: CheckCircle2,
  },
  active: {
    label: 'Active Rental • Handed Over',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    icon: ShieldCheck,
  },
  completed: {
    label: 'Completed • Return Verified',
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
    dotClass: 'bg-stone-500',
    icon: CheckCircle2,
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
    icon: XCircle,
  },
  disputed: {
    label: 'In Dispute',
    badgeClass: 'bg-purple-50 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-500',
    icon: AlertCircle,
  },
};

function MyListingsContent() {
  const router = useRouter();

  // Authentication State
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Top-level Studio Tab: 'listings' | 'bookings'
  const [activeTab, setActiveTab] = useState('listings');

  // Listings State
  const [listings, setListings] = useState([]);
  const [listingsLoading, setListingsLoading] = useState(true);
  const [listingsError, setListingsError] = useState(null);
  const [activeListingFilter, setActiveListingFilter] = useState('all'); // 'all' | 'approved' | 'pending' | 'rejected'
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);

  // Bookings State
  const [bookings, setBookings] = useState([]);
  const [bookingsLoading, setBookingsLoading] = useState(false);
  const [bookingsError, setBookingsError] = useState(null);
  const [activeBookingFilter, setActiveBookingFilter] = useState('all');
  const [bookingActionLoadingId, setBookingActionLoadingId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [selectedBookingForDetails, setSelectedBookingForDetails] = useState(null);
  const [chatBooking, setChatBooking] = useState(null);

  // Action Modal State: { type: 'reject' | 'handover' | 'complete' | 'cancel', booking: object }
  const [actionModal, setActionModal] = useState(null);
  const [actionPresetReason, setActionPresetReason] = useState('');
  const [actionNotes, setActionNotes] = useState('');
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [actionModalError, setActionModalError] = useState(null);
  const [actionSuccessMsg, setActionSuccessMsg] = useState(null);

  // 1. Verify User Session
  useEffect(() => {
    const supabase = createClient();

    const verifyAuth = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (session?.user) {
          setUser(session.user);
        } else {
          setUser(null);
        }
      } catch (err) {
        console.error('Session error:', err);
      } finally {
        setAuthLoading(false);
      }
    };

    verifyAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        setUser(session.user);
      } else {
        setUser(null);
      }
      setAuthLoading(false);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // 2. Load Listings when authenticated
  const fetchListings = useCallback(async () => {
    if (!user) return;
    setListingsLoading(true);
    setListingsError(null);
    try {
      const data = await getOwnerListings();
      setListings(data || []);
    } catch (err) {
      console.error('Failed to load listings:', err);
      setListingsError(err.message || 'Could not load your listings.');
    } finally {
      setListingsLoading(false);
    }
  }, [user]);

  // 3. Load Owner Bookings
  const fetchOwnerBookings = useCallback(async () => {
    if (!user) return;
    setBookingsLoading(true);
    setBookingsError(null);
    try {
      const data = await getOwnerBookings();
      setBookings(data || []);
    } catch (err) {
      console.error('Failed to load owner bookings:', err);
      setBookingsError(err.message || 'Could not load rental orders.');
    } finally {
      setBookingsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      fetchListings();
      fetchOwnerBookings();
    }
  }, [user, fetchListings, fetchOwnerBookings]);

  // Handle Pause / Resume Listing
  const handleToggleActive = async (listing) => {
    setActionLoadingId(listing.id);
    try {
      const newStatus = !listing.is_active;
      await toggleListingActive(listing.id, newStatus);
      setListings((prev) =>
        prev.map((item) =>
          item.id === listing.id ? { ...item, is_active: newStatus } : item
        )
      );
    } catch (err) {
      alert(`Could not update listing: ${err.message}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Delete Listing
  const handleDeleteListing = async (listingId) => {
    setActionLoadingId(listingId);
    try {
      await deleteOwnerListing(listingId);
      setListings((prev) => prev.filter((item) => item.id !== listingId));
      setDeleteConfirmId(null);
    } catch (err) {
      alert(`Could not delete listing: ${err.message}`);
    } finally {
      setActionLoadingId(null);
    }
  };

  // Handle Copy Booking ID
  const handleCopyBookingNumber = (bookingNumber, e) => {
    e?.stopPropagation();
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(bookingNumber);
      setCopiedId(bookingNumber);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  // ── Owner Booking Actions ──

  // Accept pending booking -> moves to awaiting_payment (30-min payment hold)
  const handleAcceptBooking = async (bookingId) => {
    setBookingActionLoadingId(bookingId);
    try {
      await updateBookingStatus(bookingId, 'awaiting_payment');
      setActionSuccessMsg('Booking accepted! The renter now has 30 minutes to complete payment.');
      setTimeout(() => setActionSuccessMsg(null), 5000);
      await fetchOwnerBookings();
    } catch (err) {
      alert(`Could not accept booking: ${err.message}`);
    } finally {
      setBookingActionLoadingId(null);
    }
  };

  // Open modal for actions requiring notes or reason
  const handleOpenActionModal = (type, booking) => {
    setActionModalError(null);
    setActionNotes('');
    if (type === 'reject') {
      setActionPresetReason('Equipment unavailable on requested dates');
    } else if (type === 'cancel') {
      setActionPresetReason('Emergency maintenance required');
    } else {
      setActionPresetReason('');
    }
    setActionModal({ type, booking });
  };

  // Submit action modal (reject, handover/active, complete, cancel)
  const handleSubmitActionModal = async () => {
    if (!actionModal) return;
    const { type, booking } = actionModal;
    setIsSubmittingAction(true);
    setActionModalError(null);

    try {
      if (type === 'reject') {
        const reason = actionNotes.trim()
          ? `${actionPresetReason}: ${actionNotes.trim()}`
          : actionPresetReason || 'Declined by equipment owner.';
        await updateBookingStatus(booking.id, 'cancelled', reason);
        setActionSuccessMsg(`Booking ${booking.booking_number} declined.`);
      } else if (type === 'cancel') {
        const reason = actionNotes.trim()
          ? `${actionPresetReason}: ${actionNotes.trim()}`
          : actionPresetReason || 'Cancelled by equipment owner.';
        await updateBookingStatus(booking.id, 'cancelled', reason);
        setActionSuccessMsg(`Booking ${booking.booking_number} cancelled.`);
      } else if (type === 'handover') {
        await updateBookingStatus(booking.id, 'active', actionNotes.trim());
        setActionSuccessMsg(`Equipment handed over! Rental is now active.`);
      } else if (type === 'complete') {
        await updateBookingStatus(booking.id, 'completed', actionNotes.trim());
        setActionSuccessMsg(`Equipment return verified! Rental marked completed.`);
      }

      setTimeout(() => setActionSuccessMsg(null), 4000);
      setActionModal(null);
      await fetchOwnerBookings();
    } catch (err) {
      setActionModalError(err.message || 'Action failed.');
    } finally {
      setIsSubmittingAction(false);
    }
  };

  // Filter listings based on active tab
  const filteredListings = listings.filter((item) => {
    if (activeListingFilter === 'approved') return item.status === 'approved';
    if (activeListingFilter === 'pending') return item.status === 'pending';
    if (activeListingFilter === 'rejected') return item.status === 'rejected';
    return true;
  });

  // Filter bookings based on active booking tab
  const filteredBookings = bookings.filter((b) => {
    if (activeBookingFilter === 'all') return true;
    return b.status === activeBookingFilter;
  });

  // Listings counts
  const listingCounts = {
    all: listings.length,
    approved: listings.filter((l) => l.status === 'approved').length,
    pending: listings.filter((l) => l.status === 'pending').length,
    rejected: listings.filter((l) => l.status === 'rejected').length,
  };

  // Bookings counts
  const bookingCounts = {
    all: bookings.length,
    pending: bookings.filter((b) => b.status === 'pending').length,
    awaiting_payment: bookings.filter((b) => b.status === 'awaiting_payment').length,
    confirmed: bookings.filter((b) => b.status === 'confirmed').length,
    active: bookings.filter((b) => b.status === 'active').length,
    completed: bookings.filter((b) => b.status === 'completed').length,
    cancelled: bookings.filter((b) => b.status === 'cancelled').length,
  };

  // Format Date Helper
  const formatDate = (isoString) => {
    if (!isoString) return '';
    try {
      return new Date(isoString).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  };

  // ── Render: Auth Loading ──
  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center py-20 px-4">
        <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
        <p className="text-sm font-semibold text-[#5C4D44]">Loading host workspace...</p>
      </div>
    );
  }

  // ── Render: Auth Gate ──
  if (!user) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center py-16 px-4 sm:px-6">
        <div className="max-w-md w-full rounded-3xl border border-[#F4DDD0] bg-white p-8 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-6">
            <Layers className="h-8 w-8" />
          </div>

          <Badge variant="amber" className="mb-3">
            Host Account Required
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-[#231C18]">
            Manage Your Listings & Bookings
          </h1>
          <p className="mt-3 text-sm text-[#7E6C61] leading-relaxed">
            Please sign in to view your equipment catalog, review incoming rental requests, and manage handovers.
          </p>

          <div className="mt-8 space-y-3">
            <Link
              href="/login?redirect=/my-listings"
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#E07A5F] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] transition-all cursor-pointer"
            >
              Sign In to Your Account
              <ArrowRight className="h-4 w-4" />
            </Link>

            <Link
              href="/register?role=host"
              className="flex w-full items-center justify-center gap-2 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] py-3 text-sm font-semibold text-[#5C4D44] hover:bg-[#F4DDD0] transition-colors"
            >
              Register as Host
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Top Header & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#F4DDD0]">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <Badge variant="peach">Host Studio • Gurugram</Badge>
            <span className="text-xs text-[#8A776D]">•</span>
            <span className="text-xs font-semibold text-[#7E6C61]">{user.email}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#231C18]">
            Host Management Hub
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#7E6C61]">
            Track moderation reviews, approve incoming rental requests, and manage handovers.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              fetchListings();
              fetchOwnerBookings();
            }}
            disabled={listingsLoading || bookingsLoading}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors cursor-pointer"
            title="Refresh host data"
          >
            <RefreshCw
              className={`h-4 w-4 ${listingsLoading || bookingsLoading ? 'animate-spin' : ''}`}
            />
          </button>

          <Link
            href="/list-item"
            className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            List New Item
          </Link>
        </div>
      </div>

      {/* Global Success Banner */}
      {actionSuccessMsg && (
        <div className="mt-6 rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-xs sm:text-sm font-semibold text-emerald-800 flex items-center gap-2.5 animate-fade-in">
          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>{actionSuccessMsg}</span>
        </div>
      )}

      {/* ── Top-level Tab Switcher: Equipment Catalog vs Rental Orders ── */}
      <div className="mt-6 flex border-b border-[#F4DDD0]">
        <button
          type="button"
          onClick={() => setActiveTab('listings')}
          className={`flex items-center gap-2 py-3 px-5 text-xs sm:text-sm font-extrabold border-b-2 transition-all cursor-pointer ${
            activeTab === 'listings'
              ? 'border-[#E07A5F] text-[#E07A5F]'
              : 'border-transparent text-[#7E6C61] hover:text-[#231C18]'
          }`}
        >
          <Layers className="h-4 w-4" />
          <span>My Equipment Catalog</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              activeTab === 'listings' ? 'bg-[#FAF2EC] text-[#E07A5F]' : 'bg-stone-100 text-stone-600'
            }`}
          >
            {listingCounts.all}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('bookings')}
          className={`flex items-center gap-2 py-3 px-5 text-xs sm:text-sm font-extrabold border-b-2 transition-all cursor-pointer ${
            activeTab === 'bookings'
              ? 'border-[#E07A5F] text-[#E07A5F]'
              : 'border-transparent text-[#7E6C61] hover:text-[#231C18]'
          }`}
        >
          <Calendar className="h-4 w-4" />
          <span>Rental Orders & Requests</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              activeTab === 'bookings' ? 'bg-[#FAF2EC] text-[#E07A5F]' : 'bg-stone-100 text-stone-600'
            }`}
          >
            {bookingCounts.all}
          </span>
          {bookingCounts.pending > 0 && (
            <span className="flex h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
          )}
        </button>
      </div>

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── TAB 1: EQUIPMENT LISTINGS MANAGEMENT ── */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'listings' && (
        <div className="mt-6">
          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveListingFilter('all')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeListingFilter === 'all'
                  ? 'bg-[#E07A5F] text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC]'
              }`}
            >
              All Listings ({listingCounts.all})
            </button>

            <button
              type="button"
              onClick={() => setActiveListingFilter('approved')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeListingFilter === 'approved'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-emerald-50'
              }`}
            >
              Live & Approved ({listingCounts.approved})
            </button>

            <button
              type="button"
              onClick={() => setActiveListingFilter('pending')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeListingFilter === 'pending'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-amber-50'
              }`}
            >
              Under Review ({listingCounts.pending})
            </button>

            {listingCounts.rejected > 0 && (
              <button
                type="button"
                onClick={() => setActiveListingFilter('rejected')}
                className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                  activeListingFilter === 'rejected'
                    ? 'bg-rose-600 text-white shadow-2xs'
                    : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-rose-50'
                }`}
              >
                Needs Attention ({listingCounts.rejected})
              </button>
            )}
          </div>

          {/* Error state */}
          {listingsError && (
            <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm text-rose-800 flex items-center justify-between">
              <span>{listingsError}</span>
              <button
                type="button"
                onClick={fetchListings}
                className="text-xs font-bold underline hover:text-rose-900 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Loading state */}
          {listingsLoading && (
            <div className="py-20 flex flex-col items-center justify-center text-center">
              <Loader2 className="h-8 w-8 text-[#E07A5F] animate-spin mb-3" />
              <p className="text-xs font-semibold text-[#5C4D44]">Fetching your gear catalog...</p>
            </div>
          )}

          {/* Empty State */}
          {!listingsLoading && filteredListings.length === 0 && (
            <div className="mt-10 rounded-3xl border border-[#F4DDD0] bg-white p-12 text-center shadow-xs">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-4">
                <Camera className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-bold text-[#231C18]">
                {activeListingFilter === 'all'
                  ? "You haven't listed any equipment yet"
                  : `No listings with status "${activeListingFilter}"`}
              </h3>
              <p className="mt-2 text-xs sm:text-sm text-[#7E6C61] max-w-md mx-auto">
                Put your idle cameras, lenses, drones, and tech to work. Earn reliable daily income with verified renters in Gurugram.
              </p>

              <div className="mt-6">
                <Link
                  href="/list-item"
                  className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  List Your First Item
                </Link>
              </div>
            </div>
          )}

          {/* Listings Grid */}
          {!listingsLoading && filteredListings.length > 0 && (
            <div className="mt-6 space-y-4">
              {filteredListings.map((listing) => {
                const isApproved = listing.status === 'approved';
                const isPending = listing.status === 'pending';
                const isRejected = listing.status === 'rejected';
                const isArchived = listing.status === 'archived';

                return (
                  <div
                    key={listing.id}
                    className="rounded-3xl border border-[#F4DDD0] bg-white p-4 sm:p-6 shadow-xs hover:border-[#DEB8A0] transition-all"
                  >
                    <div className="flex flex-col sm:flex-row gap-5 items-start">
                      {/* Thumbnail */}
                      <div className="relative h-28 w-28 sm:h-32 sm:w-32 shrink-0 rounded-2xl overflow-hidden border border-[#F4DDD0] bg-[#FAF2EC]">
                        {listing.primary_image_url ? (
                          <Image
                            src={listing.primary_image_url}
                            alt={listing.title}
                            fill
                            className="object-cover"
                            sizes="128px"
                            unoptimized
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[#8A776D]">
                            <Camera className="h-8 w-8" />
                          </div>
                        )}
                      </div>

                      {/* Details */}
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          {/* Status Badges */}
                          {isApproved && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                              Live & Approved
                            </span>
                          )}

                          {isPending && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                              <Clock className="h-3 w-3 text-amber-600" />
                              Pending Review
                            </span>
                          )}

                          {isRejected && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                              <XCircle className="h-3 w-3 text-rose-600" />
                              Needs Revision
                            </span>
                          )}

                          {isArchived && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-stone-700">
                              Archived
                            </span>
                          )}

                          {/* Active/Paused status */}
                          {isApproved && (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                listing.is_active
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : 'bg-zinc-100 text-zinc-600 border border-zinc-200'
                              }`}
                            >
                              <Power className="h-2.5 w-2.5" />
                              {listing.is_active ? 'Accepting Renters' : 'Paused by Host'}
                            </span>
                          )}

                          <span className="text-[11px] text-[#8A776D]">
                            Submitted {formatDate(listing.created_at)}
                          </span>
                        </div>

                        <h3 className="text-base sm:text-lg font-bold text-[#231C18] truncate">
                          {listing.title}
                        </h3>

                        {listing.tagline && (
                          <p className="text-xs text-[#8A776D] line-clamp-1 mt-0.5">
                            {listing.tagline}
                          </p>
                        )}

                        {/* Metadata Strip */}
                        <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                          <div>
                            <span className="text-[#8A776D]">Daily Rate:</span>{' '}
                            <strong className="text-[#E07A5F] text-sm">₹{listing.daily_price}/day</strong>
                          </div>
                          <div>
                            <span className="text-[#8A776D]">Deposit:</span>{' '}
                            <strong className="text-[#231C18]">₹{listing.security_deposit}</strong>
                          </div>
                          <div>
                            <span className="text-[#8A776D]">Condition:</span>{' '}
                            <span className="font-semibold text-[#5C4D44]">{listing.condition}</span>
                          </div>
                          <div className="flex items-center gap-1 text-[#7E6C61]">
                            <MapPin className="h-3 w-3 text-[#E07A5F]" />
                            <span>{listing.area}, Gurugram</span>
                          </div>
                        </div>

                        {/* Moderation Notes / Explanation */}
                        {isPending && (
                          <div className="mt-3 rounded-xl border border-amber-200/60 bg-amber-50/50 p-2.5 text-[11px] text-amber-900 leading-relaxed flex items-center gap-2">
                            <Clock className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                            <span>
                              Our moderation team is reviewing this item. Verified listings appear on RentIt within 2–4 hours.
                            </span>
                          </div>
                        )}

                        {isRejected && listing.admin_notes && (
                          <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-[11px] text-rose-900 leading-relaxed flex items-start gap-2">
                            <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                            <div>
                              <strong>Moderator Note:</strong> {listing.admin_notes}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Actions Column */}
                      <div className="flex sm:flex-col items-center sm:items-end gap-2 w-full sm:w-auto pt-3 sm:pt-0 border-t sm:border-t-0 border-[#F4DDD0]">
                        {isApproved && (
                          <Link
                            href={`/products/${listing.id}`}
                            target="_blank"
                            className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors"
                          >
                            <ExternalLink className="h-3 w-3 text-[#E07A5F]" />
                            View Live
                          </Link>
                        )}

                        {isApproved && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(listing)}
                            disabled={actionLoadingId === listing.id}
                            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                              listing.is_active
                                ? 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC]'
                                : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                          >
                            <Power className="h-3 w-3" />
                            {listing.is_active ? 'Pause Listing' : 'Resume Listing'}
                          </button>
                        )}

                        {/* Delete Action with Confirmation */}
                        {deleteConfirmId === listing.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteListing(listing.id)}
                              disabled={actionLoadingId === listing.id}
                              className="rounded-full bg-rose-600 px-3 py-1 text-xs font-bold text-white hover:bg-rose-700 transition-colors cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteConfirmId(null)}
                              className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-stone-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(listing.id)}
                            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete this listing"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ───────────────────────────────────────────────────────────── */}
      {/* ── TAB 2: OWNER RENTAL ORDERS & BOOKING MANAGEMENT ── */}
      {/* ───────────────────────────────────────────────────────────── */}
      {activeTab === 'bookings' && (
        <div className="mt-6">
          {/* Sub-Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveBookingFilter('all')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'all'
                  ? 'bg-[#E07A5F] text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC]'
              }`}
            >
              All Bookings ({bookingCounts.all})
            </button>

            <button
              type="button"
              onClick={() => setActiveBookingFilter('pending')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'pending'
                  ? 'bg-amber-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-amber-50'
              }`}
            >
              Pending Approval ({bookingCounts.pending})
            </button>

            <button
              type="button"
              onClick={() => setActiveBookingFilter('awaiting_payment')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'awaiting_payment'
                  ? 'bg-orange-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-orange-50'
              }`}
            >
              Awaiting Payment ({bookingCounts.awaiting_payment})
            </button>

            <button
              type="button"
              onClick={() => setActiveBookingFilter('confirmed')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'confirmed'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-blue-50'
              }`}
            >
              Confirmed • Ready ({bookingCounts.confirmed})
            </button>

            <button
              type="button"
              onClick={() => setActiveBookingFilter('active')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'active'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-emerald-50'
              }`}
            >
              Active Rentals ({bookingCounts.active})
            </button>

            <button
              type="button"
              onClick={() => setActiveBookingFilter('completed')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'completed'
                  ? 'bg-stone-700 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-stone-100'
              }`}
            >
              Completed ({bookingCounts.completed})
            </button>

            <button
              type="button"
              onClick={() => setActiveBookingFilter('cancelled')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeBookingFilter === 'cancelled'
                  ? 'bg-rose-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-rose-50'
              }`}
            >
              Cancelled ({bookingCounts.cancelled})
            </button>
          </div>

          {/* Bookings Error */}
          {bookingsError && (
            <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm text-rose-800 flex items-center justify-between">
              <span>{bookingsError}</span>
              <button
                type="button"
                onClick={fetchOwnerBookings}
                className="text-xs font-bold underline hover:text-rose-900 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {/* Bookings Loading */}
          {bookingsLoading && (
            <div className="py-20 flex flex-col items-center justify-center text-center">
              <Loader2 className="h-8 w-8 text-[#E07A5F] animate-spin mb-3" />
              <p className="text-xs font-semibold text-[#5C4D44]">Fetching incoming rental orders...</p>
            </div>
          )}

          {/* Empty State */}
          {!bookingsLoading && filteredBookings.length === 0 && (
            <div className="mt-10 rounded-3xl border border-[#F4DDD0] bg-white p-12 text-center shadow-xs">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-4">
                <Calendar className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-bold text-[#231C18]">
                {activeBookingFilter === 'all'
                  ? 'No rental orders received yet'
                  : `No bookings found in "${activeBookingFilter}" status`}
              </h3>
              <p className="mt-2 text-xs sm:text-sm text-[#7E6C61] max-w-md mx-auto">
                When renters reserve your equipment, booking requests and handover orders will appear here for your review and approval.
              </p>
            </div>
          )}

          {/* Bookings List */}
          {!bookingsLoading && filteredBookings.length > 0 && (
            <div className="mt-6 space-y-4">
              {filteredBookings.map((b) => {
                const statusInfo = bookingStatusConfig[b.status] || bookingStatusConfig.pending;
                const renter = b.renter;
                const listing = b.listing;
                const isActionLoading = bookingActionLoadingId === b.id;

                return (
                  <div
                    key={b.id}
                    className="rounded-3xl border border-[#F4DDD0] bg-white p-5 sm:p-6 shadow-xs hover:border-[#DEB8A0] transition-all"
                  >
                    {/* Header Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-100">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center gap-1.5 bg-[#FAF9F6] border border-stone-200/70 rounded-xl px-2.5 py-1">
                          <span className="text-[10px] uppercase font-bold text-stone-400">Ref:</span>
                          <span className="font-mono text-xs font-bold text-stone-900">
                            {b.booking_number}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleCopyBookingNumber(b.booking_number, e)}
                            className="text-stone-400 hover:text-stone-700 ml-1 transition-colors cursor-pointer"
                            title="Copy reference number"
                          >
                            {copiedId === b.booking_number ? (
                              <Check className="h-3 w-3 text-emerald-600" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        </div>

                        <span className="text-xs text-stone-400 hidden sm:inline">•</span>
                        <span className="text-xs text-stone-500 hidden sm:inline">
                          Requested on {formatHumanDate(b.created_at)}
                        </span>
                      </div>

                      <div
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${statusInfo.badgeClass}`}
                      >
                        <span className={`h-2 w-2 rounded-full ${statusInfo.dotClass}`} />
                        <span>{statusInfo.label}</span>
                      </div>
                    </div>

                    {/* Order Details Body */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5">
                      {/* Left: Gear info */}
                      <div className="lg:col-span-4 flex items-start gap-4">
                        <div className="relative h-20 w-20 sm:h-24 sm:w-24 shrink-0 rounded-2xl overflow-hidden bg-stone-100 border border-stone-200">
                          {listing?.primary_image_url ? (
                            <Image
                              src={listing.primary_image_url}
                              alt={listing.title || 'Gear'}
                              fill
                              className="object-cover"
                              sizes="96px"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-stone-400 text-[10px]">
                              No photo
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#E07A5F]">
                            {listing?.category?.name || 'Equipment'}
                          </span>
                          <h4 className="font-bold text-sm sm:text-base text-stone-900 line-clamp-1 mt-0.5">
                            {listing?.title}
                          </h4>
                          <p className="text-xs text-stone-500 mt-1">
                            Daily Rate: <strong>₹{b.daily_rate}/day</strong>
                          </p>
                          <span className="inline-flex items-center gap-1 text-[11px] text-stone-500 mt-1">
                            <Truck className="h-3 w-3 text-stone-400" />
                            {b.handover_method === 'delivery' ? 'Doorstep Drop (+₹199)' : 'Self Pickup'}
                          </span>
                        </div>
                      </div>

                      {/* Middle: Renter Info & Schedule */}
                      <div className="lg:col-span-5 flex flex-col justify-center space-y-2.5 text-xs border-y lg:border-y-0 lg:border-x border-stone-100 py-3 lg:py-0 lg:px-6">
                        {/* Renter profile */}
                        <div className="flex items-center gap-3">
                          <div className="relative h-8 w-8 rounded-full overflow-hidden bg-stone-200 shrink-0">
                            <Image
                              src={
                                renter?.avatar_url ||
                                'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=100&q=80'
                              }
                              alt={renter?.full_name || 'Renter'}
                              fill
                              className="object-cover"
                            />
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-stone-900">{renter?.full_name || 'Verified Renter'}</span>
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded">
                                ID Verified
                              </span>
                            </div>
                            <span className="text-[11px] text-stone-500">
                              {renter?.location_area || 'Gurugram'} • ★ {Number(renter?.rating || 5.0).toFixed(1)}
                            </span>
                          </div>
                        </div>

                        {/* Dates & duration */}
                        <div className="pt-2 border-t border-stone-100 grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-stone-400 block">Rental Dates:</span>
                            <span className="font-bold text-stone-800">
                              {formatHumanDate(b.start_date)} – {formatHumanDate(b.end_date)}
                            </span>
                          </div>
                          <div>
                            <span className="text-stone-400 block">Duration:</span>
                            <span className="font-bold text-[#E07A5F]">
                              {b.rental_days} {b.rental_days === 1 ? 'Day' : 'Days'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Payout & Actions */}
                      <div className="lg:col-span-3 flex flex-col justify-between items-start lg:items-end">
                        <div>
                          <span className="text-[10px] uppercase font-bold text-stone-400 block lg:text-right">
                            Rental Earnings
                          </span>
                          <div className="text-lg sm:text-xl font-extrabold text-[#E07A5F] lg:text-right">
                            ₹{Number(b.rental_amount).toLocaleString('en-IN')}
                          </div>
                          <span className="text-[10px] text-stone-400 block lg:text-right">
                            Deposit Held: ₹{Number(b.security_deposit).toLocaleString('en-IN')}
                          </span>
                        </div>

                        {/* Lifecycle State Actions */}
                        <div className="mt-4 flex flex-wrap items-center gap-2 w-full lg:w-auto">
                          {/* 1. Status: PENDING */}
                          {b.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleAcceptBooking(b.id)}
                                className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                              >
                                {isActionLoading ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <>
                                    <Check className="h-3.5 w-3.5" />
                                    <span>Accept</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleOpenActionModal('reject', b)}
                                className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                Decline
                              </button>
                            </>
                          )}

                          {/* 1b. Status: AWAITING_PAYMENT */}
                          {b.status === 'awaiting_payment' && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-[11px] font-bold text-orange-800">
                              <Clock className="h-3 w-3 text-orange-600" />
                              <span>Waiting for Renter Payment</span>
                            </span>
                          )}

                          {/* 2. Status: CONFIRMED */}
                          {b.status === 'confirmed' && (
                            <>
                              <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleOpenActionModal('handover', b)}
                                className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-700 transition-colors cursor-pointer shadow-2xs"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Mark Handed Over</span>
                              </button>
                              <button
                                type="button"
                                disabled={isActionLoading}
                                onClick={() => handleOpenActionModal('cancel', b)}
                                className="flex-1 lg:flex-none inline-flex items-center justify-center rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          )}

                          {/* 3. Status: ACTIVE */}
                          {b.status === 'active' && (
                            <button
                              type="button"
                              disabled={isActionLoading}
                              onClick={() => handleOpenActionModal('complete', b)}
                              className="w-full lg:w-auto inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-700 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-800 transition-colors cursor-pointer shadow-2xs"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span>Verify Return & Complete</span>
                            </button>
                          )}

                          {/* Chat with Renter */}
                          <button
                            type="button"
                            onClick={() => setChatBooking(b)}
                            className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-3 py-1.5 text-xs font-bold text-[#E07A5F] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
                            title="Chat with renter & coordinate handover"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Chat</span>
                          </button>

                          {/* Details Button */}
                          <button
                            type="button"
                            onClick={() => setSelectedBookingForDetails(b)}
                            className="inline-flex items-center justify-center p-1.5 rounded-full border border-stone-200 bg-white text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer"
                            title="View contract details"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Operational Notes Strip */}
                    {b.status === 'cancelled' && b.cancellation_reason && (
                      <div className="mt-4 pt-3 border-t border-stone-100 text-xs text-rose-700 flex items-start gap-1.5 bg-rose-50/60 p-2.5 rounded-xl">
                        <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-500" />
                        <div>
                          <span className="font-bold">Cancellation Reason:</span> {b.cancellation_reason}
                        </div>
                      </div>
                    )}

                    {b.handover_notes && (
                      <div className="mt-4 pt-3 border-t border-stone-100 text-xs text-blue-800 flex items-start gap-1.5 bg-blue-50/60 p-2.5 rounded-xl">
                        <FileText className="h-3.5 w-3.5 shrink-0 mt-0.5 text-blue-600" />
                        <div>
                          <span className="font-bold">Handover Notes:</span> {b.handover_notes}
                        </div>
                      </div>
                    )}

                    {b.return_notes && (
                      <div className="mt-2 text-xs text-emerald-800 flex items-start gap-1.5 bg-emerald-50/60 p-2.5 rounded-xl">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-600" />
                        <div>
                          <span className="font-bold">Return Inspection:</span> {b.return_notes}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── ACTION MODAL (Reject, Handover, Complete, Cancel) ── */}
      {actionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => !isSubmittingAction && setActionModal(null)}
          />
          <div className="relative w-full max-w-md rounded-3xl bg-white p-6 sm:p-7 shadow-2xl border border-stone-100 z-10 text-stone-900 animate-fade-in">
            {/* Modal Icon and Title */}
            <div className="text-center mb-4">
              <div
                className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl mb-2 ${
                  actionModal.type === 'handover'
                    ? 'bg-blue-50 text-blue-600'
                    : actionModal.type === 'complete'
                    ? 'bg-emerald-50 text-emerald-600'
                    : 'bg-rose-50 text-rose-600'
                }`}
              >
                {actionModal.type === 'handover' && <UserCheck className="h-6 w-6" />}
                {actionModal.type === 'complete' && <CheckCircle2 className="h-6 w-6" />}
                {(actionModal.type === 'reject' || actionModal.type === 'cancel') && (
                  <AlertCircle className="h-6 w-6" />
                )}
              </div>

              <h3 className="text-lg font-bold text-stone-900">
                {actionModal.type === 'handover' && 'Confirm Equipment Handover'}
                {actionModal.type === 'complete' && 'Verify Equipment Return & Complete'}
                {actionModal.type === 'reject' && 'Decline Rental Request'}
                {actionModal.type === 'cancel' && 'Cancel Confirmed Booking'}
              </h3>
              <p className="text-xs text-stone-500 mt-1">
                Booking Reference:{' '}
                <strong className="font-mono text-stone-800">{actionModal.booking.booking_number}</strong>
              </p>
            </div>

            {actionModalError && (
              <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {actionModalError}
              </div>
            )}

            {/* Inputs based on type */}
            <div className="space-y-3 text-xs">
              {(actionModal.type === 'reject' || actionModal.type === 'cancel') && (
                <>
                  <label className="font-bold text-stone-700 block">Select reason:</label>
                  {[
                    'Equipment unavailable on requested dates',
                    'Equipment scheduled for maintenance',
                    'Renter pickup schedule conflict',
                    'Other',
                  ].map((r) => (
                    <label
                      key={r}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                        actionPresetReason === r
                          ? 'border-[#E07A5F] bg-[#FAF2EC]'
                          : 'border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="ownerActionPreset"
                        checked={actionPresetReason === r}
                        onChange={() => setActionPresetReason(r)}
                        className="text-[#E07A5F] focus:ring-[#E07A5F]"
                      />
                      <span className="font-medium text-stone-800">{r}</span>
                    </label>
                  ))}
                </>
              )}

              <div>
                <label className="font-bold text-stone-700 block mb-1">
                  {actionModal.type === 'handover'
                    ? 'Handover condition notes (Optional):'
                    : actionModal.type === 'complete'
                    ? 'Return inspection notes (Optional):'
                    : 'Additional notes for renter:'}
                </label>
                <textarea
                  value={actionNotes}
                  onChange={(e) => setActionNotes(e.target.value)}
                  placeholder={
                    actionModal.type === 'handover'
                      ? 'e.g. Serial numbers verified, 2 batteries and charger handed over, physical inspection passed.'
                      : actionModal.type === 'complete'
                      ? 'e.g. Item returned in clean condition, full deposit refund approved.'
                      : 'Provide specific feedback for the renter...'
                  }
                  rows={3}
                  className="w-full rounded-xl border border-stone-200 p-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                />
              </div>
            </div>

            {/* Modal actions */}
            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isSubmittingAction}
                onClick={() => setActionModal(null)}
                className="rounded-full border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingAction}
                onClick={handleSubmitActionModal}
                className={`rounded-full px-5 py-2 text-xs font-bold text-white transition-all cursor-pointer disabled:opacity-50 flex items-center gap-1.5 ${
                  actionModal.type === 'handover'
                    ? 'bg-blue-600 hover:bg-blue-700'
                    : actionModal.type === 'complete'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {isSubmittingAction ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Processing...</span>
                  </>
                ) : (
                  <span>
                    {actionModal.type === 'handover' && 'Confirm Handover'}
                    {actionModal.type === 'complete' && 'Complete Rental'}
                    {actionModal.type === 'reject' && 'Decline Request'}
                    {actionModal.type === 'cancel' && 'Confirm Cancellation'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── OWNER BOOKING DETAILS MODAL ── */}
      {selectedBookingForDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setSelectedBookingForDetails(null)}
          />
          <div className="relative w-full max-w-xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-stone-100 z-10 max-h-[90vh] overflow-y-auto animate-fade-in text-stone-900">
            <div className="flex items-start justify-between pb-4 border-b border-stone-100">
              <div>
                <span className="font-mono text-xs font-bold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-md">
                  {selectedBookingForDetails.booking_number}
                </span>
                <h3 className="text-lg font-bold text-stone-900 mt-2">
                  Rental Agreement Overview
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBookingForDetails(null)}
                className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Content summary */}
            <div className="mt-4 space-y-4 text-xs">
              <div className="p-3.5 rounded-2xl bg-[#FAF9F6] border border-stone-200/60 flex items-center justify-between">
                <div>
                  <span className="text-stone-400 font-medium block">Renter:</span>
                  <span className="font-bold text-stone-900 text-sm">
                    {selectedBookingForDetails.renter?.full_name}
                  </span>
                  <span className="text-[11px] text-stone-500 block">
                    {selectedBookingForDetails.renter?.location_area || 'Gurugram'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-stone-400 font-medium block">Rental Period:</span>
                  <span className="font-bold text-stone-900">
                    {formatHumanDate(selectedBookingForDetails.start_date)} –{' '}
                    {formatHumanDate(selectedBookingForDetails.end_date)}
                  </span>
                  <span className="text-[11px] font-bold text-[#E07A5F] block">
                    {selectedBookingForDetails.rental_days} Days Duration
                  </span>
                </div>
              </div>

              {/* Financials */}
              <div className="p-3.5 rounded-2xl bg-white border border-stone-200 space-y-2">
                <span className="font-bold text-stone-800 uppercase tracking-wider text-[10px] block">
                  Financial Settlement Breakdown
                </span>
                <div className="flex justify-between">
                  <span className="text-stone-500">Gross Rental (Daily rate × days):</span>
                  <span className="font-bold text-stone-900">
                    ₹{Number(selectedBookingForDetails.rental_amount).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500">Security Deposit (Escrow held):</span>
                  <span className="font-bold text-stone-900">
                    ₹{Number(selectedBookingForDetails.security_deposit).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-stone-500">Delivery Fee:</span>
                  <span className="font-bold text-stone-900">
                    ₹{Number(selectedBookingForDetails.delivery_fee).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-stone-200 font-bold text-sm">
                  <span>Host Payout Share:</span>
                  <span className="text-emerald-700">
                    ₹{Number(selectedBookingForDetails.rental_amount).toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  const target = selectedBookingForDetails;
                  setSelectedBookingForDetails(null);
                  setChatBooking(target);
                }}
                className="rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-4 py-2 text-xs font-bold text-[#E07A5F] hover:bg-[#F4DDD0] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Chat with Renter</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedBookingForDetails(null)}
                className="rounded-full bg-[#E07A5F] px-5 py-2 text-xs font-bold text-white hover:bg-[#CC684E] transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── BOOKING CHAT & COORDINATION DRAWER ── */}
      {chatBooking && (
        <BookingChatDrawer
          isOpen={!!chatBooking}
          onClose={() => setChatBooking(null)}
          booking={chatBooking}
          currentUser={user}
          isOwnerView={true}
        />
      )}
    </div>
  );
}

export default function MyListingsPage() {
  return (
    <div className="min-h-screen bg-[#FDF9F6] pb-24 pt-4">
      <Suspense
        fallback={
          <div className="min-h-[70vh] flex flex-col items-center justify-center py-20 px-4">
            <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
            <p className="text-sm font-semibold text-[#5C4D44]">Loading your host workspace...</p>
          </div>
        }
      >
        <MyListingsContent />
      </Suspense>
    </div>
  );
}
