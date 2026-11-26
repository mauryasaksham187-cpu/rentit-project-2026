-- ============================================================================
-- RentIt Marketplace — Booking Availability RPC Function
-- Migration: 004_booking_availability_rpc.sql
--
-- Security Enhancements:
--   1. PUBLIC CALENDAR AVAILABILITY WITHOUT SENSITIVE DATA LEAKAGE:
--      - Returns ONLY start_date and end_date for confirmed/active bookings.
--      - Completely isolates and hides renter_id, owner_id, pricing, deposits,
--        gateway tokens, and internal administrative or handover notes.
--   2. STRICT PARAMETER & LISTING INTEGRITY VALIDATION:
--      - Validates p_listing_id existence and confirms listing is approved and active.
--      - Returns empty set if listing does not exist, is unapproved, or is paused.
--   3. EXPLICIT SEARCH PATH & SECURITY DEFINER:
--      - Runs as SECURITY DEFINER with fixed search_path = public to safely
--        inspect bookings table across anonymous and authenticated sessions.
--   4. LEAST PRIVILEGE EXECUTION GRANTS:
--      - Revokes default permissions from PUBLIC.
--      - Explicitly grants EXECUTE to anon, authenticated, and service_role.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_listing_booked_dates(p_listing_id uuid)
RETURNS TABLE (
  start_date date,
  end_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  -- 1. Input parameter validation
  IF p_listing_id IS NULL THEN
    RETURN;
  END IF;

  -- 2. Verify listing existence and approved, publicly active status
  IF NOT EXISTS (
    SELECT 1 FROM public.listings
    WHERE id = p_listing_id
      AND status = 'approved'
      AND is_active = true
  ) THEN
    RETURN;
  END IF;

  -- 3. Return only start_date and end_date for confirmed and active bookings
  -- Excludes pending requests (not yet accepted by owner), cancelled, completed, and disputes
  -- Filters for current and future bookings to keep the payload concise for calendars
  RETURN QUERY
  SELECT
    b.start_date,
    b.end_date
  FROM public.bookings b
  WHERE b.listing_id = p_listing_id
    AND b.status IN ('confirmed', 'active')
    AND b.end_date >= CURRENT_DATE
  ORDER BY b.start_date ASC;
END;
$$;

-- Revoke default public permissions
REVOKE ALL ON FUNCTION public.get_listing_booked_dates(uuid) FROM PUBLIC;

-- Grant execution to anonymous visitors, authenticated renters/hosts, and backend service role
GRANT EXECUTE ON FUNCTION public.get_listing_booked_dates(uuid) TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_listing_booked_dates(uuid) IS
  'Returns public confirmed and active rental date ranges for approved gear listings to support availability calendars. Strictly hides private participant and transaction details.';
