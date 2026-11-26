import { createClient } from '@/lib/supabase/client';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Fetches confirmed and active booked date ranges for a listing
 * using the secure public RPC function get_listing_booked_dates.
 * Returns an array of objects: [{ start_date: 'YYYY-MM-DD', end_date: 'YYYY-MM-DD' }]
 */
export async function getListingBookedDates(listingId) {
  if (!listingId || !UUID_REGEX.test(String(listingId).trim())) return [];

  const supabase = createClient();

  try {
    const { data, error } = await supabase.rpc('get_listing_booked_dates', {
      p_listing_id: String(listingId).trim(),
    });

    if (error) {
      console.warn('Notice querying booked dates RPC:', error.message);
      return [];
    }

    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.warn('getListingBookedDates error:', err);
    return [];
  }
}

/**
 * Submits a new rental booking request for an approved listing.
 * 
 * SECURITY RULES ENFORCED:
 * 1. Authenticated session verification: Must be signed in.
 * 2. Trusted pricing: Client never submits daily rates, rental amounts, platform
 *    fees, security deposits, or totals. The database trigger 'trg_process_booking_creation'
 *    authoritatively derives and computes all financial fields from the verified listing
 *    and public.platform_settings.
 * 3. Self-rental prevention: Checks that the authenticated user is not the listing owner.
 * 4. Overlap exclusion: Database exclusion constraint 'no_overlapping_confirmed_bookings'
 *    prevents conflicting reservations on the same gear.
 */
export async function createBookingRequest({
  listingId,
  startDate,
  endDate,
  handoverMethod = 'pickup',
}) {
  const supabase = createClient();

  // 1. Authenticated session check
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required. Please sign in to reserve equipment.');
  }

  // 2. Input format validations
  const cleanListingId = typeof listingId === 'string' ? listingId.trim() : '';
  if (!cleanListingId || !UUID_REGEX.test(cleanListingId)) {
    throw new Error('This listing is not a verified live rental item and cannot be booked.');
  }

  if (!startDate || !endDate) {
    throw new Error('Please select both a rental start date and end date.');
  }

  const start = new Date(startDate);
  const end = new Date(endDate);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new Error('Invalid date format provided. Please select valid calendar dates.');
  }

  // Normalize to local midnight for comparison
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  if (start < today) {
    throw new Error('Rental start date cannot be in the past.');
  }

  if (end < start) {
    throw new Error('Rental end date must be on or after the start date.');
  }

  const normalizedMethod = handoverMethod === 'delivery' ? 'delivery' : 'pickup';

  // 3. Pre-check: Verify listing existence and ensure renter is not the owner
  const { data: listing, error: listingErr } = await supabase
    .from('listings')
    .select('id, owner_id, status, is_active, min_rental_days, max_rental_days')
    .eq('id', listingId)
    .single();

  if (listingErr || !listing) {
    throw new Error('Equipment listing not found or is currently unavailable.');
  }

  if (listing.status !== 'approved' || !listing.is_active) {
    throw new Error('This equipment is currently not available for reservation.');
  }

  if (listing.owner_id === user.id) {
    throw new Error('You cannot book your own equipment listing.');
  }

  // Calculate rental days (inclusive)
  const rentalDays = Math.round((end - start) / (1000 * 60 * 60 * 24)) + 1;
  if (listing.min_rental_days && rentalDays < listing.min_rental_days) {
    throw new Error(`Minimum rental duration for this item is ${listing.min_rental_days} ${listing.min_rental_days === 1 ? 'day' : 'days'}.`);
  }
  if (listing.max_rental_days && rentalDays > listing.max_rental_days) {
    throw new Error(`Maximum rental duration for this item is ${listing.max_rental_days} days.`);
  }

  // 4. Construct minimal, secure payload
  // DO NOT PASS: daily_rate, rental_amount, platform_fee, security_deposit, total_amount, or owner_id.
  // The PostgreSQL trigger trg_process_booking_creation computes all of these on BEFORE INSERT.
  const payload = {
    listing_id: listingId,
    renter_id: user.id,
    start_date: startDate,
    end_date: endDate,
    handover_method: normalizedMethod,
    status: 'pending',
  };

  const { data: booking, error: insertError } = await supabase
    .from('bookings')
    .insert([payload])
    .select(`
      id,
      booking_number,
      listing_id,
      start_date,
      end_date,
      rental_days,
      handover_method,
      delivery_fee,
      daily_rate,
      rental_amount,
      platform_fee,
      security_deposit,
      total_amount,
      status,
      deposit_status,
      created_at
    `)
    .single();

  if (insertError) {
    console.error('Booking insertion error:', insertError);

    // Friendly handling of PostgreSQL GiST exclusion collision (23P01)
    if (
      insertError.code === '23P01' ||
      insertError.message?.includes('no_overlapping_confirmed_bookings')
    ) {
      throw new Error('These dates conflict with an existing confirmed reservation. Please choose different dates.');
    }

    // Friendly handling of trigger exceptions
    if (insertError.message?.includes('cannot book your own')) {
      throw new Error('You cannot book your own equipment listing.');
    }

    if (insertError.message?.includes('below the minimum allowed')) {
      throw new Error(insertError.message);
    }

    throw new Error(`Booking request failed: ${insertError.message}`);
  }

  return {
    success: true,
    booking,
  };
}

