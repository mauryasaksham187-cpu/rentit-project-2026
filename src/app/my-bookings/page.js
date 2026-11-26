'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Truck,
  MapPin,
  IndianRupee,
  ChevronRight,
  Info,
  RefreshCw,
  Loader2,
  X,
  ExternalLink,
  Copy,
  Check,
  Eye,
  ArrowRight,
  ShieldCheck,
  ShoppingBag,
  MessageSquare,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { getRenterBookings, updateBookingStatus } from '@/lib/supabase/bookings';
import Badge from '@/components/ui/Badge';
import BookingChatDrawer from '@/components/booking/BookingChatDrawer';

// Helper: Format YYYY-MM-DD or ISO string to Indian human date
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

// Status configuration for badges and styling
const statusConfig = {
  pending: {
    label: 'Pending Host Approval',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
    icon: Clock,
  },
  awaiting_payment: {
    label: 'Payment Required',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
    dotClass: 'bg-orange-500',
    icon: IndianRupee,
  },
  confirmed: {
    label: 'Confirmed • Ready',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    dotClass: 'bg-blue-500',
    icon: CheckCircle2,
  },
  active: {
    label: 'Active Rental',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
    icon: ShieldCheck,
  },
  completed: {
    label: 'Completed',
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

function MyBookingsContent() {
  const router = useRouter();

  // Authentication State
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Bookings Data State
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeFilter, setActiveFilter] = useState('all');

  // UI Interactive States
  const [copiedId, setCopiedId] = useState(null);
  const [selectedBooking, setSelectedBooking] = useState(null);
  const [chatBooking, setChatBooking] = useState(null);
  const [cancellingBooking, setCancellingBooking] = useState(null);
  const [cancelReasonPreset, setCancelReasonPreset] = useState('Change of plans / dates');
  const [cancelReasonCustom, setCancelReasonCustom] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);
  const [actionSuccessMsg, setActionSuccessMsg] = useState(null);
  const [payingBookingId, setPayingBookingId] = useState(null);
  const [currentTimeMs, setCurrentTimeMs] = useState(() => Date.now());

  // Periodically tick current timestamp for awaiting_payment expiry display cleanly
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTimeMs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // 1. Session Verification
  useEffect(() => {
    const supabase = createClient();

    const checkSession = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        setUser(session?.user || null);
      } catch (err) {
        console.error('Session error:', err);
      } finally {
        setAuthLoading(false);
      }
    };

    checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user || null);
      setAuthLoading(false);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // 2. Fetch Renter Bookings
  const fetchBookings = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getRenterBookings();
      setBookings(data || []);
    } catch (err) {
      console.error('Failed to load renter bookings:', err);
      setError(err.message || 'Could not load your bookings.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      fetchBookings();
    }
  }, [user, fetchBookings]);

  // Handle Copy Booking ID
  const handleCopyBookingNumber = (bookingNumber, e) => {
    e?.stopPropagation();
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(bookingNumber);
      setCopiedId(bookingNumber);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  // Handle Razorpay Checkout Payment Flow
  const loadRazorpayScript = () =>
    new Promise((resolve) => {
      if (typeof window !== 'undefined' && window.Razorpay) {
        resolve(true);
        return;
      }
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });

  const handlePayNow = async (booking) => {
    setPayingBookingId(booking.id);
    setError(null);
    try {
      const loaded = await loadRazorpayScript();
      if (!loaded) {
        throw new Error('Could not load Razorpay Checkout SDK. Please check your connection.');
      }

      const orderRes = await fetch('/api/payments/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookingId: booking.id }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) {
        throw new Error(orderData.error || 'Could not initiate Razorpay order.');
      }

      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amountPaise,
        currency: orderData.currency || 'INR',
        name: 'RentIt',
        description: `Booking ${orderData.bookingNumber || booking.booking_number}`,
        order_id: orderData.orderId,
        prefill: {
          email: user?.email || undefined,
        },
        handler: async (response) => {
          try {
            const verifyRes = await fetch('/api/payments/verify', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              }),
            });
            const verifyData = await verifyRes.json();
            if (!verifyRes.ok) {
              throw new Error(verifyData.error || 'Payment verification pending webhook confirmation.');
            }
            if (verifyData?.status === 'late_capture_conflict') {
              setError('Your payment arrived after the hold expired. An automatic full refund has been queued.');
            } else {
              setActionSuccessMsg('Payment verified cleanly! Your booking is now confirmed.');
              setTimeout(() => setActionSuccessMsg(null), 5000);
            }
            await fetchBookings();
          } catch (verifyErr) {
            setError(verifyErr.message || 'Verification failed.');
          } finally {
            setPayingBookingId(null);
          }
        },
        modal: {
          ondismiss: () => setPayingBookingId(null),
        },
        theme: { color: '#E07A5F' },
      });

      rzp.on('payment.failed', (resp) => {
        setError(resp?.error?.description || 'Payment failed. Please retry.');
        setPayingBookingId(null);
      });

      rzp.open();
    } catch (err) {
      setError(err.message || 'Unable to start payment.');
      setPayingBookingId(null);
    }
  };

  // Handle Cancellation Submission
  const handleConfirmCancel = async () => {
    if (!cancellingBooking) return;
    setIsCancelling(true);
    setCancelError(null);

    const finalReason =
      cancelReasonPreset === 'Other'
        ? cancelReasonCustom.trim() || 'Cancelled by renter.'
        : cancelReasonCustom.trim()
        ? `${cancelReasonPreset}: ${cancelReasonCustom.trim()}`
        : cancelReasonPreset;

    try {
      await updateBookingStatus(cancellingBooking.id, 'cancelled', finalReason);
      setCancellingBooking(null);
      setCancelReasonCustom('');
      setActionSuccessMsg('Your booking reservation has been successfully cancelled.');
      setTimeout(() => setActionSuccessMsg(null), 4000);
      await fetchBookings();
    } catch (err) {
      setCancelError(err.message || 'Failed to cancel booking.');
    } finally {
      setIsCancelling(false);
    }
  };

  // Filter Bookings
  const filteredBookings = bookings.filter((b) => {
    if (activeFilter === 'all') return true;
    return b.status === activeFilter;
  });

  // Calculate status counts
  const counts = {
    all: bookings.length,
    pending: bookings.filter((b) => b.status === 'pending').length,
    awaiting_payment: bookings.filter((b) => b.status === 'awaiting_payment').length,
    confirmed: bookings.filter((b) => b.status === 'confirmed').length,
    active: bookings.filter((b) => b.status === 'active').length,
    completed: bookings.filter((b) => b.status === 'completed').length,
    cancelled: bookings.filter((b) => b.status === 'cancelled').length,
    disputed: bookings.filter((b) => b.status === 'disputed').length,
  };

  // ── Render: Auth Loading ──
  if (authLoading) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center py-20 px-4">
        <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
        <p className="text-sm font-semibold text-[#5C4D44]">Loading your bookings...</p>
      </div>
    );
  }

  // ── Render: Auth Gate ──
  if (!user) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center py-16 px-4 sm:px-6">
        <div className="max-w-md w-full rounded-3xl border border-[#F4DDD0] bg-white p-8 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-6">
            <Calendar className="h-8 w-8" />
          </div>

          <Badge variant="amber" className="mb-3">
            Authentication Required
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-[#231C18]">
            My Rental Bookings
          </h1>
          <p className="mt-3 text-sm text-[#7E6C61] leading-relaxed">
            Please sign in to view your equipment reservations, review active rentals, and check handover schedules.
          </p>

          <div className="mt-8 space-y-3">
            <Link
              href="/login?redirect=/my-bookings"
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#E07A5F] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] transition-all cursor-pointer"
            >
              Sign In to Your Account
              <ArrowRight className="h-4 w-4" />
            </Link>

            <Link
              href="/register"
              className="flex w-full items-center justify-center gap-2 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] py-3 text-sm font-semibold text-[#5C4D44] hover:bg-[#F4DDD0] transition-colors"
            >
              Create a Free Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FBFBFA] pb-24">
      {/* ── Page Header ── */}
      <div className="border-b border-[#F4DDD0] bg-white/70 py-6">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <Badge variant="peach">Renter Dashboard</Badge>
                <span className="text-xs text-[#8A776D]">•</span>
                <span className="text-xs font-semibold text-[#7E6C61]">{user.email}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#231C18]">
                My Rental Bookings
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-[#7E6C61]">
                Track reservation status, review handover arrangements, and manage your gear rentals.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={fetchBookings}
                disabled={loading}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors cursor-pointer"
                title="Refresh bookings"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <Link
                href="/products"
                className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-5 py-2.5 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer"
              >
                <ShoppingBag className="h-4 w-4" />
                Explore More Gear
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8">
        {/* Action success banner */}
        {actionSuccessMsg && (
          <div className="mb-6 rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-xs sm:text-sm font-semibold text-emerald-800 flex items-center gap-2.5 animate-fade-in">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            <span>{actionSuccessMsg}</span>
          </div>
        )}

        {/* Error banner */}
        {error && (
          <div className="mb-6 rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs sm:text-sm text-rose-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 text-rose-600 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={fetchBookings}
              className="text-xs font-bold underline hover:text-rose-900 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* ── Status Filter Tabs ── */}
        <div className="flex flex-wrap items-center gap-2 pb-6 border-b border-stone-200/70">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'all'
                ? 'bg-[#E07A5F] text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC]'
            }`}
          >
            All Bookings ({counts.all})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('pending')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'pending'
                ? 'bg-amber-600 text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-amber-50'
            }`}
          >
            Pending ({counts.pending})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('awaiting_payment')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'awaiting_payment'
                ? 'bg-orange-600 text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-orange-50'
            }`}
          >
            Pay Now ({counts.awaiting_payment})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('confirmed')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'confirmed'
                ? 'bg-blue-600 text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-blue-50'
            }`}
          >
            Confirmed ({counts.confirmed})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('active')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'active'
                ? 'bg-emerald-600 text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-emerald-50'
            }`}
          >
            Active ({counts.active})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('completed')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'completed'
                ? 'bg-stone-700 text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-stone-100'
            }`}
          >
            Completed ({counts.completed})
          </button>

          <button
            type="button"
            onClick={() => setActiveFilter('cancelled')}
            className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
              activeFilter === 'cancelled'
                ? 'bg-rose-600 text-white shadow-2xs'
                : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-rose-50'
            }`}
          >
            Cancelled ({counts.cancelled})
          </button>

          {counts.disputed > 0 && (
            <button
              type="button"
              onClick={() => setActiveFilter('disputed')}
              className={`rounded-full px-4 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeFilter === 'disputed'
                  ? 'bg-purple-600 text-white shadow-2xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-purple-50'
              }`}
            >
              Disputed ({counts.disputed})
            </button>
          )}
        </div>

        {/* ── Bookings Content ── */}
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center text-center">
            <Loader2 className="h-8 w-8 text-[#E07A5F] animate-spin mb-3" />
            <p className="text-xs font-semibold text-stone-500">Retrieving booking records...</p>
          </div>
        ) : bookings.length === 0 ? (
          /* Empty State: Zero Bookings Overall */
          <div className="py-16 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-[#FAF2EC] text-[#E07A5F] mb-5 shadow-xs">
              <ShoppingBag className="h-10 w-10" />
            </div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#231C18]">
              No Equipment Rentals Yet
            </h2>
            <p className="mt-2 max-w-md mx-auto text-xs sm:text-sm text-[#7E6C61] leading-relaxed">
              You haven&apos;t reserved any gear yet. Rent verified cameras, lenses, drones, and MacBooks across Gurugram without high security deposits.
            </p>
            <div className="mt-6">
              <Link
                href="/products"
                className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-md hover:bg-[#CC684E] transition-all"
              >
                Explore Rental Catalog
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        ) : filteredBookings.length === 0 ? (
          /* Empty State: Zero Bookings in Active Filter */
          <div className="py-16 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-stone-100 text-stone-400 mb-3">
              <Calendar className="h-7 w-7" />
            </div>
            <h3 className="text-base font-bold text-stone-900">
              No {activeFilter} bookings
            </h3>
            <p className="mt-1 text-xs text-stone-500">
              There are currently no bookings with status &quot;{activeFilter}&quot;.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
            >
              View All Bookings
            </button>
          </div>
        ) : (
          /* ── Bookings Grid ── */
          <div className="mt-8 space-y-4">
            {filteredBookings.map((b) => {
              const statusInfo = statusConfig[b.status] || statusConfig.pending;
              const StatusIcon = statusInfo.icon;
              const listing = b.listing;
              const owner = b.owner;
              const canCancel =
                b.status === 'pending' ||
                b.status === 'awaiting_payment' ||
                b.status === 'confirmed';
              const isPaymentExpired =
                b.payment_expires_at && new Date(b.payment_expires_at).getTime() <= currentTimeMs;
              const hasConflictRefund = Array.isArray(b.payments)
                ? b.payments.some((p) => p.allocation_status === 'conflict_refund_pending')
                : false;

              return (
                <div
                  key={b.id}
                  className="rounded-3xl border border-stone-200/80 bg-white p-5 sm:p-6 shadow-2xs hover:shadow-xs transition-shadow"
                >
                  {/* Top Bar: Reference, Date, Status */}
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
                          title="Copy booking number"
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
                        Booked on {formatHumanDate(b.created_at)}
                      </span>
                    </div>

                    <div
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-bold ${statusInfo.badgeClass}`}
                    >
                      <span className={`h-2 w-2 rounded-full ${statusInfo.dotClass}`} />
                      <span>{statusInfo.label}</span>
                    </div>
                  </div>

                  {/* Main Card Body */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5">
                    {/* Left: Product Image & Info */}
                    <div className="lg:col-span-5 flex items-start gap-4">
                      <div className="relative h-20 w-20 sm:h-24 sm:w-24 shrink-0 rounded-2xl overflow-hidden bg-stone-100 border border-stone-200/70">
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
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-[#E07A5F]">
                            {listing?.category?.name || 'Equipment'}
                          </span>
                          <span className="text-stone-300">•</span>
                          <span className="text-[10px] font-semibold text-stone-500">
                            {listing?.condition || 'Verified'}
                          </span>
                        </div>

                        <Link
                          href={listing?.slug ? `/products/${listing.slug}` : `/products/${listing?.id || ''}`}
                          className="font-bold text-sm sm:text-base text-stone-900 hover:text-[#E07A5F] transition-colors line-clamp-1 group flex items-center gap-1"
                        >
                          <span>{listing?.title || 'Equipment Listing'}</span>
                          <ExternalLink className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                        </Link>

                        {/* Host snippet */}
                        <div className="mt-2 flex items-center gap-2 text-xs text-stone-600">
                          <div className="relative h-5 w-5 rounded-full overflow-hidden bg-stone-200">
                            <Image
                              src={
                                owner?.avatar_url ||
                                'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=100&q=80'
                              }
                              alt={owner?.full_name || 'Host'}
                              fill
                              className="object-cover"
                            />
                          </div>
                          <span className="font-medium truncate">{owner?.full_name || 'Verified Host'}</span>
                          <span className="text-stone-300">•</span>
                          <span className="text-stone-500 text-[11px] truncate">
                            {listing?.area || owner?.location_area || 'Gurugram'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Middle: Rental Schedule & Handover */}
                    <div className="lg:col-span-4 flex flex-col justify-center space-y-2 text-xs border-y lg:border-y-0 lg:border-x border-stone-100 py-3 lg:py-0 lg:px-6">
                      <div className="flex items-center justify-between">
                        <span className="text-stone-400 font-medium">Rental Period:</span>
                        <span className="font-bold text-stone-900">
                          {formatHumanDate(b.start_date)} – {formatHumanDate(b.end_date)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-stone-400 font-medium">Duration:</span>
                        <span className="font-extrabold text-[#E07A5F]">
                          {b.rental_days} {b.rental_days === 1 ? 'Day' : 'Days'}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-stone-400 font-medium">Handover:</span>
                        <span className="font-semibold text-stone-800 capitalize flex items-center gap-1">
                          <Truck className="h-3.5 w-3.5 text-stone-500" />
                          {b.handover_method === 'delivery' ? 'Doorstep Delivery' : 'Self Pickup'}
                        </span>
                      </div>
                    </div>

                    {/* Right: Pricing & CTA */}
                    <div className="lg:col-span-3 flex flex-col justify-between items-start lg:items-end">
                      <div>
                        <span className="text-[10px] uppercase font-bold text-stone-400 block lg:text-right">
                          Total Amount
                        </span>
                        <div className="text-lg sm:text-xl font-extrabold text-[#E07A5F] lg:text-right">
                          ₹{Number(b.total_amount).toLocaleString('en-IN')}
                        </div>
                        <span className="text-[10px] text-stone-400 block lg:text-right">
                          Deposit: ₹{Number(b.security_deposit).toLocaleString('en-IN')} (Refundable)
                        </span>
                      </div>

                      {/* Action buttons */}
                      <div className="mt-4 flex flex-wrap items-center gap-2 w-full lg:w-auto">
                        {b.status === 'awaiting_payment' && !isPaymentExpired && (
                          <button
                            type="button"
                            disabled={payingBookingId === b.id}
                            onClick={() => handlePayNow(b)}
                            className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer shadow-2xs disabled:opacity-50"
                          >
                            {payingBookingId === b.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <IndianRupee className="h-3.5 w-3.5" />
                            )}
                            <span>Pay ₹{Number(b.total_amount).toLocaleString('en-IN')}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setChatBooking(b)}
                          className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1.5 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-3.5 py-1.5 text-xs font-bold text-[#E07A5F] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>Chat with Host</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSelectedBooking(b)}
                          className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-bold text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>View Details</span>
                        </button>

                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingBooking(b);
                              setCancelError(null);
                            }}
                            className="flex-1 lg:flex-none inline-flex items-center justify-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3.5 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                          >
                            <span>Cancel</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Operational Notes / Cancellation reason banner */}
                  {b.status === 'awaiting_payment' && (
                    <div className="mt-4 pt-3 border-t border-stone-100 text-xs text-orange-800 flex items-center justify-between gap-2 bg-orange-50/70 p-2.5 rounded-xl">
                      <div className="flex items-center gap-2">
                        <Clock className="h-4 w-4 text-orange-600 shrink-0" />
                        <span>
                          {isPaymentExpired
                            ? 'Payment window has expired. This reservation hold will be released shortly.'
                            : b.payment_expires_at
                              ? `Host accepted! Complete Razorpay payment before ${new Date(b.payment_expires_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} to confirm booking.`
                              : 'Host accepted! Complete Razorpay payment to confirm booking.'}
                        </span>
                      </div>
                    </div>
                  )}

                  {hasConflictRefund && (
                    <div className="mt-3 text-xs text-amber-800 flex items-center gap-2 bg-amber-50 p-2.5 rounded-xl border border-amber-200">
                      <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>Late payment detected after hold expiry — automatic full refund is queued.</span>
                    </div>
                  )}

                  {b.status === 'cancelled' && b.cancellation_reason && (
                    <div className="mt-4 pt-3 border-t border-stone-100 text-xs text-rose-700 flex items-start gap-1.5 bg-rose-50/60 p-2.5 rounded-xl">
                      <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-rose-500" />
                      <div>
                        <span className="font-bold">Cancellation Reason:</span> {b.cancellation_reason}
                      </div>
                    </div>
                  )}

                  {b.status === 'active' && (
                    <div className="mt-4 pt-3 border-t border-stone-100 text-xs text-emerald-800 flex items-center justify-between bg-emerald-50/70 p-2.5 rounded-xl">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                        <span>
                          Equipment in your custody. Return handover scheduled on{' '}
                          <strong>{formatHumanDate(b.end_date)}</strong>.
                        </span>
                      </div>
                      {b.handover_notes && (
                        <span className="text-[11px] text-emerald-700 italic hidden sm:inline">
                          &ldquo;{b.handover_notes}&rdquo;
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── BOOKING DETAILS MODAL ── */}
      {selectedBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setSelectedBooking(null)}
          />
          <div className="relative w-full max-w-xl rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-stone-100 z-10 max-h-[90vh] overflow-y-auto animate-fade-in text-stone-900">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-stone-100">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-stone-500 bg-stone-100 px-2 py-0.5 rounded-md">
                    {selectedBooking.booking_number}
                  </span>
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
                      statusConfig[selectedBooking.status]?.badgeClass || ''
                    }`}
                  >
                    <span>{statusConfig[selectedBooking.status]?.label || selectedBooking.status}</span>
                  </div>
                </div>
                <h3 className="text-lg sm:text-xl font-extrabold text-stone-900 mt-2">
                  Rental Reservation Details
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Gear & Host Overview */}
            <div className="mt-5 p-4 rounded-2xl bg-[#FAF9F6] border border-stone-200/60 flex items-center gap-4">
              <div className="relative h-16 w-16 rounded-xl overflow-hidden bg-stone-200 shrink-0">
                {selectedBooking.listing?.primary_image_url ? (
                  <Image
                    src={selectedBooking.listing.primary_image_url}
                    alt={selectedBooking.listing.title || 'Gear'}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-stone-400 text-xs">
                    No photo
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-extrabold text-sm text-stone-900 truncate">
                  {selectedBooking.listing?.title}
                </p>
                <p className="text-xs text-stone-500 mt-0.5">
                  Host: <strong className="text-stone-800">{selectedBooking.owner?.full_name}</strong> •{' '}
                  {selectedBooking.listing?.area || selectedBooking.owner?.location_area}, Gurugram
                </p>
                <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-500">
                  <Badge variant="peach">
                    {selectedBooking.listing?.condition || 'Verified Gear'}
                  </Badge>
                  <span>★ {Number(selectedBooking.owner?.rating || 5.0).toFixed(1)}</span>
                </div>
              </div>
            </div>

            {/* Schedule & Handover Details */}
            <div className="mt-5 grid grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl border border-stone-200/70 bg-white">
                <span className="text-[10px] font-bold uppercase text-stone-400 block">Pickup Date</span>
                <span className="font-bold text-stone-900 mt-1 block">
                  {formatHumanDate(selectedBooking.start_date)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl border border-stone-200/70 bg-white">
                <span className="text-[10px] font-bold uppercase text-stone-400 block">Return Date</span>
                <span className="font-bold text-stone-900 mt-1 block">
                  {formatHumanDate(selectedBooking.end_date)}
                </span>
              </div>
              <div className="p-3.5 rounded-xl border border-stone-200/70 bg-white">
                <span className="text-[10px] font-bold uppercase text-stone-400 block">Rental Duration</span>
                <span className="font-extrabold text-[#E07A5F] mt-1 block">
                  {selectedBooking.rental_days} {selectedBooking.rental_days === 1 ? 'Day' : 'Days'}
                </span>
              </div>
              <div className="p-3.5 rounded-xl border border-stone-200/70 bg-white">
                <span className="text-[10px] font-bold uppercase text-stone-400 block">Handover Method</span>
                <span className="font-bold text-stone-900 mt-1 block capitalize">
                  {selectedBooking.handover_method === 'delivery' ? 'Doorstep Delivery' : 'Self Pickup'}
                </span>
              </div>
            </div>

            {/* Price Itemized Breakdown */}
            <div className="mt-5 rounded-2xl bg-[#FAF9F6] p-4 border border-stone-200/70 text-xs space-y-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 block mb-2">
                Contract Pricing Breakdown
              </span>
              <div className="flex justify-between">
                <span className="text-stone-500">
                  Daily Rental: ₹{Number(selectedBooking.daily_rate).toLocaleString('en-IN')} × {selectedBooking.rental_days} days
                </span>
                <span className="font-bold text-stone-900">
                  ₹{Number(selectedBooking.rental_amount).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Refundable Security Deposit:</span>
                <span className="font-bold text-stone-900">
                  ₹{Number(selectedBooking.security_deposit).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Platform Insurance & TrustShield:</span>
                <span className="font-bold text-stone-900">
                  ₹{Number(selectedBooking.platform_fee).toLocaleString('en-IN')}
                </span>
              </div>
              {Number(selectedBooking.delivery_fee) > 0 && (
                <div className="flex justify-between">
                  <span className="text-stone-500">Doorstep Express Delivery:</span>
                  <span className="font-bold text-stone-900">
                    ₹{Number(selectedBooking.delivery_fee).toLocaleString('en-IN')}
                  </span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-stone-200 text-sm font-extrabold text-stone-900">
                <span>Total Amount:</span>
                <span className="text-[#E07A5F]">
                  ₹{Number(selectedBooking.total_amount).toLocaleString('en-IN')}
                </span>
              </div>
              <div className="pt-1 flex items-center justify-between text-[11px] text-stone-400">
                <span>Deposit Status:</span>
                <span className="font-semibold uppercase text-stone-600">
                  {selectedBooking.deposit_status || 'held'}
                </span>
              </div>
            </div>

            {/* Notes & Logs if any */}
            {(selectedBooking.handover_notes ||
              selectedBooking.return_notes ||
              selectedBooking.cancellation_reason) && (
              <div className="mt-5 space-y-2 text-xs">
                {selectedBooking.handover_notes && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200/60 text-emerald-800">
                    <span className="font-bold block mb-0.5">Handover Verification Notes:</span>
                    <p>{selectedBooking.handover_notes}</p>
                  </div>
                )}
                {selectedBooking.return_notes && (
                  <div className="p-3 rounded-xl bg-stone-100 border border-stone-200 text-stone-800">
                    <span className="font-bold block mb-0.5">Return Inspection Notes:</span>
                    <p>{selectedBooking.return_notes}</p>
                  </div>
                )}
                {selectedBooking.cancellation_reason && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
                    <span className="font-bold block mb-0.5">Cancellation Reason:</span>
                    <p>{selectedBooking.cancellation_reason}</p>
                  </div>
                )}
              </div>
            )}

            {/* Modal Actions */}
            <div className="mt-6 flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-stone-100">
              <button
                type="button"
                onClick={() => {
                  const target = selectedBooking;
                  setSelectedBooking(null);
                  setChatBooking(target);
                }}
                className="rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-4 py-2 text-xs font-bold text-[#E07A5F] hover:bg-[#F4DDD0] transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Chat with Host</span>
              </button>

              {(selectedBooking.status === 'pending' ||
                selectedBooking.status === 'awaiting_payment' ||
                selectedBooking.status === 'confirmed') && (
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedBooking;
                    setSelectedBooking(null);
                    setCancellingBooking(target);
                  }}
                  className="rounded-full border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                >
                  Cancel Booking
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="rounded-full bg-[#E07A5F] px-5 py-2 text-xs font-bold text-white hover:bg-[#CC684E] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── CANCELLATION CONFIRMATION MODAL ── */}
      {cancellingBooking && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => !isCancelling && setCancellingBooking(null)}
          />
          <div className="relative w-full max-w-md rounded-3xl bg-white p-6 sm:p-7 shadow-2xl border border-stone-100 z-10 text-stone-900 animate-fade-in">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 mb-3">
              <AlertCircle className="h-6 w-6" />
            </div>

            <h3 className="text-lg font-bold text-center text-stone-900">
              Cancel Reservation?
            </h3>
            <p className="mt-1 text-xs text-center text-stone-500 leading-relaxed">
              Are you sure you want to cancel booking{' '}
              <strong className="text-stone-800 font-mono">{cancellingBooking.booking_number}</strong>?
              Dates will be released for other renters.
            </p>

            {cancelError && (
              <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                {cancelError}
              </div>
            )}

            {/* Cancellation Reason Selector */}
            <div className="mt-4 space-y-2 text-xs">
              <label className="font-bold text-stone-700 block">
                Please let the host know why you are cancelling:
              </label>
              {[
                'Change of plans / dates',
                'Found alternate equipment',
                'Personal emergency',
                'Other',
              ].map((reason) => (
                <label
                  key={reason}
                  className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                    cancelReasonPreset === reason
                      ? 'border-[#E07A5F] bg-[#FAF2EC]'
                      : 'border-stone-200 hover:bg-stone-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="cancelPreset"
                    checked={cancelReasonPreset === reason}
                    onChange={() => setCancelReasonPreset(reason)}
                    className="text-[#E07A5F] focus:ring-[#E07A5F]"
                  />
                  <span className="font-medium text-stone-800">{reason}</span>
                </label>
              ))}

              <textarea
                value={cancelReasonCustom}
                onChange={(e) => setCancelReasonCustom(e.target.value)}
                placeholder={
                  cancelReasonPreset === 'Other'
                    ? 'Please specify your reason...'
                    : 'Optional notes for the host...'
                }
                rows={3}
                className="mt-2 w-full rounded-xl border border-stone-200 p-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
              />
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => setCancellingBooking(null)}
                className="rounded-full border border-stone-200 px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 transition-colors cursor-pointer disabled:opacity-50"
              >
                Keep Reservation
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={handleConfirmCancel}
                className="rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white hover:bg-rose-700 transition-colors cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
              >
                {isCancelling ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Cancelling...</span>
                  </>
                ) : (
                  <span>Confirm Cancellation</span>
                )}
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
          isOwnerView={false}
        />
      )}
    </div>
  );
}

export default function MyBookingsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[70vh] flex flex-col items-center justify-center py-20 px-4">
          <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
          <p className="text-sm font-semibold text-[#5C4D44]">Loading workspace...</p>
        </div>
      }
    >
      <MyBookingsContent />
    </Suspense>
  );
}
