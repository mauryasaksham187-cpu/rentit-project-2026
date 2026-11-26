'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Star,
  MapPin,
  ShieldCheck,
  Heart,
  Share2,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Truck,
  RotateCcw,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Info,
  Check,
  X,
  Loader2,
} from 'lucide-react';
import ProductGrid from '@/components/product/ProductGrid';
import Badge from '@/components/ui/Badge';
import { createClient } from '@/lib/supabase/client';
import { getListingBookedDates, createBookingRequest } from '@/lib/supabase/bookings';

// ── Date Formatting & Utility Helpers ──

function toDateString(d) {
  if (!d) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateString(str) {
  if (!str) return null;
  const parts = str.split('-');
  if (parts.length !== 3) return null;
  const [y, m, d] = parts.map(Number);
  return new Date(y, m - 1, d);
}

function formatHumanDate(str) {
  const d = parseDateString(str);
  if (!d) return 'Select date';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function addDays(dateInput, days) {
  const d = typeof dateInput === 'string' ? parseDateString(dateInput) : new Date(dateInput);
  if (!d) return '';
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

function calculateRentalDays(startStr, endStr) {
  if (!startStr || !endStr) return 1;
  const s = parseDateString(startStr);
  const e = parseDateString(endStr);
  if (!s || !e) return 1;
  const diffTime = e.getTime() - s.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;
  return diffDays > 0 ? diffDays : 1;
}

function checkRangeOverlap(startStr, endStr, ranges) {
  if (!startStr || !endStr || !ranges || ranges.length === 0) return false;
  return ranges.some((range) => {
    return startStr <= range.end_date && endStr >= range.start_date;
  });
}

function isDateBooked(dateStr, ranges) {
  if (!ranges || ranges.length === 0) return false;
  return ranges.some((range) => {
    return dateStr >= range.start_date && dateStr <= range.end_date;
  });
}

export default function ProductDetailClient({ product, relatedProducts = [] }) {
  const router = useRouter();

  const minDays = product?.minRentalDays || 1;
  const maxDays = product?.maxRentalDays || 30;
  const ownerId = product?.owner?.id || product?.owner_id;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    String(product?.id || '').trim()
  );
  const isVerifiedLiveListing = Boolean(product?.isLive && product?.available && isUuid);

  // ── Local State ──
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectionStep, setSelectionStep] = useState('start'); // 'start' | 'end'
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [bookedRanges, setBookedRanges] = useState([]);
  const [isLoadingBookedDates, setIsLoadingBookedDates] = useState(false);

  const [deliveryMethod, setDeliveryMethod] = useState('pickup');
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activePhotoIdx, setActivePhotoIdx] = useState(0);

  // Authentication & Booking Request State
  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [createdBooking, setCreatedBooking] = useState(null);
  const [bookingConfirmed, setBookingConfirmed] = useState(false);

  // ── Initial Mount: Set default dates, load session & booked dates ──
  useEffect(() => {
    // 1. Initialize start date to tomorrow and end date to tomorrow + (minDays - 1)
    const today = new Date();
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const tomorrowStr = toDateString(tomorrow);
    const initialEndStr = addDays(tomorrowStr, Math.max(1, minDays) - 1);

    setStartDate((prev) => prev || tomorrowStr);
    setEndDate((prev) => prev || initialEndStr);

    // 2. Fetch authenticated user session
    const supabase = createClient();
    supabase.auth.getUser()
      .then(({ data: { user } }) => {
        setCurrentUser(user || null);
      })
      .catch((err) => {
        console.warn('Session check notice:', err);
      })
      .finally(() => {
        setIsAuthChecking(false);
      });

    // 3. Fetch booked dates for this listing via RPC
    if (product?.id) {
      setIsLoadingBookedDates(true);
      getListingBookedDates(product.id)
        .then((ranges) => {
          setBookedRanges(ranges || []);
        })
        .catch((err) => {
          console.warn('Notice loading booked dates:', err);
        })
        .finally(() => {
          setIsLoadingBookedDates(false);
        });
    }
  }, [product?.id, minDays]);

  // Close confirmation modal on ESC key
  useEffect(() => {
    if (!bookingConfirmed) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setBookingConfirmed(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [bookingConfirmed]);

  const {
    title,
    categoryName,
    tagline,
    description,
    price = { daily: 0, deposit: 0 },
    rating = 5.0,
    reviewCount = 0,
    location = { area: 'Sector 29', city: 'Gurugram' },
    owner,
    condition = 'Like New',
    images = [],
    image,
    highlights = [],
    specs = {},
    boxContents = [],
    cancellationPolicy,
    reviews = [],
  } = product || {};

  // Use gallery images or fallback to main image
  const gallery = images.length > 0 ? images : [image].filter(Boolean);

  // Check if current authenticated user is the host/owner of this listing
  const isOwner = currentUser && ownerId && currentUser.id === ownerId;

  // ── Pricing Calculations ──
  // Authoritative rules match database triggers:
  // - rental_amount = daily_rate * rental_days
  // - platform_fee = GREATEST(49.00, ROUND(rental_amount * 0.10, 2))
  // - delivery_fee = 199 if 'delivery' else 0
  const rentalDays = calculateRentalDays(startDate, endDate);
  const dailyPrice = Number(price?.daily || 0);
  const rentTotal = dailyPrice * rentalDays;
  const platformFee = Math.max(49, Math.round(rentTotal * 0.10));
  const deposit = Number(price?.deposit || 0);
  const deliveryFee = deliveryMethod === 'delivery' ? 199 : 0;
  const totalAmount = rentTotal + deposit + platformFee + deliveryFee;

  // Check if selected range conflicts with confirmed bookings
  const isRangeOverlapping = checkRangeOverlap(startDate, endDate, bookedRanges);
  const isDurationTooShort = rentalDays < minDays;
  const isDurationTooLong = rentalDays > maxDays;

  // ── Calendar Navigation & Generation Helpers ──
  const currentYear = calendarMonth.getFullYear();
  const currentMonth = calendarMonth.getMonth();

  const handlePrevMonth = () => {
    const today = new Date();
    if (currentYear > today.getFullYear() || (currentYear === today.getFullYear() && currentMonth > today.getMonth())) {
      setCalendarMonth(new Date(currentYear, currentMonth - 1, 1));
    }
  };

  const handleNextMonth = () => {
    setCalendarMonth(new Date(currentYear, currentMonth + 1, 1));
  };

  const todayStr = toDateString(new Date());
  const isCurrentMonthView =
    new Date().getFullYear() === currentYear && new Date().getMonth() === currentMonth;

  // Days in current month
  const totalDaysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  // Monday start offset: 0 = Monday, 6 = Sunday
  const firstDayOfWeek = (new Date(currentYear, currentMonth, 1).getDay() + 6) % 7;

  // Handle clicking a date on the calendar
  const handleDateClick = (dateStr) => {
    setSubmitError(null);

    if (selectionStep === 'start' || !startDate || (startDate && endDate && selectionStep !== 'end')) {
      // Pick start date
      setStartDate(dateStr);
      // Automatically propose an end date maintaining current rentalDays or minDays
      const proposedEnd = addDays(dateStr, Math.max(1, rentalDays) - 1);
      if (!checkRangeOverlap(dateStr, proposedEnd, bookedRanges)) {
        setEndDate(proposedEnd);
      } else {
        setEndDate(dateStr);
      }
      setSelectionStep('end');
    } else {
      // Pick end date
      if (dateStr < startDate) {
        // If clicked date is before start date, treat as new start date
        setStartDate(dateStr);
        setEndDate(addDays(dateStr, Math.max(1, minDays) - 1));
        setSelectionStep('end');
      } else {
        setEndDate(dateStr);
        setSelectionStep('start');
      }
    }
  };

  // Quick duration pills handler
  const handleDurationPill = (days) => {
    setSubmitError(null);
    if (!startDate) {
      const tomorrow = addDays(todayStr, 1);
      setStartDate(tomorrow);
      setEndDate(addDays(tomorrow, days - 1));
    } else {
      setEndDate(addDays(startDate, days - 1));
    }
    setSelectionStep('start');
  };

  // Stepper handlers
  const handleDecreaseDays = () => {
    if (rentalDays > minDays) {
      setEndDate(addDays(endDate, -1));
      setSubmitError(null);
    }
  };

  const handleIncreaseDays = () => {
    if (rentalDays < maxDays) {
      setEndDate(addDays(endDate, 1));
      setSubmitError(null);
    }
  };

  // ── Handle Booking Submission ──
  const handleReserve = async () => {
    setSubmitError(null);

    if (!isVerifiedLiveListing) {
      setSubmitError('This listing is not a verified active listing and cannot be booked.');
      return;
    }

    // 1. Auth check: Redirect unauthenticated user to login
    if (!currentUser) {
      const redirectPath = typeof window !== 'undefined' ? window.location.pathname : `/products/${product.slug || product.id}`;
      router.push(`/login?redirect=${encodeURIComponent(redirectPath)}`);
      return;
    }

    // 2. Prevent host from renting own gear
    if (isOwner) {
      setSubmitError('You are the host of this item. You cannot rent your own equipment.');
      return;
    }

    // 3. Validation checks
    if (!startDate || !endDate) {
      setSubmitError('Please select both a start date and an end date.');
      return;
    }

    if (isDurationTooShort) {
      setSubmitError(`Minimum rental duration for this gear is ${minDays} ${minDays === 1 ? 'day' : 'days'}.`);
      return;
    }

    if (isDurationTooLong) {
      setSubmitError(`Maximum rental duration for this gear is ${maxDays} days.`);
      return;
    }

    if (isRangeOverlapping) {
      setSubmitError('Selected dates overlap with an existing confirmed reservation. Please select available dates.');
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await createBookingRequest({
        listingId: product.id,
        startDate,
        endDate,
        handoverMethod: deliveryMethod,
      });

      if (result?.success && result.booking) {
        setCreatedBooking(result.booking);
        setBookingConfirmed(true);
      } else {
        throw new Error('Unable to complete reservation. Please try again.');
      }
    } catch (err) {
      setSubmitError(err.message || 'An error occurred while booking. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleShare = () => {
    if (typeof window !== 'undefined') {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(window.location.href);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  // Duration pill options tailored to min/max
  const durationPills = [1, 2, 3, 5, 7, 10, 14].filter(
    (d) => d >= minDays && d <= maxDays
  );
  if (!durationPills.includes(minDays) && minDays <= maxDays) {
    durationPills.unshift(minDays);
    durationPills.sort((a, b) => a - b);
  }

  return (
    <div className="min-h-screen bg-[#FBFBFA] pb-24">
      {/* ── Top Breadcrumbs & Action Bar ── */}
      <div className="border-b border-stone-200/60 bg-white/70 py-3">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-1.5 text-stone-500">
              <Link href="/" className="hover:text-stone-900 transition-colors">Home</Link>
              <ChevronRight className="h-3 w-3 text-stone-400" />
              <Link href="/products" className="hover:text-stone-900 transition-colors">Rentals</Link>
              <ChevronRight className="h-3 w-3 text-stone-400" />
              <span className="text-stone-900 font-semibold truncate max-w-50 sm:max-w-xs">
                {title}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleShare}
                className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>{copied ? 'Link Copied!' : 'Share'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsWishlisted((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
              >
                <Heart
                  className={`h-3.5 w-3.5 ${isWishlisted ? 'fill-rose-500 text-rose-500' : 'text-stone-700'
                    }`}
                />
                <span>{isWishlisted ? 'Saved' : 'Save'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8">
        {/* ── Title & Meta Header ── */}
        <div className="mb-6">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <Badge variant="peach">{categoryName}</Badge>
            <Badge variant="default">{condition}</Badge>
            <Badge variant="verified">
              <ShieldCheck className="h-3 w-3" />
              TrustShield Insured
            </Badge>
          </div>

          <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-stone-900">
            {title}
          </h1>

          <div className="mt-2.5 flex flex-wrap items-center gap-4 text-xs sm:text-sm text-stone-600">
            <div className="flex items-center gap-1 font-bold text-stone-900">
              <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
              <span>{Number(rating).toFixed(2)}</span>
              <span className="text-stone-400 font-normal">({reviewCount} reviews)</span>
            </div>
            <span>•</span>
            <div className="flex items-center gap-1">
              <MapPin className="h-4 w-4 text-[#E07A5F]" />
              <span>{location?.area}, {location?.city}</span>
            </div>
            <span>•</span>
            <span className="text-emerald-700 font-semibold flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5" />
              Available for Instant Reservation
            </span>
          </div>
        </div>

        {/* ── Photo Gallery Grid ── */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5 rounded-3xl overflow-hidden bg-stone-100 p-1.5 shadow-xs mb-10">
          {/* Main Hero Photo */}
          <div className="relative md:col-span-2 aspect-4/3 md:aspect-auto md:h-105 rounded-2xl overflow-hidden bg-stone-200 group">
            {gallery[activePhotoIdx] ? (
              <Image
                src={gallery[activePhotoIdx]}
                alt={title || 'Product Image'}
                fill
                priority
                className="object-cover transition-transform duration-500 group-hover:scale-102"
                sizes="(max-width: 768px) 100vw, 50vw"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-stone-100 text-stone-400 text-xs">
                No image available
              </div>
            )}
          </div>

          {/* Secondary Thumbnail Grid */}
          <div className="hidden md:grid md:col-span-2 grid-cols-2 gap-2.5 h-105">
            {gallery.slice(1, 5).map((imgUrl, idx) => (
              <div
                key={idx}
                onClick={() => setActivePhotoIdx(idx + 1)}
                className={`relative rounded-2xl overflow-hidden cursor-pointer group bg-stone-200 transition-all ${activePhotoIdx === idx + 1 ? 'ring-2 ring-[#E07A5F]' : ''
                  }`}
              >
                <Image
                  src={imgUrl}
                  alt={`${title} angle ${idx + 2}`}
                  fill
                  className="object-cover transition-transform duration-500 group-hover:scale-105"
                  sizes="25vw"
                />
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors" />
              </div>
            ))}
          </div>
        </div>

        {/* ── Master Two-Column Layout ── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* ── LEFT COLUMN: Details, Owner, Specs, Policies, Real Calendar ── */}
          <div className="lg:col-span-7 space-y-10">
            {/* Owner / Host Bio Card */}
            <div className="rounded-3xl border border-stone-200/80 bg-white p-6 shadow-2xs">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-2 border-[#E07A5F] bg-[#FAF2EC] text-[#A44C34] font-extrabold text-lg">
                    {owner?.avatar ? (
                      <Image
                        src={owner.avatar}
                        alt={owner?.name || 'Host'}
                        fill
                        className="object-cover"
                        sizes="56px"
                      />
                    ) : (
                      <span>{(owner?.name || 'H').charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h2 className="text-base font-bold text-stone-900">{owner?.name || 'RentIt Verified Host'}</h2>
                      <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                    </div>
                    <p className="text-xs text-stone-500 font-medium">
                      {owner?.superOwner ? '⭐ Superhost & Verified Gear Owner' : 'Verified Owner'}
                    </p>
                    <p className="text-[11px] text-stone-400 mt-0.5">{owner?.joined || 'Member since 2024'}</p>
                  </div>
                </div>

                <div className="text-right hidden sm:block">
                  <div className="text-xs font-bold text-stone-900">{owner?.responseRate || '100%'} Response Rate</div>
                  <div className="text-[11px] text-stone-500">{owner?.responseTime || 'Within 15 mins'}</div>
                </div>
              </div>

              {/* Owner badges */}
              <div className="mt-5 grid grid-cols-3 gap-2 border-t border-stone-100 pt-4 text-center">
                <div className="rounded-xl bg-[#FAF9F6] p-2.5">
                  <span className="block text-xs font-bold text-stone-900">{owner?.reviewCount ?? 0}</span>
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Reviews</span>
                </div>
                <div className="rounded-xl bg-[#FAF9F6] p-2.5">
                  <span className="block text-xs font-bold text-stone-900">{Number(owner?.rating || 5.0).toFixed(1)} ★</span>
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">Rating</span>
                </div>
                <div className="rounded-xl bg-[#FAF9F6] p-2.5">
                  <span className="block text-xs font-bold text-emerald-700">100%</span>
                  <span className="text-[10px] text-stone-400 uppercase font-semibold">ID Verified</span>
                </div>
              </div>
            </div>

            {/* Key Value Props */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex items-start gap-3 rounded-2xl border border-stone-200/70 bg-white p-4 shadow-2xs">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-stone-900">Instant Booking Request</h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Host reviews your dates promptly with verified check-in.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3 rounded-2xl border border-stone-200/70 bg-white p-4 shadow-2xs">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F]">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xs font-bold text-stone-900">₹50,000 Damage Cover</h3>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Included with every rental for comprehensive peace of mind.
                  </p>
                </div>
              </div>
            </div>

            {/* Description */}
            <div className="rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-8 shadow-2xs space-y-4">
              <h2 className="text-lg font-bold text-stone-900">About this gear</h2>
              {tagline && (
                <p className="text-sm font-semibold text-[#E07A5F]">{tagline}</p>
              )}
              <p className="text-xs sm:text-sm text-stone-600 leading-relaxed font-normal">
                {description}
              </p>

              {/* Highlights Bullet List */}
              {highlights.length > 0 && (
                <div className="mt-4 pt-4 border-t border-stone-100">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-3">
                    Top Features
                  </h4>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-stone-700">
                    {highlights.map((h, i) => (
                      <li key={i} className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 text-[#E07A5F] shrink-0" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Specifications */}
            {Object.keys(specs).length > 0 && (
              <div className="rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-8 shadow-2xs">
                <h2 className="text-lg font-bold text-stone-900 mb-4">Specifications</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  {Object.entries(specs).map(([key, value]) => (
                    <div key={key} className="rounded-xl bg-[#FAF9F6] p-3 border border-stone-200/50">
                      <span className="block text-stone-400 font-semibold uppercase text-[10px]">
                        {key}
                      </span>
                      <span className="block text-stone-900 font-bold mt-0.5">{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* What's In The Box */}
            {boxContents.length > 0 && (
              <div className="rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-8 shadow-2xs">
                <h2 className="text-lg font-bold text-stone-900 mb-4">What&apos;s Included In The Box</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-stone-700">
                  {boxContents.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2.5 p-2 rounded-lg bg-stone-50">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span className="font-medium">{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── REAL INTERACTIVE CALENDAR & AVAILABILITY PICKER ── */}
            <div className="rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-8 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-lg font-bold text-stone-900 flex items-center gap-2">
                    <Calendar className="h-5 w-5 text-[#E07A5F]" />
                    Rental Availability & Dates
                  </h2>
                  <p className="text-xs text-stone-500 mt-0.5">
                    Select your start and end dates below.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="peach">
                    Min {minDays} {minDays === 1 ? 'Day' : 'Days'}
                  </Badge>
                  {maxDays && (
                    <Badge variant="default">
                      Max {maxDays} Days
                    </Badge>
                  )}
                </div>
              </div>

              {/* Selected Dates Display Bar */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 rounded-2xl bg-[#FAF9F6] border border-stone-200/70 mb-5">
                <div
                  onClick={() => setSelectionStep('start')}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer ${selectionStep === 'start'
                      ? 'border-[#E07A5F] bg-white ring-2 ring-[#E07A5F]/20 shadow-xs'
                      : 'border-transparent hover:bg-white/60'
                    }`}
                >
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Pickup Date
                  </span>
                  <span className="block text-xs sm:text-sm font-extrabold text-stone-900 mt-0.5">
                    {formatHumanDate(startDate)}
                  </span>
                </div>

                <div
                  onClick={() => setSelectionStep('end')}
                  className={`p-2.5 rounded-xl border transition-all cursor-pointer ${selectionStep === 'end'
                      ? 'border-[#E07A5F] bg-white ring-2 ring-[#E07A5F]/20 shadow-xs'
                      : 'border-transparent hover:bg-white/60'
                    }`}
                >
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Return Date
                  </span>
                  <span className="block text-xs sm:text-sm font-extrabold text-stone-900 mt-0.5">
                    {formatHumanDate(endDate)}
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-stone-200/50 flex flex-col justify-center">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    Duration
                  </span>
                  <span className="block text-xs sm:text-sm font-extrabold text-[#E07A5F] mt-0.5">
                    {rentalDays} {rentalDays === 1 ? 'Day' : 'Days'}
                  </span>
                </div>
              </div>

              {/* Quick Duration Pills */}
              {durationPills.length > 0 && (
                <div className="mb-5">
                  <span className="text-xs font-bold text-stone-700 block mb-2">
                    Quick Duration:
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {durationPills.map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => handleDurationPill(days)}
                        className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${rentalDays === days
                            ? 'bg-[#E07A5F] text-white shadow-xs'
                            : 'border border-stone-200 bg-white text-stone-700 hover:border-stone-300'
                          }`}
                      >
                        {days} {days === 1 ? 'Day' : 'Days'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Real Interactive Calendar Month Grid */}
              <div className="rounded-2xl border border-stone-200/80 p-4 bg-white shadow-2xs">
                {/* Month Navigation Header */}
                <div className="flex items-center justify-between pb-3 border-b border-stone-100">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold text-stone-900">
                      {calendarMonth.toLocaleDateString('en-IN', {
                        month: 'long',
                        year: 'numeric',
                      })}
                    </h3>
                    {isLoadingBookedDates && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-stone-400" />
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isCurrentMonthView}
                      onClick={handlePrevMonth}
                      className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${isCurrentMonthView
                          ? 'border-stone-200 text-stone-300 cursor-not-allowed'
                          : 'border-stone-200 text-stone-600 hover:bg-stone-100'
                        }`}
                      aria-label="Previous month"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={handleNextMonth}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 transition-colors cursor-pointer"
                      aria-label="Next month"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Day of week labels */}
                <div className="grid grid-cols-7 gap-1 mt-3 text-center text-xs">
                  {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
                    <span key={d} className="text-[11px] font-bold text-stone-400 py-1">
                      {d}
                    </span>
                  ))}

                  {/* Empty slots before first day of month */}
                  {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
                    <div key={`empty-${idx}`} className="py-2" />
                  ))}

                  {/* Days of the month */}
                  {Array.from({ length: totalDaysInMonth }).map((_, idx) => {
                    const dayNum = idx + 1;
                    const dayStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
                    const isPast = dayStr < todayStr;
                    const isBooked = isDateBooked(dayStr, bookedRanges);
                    const isStart = dayStr === startDate;
                    const isEnd = dayStr === endDate;
                    const isInRange = startDate && endDate && dayStr > startDate && dayStr < endDate;
                    const isToday = dayStr === todayStr;

                    const isDisabled = isPast || isBooked;

                    let buttonClass = 'text-stone-700 hover:bg-stone-100 font-medium';
                    if (isDisabled) {
                      buttonClass = 'bg-stone-100/70 text-stone-300 line-through cursor-not-allowed';
                    } else if (isStart || isEnd) {
                      buttonClass = 'bg-[#E07A5F] text-white font-extrabold shadow-xs';
                    } else if (isInRange) {
                      buttonClass = 'bg-[#FAF2EC] text-[#E07A5F] font-bold';
                    }

                    return (
                      <button
                        key={dayNum}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => handleDateClick(dayStr)}
                        className={`relative py-2.5 rounded-xl text-xs transition-all cursor-pointer ${buttonClass}`}
                        title={
                          isBooked
                            ? 'Reserved date'
                            : isPast
                              ? 'Past date'
                              : `Select ${formatHumanDate(dayStr)}`
                        }
                      >
                        <span>{dayNum}</span>
                        {isToday && (
                          <span className="absolute bottom-1 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full bg-[#E07A5F]" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Legend */}
                <div className="mt-4 pt-3 border-t border-stone-100 flex flex-wrap items-center justify-center gap-4 text-[11px] text-stone-500">
                  <div className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-md bg-[#E07A5F]" />
                    <span>Selected Dates</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-md bg-[#FAF2EC] border border-[#E07A5F]/30" />
                    <span>Rental Range</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-md bg-stone-100 line-through text-stone-400 border border-stone-200" />
                    <span>Unavailable</span>
                  </div>
                </div>
              </div>

              {/* Booking Conflict or Duration Warnings */}
              {isRangeOverlapping && (
                <div className="mt-4 rounded-2xl bg-rose-50 p-3.5 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <div>
                    <span className="font-bold">Reservation Overlap:</span> Your selected date range includes dates that are already booked by another renter. Please pick consecutive available dates.
                  </div>
                </div>
              )}

              {isDurationTooShort && (
                <div className="mt-4 rounded-2xl bg-amber-50 p-3.5 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <span className="font-bold">Minimum Duration:</span> The host requires a minimum rental period of {minDays} {minDays === 1 ? 'day' : 'days'} for this equipment.
                  </div>
                </div>
              )}

              {isDurationTooLong && (
                <div className="mt-4 rounded-2xl bg-amber-50 p-3.5 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <div>
                    <span className="font-bold">Maximum Duration:</span> Maximum rental duration is {maxDays} days. Please adjust your return date.
                  </div>
                </div>
              )}
            </div>

            {/* Rental Policy & Terms */}
            <div className="rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-8 shadow-2xs space-y-4">
              <h2 className="text-lg font-bold text-stone-900">Rental Policies</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="rounded-2xl border border-stone-200/60 p-4 bg-[#FAF9F6]">
                  <RotateCcw className="h-4 w-4 text-[#E07A5F] mb-2" />
                  <h4 className="font-bold text-stone-900">Cancellation Policy</h4>
                  <p className="mt-1 text-stone-500 leading-relaxed font-normal">
                    {cancellationPolicy || 'Free cancellation up to 24 hours prior to scheduled handover.'}
                  </p>
                </div>

                <div className="rounded-2xl border border-stone-200/60 p-4 bg-[#FAF9F6]">
                  <ShieldCheck className="h-4 w-4 text-[#E07A5F] mb-2" />
                  <h4 className="font-bold text-stone-900">Security Deposit Return</h4>
                  <p className="mt-1 text-stone-500 leading-relaxed font-normal">
                    Deposit of ₹{deposit.toLocaleString('en-IN')} is refunded automatically within 2 hours of equipment return and physical inspection.
                  </p>
                </div>
              </div>
            </div>

            {/* Reviews Section */}
            {reviews.length > 0 && (
              <div className="rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-8 shadow-2xs">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h2 className="text-lg font-bold text-stone-900">Renter Reviews</h2>
                    <p className="text-xs text-stone-500">Verified community feedback for this listing</p>
                  </div>
                  <div className="flex items-center gap-1 font-bold text-stone-900">
                    <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                    <span>{Number(rating).toFixed(2)}</span>
                  </div>
                </div>

                <div className="space-y-6">
                  {reviews.map((rev) => (
                    <div key={rev.id} className="border-t border-stone-100 pt-5">
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-3">
                          <div className="relative h-9 w-9 overflow-hidden rounded-full bg-stone-100">
                            <Image
                              src={rev.avatar}
                              alt={rev.author}
                              fill
                              className="object-cover"
                              sizes="36px"
                            />
                          </div>
                          <div>
                            <p className="text-xs font-bold text-stone-900">{rev.author}</p>
                            <p className="text-[10px] text-stone-400">{rev.date}</p>
                          </div>
                        </div>
                        <div className="flex gap-0.5">
                          {Array.from({ length: rev.rating }).map((_, i) => (
                            <Star key={i} className="h-3 w-3 fill-amber-400 text-amber-500" />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs text-stone-600 leading-relaxed font-normal">
                        &ldquo;{rev.comment}&rdquo;
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* ── RIGHT COLUMN: Sticky Booking Calculation Card ── */}
          <div className="lg:col-span-5">
            <div className="sticky top-24 rounded-3xl border border-stone-200/90 bg-white p-6 sm:p-7 shadow-lg shadow-stone-200/40">
              {/* Card Header Price */}
              <div className="flex items-baseline justify-between pb-5 border-b border-stone-100">
                <div>
                  <span className="text-3xl font-extrabold text-[#E07A5F]">
                    ₹{dailyPrice.toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs font-semibold text-stone-500"> / day</span>
                </div>
                <div className="flex items-center gap-1 text-xs font-bold text-stone-800">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  <span>{Number(rating).toFixed(1)}</span>
                  <span className="text-stone-400 font-normal">({reviewCount})</span>
                </div>
              </div>

              {/* Handover & Delivery Options */}
              <div className="mt-5">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-400 block mb-2">
                  Handover Method
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('pickup')}
                    className={`rounded-2xl p-3 text-left border transition-all cursor-pointer ${deliveryMethod === 'pickup'
                        ? 'border-[#E07A5F] bg-[#FAF2EC] ring-1 ring-[#E07A5F]'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                  >
                    <span className="block text-xs font-bold text-stone-900">Self Pickup</span>
                    <span className="block text-[11px] text-stone-500 mt-0.5 truncate">{location?.area || 'Hub'}</span>
                    <span className="block text-[11px] font-semibold text-emerald-700 mt-1">FREE</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('delivery')}
                    className={`rounded-2xl p-3 text-left border transition-all cursor-pointer ${deliveryMethod === 'delivery'
                        ? 'border-[#E07A5F] bg-[#FAF2EC] ring-1 ring-[#E07A5F]'
                        : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                  >
                    <span className="block text-xs font-bold text-stone-900">Doorstep Drop</span>
                    <span className="block text-[11px] text-stone-500 mt-0.5">Gurugram Area</span>
                    <span className="block text-[11px] font-semibold text-[#E07A5F] mt-1">+₹199</span>
                  </button>
                </div>
              </div>

              {/* Selected Dates Summary inside Sticky Card */}
              <div className="mt-5 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[10px] uppercase font-bold text-stone-400 block">Dates Selected</span>
                    <span className="font-bold text-stone-900 mt-0.5 block">
                      {formatHumanDate(startDate)} – {formatHumanDate(endDate)}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] uppercase font-bold text-stone-400 block">Duration</span>
                    <span className="font-extrabold text-[#E07A5F] mt-0.5 block">
                      {rentalDays} {rentalDays === 1 ? 'day' : 'days'}
                    </span>
                  </div>
                </div>

                {/* Days Stepper Counter */}
                <div className="mt-3 pt-3 border-t border-stone-200/60 flex items-center justify-between">
                  <span className="text-xs text-stone-600 font-medium">Adjust Duration</span>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={rentalDays <= minDays}
                      onClick={handleDecreaseDays}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border text-sm font-bold transition-colors ${rentalDays <= minDays
                          ? 'border-stone-200 text-stone-300 cursor-not-allowed bg-stone-50'
                          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100 cursor-pointer'
                        }`}
                      aria-label="Decrease rental days"
                    >
                      -
                    </button>
                    <span className="text-xs font-bold text-stone-900 w-7 text-center">
                      {rentalDays}d
                    </span>
                    <button
                      type="button"
                      disabled={rentalDays >= maxDays}
                      onClick={handleIncreaseDays}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border text-sm font-bold transition-colors ${rentalDays >= maxDays
                          ? 'border-stone-200 text-stone-300 cursor-not-allowed bg-stone-50'
                          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100 cursor-pointer'
                        }`}
                      aria-label="Increase rental days"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Transparent Price Breakdown */}
              <div className="mt-5 space-y-2.5 text-xs text-stone-600 border-t border-stone-100 pt-5">
                <div className="flex justify-between">
                  <span>₹{dailyPrice.toLocaleString('en-IN')} × {rentalDays} {rentalDays === 1 ? 'day' : 'days'}</span>
                  <span className="font-semibold text-stone-900">₹{rentTotal.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="flex items-center gap-1">
                    Refundable Security Deposit
                    <Info className="h-3 w-3 text-stone-400" />
                  </span>
                  <span className="font-semibold text-stone-900">₹{deposit.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between">
                  <span>TrustShield & Platform Insurance (10%)</span>
                  <span className="font-semibold text-stone-900">₹{platformFee.toLocaleString('en-IN')}</span>
                </div>
                {deliveryFee > 0 && (
                  <div className="flex justify-between">
                    <span>Doorstep Express Delivery</span>
                    <span className="font-semibold text-stone-900">₹{deliveryFee}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-stone-200 pt-3 text-sm font-extrabold text-stone-900">
                  <span>Total Payable Amount</span>
                  <span className="text-[#E07A5F]">₹{totalAmount.toLocaleString('en-IN')}</span>
                </div>
                <p className="text-[10px] text-stone-400 text-center pt-1">
                  *₹{deposit.toLocaleString('en-IN')} deposit will be refunded automatically upon item return.
                </p>
              </div>

              {/* Owner Self-Rental Warning */}
              {isOwner && (
                <div className="mt-5 rounded-2xl bg-amber-50 p-4 border border-amber-200 text-amber-800 text-xs">
                  <div className="flex items-center gap-2 font-bold mb-1">
                    <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" />
                    <span>Host Account Notice</span>
                  </div>
                  <p>You are the host of this item. You cannot rent your own equipment.</p>
                  <Link
                    href="/my-listings"
                    className="inline-block mt-2 font-bold text-[#E07A5F] hover:underline"
                  >
                    Manage listing in My Listings →
                  </Link>
                </div>
              )}

              {/* Submit Error Message */}
              {submitError && (
                <div className="mt-4 rounded-2xl bg-rose-50 p-3.5 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <div>{submitError}</div>
                </div>
              )}

              {/* Reserve Button */}
              {!isOwner ? (
                <button
                  type="button"
                  disabled={!isVerifiedLiveListing || isSubmitting || isRangeOverlapping || isDurationTooShort || isDurationTooLong}
                  onClick={handleReserve}
                  className={`mt-5 w-full rounded-full py-3.5 text-xs sm:text-sm font-bold text-white shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 ${!isVerifiedLiveListing || isSubmitting || isRangeOverlapping || isDurationTooShort || isDurationTooLong
                      ? 'bg-stone-300 text-stone-500 cursor-not-allowed shadow-none'
                      : 'bg-[#E07A5F] hover:bg-[#CC684E] active:scale-[0.98]'
                    }`}
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Submitting Request...</span>
                    </>
                  ) : !currentUser && !isAuthChecking ? (
                    <>
                      <span>Sign In to Reserve</span>
                      <ChevronRight className="h-4 w-4" />
                    </>
                  ) : (
                    <>
                      <span>Reserve Equipment</span>
                      <ChevronRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              ) : (
                <Link
                  href="/my-listings"
                  className="mt-5 w-full rounded-full border border-stone-200 bg-stone-50 py-3 text-xs sm:text-sm font-bold text-stone-700 hover:bg-stone-100 transition-colors text-center block"
                >
                  Go to My Listings
                </Link>
              )}

              <div className="mt-4 flex items-center justify-center gap-2 text-[11px] text-stone-500 text-center">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                <span>You won&apos;t be charged until host confirms availability</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Related Equipment Section ── */}
        {relatedProducts.length > 0 && (
          <div className="mt-20 pt-12 border-t border-stone-200/80">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-stone-900 mb-6">
              Similar {categoryName} in Gurugram
            </h2>
            <ProductGrid products={relatedProducts} />
          </div>
        )}
      </div>

      {/* ── REAL BOOKING CONFIRMATION MODAL ── */}
      {bookingConfirmed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setBookingConfirmed(false)}
          />
          <div className="relative w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-stone-100 z-10 text-center animate-fade-in max-h-[90vh] overflow-y-auto">
            {/* Success Icon */}
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-4">
              <Check className="h-7 w-7 stroke-[2.5]" />
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold mb-2">
              <Clock className="h-3 w-3" />
              <span>Status: {createdBooking?.status?.toUpperCase() || 'PENDING'}</span>
            </div>

            <h3 className="text-xl sm:text-2xl font-extrabold text-stone-900">
              Booking Request Submitted!
            </h3>
            <p className="mt-1.5 text-xs text-stone-500 leading-relaxed">
              Your rental request has been registered with the host for approval.
            </p>

            {/* Booking Reference Code */}
            {createdBooking?.booking_number && (
              <div className="mt-4 p-2.5 rounded-xl bg-stone-50 border border-stone-200 text-xs flex items-center justify-between">
                <span className="text-stone-500 font-medium">Booking Reference:</span>
                <span className="font-mono font-bold text-stone-900 tracking-wider">
                  {createdBooking.booking_number}
                </span>
              </div>
            )}

            {/* Booking Details Summary */}
            <div className="mt-4 rounded-2xl bg-[#FAF9F6] p-4 text-xs space-y-2.5 text-left border border-stone-200/70">
              <div className="flex justify-between">
                <span className="text-stone-500">Equipment:</span>
                <span className="font-bold text-stone-900 truncate max-w-55">{title}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Host:</span>
                <span className="font-bold text-stone-900">{owner?.name || 'Verified Host'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Rental Dates:</span>
                <span className="font-bold text-stone-900">
                  {formatHumanDate(createdBooking?.start_date || startDate)} – {formatHumanDate(createdBooking?.end_date || endDate)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Duration:</span>
                <span className="font-bold text-stone-900">
                  {createdBooking?.rental_days || rentalDays} {(createdBooking?.rental_days || rentalDays) === 1 ? 'Day' : 'Days'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Handover Method:</span>
                <span className="font-bold text-stone-900 capitalize">
                  {(createdBooking?.handover_method || deliveryMethod) === 'delivery'
                    ? 'Doorstep Delivery'
                    : 'Self Pickup'}
                </span>
              </div>
              <div className="flex justify-between border-t border-stone-200 pt-2 font-bold text-stone-900">
                <span>Total Amount:</span>
                <span className="text-[#E07A5F] text-sm">
                  ₹{Number(createdBooking?.total_amount || totalAmount).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            <p className="mt-4 text-[11px] text-stone-400">
              *The host has 24 hours to accept your request. No charge will be placed until the host confirms availability.
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              <Link
                href="/my-bookings"
                className="w-full rounded-full bg-[#E07A5F] py-3 text-xs font-bold text-white hover:bg-[#CC684E] transition-all text-center shadow-xs"
              >
                View In My Bookings
              </Link>
              <button
                type="button"
                onClick={() => setBookingConfirmed(false)}
                className="w-full rounded-full border border-stone-200 py-2.5 text-xs font-semibold text-stone-600 hover:bg-stone-50 transition-all cursor-pointer"
              >
                Back to Listing
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
