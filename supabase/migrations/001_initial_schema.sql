-- ============================================================================
-- RentIt Marketplace — Production Security Schema & Migration
-- Migration: 001_initial_schema.sql (Security Audit V6 — Production Hardened Final)
--
-- Security Enhancements:
--   1. LISTING OWNERSHIP IMMUTABILITY & AUDITED TRANSFER:
--      - Listing owners CANNOT modify `owner_id` through any direct UPDATE.
--      - Ownership transfers can ONLY be executed through the dedicated administrative
--        procedure `admin_transfer_listing_ownership()` with mandatory audit logging.
--   2. COMPLETE BOOKING CONTRACT IMMUTABILITY:
--      - Locks down `handover_method`, `delivery_fee`, dates, rental days, rates, platform fee,
--        deposit, total amount, listing_id, renter_id, and owner_id after creation.
--      - Attempted modification of contract parameters by participants raises an immediate exception.
--   3. PAYMENT GATEWAY FIELD CLEARANCE & DERIVATION:
--      - Payer, amount, and currency are derived directly from trusted booking records.
--      - Every new payment strictly starts in 'pending' status.
--      - All client-controlled gateway tokens (`gateway_order_id`, `gateway_payment_id`,
--        `gateway_signature`, `payment_method`) are cleared/validated on insertion.
--      - Metadata is sanitized to strip client-injected status or financial properties.
--   4. CONCURRENCY-SAFE PAYMENT CAPTURE VIA ROW-LEVEL LOCK:
--      - `verify_payment_webhook()` locks the payment record with `SELECT ... FOR UPDATE`.
--      - Eliminates race conditions during concurrent webhook deliveries.
--      - Idempotent: duplicate webhook events with matching transaction IDs succeed cleanly.
--      - Direct status updates to 'captured' are blocked across all roles; authorized ONLY
--        via internal transaction signal `rentit.authorized_payment_capture`.
--      - Dedicated procedures provided for refunds (`admin_process_payment_refund`) and manual
--        corrections (`admin_correct_payment_status`).
--   5. PLATFORM-CONSISTENT PRICING & COMMISSION LOGIC:
--      - Platform fee calculation applies `min_fee_inr` (defaults to 49 INR).
--      - Delivery fee dynamically reads from `handover_delivery_fee` setting with safe validation.
--   6. FIRST-ADMIN BOOTSTRAP ADVISORY LOCK:
--      - Concurrency-safe first-admin bootstrap using `pg_advisory_xact_lock`.
--      - Execution restricted exclusively to trusted `service_role` context.
--   7. PLATFORM SETTINGS PRIVACY:
--      - Separates public settings (`is_public = true`) from sensitive internal settings.
--      - Anonymous users can only query explicitly public configuration.
--   8. ADMIN DASHBOARD OPERATIONS & LEAST-PRIVILEGE GRANTS:
--      - Aligns SQL table grants with RLS policies so authenticated admins can manage resources.
--      - Full `SECURITY DEFINER` and `SET search_path = public` across all 19 stored functions.
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "btree_gist";

-- ============================================================================
-- 1. PROFILES TABLE & SECURITY
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL,
  full_name text NOT NULL DEFAULT '',
  phone text,
  avatar_url text,
  bio text,
  location_area text DEFAULT 'Gurugram',
  location_city text DEFAULT 'Gurugram',
  location_state text DEFAULT 'Haryana',
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  is_verified boolean NOT NULL DEFAULT false,
  is_super_owner boolean NOT NULL DEFAULT false,
  can_rent boolean NOT NULL DEFAULT true,
  can_host boolean NOT NULL DEFAULT true,
  rating numeric(3, 2) NOT NULL DEFAULT 5.00 CHECK (rating >= 1.00 AND rating <= 5.00),
  review_count integer NOT NULL DEFAULT 0 CHECK (review_count >= 0),
  response_rate text NOT NULL DEFAULT '100%',
  response_time text NOT NULL DEFAULT 'Within 15 mins',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Secure Public Profile View (Exposes only non-sensitive public columns)
-- Hides private emails, phone numbers, and administrative flags from general public
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT
  id,
  full_name,
  avatar_url,
  bio,
  location_city,
  location_area,
  is_verified,
  is_super_owner,
  can_rent,
  can_host,
  rating,
  review_count,
  response_rate,
  response_time,
  created_at
FROM public.profiles;

-- ============================================================================
-- 2. CATEGORIES TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.categories (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  slug text NOT NULL UNIQUE,
  icon text NOT NULL,
  gradient text,
  description text NOT NULL,
  image_url text,
  popular_items text[] NOT NULL DEFAULT '{}',
  product_count integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 3. LISTINGS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category_id integer NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) >= 5),
  slug text NOT NULL UNIQUE,
  tagline text,
  description text NOT NULL CHECK (length(trim(description)) >= 20),
  daily_price integer NOT NULL CHECK (daily_price > 0),
  weekly_price integer CHECK (weekly_price IS NULL OR weekly_price >= daily_price),
  monthly_price integer CHECK (monthly_price IS NULL OR monthly_price >= weekly_price),
  security_deposit integer NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  condition text NOT NULL CHECK (condition IN ('Like New', 'Good', 'Fair')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'archived')),
  is_active boolean NOT NULL DEFAULT true,
  area text NOT NULL DEFAULT 'Sector 29',
  city text NOT NULL DEFAULT 'Gurugram',
  state text NOT NULL DEFAULT 'Haryana',
  postal_code text,
  min_rental_days integer NOT NULL DEFAULT 1 CHECK (min_rental_days >= 1),
  max_rental_days integer NOT NULL DEFAULT 30 CHECK (max_rental_days >= min_rental_days),
  cancellation_policy text NOT NULL DEFAULT 'Free cancellation up to 24 hours before pickup',
  primary_image_url text NOT NULL,
  highlights text[] NOT NULL DEFAULT '{}',
  specs jsonb NOT NULL DEFAULT '{}'::jsonb,
  box_contents text[] NOT NULL DEFAULT '{}',
  admin_notes text,
  approved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 4. LISTING_IMAGES TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.listing_images (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  alt_text text,
  display_order integer NOT NULL DEFAULT 0,
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 5. BOOKINGS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_number text NOT NULL UNIQUE,
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE RESTRICT,
  renter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  start_date date NOT NULL,
  end_date date NOT NULL,
  rental_days integer NOT NULL CHECK (rental_days >= 1),
  handover_method text NOT NULL DEFAULT 'pickup' CHECK (handover_method IN ('pickup', 'delivery')),
  delivery_fee integer NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  daily_rate integer NOT NULL CHECK (daily_rate > 0),
  rental_amount integer NOT NULL CHECK (rental_amount >= 0),
  platform_fee integer NOT NULL DEFAULT 0 CHECK (platform_fee >= 0),
  security_deposit integer NOT NULL DEFAULT 0 CHECK (security_deposit >= 0),
  total_amount integer NOT NULL CHECK (total_amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'active', 'completed', 'cancelled', 'disputed')),
  deposit_status text NOT NULL DEFAULT 'held' CHECK (deposit_status IN ('none', 'held', 'refunded', 'forfeited', 'partially_refunded')),
  cancellation_reason text,
  cancelled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  cancelled_at timestamptz,
  handover_notes text,
  return_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_booking_dates CHECK (end_date >= start_date),
  CONSTRAINT chk_renter_not_owner CHECK (renter_id <> owner_id)
);