/**
 * Fetches all rental bookings made by the authenticated user (Renter View).
 * Includes listing details and host public profile.
 */
export async function getRenterBookings() {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required to view your bookings.');
  }

  const { data, error } = await supabase
    .from('bookings')
    .select(`
      id,
      booking_number,
      listing_id,
      start_date,
      end_date,
      rental_days,
      handover_method,
      delivery_fee,
      daily_rate,
      rental_amount,
      platform_fee,
      security_deposit,
      total_amount,
      status,
      payment_expires_at,
      deposit_status,
      cancellation_reason,
      cancelled_at,
      handover_notes,
      return_notes,
      created_at,
      payments (
        id,
        status,
        allocation_status,
        paid_at
      ),
      listing:listings (
        id,
        title,
        slug,
        primary_image_url,
        area,
        city,
        condition,
        cancellation_policy,
        category:categories (id, name, slug)
      ),
      owner:profiles!bookings_owner_id_fkey (
        id,
        full_name,
        avatar_url,
        location_area,
        location_city,
        rating,
        review_count
      )
    `)
    .eq('renter_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching renter bookings:', error);
    throw new Error(`Failed to load your bookings: ${error.message}`);
  }

  return data || [];
}

/**
 * Fetches all rental requests and bookings for listings owned by the authenticated user (Owner View).
 * Includes listing details and renter public profile.
 */
export async function getOwnerBookings() {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required to view equipment rentals.');
  }

  const { data, error } = await supabase
    .from('bookings')
    .select(`
      id,
      booking_number,
      listing_id,
      start_date,
      end_date,
      rental_days,
      handover_method,
      delivery_fee,
      daily_rate,
      rental_amount,
      platform_fee,
      security_deposit,
      total_amount,
      status,
      payment_expires_at,
      deposit_status,
      cancellation_reason,
      cancelled_at,
      handover_notes,
      return_notes,
      created_at,
      payments (
        id,
        status,
        allocation_status,
        paid_at
      ),
      listing:listings (
        id,
        title,
        slug,
        primary_image_url,
        area,
        city,
        condition,
        category:categories (id, name, slug)
      ),
      renter:profiles!bookings_renter_id_fkey (
        id,
        full_name,
        avatar_url,
        location_area,
        location_city,
        rating,
        review_count
      )
    `)
    .eq('owner_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching owner bookings:', error);
    throw new Error(`Failed to load rental orders: ${error.message}`);
  }

  return data || [];
}

/**
 * Updates a booking's status through the database state machine.
 * 
 * SUPPORTED TRANSITIONS (Enforced by PostgreSQL trigger 'trg_booking_transitions'):
 * 1. Owner accepts: newStatus = 'awaiting_payment' (30-min payment hold window)
 * 2. Owner/Backend confirms: ONLY via verified Razorpay payment capture (awaiting_payment -> confirmed)
 * 3. Owner rejects: newStatus = 'cancelled', reasonOrNotes = 'Reason for host rejection'
 * 4. Renter cancels: newStatus = 'cancelled', reasonOrNotes = 'Reason for cancellation'
 * 5. Owner handovers gear: newStatus = 'active', reasonOrNotes = 'Optional handover notes'
 * 6. Owner completes return: newStatus = 'completed', reasonOrNotes = 'Optional return inspection notes'
 */
export async function updateBookingStatus(bookingId, newStatus, reasonOrNotes = '') {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required.');
  }

  if (!bookingId) {
    throw new Error('Booking ID is required.');
  }

  const cleanNotes = (reasonOrNotes || '').trim();

  // Prepare payload based on the target status
  const payload = {
    status: newStatus,
  };

  if (newStatus === 'cancelled') {
    payload.cancellation_reason = cleanNotes || 'Cancelled by participant.';
    payload.cancelled_by = user.id;
    payload.cancelled_at = new Date().toISOString();
  } else if (newStatus === 'active') {
    if (cleanNotes) payload.handover_notes = cleanNotes;
  } else if (newStatus === 'completed') {
    if (cleanNotes) payload.return_notes = cleanNotes;
  }

  const { data, error } = await supabase
    .from('bookings')
    .update(payload)
    .eq('id', bookingId)
    .select(`
      id,
      booking_number,
      status,
      cancellation_reason,
      cancelled_at,
      handover_notes,
      return_notes,
      updated_at
    `)
    .single();

  if (error) {
    console.error(`Error transitioning booking ${bookingId} to ${newStatus}:`, error);

    // Format trigger exception messages cleanly
    if (error.message?.includes('Unauthorized: Only the equipment owner')) {
      throw new Error('Only the equipment owner can perform this action.');
    }
    if (error.message?.includes('terminal status')) {
      throw new Error('Cannot modify a booking that has already been completed or cancelled.');
    }
    if (error.message?.includes('Invalid transition')) {
      throw new Error(`Invalid state transition: ${error.message}`);
    }

    throw new Error(`Action failed: ${error.message}`);
  }

  return {
    success: true,
    booking: data,
  };
}