-- Strict exclusion constraint: Zero overlapping confirmed bookings on the same listing
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS no_overlapping_confirmed_bookings;
ALTER TABLE public.bookings
  ADD CONSTRAINT no_overlapping_confirmed_bookings
  EXCLUDE USING gist (
    listing_id WITH =,
    daterange(start_date, end_date, '[]') WITH &&
  )
  WHERE (status IN ('confirmed', 'active'));

-- ============================================================================
-- 6. REVIEWS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  reviewer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reviewee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rating integer NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment text NOT NULL CHECK (length(trim(comment)) >= 5),
  is_public boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, reviewer_id)
);

-- ============================================================================
-- 7. WISHLIST TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.wishlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, listing_id)
);

-- ============================================================================
-- 8. PAYMENTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  payer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  amount integer NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR',
  gateway text NOT NULL DEFAULT 'razorpay' CHECK (gateway IN ('razorpay', 'stripe', 'cash_on_handover', 'manual')),
  gateway_order_id text,
  gateway_payment_id text,
  gateway_signature text,
  payment_method text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'captured', 'failed', 'refunded')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 9. PAYOUTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  gross_amount integer NOT NULL CHECK (gross_amount >= 0),
  platform_commission integer NOT NULL CHECK (platform_commission >= 0),
  net_payout integer NOT NULL CHECK (net_payout >= 0),
  currency text NOT NULL DEFAULT 'INR',
  payout_method text NOT NULL DEFAULT 'upi' CHECK (payout_method IN ('upi', 'bank_transfer', 'manual')),
  payout_reference text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed', 'held')),
  processed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  processed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 10. REPORTS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('listing', 'user', 'booking')),
  target_id text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('damage', 'fake_item', 'scam', 'late_return', 'inappropriate_behavior', 'policy_violation', 'other')),
  description text NOT NULL CHECK (length(trim(description)) >= 10),
  evidence_urls text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved', 'dismissed')),
  resolution_notes text,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- 11. PLATFORM_SETTINGS TABLE (Public vs Sensitive Internal Separation)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id serial PRIMARY KEY,
  key text NOT NULL UNIQUE,
  value jsonb NOT NULL,
  description text,
  is_public boolean NOT NULL DEFAULT false,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_settings ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;

-- ============================================================================
-- 12. ADMIN_ACTIVITY_LOGS TABLE
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- INDEXES FOR QUERY OPTIMIZATION
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
CREATE INDEX IF NOT EXISTS idx_listings_owner_id ON public.listings(owner_id);
CREATE INDEX IF NOT EXISTS idx_listings_category_id ON public.listings(category_id);
CREATE INDEX IF NOT EXISTS idx_listings_status_active ON public.listings(status, is_active);
CREATE INDEX IF NOT EXISTS idx_listings_area ON public.listings(area);
CREATE INDEX IF NOT EXISTS idx_listings_daily_price ON public.listings(daily_price);
CREATE INDEX IF NOT EXISTS idx_listing_images_listing_id ON public.listing_images(listing_id);
CREATE INDEX IF NOT EXISTS idx_bookings_listing_id ON public.bookings(listing_id);
CREATE INDEX IF NOT EXISTS idx_bookings_renter_id ON public.bookings(renter_id);
CREATE INDEX IF NOT EXISTS idx_bookings_owner_id ON public.bookings(owner_id);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON public.bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_dates ON public.bookings(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_reviews_listing_id ON public.reviews(listing_id);
CREATE INDEX IF NOT EXISTS idx_wishlist_user_id ON public.wishlist(user_id);
CREATE INDEX IF NOT EXISTS idx_payments_booking_id ON public.payments(booking_id);
CREATE INDEX IF NOT EXISTS idx_payments_payer_id ON public.payments(payer_id);
CREATE INDEX IF NOT EXISTS idx_payouts_owner_id ON public.payouts(owner_id);
CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports(status);
CREATE INDEX IF NOT EXISTS idx_platform_settings_public ON public.platform_settings(is_public);
CREATE INDEX IF NOT EXISTS idx_admin_logs_admin_id ON public.admin_activity_logs(admin_id);

-- ============================================================================
-- CORE SECURITY FUNCTIONS (NON-RECURSIVE, EXPLICIT SEARCH PATH)
-- ============================================================================

-- Function: Non-recursive current-user admin check (Takes 0 arguments)
DROP FUNCTION IF EXISTS public.is_admin(uuid);

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_role text;
  v_uid uuid;
BEGIN
  -- 1. Check if execution context is service_role (backend server operations)
  v_role := COALESCE(
    current_setting('request.jwt.claim.role', true),
    (current_setting('request.jwt.claims', true)::jsonb)->>'role',
    auth.role()
  );

  IF v_role = 'service_role' THEN
    RETURN true;
  END IF;

  -- 2. Inspect current authenticated user
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  -- Non-recursive lookup directly into profiles table
  RETURN COALESCE(
    (SELECT role = 'admin' FROM public.profiles WHERE id = v_uid),
    false
  );
END;
$$;

-- Function: Generic automatic updated_at timestamp trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_categories_updated_at ON public.categories;
CREATE TRIGGER trg_categories_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_listings_updated_at ON public.listings;
CREATE TRIGGER trg_listings_updated_at BEFORE UPDATE ON public.listings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_bookings_updated_at ON public.bookings;
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reviews_updated_at ON public.reviews;
CREATE TRIGGER trg_reviews_updated_at BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_payments_updated_at ON public.payments;
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_payouts_updated_at ON public.payouts;
CREATE TRIGGER trg_payouts_updated_at BEFORE UPDATE ON public.payouts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_reports_updated_at ON public.reports;
CREATE TRIGGER trg_reports_updated_at BEFORE UPDATE ON public.reports FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_platform_settings_updated_at ON public.platform_settings;
CREATE TRIGGER trg_platform_settings_updated_at BEFORE UPDATE ON public.platform_settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- AUTHENTICATION & ADMIN BOOTSTRAP PROCEDURES (WITH ADVISORY LOCK)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    avatar_url,
    role,
    can_rent,
    can_host
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', ''),
    'user',
    true,
    true
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = CASE WHEN profiles.full_name = '' THEN EXCLUDED.full_name ELSE profiles.full_name END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_calculating_aggregates boolean;
BEGIN
  v_is_calculating_aggregates := (COALESCE(current_setting('rentit.calculating_aggregates', true), 'false') = 'true');

  -- If not an admin or service_role, lock down privileged columns
  IF NOT public.is_admin() THEN
    NEW.role := OLD.role;
    NEW.is_verified := OLD.is_verified;
    NEW.is_super_owner := OLD.is_super_owner;
    NEW.email := OLD.email;

    -- Only permit rating and review_count updates if dispatched by trusted aggregation trigger
    IF NOT v_is_calculating_aggregates THEN
      NEW.rating := OLD.rating;
      NEW.review_count := OLD.review_count;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_fields();

-- Procedure: First-admin bootstrap procedure
-- CONCURRENCY PROTECTION: Acquires transaction-level advisory lock to eliminate race conditions.
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin(admin_email text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role text;
  v_admin_count integer;
  v_user_id uuid;
BEGIN
  v_caller_role := COALESCE(
    current_setting('request.jwt.claim.role', true),
    (current_setting('request.jwt.claims', true)::jsonb)->>'role',
    auth.role()
  );

  IF v_caller_role <> 'service_role' THEN
    RAISE EXCEPTION 'Access denied: bootstrap_first_admin can only be executed from the trusted service_role execution context.';
  END IF;

  -- Transaction-level advisory lock: Serializes simultaneous bootstrap calls
  PERFORM pg_advisory_xact_lock(hashtext('rentit_bootstrap_first_admin_lock'));

  SELECT COUNT(*) INTO v_admin_count
  FROM public.profiles
  WHERE role = 'admin';

  IF v_admin_count > 0 THEN
    RAISE EXCEPTION 'Bootstrap denied: An administrator already exists in the system. Use grant_admin_role() instead.';
  END IF;

  SELECT id INTO v_user_id
  FROM public.profiles
  WHERE LOWER(email) = LOWER(trim(admin_email));

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user (%) must register an account first before bootstrapping.', admin_email;
  END IF;

  UPDATE public.profiles
  SET role = 'admin', is_verified = true
  WHERE id = v_user_id;

  INSERT INTO public.admin_activity_logs (
    admin_id,
    action,
    entity_type,
    entity_id,
    details
  )
  VALUES (
    v_user_id,
    'system.bootstrap_first_admin',
    'profile',
    v_user_id::text,
    jsonb_build_object('bootstrapped_email', admin_email, 'executed_by', 'service_role')
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_admin_role(target_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied: Only authorized administrators or service_role can grant admin privileges.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = target_user_id) THEN
    RAISE EXCEPTION 'Target user does not exist.';
  END IF;

  UPDATE public.profiles
  SET role = 'admin', is_verified = true
  WHERE id = target_user_id;

  INSERT INTO public.admin_activity_logs (
    admin_id,
    action,
    entity_type,
    entity_id,
    details
  )
  VALUES (
    COALESCE(auth.uid(), target_user_id),
    'admin.role_granted',
    'profile',
    target_user_id::text,
    jsonb_build_object('granted_by', COALESCE(auth.uid()::text, 'service_role'))
  );

  RETURN true;
END;
$$;

-- Procedure: Explicit Authorized Admin Listing Ownership Transfer
CREATE OR REPLACE FUNCTION public.admin_transfer_listing_ownership(
  p_listing_id uuid,
  p_new_owner_id uuid,
  p_transfer_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing public.listings%ROWTYPE;
  v_new_owner public.profiles%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied: Only authorized administrators can transfer listing ownership.';
  END IF;

  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing % not found.', p_listing_id;
  END IF;

  SELECT * INTO v_new_owner FROM public.profiles WHERE id = p_new_owner_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Target new owner % does not exist.', p_new_owner_id;
  END IF;

  IF NOT v_new_owner.can_host THEN
    RAISE EXCEPTION 'Target user is not authorized to host equipment listings.';
  END IF;

  IF p_transfer_reason IS NULL OR length(trim(p_transfer_reason)) < 5 THEN
    RAISE EXCEPTION 'A detailed transfer reason (min 5 characters) is required for audit compliance.';
  END IF;

  -- Set transaction-level authorization signal
  PERFORM set_config('rentit.authorized_listing_transfer', 'true', true);

  UPDATE public.listings
  SET
    owner_id = p_new_owner_id,
    updated_at = now()
  WHERE id = p_listing_id;

  PERFORM set_config('rentit.authorized_listing_transfer', 'false', true);

  INSERT INTO public.admin_activity_logs (
    admin_id,
    action,
    entity_type,
    entity_id,
    details
  )
  VALUES (
    auth.uid(),
    'admin.listing_ownership_transferred',
    'listing',
    p_listing_id::text,
    jsonb_build_object(
      'previous_owner_id', v_listing.owner_id,
      'new_owner_id', p_new_owner_id,
      'reason', p_transfer_reason
    )
  );

  RETURN true;
END;
$$;

-- ============================================================================
-- LISTING APPROVAL, IMMUTABILITY, & COMPREHENSIVE RE-APPROVAL TRIGGERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.enforce_listing_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  v_is_admin := public.is_admin();

  -- 1. On INSERT: Non-admins MUST start as 'pending'
  IF TG_OP = 'INSERT' THEN
    IF NOT v_is_admin THEN
      NEW.status := 'pending';
      NEW.approved_by := NULL;
      NEW.approved_at := NULL;
      NEW.admin_notes := NULL;
    END IF;
    RETURN NEW;
  END IF;

  -- 2. On UPDATE:
  IF TG_OP = 'UPDATE' THEN
    -- STRICT OWNERSHIP IMMUTABILITY:
    -- Listing ownership can NEVER be changed via normal UPDATE.
    -- Requires administrative execution of admin_transfer_listing_ownership().
    IF NEW.owner_id <> OLD.owner_id THEN
      IF COALESCE(current_setting('rentit.authorized_listing_transfer', true), 'false') <> 'true' THEN
        RAISE EXCEPTION 'Security violation: Listing ownership can ONLY be transferred through admin_transfer_listing_ownership.';
      END IF;
    END IF;

    IF NOT v_is_admin THEN
      -- Owners cannot approve or reject listings directly
      IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN
        RAISE EXCEPTION 'Unauthorized: Only administrators can approve listings.';
      END IF;

      IF NEW.status = 'rejected' AND OLD.status <> 'rejected' THEN
        RAISE EXCEPTION 'Unauthorized: Only administrators can reject listings.';
      END IF;

      -- Owners cannot tamper with admin notes or approval metadata
      NEW.admin_notes := OLD.admin_notes;
      NEW.approved_by := OLD.approved_by;
      NEW.approved_at := OLD.approved_at;

      -- COMPREHENSIVE AUTOMATIC RE-APPROVAL TRIGGER:
      -- Any modification to customer-visible material fields (pricing, deposit,
      -- condition, location, rental duration limits, cancellation policy, media, specs)
      -- automatically reverts an approved listing to 'pending' for re-moderation.
      IF OLD.status = 'approved' AND (
        NEW.title <> OLD.title OR
        NEW.tagline IS DISTINCT FROM OLD.tagline OR
        NEW.description <> OLD.description OR
        NEW.daily_price <> OLD.daily_price OR
        NEW.weekly_price IS DISTINCT FROM OLD.weekly_price OR
        NEW.monthly_price IS DISTINCT FROM OLD.monthly_price OR
        NEW.security_deposit <> OLD.security_deposit OR
        NEW.category_id <> OLD.category_id OR
        NEW.condition <> OLD.condition OR
        NEW.primary_image_url <> OLD.primary_image_url OR
        NEW.area <> OLD.area OR
        NEW.city <> OLD.city OR
        NEW.state <> OLD.state OR
        NEW.postal_code IS DISTINCT FROM OLD.postal_code OR
        NEW.min_rental_days <> OLD.min_rental_days OR
        NEW.max_rental_days <> OLD.max_rental_days OR
        NEW.cancellation_policy <> OLD.cancellation_policy OR
        NEW.highlights IS DISTINCT FROM OLD.highlights OR
        NEW.specs IS DISTINCT FROM OLD.specs OR
        NEW.box_contents IS DISTINCT FROM OLD.box_contents
      ) THEN
        NEW.status := 'pending';
        NEW.approved_at := NULL;
        NEW.approved_by := NULL;
      END IF;
    ELSE
      -- Admin approval tracking
      IF NEW.status = 'approved' AND OLD.status <> 'approved' THEN
        NEW.approved_by := COALESCE(auth.uid(), NEW.approved_by);
        NEW.approved_at := now();
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_listing_integrity ON public.listings;
CREATE TRIGGER trg_listing_integrity
  BEFORE INSERT OR UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.enforce_listing_integrity();

CREATE OR REPLACE FUNCTION public.enforce_listing_image_moderation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.is_admin() THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  -- 1. If an image is reassigned/moved between listings (UPDATE changing listing_id)
  IF TG_OP = 'UPDATE' AND NEW.listing_id <> OLD.listing_id THEN
    UPDATE public.listings
    SET status = 'pending', approved_at = NULL, approved_by = NULL, updated_at = now()
    WHERE id = OLD.listing_id AND status = 'approved';

    UPDATE public.listings
    SET status = 'pending', approved_at = NULL, approved_by = NULL, updated_at = now()
    WHERE id = NEW.listing_id AND status = 'approved';

    RETURN NEW;
  END IF;

  -- 2. Standard INSERT, single-listing UPDATE, or DELETE
  UPDATE public.listings
  SET status = 'pending', approved_at = NULL, approved_by = NULL, updated_at = now()
  WHERE id = COALESCE(NEW.listing_id, OLD.listing_id) AND status = 'approved';

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_listing_image_moderation ON public.listing_images;
CREATE TRIGGER trg_listing_image_moderation
  AFTER INSERT OR UPDATE OR DELETE ON public.listing_images
  FOR EACH ROW EXECUTE FUNCTION public.enforce_listing_image_moderation();

-- ============================================================================
-- BOOKING VALIDATION, TRUSTED PRICE CALCULATION, & IMMUTABILITY ENFORCEMENT
-- ============================================================================

CREATE OR REPLACE FUNCTION public.process_booking_creation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing public.listings%ROWTYPE;
  v_commission_pct numeric := 10;
  v_min_fee_inr integer := 49;
  v_standard_delivery_fee integer := 199;
  v_commission_setting jsonb;
  v_delivery_setting jsonb;
  v_calculated_days integer;
BEGIN
  -- 1. Verify listing existence and approved active status
  SELECT * INTO v_listing FROM public.listings WHERE id = NEW.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected rental listing does not exist.';
  END IF;

  IF v_listing.status <> 'approved' OR NOT v_listing.is_active THEN
    RAISE EXCEPTION 'This gear listing is currently not available for booking.';
  END IF;

  -- 2. Derive owner_id directly from verified listing (NEVER trust client input)
  NEW.owner_id := v_listing.owner_id;

  -- 3. Prevent self-rental
  IF NEW.renter_id = NEW.owner_id THEN
    RAISE EXCEPTION 'You cannot book your own equipment listing.';
  END IF;

  -- 4. Date validation
  IF NEW.start_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'Booking start date cannot be in the past.';
  END IF;

  IF NEW.end_date < NEW.start_date THEN
    RAISE EXCEPTION 'Booking end date must be on or after start date.';
  END IF;

  v_calculated_days := (NEW.end_date - NEW.start_date) + 1;
  IF v_calculated_days < 1 THEN
    v_calculated_days := 1;
  END IF;

  IF v_calculated_days < v_listing.min_rental_days THEN
    RAISE EXCEPTION 'Rental duration (% days) is below the minimum allowed (% days) for this gear.',
      v_calculated_days, v_listing.min_rental_days;
  END IF;

  IF v_calculated_days > v_listing.max_rental_days THEN
    RAISE EXCEPTION 'Rental duration (% days) exceeds the maximum allowed (% days) for this gear.',
      v_calculated_days, v_listing.max_rental_days;
  END IF;

  NEW.rental_days := v_calculated_days;

  -- 5. TRUSTED SERVER-SIDE PRICING & COMMISSION CONSISTENT WITH PLATFORM SETTINGS
  NEW.daily_rate := v_listing.daily_price;
  NEW.rental_amount := NEW.daily_rate * NEW.rental_days;

  -- Fetch platform commission (defaults to 10%, min fee 49 INR)
  SELECT value INTO v_commission_setting
  FROM public.platform_settings
  WHERE key = 'platform_commission';

  IF v_commission_setting IS NOT NULL THEN
    IF v_commission_setting ? 'percentage' THEN
      v_commission_pct := (v_commission_setting->>'percentage')::numeric;
    END IF;
    IF v_commission_setting ? 'min_fee_inr' THEN
      v_min_fee_inr := (v_commission_setting->>'min_fee_inr')::integer;
    END IF;
  END IF;

  -- Boundary safety validations
  IF v_commission_pct < 0 OR v_commission_pct > 100 THEN
    v_commission_pct := 10;
  END IF;
  IF v_min_fee_inr < 0 THEN
    v_min_fee_inr := 49;
  END IF;

  -- Calculate percentage commission and apply min_fee_inr
  NEW.platform_fee := ROUND((NEW.rental_amount * (v_commission_pct / 100.0))::numeric);
  IF NEW.platform_fee < v_min_fee_inr THEN
    NEW.platform_fee := v_min_fee_inr;
  END IF;

  NEW.security_deposit := v_listing.security_deposit;

  -- Read delivery fee dynamically from platform settings (defaults to 199 INR)
  IF NEW.handover_method = 'delivery' THEN
    SELECT value INTO v_delivery_setting
    FROM public.platform_settings
    WHERE key = 'handover_delivery_fee';

    IF v_delivery_setting IS NOT NULL AND v_delivery_setting ? 'standard_delivery_fee_inr' THEN
      v_standard_delivery_fee := (v_delivery_setting->>'standard_delivery_fee_inr')::integer;
    END IF;

    IF v_standard_delivery_fee < 0 THEN
      v_standard_delivery_fee := 199;
    END IF;

    NEW.delivery_fee := v_standard_delivery_fee;
  ELSE
    NEW.delivery_fee := 0;
  END IF;

  NEW.total_amount := NEW.rental_amount + NEW.platform_fee + NEW.security_deposit + NEW.delivery_fee;

  -- 6. Generate human-readable booking number
  IF NEW.booking_number IS NULL OR NEW.booking_number = '' THEN
    NEW.booking_number := 'RNT-' || TO_CHAR(now(), 'YYYYMM') || '-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6));
  END IF;

  -- 7. Initial booking status
  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending';
    NEW.deposit_status := 'held';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_process_booking_creation ON public.bookings;
CREATE TRIGGER trg_process_booking_creation
  BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.process_booking_creation();

-- Function: Locks down ALL immutable booking contract fields on UPDATE
-- Protects handover_method, delivery_fee, dates, rates, and identity attributes
CREATE OR REPLACE FUNCTION public.protect_booking_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    -- Explicitly reject contract parameter alterations
    IF NEW.listing_id <> OLD.listing_id OR
       NEW.renter_id <> OLD.renter_id OR
       NEW.owner_id <> OLD.owner_id OR
       NEW.start_date <> OLD.start_date OR
       NEW.end_date <> OLD.end_date OR
       NEW.rental_days <> OLD.rental_days OR
       NEW.handover_method <> OLD.handover_method OR
       NEW.delivery_fee <> OLD.delivery_fee OR
       NEW.daily_rate <> OLD.daily_rate OR
       NEW.rental_amount <> OLD.rental_amount OR
       NEW.platform_fee <> OLD.platform_fee OR
       NEW.security_deposit <> OLD.security_deposit OR
       NEW.total_amount <> OLD.total_amount OR
       NEW.booking_number <> OLD.booking_number THEN
      RAISE EXCEPTION 'Contract violation: Booking contract parameters (listing, participants, dates, handover method, pricing) cannot be modified after creation.';
    END IF;

    -- Strict fallbacks ensuring zero silent mutations
    NEW.id := OLD.id;
    NEW.booking_number := OLD.booking_number;
    NEW.listing_id := OLD.listing_id;
    NEW.renter_id := OLD.renter_id;
    NEW.owner_id := OLD.owner_id;
    NEW.start_date := OLD.start_date;
    NEW.end_date := OLD.end_date;
    NEW.rental_days := OLD.rental_days;
    NEW.handover_method := OLD.handover_method;
    NEW.delivery_fee := OLD.delivery_fee;
    NEW.daily_rate := OLD.daily_rate;
    NEW.rental_amount := OLD.rental_amount;
    NEW.platform_fee := OLD.platform_fee;
    NEW.security_deposit := OLD.security_deposit;
    NEW.total_amount := OLD.total_amount;
    NEW.deposit_status := OLD.deposit_status;
    NEW.created_at := OLD.created_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_booking_immutable_fields ON public.bookings;
CREATE TRIGGER trg_protect_booking_immutable_fields
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.protect_booking_immutable_fields();

-- Function: Enforces booking lifecycle state machine, terminal immutability, and notes validation
CREATE OR REPLACE FUNCTION public.enforce_booking_transitions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
  v_caller_id uuid;
BEGIN
  v_is_admin := public.is_admin();

  -- 1. Admins & service_role can perform administrative interventions
  IF v_is_admin THEN
    RETURN NEW;
  END IF;

  v_caller_id := auth.uid();

  -- 2. Verify caller is an authenticated participant
  IF v_caller_id IS NULL OR (v_caller_id <> OLD.renter_id AND v_caller_id <> OLD.owner_id) THEN
    RAISE EXCEPTION 'Access denied: Only booking participants or administrators can update booking records.';
  END IF;

  -- 3. TERMINAL STATUS CHECK (Checked BEFORE any note updates or same-status evaluations)
  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot modify a booking in terminal status (%). Exceptional corrections require administrator intervention.', OLD.status;
  END IF;

  -- 4. DISPUTED STATUS CHECK:
  IF OLD.status = 'disputed' THEN
    RAISE EXCEPTION 'Disputed bookings are locked and can only be managed by RentIt administrators.';
  END IF;

  -- 5. SAME-STATUS UPDATES (Handover & Return notes validation during appropriate booking stages)
  IF OLD.status = NEW.status THEN
    NEW.cancellation_reason := OLD.cancellation_reason;
    NEW.cancelled_by := OLD.cancelled_by;
    NEW.cancelled_at := OLD.cancelled_at;

    IF NEW.handover_notes IS DISTINCT FROM OLD.handover_notes THEN
      IF OLD.status NOT IN ('pending', 'confirmed', 'active') THEN
        RAISE EXCEPTION 'Handover notes cannot be updated in % status.', OLD.status;
      END IF;
    END IF;

    IF NEW.return_notes IS DISTINCT FROM OLD.return_notes THEN
      IF OLD.status <> 'active' THEN
        RAISE EXCEPTION 'Return notes can only be updated during an active rental.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- 6. STATUS TRANSITION VALIDATIONS:
  IF NEW.status <> 'cancelled' THEN
    NEW.cancellation_reason := OLD.cancellation_reason;
    NEW.cancelled_by := OLD.cancelled_by;
    NEW.cancelled_at := OLD.cancelled_at;
  END IF;

  -- Transition from PENDING:
  IF OLD.status = 'pending' THEN
    IF NEW.status = 'confirmed' THEN
      IF v_caller_id <> OLD.owner_id THEN
        RAISE EXCEPTION 'Unauthorized: Only the equipment owner can accept and confirm a booking request.';
      END IF;
    ELSIF NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now();
      NEW.cancelled_by := v_caller_id;
      IF NEW.cancellation_reason IS NULL OR trim(NEW.cancellation_reason) = '' THEN
        IF v_caller_id = OLD.owner_id THEN
          NEW.cancellation_reason := 'Booking request rejected by equipment owner.';
        ELSE
          NEW.cancellation_reason := 'Cancelled by renter prior to confirmation.';
        END IF;
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid transition: Pending bookings can only transition to confirmed or cancelled.';
    END IF;
    RETURN NEW;
  END IF;

  -- Transition from CONFIRMED:
  IF OLD.status = 'confirmed' THEN
    IF NEW.status = 'active' THEN
      IF v_caller_id <> OLD.owner_id THEN
        RAISE EXCEPTION 'Unauthorized: Only the equipment owner can activate the booking upon physical gear handover.';
      END IF;
    ELSIF NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now();
      NEW.cancelled_by := v_caller_id;
      IF NEW.cancellation_reason IS NULL OR trim(NEW.cancellation_reason) = '' THEN
        NEW.cancellation_reason := 'Cancelled by ' || CASE WHEN v_caller_id = OLD.owner_id THEN 'owner' ELSE 'renter' END;
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid transition: Confirmed bookings can only transition to active (upon handover) or cancelled.';
    END IF;
    RETURN NEW;
  END IF;

  -- Transition from ACTIVE:
  IF OLD.status = 'active' THEN
    IF NEW.status = 'completed' THEN
      IF v_caller_id <> OLD.owner_id THEN
        RAISE EXCEPTION 'Unauthorized: Only the equipment owner can verify equipment return and mark the rental as completed.';
      END IF;
    ELSIF NEW.status = 'disputed' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Invalid transition: Active rentals can only transition to completed (upon return inspection) or disputed.';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid booking state transition from % to %.', OLD.status, NEW.status;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_transitions ON public.bookings;
CREATE TRIGGER trg_booking_transitions
  BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.enforce_booking_transitions();

-- ============================================================================
-- PAYMENT SECURITY, TRANSACTION SIGNALS, & CONCURRENCY-SAFE WEBHOOKS
-- ============================================================================

-- Function: Validates payment record creation
-- Derives trusted values from booking; clears client-controlled gateway fields
CREATE OR REPLACE FUNCTION public.process_payment_initiation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_is_trusted boolean;
BEGIN
  v_is_trusted := public.is_admin();

  -- 1. Validate referenced booking existence
  SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced rental booking does not exist.';
  END IF;

  -- 2. Derive trusted values directly from the database booking record
  NEW.payer_id := v_booking.renter_id;
  NEW.amount := v_booking.total_amount;
  NEW.currency := 'INR';

  -- 3. Universal Payment Initiation Guardrails:
  -- Every newly inserted payment must start in 'pending' status.
  -- Captured status and gateway tokens are NEVER accepted during insertion.
  NEW.status := 'pending';
  NEW.gateway_payment_id := NULL;
  NEW.gateway_signature := NULL;
  NEW.paid_at := NULL;

  -- 4. Security validations & field clearance for ordinary participants
  IF NOT v_is_trusted THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Authentication required to initiate payments.';
    END IF;

    IF auth.uid() <> v_booking.renter_id THEN
      RAISE EXCEPTION 'Access denied: You can only initiate payment for your own rental booking.';
    END IF;

    IF v_booking.status NOT IN ('pending', 'confirmed') THEN
      RAISE EXCEPTION 'Cannot initiate payment for a booking with status %.', v_booking.status;
    END IF;

    -- Clear client-controlled gateway order IDs and methods
    NEW.gateway_order_id := NULL;
    NEW.payment_method := NULL;

    -- Sanitize metadata: strip client attempts to inject payment states or amounts
    NEW.metadata := jsonb_build_object(
      'booking_number', v_booking.booking_number,
      'initiated_at', now(),
      'custom', CASE 
        WHEN NEW.metadata IS NOT NULL AND jsonb_typeof(NEW.metadata) = 'object' 
        THEN (NEW.metadata - 'status' - 'captured' - 'amount' - 'currency' - 'paid_at' - 'gateway_payment_id' - 'gateway_signature')
        ELSE '{}'::jsonb 
      END
    );
  ELSE
    -- Trusted service_role insertion:
    NEW.payment_method := NULL;

    IF NEW.gateway_order_id IS NOT NULL THEN
      NEW.gateway_order_id := trim(NEW.gateway_order_id);
      IF length(NEW.gateway_order_id) > 100 THEN
        RAISE EXCEPTION 'Invalid gateway_order_id: length exceeds 100 characters.';
      END IF;
    END IF;

    IF NEW.metadata IS NULL OR jsonb_typeof(NEW.metadata) <> 'object' THEN
      NEW.metadata := jsonb_build_object('booking_number', v_booking.booking_number, 'initiated_at', now());
    ELSE
      NEW.metadata := jsonb_build_object('booking_number', v_booking.booking_number, 'initiated_at', now()) || NEW.metadata;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_process_payment_initiation ON public.payments;
CREATE TRIGGER trg_process_payment_initiation
  BEFORE INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.process_payment_initiation();

-- Function: Restricts payment modifications to authorized internal transaction signals
CREATE OR REPLACE FUNCTION public.protect_payment_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- 1. Capturing payments: STRICTLY requires authorized transaction signal from verify_payment_webhook
  IF NEW.status = 'captured' AND OLD.status <> 'captured' THEN
    IF COALESCE(current_setting('rentit.authorized_payment_capture', true), 'false') <> 'true' THEN
      RAISE EXCEPTION 'Security violation: Payments can ONLY be marked as captured through verify_payment_webhook after backend signature verification. Direct status updates are blocked.';
    END IF;
  END IF;

  -- 2. Refunding payments: Requires authorized refund signal from admin_process_payment_refund
  IF NEW.status = 'refunded' AND OLD.status <> 'refunded' THEN
    IF COALESCE(current_setting('rentit.authorized_payment_refund', true), 'false') <> 'true'
       AND COALESCE(current_setting('rentit.authorized_payment_correction', true), 'false') <> 'true' THEN
      RAISE EXCEPTION 'Security violation: Payment refunds must be processed through admin_process_payment_refund.';
    END IF;
  END IF;

  -- 3. General payment updates require service_role or admin
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied: Payment records can only be updated via verified server webhooks or administrators.';
  END IF;

  -- 4. Lock immutable financial attributes
  NEW.id := OLD.id;
  NEW.booking_id := OLD.booking_id;
  NEW.payer_id := OLD.payer_id;
  NEW.amount := OLD.amount;
  NEW.currency := OLD.currency;
  NEW.created_at := OLD.created_at;

  -- Automatically record paid_at when transitioning to captured
  IF NEW.status = 'captured' AND OLD.status <> 'captured' AND NEW.paid_at IS NULL THEN
    NEW.paid_at := now();
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_payment_integrity ON public.payments;
CREATE TRIGGER trg_protect_payment_integrity
  BEFORE UPDATE ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.protect_payment_integrity();

-- ============================================================================
-- NOTE ON PAYMENT WEBHOOK SECURITY:
-- The function verify_payment_webhook() MUST ONLY be called by your secure
-- Next.js API route (/api/webhooks/razorpay) using the Supabase service_role key.
--
-- CRITICAL BACKEND REQUIREMENT:
-- The Next.js API route must FIRST verify the cryptographic Razorpay webhook
-- signature (HMAC-SHA256 with RAZORPAY_WEBHOOK_SECRET) over the raw request body
-- BEFORE calling verify_payment_webhook().
-- ============================================================================
CREATE OR REPLACE FUNCTION public.verify_payment_webhook(
  p_payment_id uuid,
  p_gateway_payment_id text,
  p_gateway_signature text,
  p_payment_method text DEFAULT 'card'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
BEGIN
  -- Strict caller verification: service_role or administrator
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied: Only trusted service_role or administrators can verify payment webhooks.';
  END IF;

  -- 1. Validate payment existence and acquire EXCLUSIVE ROW LOCK (Concurrency Defense)
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record % not found.', p_payment_id;
  END IF;

  -- 2. Concurrency & Idempotency Check:
  -- Since the row is locked FOR UPDATE, concurrent webhook deliveries will wait.
  -- The first transaction captures; the second reads 'captured' and returns true safely.
  IF v_payment.status = 'captured' THEN
    IF v_payment.gateway_payment_id = p_gateway_payment_id THEN
      RETURN true;
    ELSE
      RAISE EXCEPTION 'Conflict: Payment % is already captured with a different transaction ID.', p_payment_id;
    END IF;
  END IF;

  -- 3. Validate eligible payment state
  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'Invalid payment state: Cannot capture payment currently in % status.', v_payment.status;
  END IF;

  -- 4. Validate gateway payment ID is provided
  IF p_gateway_payment_id IS NULL OR trim(p_gateway_payment_id) = '' THEN
    RAISE EXCEPTION 'Invalid gateway payment ID provided.';
  END IF;

  -- 5. Set transaction-level authorization signal
  PERFORM set_config('rentit.authorized_payment_capture', 'true', true);

  -- 6. Update payment to captured
  UPDATE public.payments
  SET
    status = 'captured',
    gateway_payment_id = p_gateway_payment_id,
    gateway_signature = p_gateway_signature,
    payment_method = COALESCE(p_payment_method, payment_method, 'gateway'),
    paid_at = now(),
    updated_at = now()
  WHERE id = p_payment_id;

  -- 7. Reset transaction-level authorization signal
  PERFORM set_config('rentit.authorized_payment_capture', 'false', true);

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_process_payment_refund(
  p_payment_id uuid,
  p_refund_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied: Only authorized administrators can process payment refunds.';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record % not found.', p_payment_id;
  END IF;

  IF v_payment.status <> 'captured' THEN
    RAISE EXCEPTION 'Cannot refund payment in % status. Only captured payments can be refunded.', v_payment.status;
  END IF;

  IF p_refund_reason IS NULL OR length(trim(p_refund_reason)) < 5 THEN
    RAISE EXCEPTION 'A detailed refund reason (min 5 characters) is required for audit compliance.';
  END IF;

  PERFORM set_config('rentit.authorized_payment_refund', 'true', true);

  UPDATE public.payments
  SET
    status = 'refunded',
    updated_at = now()
  WHERE id = p_payment_id;

  PERFORM set_config('rentit.authorized_payment_refund', 'false', true);

  INSERT INTO public.admin_activity_logs (
    admin_id,
    action,
    entity_type,
    entity_id,
    details
  )
  VALUES (
    auth.uid(),
    'admin.payment_refunded',
    'payment',
    p_payment_id::text,
    jsonb_build_object('reason', p_refund_reason, 'original_amount', v_payment.amount)
  );

  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_correct_payment_status(
  p_payment_id uuid,
  p_new_status text,
  p_correction_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Access denied: Only authorized administrators can perform payment status corrections.';
  END IF;

  IF p_new_status NOT IN ('failed', 'pending', 'refunded') THEN
    RAISE EXCEPTION 'Invalid target status. Manual corrections can only transition to failed, pending, or refunded.';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = p_payment_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record % not found.', p_payment_id;
  END IF;

  IF p_correction_reason IS NULL OR length(trim(p_correction_reason)) < 5 THEN
    RAISE EXCEPTION 'A detailed correction reason (min 5 characters) is required for audit compliance.';
  END IF;

  PERFORM set_config('rentit.authorized_payment_correction', 'true', true);

  UPDATE public.payments
  SET
    status = p_new_status,
    updated_at = now()
  WHERE id = p_payment_id;

  PERFORM set_config('rentit.authorized_payment_correction', 'false', true);

  INSERT INTO public.admin_activity_logs (
    admin_id,
    action,
    entity_type,
    entity_id,
    details
  )
  VALUES (
    auth.uid(),
    'admin.payment_status_corrected',
    'payment',
    p_payment_id::text,
    jsonb_build_object('previous_status', v_payment.status, 'new_status', p_new_status, 'reason', p_correction_reason)
  );

  RETURN true;
END;
$$;

-- ============================================================================
-- REVIEW INTEGRITY & AUTOMATIC AGGREGATE CALCULATIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.validate_review_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced rental booking does not exist.';
  END IF;

  IF v_booking.status <> 'completed' THEN
    RAISE EXCEPTION 'Reviews can only be submitted after a rental booking has been completed.';
  END IF;

  IF NEW.reviewer_id = v_booking.renter_id THEN
    NEW.reviewee_id := v_booking.owner_id;
  ELSIF NEW.reviewer_id = v_booking.owner_id THEN
    NEW.reviewee_id := v_booking.renter_id;
  ELSE
    RAISE EXCEPTION 'Only the renter or owner of this completed booking can submit a review.';
  END IF;

  NEW.listing_id := v_booking.listing_id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_review_integrity ON public.reviews;
CREATE TRIGGER trg_validate_review_integrity
  BEFORE INSERT OR UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.validate_review_integrity();

CREATE OR REPLACE FUNCTION public.update_review_aggregates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing_id uuid;
  v_owner_id uuid;
BEGIN
  v_listing_id := COALESCE(NEW.listing_id, OLD.listing_id);

  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_listing_id;

  IF v_owner_id IS NOT NULL THEN
    PERFORM set_config('rentit.calculating_aggregates', 'true', true);

    UPDATE public.profiles
    SET
      rating = (
        SELECT COALESCE(ROUND(AVG(r.rating)::numeric, 2), 5.00)
        FROM public.reviews r
        JOIN public.listings l ON l.id = r.listing_id
        WHERE l.owner_id = v_owner_id AND r.is_public = true
      ),
      review_count = (
        SELECT COUNT(*)
        FROM public.reviews r
        JOIN public.listings l ON l.id = r.listing_id
        WHERE l.owner_id = v_owner_id AND r.is_public = true
      )
    WHERE id = v_owner_id;

    PERFORM set_config('rentit.calculating_aggregates', 'false', true);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_update_review_aggregates ON public.reviews;
CREATE TRIGGER trg_update_review_aggregates
  AFTER INSERT OR UPDATE OR DELETE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.update_review_aggregates();

-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES — ALL 12 TABLES
-- ============================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.listing_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wishlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 1. PROFILES POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can select their own profile and admins can select all"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (auth.uid() = id OR public.is_admin());

CREATE POLICY "Users can update their own profile and admins can update all"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id OR public.is_admin())
  WITH CHECK (auth.uid() = id OR public.is_admin());

-- ----------------------------------------------------------------------------
-- 2. CATEGORIES POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Categories are viewable by everyone"
  ON public.categories FOR SELECT
  USING (is_active = true OR public.is_admin());

CREATE POLICY "Only admins can manage categories"
  ON public.categories FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 3. LISTINGS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Public views approved active listings, owners and admins view all"
  ON public.listings FOR SELECT
  USING (
    (status = 'approved' AND is_active = true)
    OR (auth.uid() = owner_id)
    OR public.is_admin()
  );

CREATE POLICY "Owners can submit listings in pending status"
  ON public.listings FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = owner_id
    AND status = 'pending'
  );

CREATE POLICY "Owners can update their own listings and admins update all"
  ON public.listings FOR UPDATE
  TO authenticated
  USING (auth.uid() = owner_id OR public.is_admin())
  WITH CHECK (auth.uid() = owner_id OR public.is_admin());

CREATE POLICY "Owners can delete their own listings and admins delete any"
  ON public.listings FOR DELETE
  TO authenticated
  USING (auth.uid() = owner_id OR public.is_admin());

-- ----------------------------------------------------------------------------
-- 4. LISTING_IMAGES POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Listing images viewable by anyone who can view parent listing"
  ON public.listing_images FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_images.listing_id
        AND (
          (l.status = 'approved' AND l.is_active = true)
          OR l.owner_id = auth.uid()
          OR public.is_admin()
        )
    )
  );

CREATE POLICY "Owners can insert images for their listings"
  ON public.listing_images FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_images.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin())
    )
  );

CREATE POLICY "Owners can update images for their listings"
  ON public.listing_images FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_images.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_images.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin())
    )
  );

CREATE POLICY "Owners can delete images for their listings"
  ON public.listing_images FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.listings l
      WHERE l.id = listing_images.listing_id
        AND (l.owner_id = auth.uid() OR public.is_admin())
    )
  );

-- ----------------------------------------------------------------------------
-- 5. BOOKINGS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Participants and admins can view bookings"
  ON public.bookings FOR SELECT
  TO authenticated
  USING (
    auth.uid() = renter_id
    OR auth.uid() = owner_id
    OR public.is_admin()
  );

CREATE POLICY "Renters can create pending booking requests"
  ON public.bookings FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = renter_id
    AND status = 'pending'
  );

CREATE POLICY "Participants and admins can update bookings"
  ON public.bookings FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = renter_id
    OR auth.uid() = owner_id
    OR public.is_admin()
  )
  WITH CHECK (
    auth.uid() = renter_id
    OR auth.uid() = owner_id
    OR public.is_admin()
  );

-- ----------------------------------------------------------------------------
-- 6. REVIEWS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Public can view published reviews"
  ON public.reviews FOR SELECT
  USING (is_public = true OR auth.uid() = reviewer_id OR public.is_admin());

CREATE POLICY "Eligible reviewers can insert reviews"
  ON public.reviews FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = reviewer_id);

CREATE POLICY "Authors can update their own reviews"
  ON public.reviews FOR UPDATE
  TO authenticated
  USING (auth.uid() = reviewer_id)
  WITH CHECK (auth.uid() = reviewer_id);

CREATE POLICY "Authors or admins can delete reviews"
  ON public.reviews FOR DELETE
  TO authenticated
  USING (auth.uid() = reviewer_id OR public.is_admin());

-- ----------------------------------------------------------------------------
-- 7. WISHLIST POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can view their own wishlist"
  ON public.wishlist FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can add items to their own wishlist"
  ON public.wishlist FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete items from their own wishlist"
  ON public.wishlist FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 8. PAYMENTS POLICIES (Users can only initiate pending; updates restricted)
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can view payments for their bookings"
  ON public.payments FOR SELECT
  TO authenticated
  USING (
    auth.uid() = payer_id
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = payments.booking_id AND b.owner_id = auth.uid()
    )
    OR public.is_admin()
  );

CREATE POLICY "Renters and admins can initiate pending payments"
  ON public.payments FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.uid() = payer_id AND status = 'pending')
    OR public.is_admin()
  );

CREATE POLICY "Only admins and webhooks can update payment records"
  ON public.payments FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 9. PAYOUTS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Owners can view their own payouts"
  ON public.payouts FOR SELECT
  TO authenticated
  USING (auth.uid() = owner_id OR public.is_admin());

CREATE POLICY "Only admins can insert or update payouts"
  ON public.payouts FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 10. REPORTS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Users can view their reports and admins view all"
  ON public.reports FOR SELECT
  TO authenticated
  USING (auth.uid() = reporter_id OR public.is_admin());

CREATE POLICY "Users can submit reports"
  ON public.reports FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = reporter_id
    AND status = 'open'
  );

CREATE POLICY "Only admins can update or resolve reports"
  ON public.reports FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 11. PLATFORM_SETTINGS POLICIES (Public vs Sensitive Internal Separation)
-- ----------------------------------------------------------------------------
CREATE POLICY "Public platform settings are viewable by everyone, all by admins"
  ON public.platform_settings FOR SELECT
  USING (
    is_public = true
    OR public.is_admin()
  );

CREATE POLICY "Only admins can modify platform settings"
  ON public.platform_settings FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- 12. ADMIN_ACTIVITY_LOGS POLICIES
-- ----------------------------------------------------------------------------
CREATE POLICY "Only admins can view admin activity logs"
  ON public.admin_activity_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

CREATE POLICY "Only admins can insert admin activity logs"
  ON public.admin_activity_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin() AND (auth.uid() = admin_id OR auth.uid() IS NULL));

-- ============================================================================
-- INITIAL SEED DATA
-- ============================================================================

INSERT INTO public.categories (name, slug, icon, gradient, description, popular_items, product_count, sort_order)
VALUES
  (
    'Cameras & Photography',
    'cameras',
    'Camera',
    'from-amber-500 to-orange-600',
    'Mirrorless bodies, cinema lenses, gimbals & lighting',
    ARRAY['Canon EOS R5', 'Sony A7 IV', '24-70mm f/2.8 GM', 'DJI RS3 Pro'],
    32,
    1
  ),
  (
    'Creator Equipment',
    'creator',
    'Video',
    'from-rose-500 to-orange-500',
    'Drones, 4K action cameras, wireless mics & studio audio',
    ARRAY['DJI Mavic 3', 'GoPro Hero 12', 'Rode Wireless Pro', 'Aputure Amaran'],
    28,
    2
  ),
  (
    'Laptops & Technology',
    'electronics',
    'Laptop',
    'from-blue-500 to-indigo-600',
    'Apple MacBooks, high-performance creator laptops & tablets',
    ARRAY['MacBook Pro M3 Max', 'Dell XPS 15', 'iPad Pro M2', 'RTX 4080 Laptop'],
    45,
    3
  ),
  (
    'Gaming',
    'gaming',
    'Gamepad2',
    'from-violet-500 to-purple-700',
    'Next-gen consoles, VR headsets & multiplayer accessories',
    ARRAY['PlayStation 5', 'Xbox Series X', 'Nintendo Switch OLED', 'Meta Quest 3'],
    26,
    4
  ),
  (
    'Bikes & Vehicles',
    'vehicles',
    'Car',
    'from-emerald-500 to-teal-600',
    'Royal Enfield, premium motorcycles & weekend cars',
    ARRAY['Classic 350', 'Himalayan 450', 'Ather 450X'],
    24,
    5
  ),
  (
    'Audio & Music',
    'music',
    'Music',
    'from-pink-500 to-rose-600',
    'DJ controllers, studio monitors & synthesizer keyboards',
    ARRAY['Pioneer DDJ-FLX6', 'Yamaha P-125', 'Shure SM7B'],
    19,
    6
  )
ON CONFLICT (slug) DO UPDATE
SET
  name = EXCLUDED.name,
  icon = EXCLUDED.icon,
  gradient = EXCLUDED.gradient,
  description = EXCLUDED.description,
  popular_items = EXCLUDED.popular_items,
  sort_order = EXCLUDED.sort_order;

INSERT INTO public.platform_settings (key, value, description, is_public)
VALUES
  (
    'platform_commission',
    '{"percentage": 10, "min_fee_inr": 49, "type": "percentage"}'::jsonb,
    'Configurable platform commission fee deducted from rental bookings (initially 10%, min 49 INR).',
    true
  ),
  (
    'trust_shield_coverage',
    '{"max_damage_cover_inr": 50000, "enabled": true, "inspection_checklist_required": true}'::jsonb,
    'TrustShield equipment damage protection policy terms.',
    true
  ),
  (
    'handover_delivery_fee',
    '{"standard_delivery_fee_inr": 199, "currency": "INR"}'::jsonb,
    'Default fee for doorstep drop in Gurugram NCR.',
    true
  ),
  (
    'gurugram_neighborhoods',
    '["Sector 29", "Cyber City", "Golf Course Road", "DLF Phase 2", "DLF Phase 3", "DLF Phase 5", "DLF Phase 1-5", "Sector 44", "Sector 56", "Sushant Lok", "MG Road", "Sohna Road"]'::jsonb,
    'Verified launch neighborhoods in Gurugram.',
    true
  )
ON CONFLICT (key) DO UPDATE
SET
  value = EXCLUDED.value,
  description = EXCLUDED.description,
  is_public = EXCLUDED.is_public;

-- ============================================================================
-- EXPLICIT DATABASE PERMISSIONS (REVOKE / GRANT)
-- ============================================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

GRANT SELECT ON public.public_profiles TO anon, authenticated, service_role;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.categories TO authenticated;
GRANT SELECT ON public.categories TO anon;
GRANT ALL ON public.categories TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.listings TO authenticated;
GRANT SELECT ON public.listings TO anon;
GRANT ALL ON public.listings TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.listing_images TO authenticated;
GRANT SELECT ON public.listing_images TO anon;
GRANT ALL ON public.listing_images TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.bookings TO authenticated;
GRANT ALL ON public.bookings TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reviews TO authenticated;
GRANT SELECT ON public.reviews TO anon;
GRANT ALL ON public.reviews TO service_role;

GRANT SELECT, INSERT, DELETE ON public.wishlist TO authenticated;
GRANT ALL ON public.wishlist TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.payments TO authenticated;
GRANT ALL ON public.payments TO service_role;

GRANT SELECT, INSERT, UPDATE ON public.payouts TO authenticated;
GRANT ALL ON public.payouts TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reports TO authenticated;
GRANT ALL ON public.reports TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.platform_settings TO authenticated;
GRANT SELECT ON public.platform_settings TO anon;
GRANT ALL ON public.platform_settings TO service_role;

GRANT SELECT, INSERT ON public.admin_activity_logs TO authenticated;
GRANT ALL ON public.admin_activity_logs TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- Function Execution Grants
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_updated_at() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.protect_profile_fields() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enforce_listing_integrity() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enforce_listing_image_moderation() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_booking_creation() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.protect_booking_immutable_fields() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.enforce_booking_transitions() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_payment_initiation() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.protect_payment_integrity() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.validate_review_integrity() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_review_aggregates() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.bootstrap_first_admin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_admin(text) TO service_role;

REVOKE ALL ON FUNCTION public.grant_admin_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_admin_role(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_transfer_listing_ownership(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_transfer_listing_ownership(uuid, uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.verify_payment_webhook(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_payment_webhook(uuid, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.admin_process_payment_refund(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_process_payment_refund(uuid, text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_correct_payment_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_correct_payment_status(uuid, text, text) TO authenticated, service_role;
