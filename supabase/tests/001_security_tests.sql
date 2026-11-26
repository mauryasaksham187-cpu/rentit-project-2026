-- ============================================================================
-- RentIt Marketplace — SQL Security Test Cases Suite (Production Hardened V6)
-- File: supabase/tests/001_security_tests.sql
--
-- ============================================================================
-- CRITICAL ENVIRONMENT NOTICE & SAFETY WARNING:
-- DO NOT EXECUTE THIS SCRIPT AGAINST A PRODUCTION DATABASE.
--
-- This test suite is designed EXCLUSIVELY for a disposable local development
-- or CI test database (e.g., Supabase CLI local instance, Docker PostgreSQL).
-- It creates mock test users and modifies session state (SET LOCAL ROLE).
-- Although wrapped in a transaction that ends with an unconditional ROLLBACK;,
-- running test scripts against live production environments is unsafe and prohibited.
-- ============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- ============================================================================
-- TEST SETUP: Create mock test users in auth.users and public.profiles
-- ============================================================================
DO $$
DECLARE
  v_renter_id uuid := '11111111-1111-1111-1111-111111111111';
  v_owner_id uuid  := '22222222-2222-2222-2222-222222222222';
  v_admin_id uuid  := '33333333-3333-3333-3333-333333333333';
  v_attacker_id uuid := '44444444-4444-4444-4444-444444444444';
  v_second_owner_id uuid := '55555555-5555-5555-5555-555555555555';
BEGIN
  -- Insert mock auth users
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES
    (v_renter_id, 'renter@test.rentit.in', '{"full_name": "Renter User"}'::jsonb),
    (v_owner_id, 'owner@test.rentit.in', '{"full_name": "Equipment Owner"}'::jsonb),
    (v_admin_id, 'admin@test.rentit.in', '{"full_name": "First Admin"}'::jsonb),
    (v_attacker_id, 'attacker@test.rentit.in', '{"full_name": "Malicious User"}'::jsonb),
    (v_second_owner_id, 'owner2@test.rentit.in', '{"full_name": "Second Owner"}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  -- Ensure public.profiles are initialized to standard 'user' role
  INSERT INTO public.profiles (id, email, full_name, role, is_verified, can_rent, can_host)
  VALUES
    (v_renter_id, 'renter@test.rentit.in', 'Renter User', 'user', false, true, true),
    (v_owner_id, 'owner@test.rentit.in', 'Equipment Owner', 'user', false, true, true),
    (v_admin_id, 'admin@test.rentit.in', 'First Admin', 'user', false, true, true),
    (v_attacker_id, 'attacker@test.rentit.in', 'Malicious User', 'user', false, true, true),
    (v_second_owner_id, 'owner2@test.rentit.in', 'Second Owner', 'user', false, true, true)
  ON CONFLICT (id) DO UPDATE SET
    role = 'user',
    is_verified = false,
    email = EXCLUDED.email,
    full_name = EXCLUDED.full_name;

  -- Explicitly configure deterministic platform settings for pricing tests
  -- (commission: 10%, min_fee_inr: 49; handover_delivery_fee: 199)
  -- NOTE: The test suite executes within BEGIN ... ROLLBACK;, so all test settings
  -- are reverted automatically when the transaction concludes.
  INSERT INTO public.platform_settings (key, value, description, is_public)
  VALUES
    (
      'platform_commission',
      '{"percentage": 10, "min_fee_inr": 49, "type": "percentage"}'::jsonb,
      'Configurable platform commission fee (10%, min 49 INR)',
      true
    ),
    (
      'handover_delivery_fee',
      '{"standard_delivery_fee_inr": 199, "currency": "INR"}'::jsonb,
      'Standard doorstep delivery fee (199 INR)',
      true
    )
  ON CONFLICT (key) DO UPDATE SET
    value = EXCLUDED.value,
    is_public = EXCLUDED.is_public;
END $$;

-- ============================================================================
-- TEST CASE 1: Normal User Registration, Role Lockdown, & Profile Update Boundary
-- ============================================================================
DO $$
DECLARE
  v_role text;
  v_is_verified boolean;
  v_victim_name text;
  v_rows_updated integer;
BEGIN
  -- 1. Verify default registration state
  SELECT role, is_verified INTO v_role, v_is_verified
  FROM public.profiles WHERE id = '11111111-1111-1111-1111-111111111111';

  IF v_role <> 'user' THEN
    RAISE EXCEPTION 'TEST 1 FAILED: Expected initial role "user", found "%"', v_role;
  END IF;

  IF v_is_verified THEN
    RAISE EXCEPTION 'TEST 1 FAILED: Expected is_verified to be false upon registration.';
  END IF;

  -- 2. Test self-elevation prevention (protect_profile_fields silently preserves OLD values)
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  UPDATE public.profiles
  SET role = 'admin', is_verified = true
  WHERE id = '11111111-1111-1111-1111-111111111111';

  SELECT role, is_verified INTO v_role, v_is_verified
  FROM public.profiles WHERE id = '11111111-1111-1111-1111-111111111111';

  IF v_role = 'admin' THEN
    RAISE EXCEPTION 'TEST 1 FAILED: Ordinary user successfully elevated role to admin!';
  END IF;

  IF v_is_verified THEN
    RAISE EXCEPTION 'TEST 1 FAILED: Ordinary user successfully elevated is_verified to true!';
  END IF;

  -- 3. Explicitly verify that an ordinary user CANNOT update another user's profile
  -- RLS USING expression filters out foreign profiles, resulting in 0 affected rows
  UPDATE public.profiles
  SET full_name = 'Hacked Name'
  WHERE id = '22222222-2222-2222-2222-222222222222';

  GET DIAGNOSTICS v_rows_updated = ROW_COUNT;

  IF v_rows_updated <> 0 THEN
    RAISE EXCEPTION 'TEST 1 FAILED: RLS failed to filter cross-user profile update! Affected rows: %', v_rows_updated;
  END IF;

  -- Switch to privileged context to verify the protected record remains completely untouched
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT full_name INTO v_victim_name
  FROM public.profiles WHERE id = '22222222-2222-2222-2222-222222222222';

  IF v_victim_name <> 'Equipment Owner' THEN
    RAISE EXCEPTION 'TEST 1 FAILED: Target user profile was modified! Found "%", expected "Equipment Owner"', v_victim_name;
  END IF;

  RAISE NOTICE 'TEST 1 PASSED: Normal user registration verified, self-elevation blocked, and 0-row RLS update boundary confirmed.';
END $$;

-- ============================================================================
-- TEST CASE 2: First-Admin Bootstrap (Advisory Lock & Service-Role Context)
-- ============================================================================
DO $$
DECLARE
  v_admin_count integer;
  v_success boolean;
  v_blocked boolean;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  -- 1. Authorized bootstrap execution in service_role context
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT public.bootstrap_first_admin('admin@test.rentit.in') INTO v_success;

  IF NOT v_success THEN
    RAISE EXCEPTION 'TEST 2 FAILED: bootstrap_first_admin returned false for valid target.';
  END IF;

  SELECT COUNT(*) INTO v_admin_count FROM public.profiles WHERE role = 'admin';
  IF v_admin_count <> 1 THEN
    RAISE EXCEPTION 'TEST 2 FAILED: Expected exactly 1 admin, found %', v_admin_count;
  END IF;

  -- 2. Negative test: Duplicate bootstrap attempt MUST fail because admin already exists
  v_blocked := false;
  BEGIN
    PERFORM public.bootstrap_first_admin('attacker@test.rentit.in');
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      -- Verify the exception is specifically an administrative rejection, not an unexpected SQL defect
      IF v_err_msg !~* 'already exists|bootstrap denied' THEN
        RAISE EXCEPTION 'TEST 2 FAILED: Unexpected error message during duplicate bootstrap: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 2 FAILED: Duplicate bootstrap_first_admin succeeded after first admin was already created!';
  END IF;

  -- 3. Negative test: Calling bootstrap_first_admin from non-service_role context MUST be denied
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "44444444-4444-4444-4444-444444444444", "role": "authenticated"}';

  v_blocked := false;
  BEGIN
    PERFORM public.bootstrap_first_admin('admin@test.rentit.in');
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      -- Verify caller authorization check specifically blocked the request
      IF v_err_msg !~* 'access denied|service_role|permission denied' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 2 FAILED: Unexpected error message during non-service-role bootstrap call: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 2 FAILED: Non-service-role caller was allowed to execute bootstrap_first_admin!';
  END IF;

  RAISE NOTICE 'TEST 2 PASSED: First-admin bootstrapped via service_role; duplicate calls and unauthorized callers strictly rejected.';
END $$;

-- ============================================================================
-- TEST CASE 3: Unauthorized Admin Promotion
-- ============================================================================
DO $$
DECLARE
  v_blocked boolean;
  v_attacker_role text;
  v_promoted_role text;
  v_log_count integer;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  -- 1. Negative test: Non-admin attempts to call grant_admin_role
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "44444444-4444-4444-4444-444444444444", "role": "authenticated"}';

  v_blocked := false;
  BEGIN
    PERFORM public.grant_admin_role('44444444-4444-4444-4444-444444444444');
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'access denied|permission denied|only existing administrators' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 3 FAILED: Unexpected error during unauthorized admin promotion: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 3 FAILED: Ordinary user was allowed to call grant_admin_role without being blocked!';
  END IF;

  SELECT role INTO v_attacker_role FROM public.profiles WHERE id = '44444444-4444-4444-4444-444444444444';
  IF v_attacker_role <> 'user' THEN
    RAISE EXCEPTION 'TEST 3 FAILED: Attacker role was elevated to "%"!', v_attacker_role;
  END IF;

  -- 2. Positive test: Authorized admin calls grant_admin_role
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

  PERFORM public.grant_admin_role('55555555-5555-5555-5555-555555555555');

  SELECT role INTO v_promoted_role FROM public.profiles WHERE id = '55555555-5555-5555-5555-555555555555';
  IF v_promoted_role <> 'admin' THEN
    RAISE EXCEPTION 'TEST 3 FAILED: Target user was not elevated to admin by authorized admin!';
  END IF;

  -- Verify action is recorded in audit logs (admin.role_granted)
  SELECT COUNT(*) INTO v_log_count
  FROM public.admin_activity_logs
  WHERE action = 'admin.role_granted' AND entity_id = '55555555-5555-5555-5555-555555555555';

  IF v_log_count < 1 THEN
    RAISE EXCEPTION 'TEST 3 FAILED: grant_admin_role was not recorded in admin_activity_logs!';
  END IF;

  -- Reset second owner back to 'user' for subsequent tests
  UPDATE public.profiles SET role = 'user' WHERE id = '55555555-5555-5555-5555-555555555555';

  RAISE NOTICE 'TEST 3 PASSED: Unauthorized admin promotion blocked by caller check; authorized promotion succeeded and logged.';
END $$;

-- ============================================================================
-- TEST CASE 4: Listing Submission & Material Re-Approval Trigger
-- ============================================================================
DO $$
DECLARE
  v_listing_id uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_category_id integer;
  v_status text;
  v_rows_updated integer;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  -- Obtain valid category id
  SELECT id INTO v_category_id FROM public.categories LIMIT 1;
  IF v_category_id IS NULL THEN
    v_category_id := 1;
  END IF;

  -- 1. Owner creates a new listing (must start as 'pending')
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

  INSERT INTO public.listings (
    id, owner_id, category_id, title, slug, description,
    daily_price, security_deposit, condition, status, area, city, state, min_rental_days, max_rental_days, cancellation_policy, primary_image_url
  )
  VALUES (
    v_listing_id, '22222222-2222-2222-2222-222222222222', v_category_id,
    'Sony FX3 Cinema Camera Kit', 'sony-fx3-cinema-kit-test',
    'Full frame 4K 120p professional cinema camera with 24-70mm GM lens.',
    2500, 10000, 'Like New', 'pending', 'Sector 29', 'Gurugram', 'Haryana', 1, 30, 'Free cancellation up to 24h', 'https://images.rentit.in/fx3.jpg'
  );

  SELECT status INTO v_status FROM public.listings WHERE id = v_listing_id;
  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'TEST 4 FAILED: New listing did not default to "pending", found "%"', v_status;
  END IF;

  -- 2. Negative test: Owner self-approval
  -- Accepts either an explicit trigger permission exception OR an RLS-filtered 0-row update.
  -- MUST FAIL if the listing becomes approved!
  v_rows_updated := 0;
  BEGIN
    UPDATE public.listings SET status = 'approved' WHERE id = v_listing_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION
    WHEN OTHERS THEN
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'unauthorized|only administrators|permission denied|row-level security' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 4 FAILED: Unexpected error during self-approval attempt: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  -- Verify in privileged context that listing is NOT approved
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT status INTO v_status FROM public.listings WHERE id = v_listing_id;
  IF v_status = 'approved' THEN
    RAISE EXCEPTION 'TEST 4 FAILED: Listing was successfully self-approved by owner without admin intervention!';
  END IF;

  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'TEST 4 FAILED: Listing status corrupted during self-approval attempt: found "%"', v_status;
  END IF;

  -- 3. Admin approves listing
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';
  UPDATE public.listings SET status = 'approved' WHERE id = v_listing_id;

  SELECT status INTO v_status FROM public.listings WHERE id = v_listing_id;
  IF v_status <> 'approved' THEN
    RAISE EXCEPTION 'TEST 4 FAILED: Admin approval did not set status to "approved"';
  END IF;

  -- 4. Owner modifies customer-visible material field (area location) -> MUST revert to pending
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
  UPDATE public.listings SET area = 'Cyber City' WHERE id = v_listing_id;

  SELECT status INTO v_status FROM public.listings WHERE id = v_listing_id;
  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'TEST 4 FAILED: Location modification failed to revert approved listing to pending!';
  END IF;

  -- Re-approve for next tests
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';
  UPDATE public.listings SET status = 'approved' WHERE id = v_listing_id;

  RAISE NOTICE 'TEST 4 PASSED: Listing owner self-approval blocked (permission error or 0-row update); material changes trigger re-approval.';
END $$;

-- ============================================================================
-- TEST CASE 5: Image Reassignment Dual-Listing Re-Approval
-- ============================================================================
DO $$
DECLARE
  v_listing_1 uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_listing_2 uuid := 'a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2';
  v_image_id uuid := 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  v_category_id integer;
  v_status_1 text;
  v_status_2 text;
BEGIN
  SELECT id INTO v_category_id FROM public.categories LIMIT 1;
  IF v_category_id IS NULL THEN
    v_category_id := 1;
  END IF;

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

  INSERT INTO public.listings (
    id, owner_id, category_id, title, slug, description,
    daily_price, security_deposit, condition, status, area, primary_image_url
  )
  VALUES (
    v_listing_2, '22222222-2222-2222-2222-222222222222', v_category_id,
    'Canon R5 Mirrorless Camera', 'canon-r5-test',
    '8K RAW mirrorless camera with RF 28-70mm f/2 lens.',
    3000, 15000, 'Like New', 'pending', 'DLF Phase 5', 'https://images.rentit.in/r5.jpg'
  );

  -- Admin approves listing 2
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';
  UPDATE public.listings SET status = 'approved' WHERE id IN (v_listing_1, v_listing_2);

  -- Owner uploads image to listing 1
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
  INSERT INTO public.listing_images (id, listing_id, image_url, alt_text, display_order)
  VALUES (v_image_id, v_listing_1, 'https://images.rentit.in/fx3-side.jpg', 'Side profile', 1);

  -- Re-approve listing 1
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';
  UPDATE public.listings SET status = 'approved' WHERE id = v_listing_1;

  -- Owner moves image from listing 1 to listing 2
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';
  UPDATE public.listing_images SET listing_id = v_listing_2 WHERE id = v_image_id;

  SELECT status INTO v_status_1 FROM public.listings WHERE id = v_listing_1;
  SELECT status INTO v_status_2 FROM public.listings WHERE id = v_listing_2;

  IF v_status_1 <> 'pending' OR v_status_2 <> 'pending' THEN
    RAISE EXCEPTION 'TEST 5 FAILED: Moving image failed to revert BOTH listings to pending! (listing1: %, listing2: %)', v_status_1, v_status_2;
  END IF;

  -- Re-approve for subsequent tests
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';
  UPDATE public.listings SET status = 'approved' WHERE id IN (v_listing_1, v_listing_2);

  RAISE NOTICE 'TEST 5 PASSED: Image moves between listings properly revert BOTH parent listings to pending.';
END $$;

-- ============================================================================
-- TEST CASE 6: Booking Creation & Min Platform Fee + Delivery Fee Calculation
-- ============================================================================
DO $$
DECLARE
  v_booking_id uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  v_booking public.bookings%ROWTYPE;
BEGIN
  -- Deterministically configure platform settings before Test 6 pricing calculations
  -- (ensures test does not assume existing database state)
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  INSERT INTO public.platform_settings (key, value, description, is_public)
  VALUES
    ('platform_commission', '{"percentage": 10, "min_fee_inr": 49, "type": "percentage"}'::jsonb, 'Test commission', true),
    ('handover_delivery_fee', '{"standard_delivery_fee_inr": 199, "currency": "INR"}'::jsonb, 'Test delivery fee', true)
  ON CONFLICT (key) DO UPDATE SET
    value = EXCLUDED.value,
    is_public = EXCLUDED.is_public;

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  -- Renter creates booking with delivery method and client-tampered parameters
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount,
    handover_method
  )
  VALUES (
    v_booking_id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', -- Tampered owner_id
    CURRENT_DATE + INTERVAL '2 days', CURRENT_DATE + INTERVAL '4 days', -- 3 rental days
    1, 1, 1, 0, 0, 1, -- Tampered rates/amounts
    'delivery'
  );

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_booking_id;

  -- 1. Verify owner_id was securely derived from listing
  IF v_booking.owner_id <> '22222222-2222-2222-2222-222222222222' THEN
    RAISE EXCEPTION 'TEST 6 FAILED: owner_id was not derived correctly from listing. Found: %', v_booking.owner_id;
  END IF;

  -- 2. Verify pricing calculations:
  -- 3 days @ 2500/day = 7500 rental_amount
  -- 10% platform fee = 750 (>= min_fee_inr 49)
  -- Security deposit = 10000
  -- Handover delivery fee read dynamically from platform_settings = 199
  -- Total = 7500 + 750 + 10000 + 199 = 18449
  IF v_booking.rental_amount <> 7500 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: Expected rental_amount 7500, found %', v_booking.rental_amount;
  END IF;

  IF v_booking.platform_fee <> 750 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: Expected platform_fee 750, found %', v_booking.platform_fee;
  END IF;

  IF v_booking.delivery_fee <> 199 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: Expected delivery_fee 199 from platform settings, found %', v_booking.delivery_fee;
  END IF;

  IF v_booking.total_amount <> 18449 THEN
    RAISE EXCEPTION 'TEST 6 FAILED: Expected total_amount 18449, found %', v_booking.total_amount;
  END IF;

  RAISE NOTICE 'TEST 6 PASSED: Trusted pricing with dynamic delivery fee and platform fee correctly derived.';
END $$;

-- ============================================================================
-- TEST CASE 7: Booking Cancellation & Terminal Immutability
-- ============================================================================
DO $$
DECLARE
  v_booking_id uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  v_rows_updated integer;
  v_notes text;
  v_status text;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  -- 1. Renter cancels booking
  UPDATE public.bookings
  SET status = 'cancelled', cancellation_reason = 'Plans changed'
  WHERE id = v_booking_id;

  SELECT status INTO v_status FROM public.bookings WHERE id = v_booking_id;
  IF v_status <> 'cancelled' THEN
    RAISE EXCEPTION 'TEST 7 FAILED: Booking status was not updated to cancelled.';
  END IF;

  -- 2. Negative test: Participant attempts to update handover_notes on cancelled booking
  -- Supports either an expected trigger/permission exception OR an RLS-filtered 0-row update
  v_rows_updated := 0;
  BEGIN
    UPDATE public.bookings
    SET handover_notes = 'Trying to modify cancelled booking'
    WHERE id = v_booking_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION
    WHEN OTHERS THEN
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'terminal status|cannot modify|contract|permission denied|row-level security' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 7 FAILED: Unexpected error modifying cancelled booking: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  -- Switch to privileged verification context and confirm notes remain unchanged
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT handover_notes, status INTO v_notes, v_status FROM public.bookings WHERE id = v_booking_id;
  IF v_status <> 'cancelled' THEN
    RAISE EXCEPTION 'TEST 7 FAILED: Booking status changed from cancelled to "%"!', v_status;
  END IF;

  IF v_notes IS NOT NULL THEN
    RAISE EXCEPTION 'TEST 7 FAILED: handover_notes modified on cancelled booking! Found: "%"', v_notes;
  END IF;

  -- 3. Negative test: Participant attempts to revive cancelled booking
  -- Supports either an expected trigger/permission exception OR an RLS-filtered 0-row update
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  v_rows_updated := 0;
  BEGIN
    UPDATE public.bookings
    SET status = 'accepted'
    WHERE id = v_booking_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION
    WHEN OTHERS THEN
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'terminal status|cannot modify|transition|permission denied|row-level security' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 7 FAILED: Unexpected error reviving cancelled booking: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  -- Switch to privileged verification context and confirm status remains cancelled
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT status INTO v_status FROM public.bookings WHERE id = v_booking_id;
  IF v_status <> 'cancelled' THEN
    RAISE EXCEPTION 'TEST 7 FAILED: Cancelled booking was revived to "%"!', v_status;
  END IF;

  RAISE NOTICE 'TEST 7 PASSED: Terminal immutability strictly enforced on cancelled bookings (permission error or 0-row update); status and notes verified unchanged.';
END $$;

-- ============================================================================
-- TEST CASE 8: Universal Pending Payment & Token Stripping
-- ============================================================================
DO $$
DECLARE
  v_booking_id_2 uuid := 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  v_payment_id uuid := 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  v_payment public.payments%ROWTYPE;
BEGIN
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  -- Create second active booking for payment testing
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  )
  VALUES (
    v_booking_id_2, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222',
    CURRENT_DATE + INTERVAL '10 days', CURRENT_DATE + INTERVAL '11 days',
    2, 2500, 5000, 500, 10000, 15500, 'pickup'
  );

  -- Renter attempts to insert payment with client-provided captured status, fake tokens, and injected metadata
  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, status, gateway_payment_id, gateway_signature, payment_method, metadata
  )
  VALUES (
    v_payment_id, v_booking_id_2, '11111111-1111-1111-1111-111111111111',
    1, 'captured', 'fake_pay_token', 'fake_sig', 'card', '{"status": "captured", "fake_param": 123}'::jsonb
  );

  SELECT * INTO v_payment FROM public.payments WHERE id = v_payment_id;

  -- 1. Status MUST be forced to pending
  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'TEST 8 FAILED: Payment status was not forced to "pending", found "%"', v_payment.status;
  END IF;

  -- 2. Client gateway tokens MUST be stripped
  IF v_payment.gateway_payment_id IS NOT NULL OR v_payment.gateway_order_id IS NOT NULL OR v_payment.gateway_signature IS NOT NULL THEN
    RAISE EXCEPTION 'TEST 8 FAILED: Client gateway tokens were not stripped on insertion!';
  END IF;

  -- 3. Payment method MUST be cleared
  IF v_payment.payment_method IS NOT NULL THEN
    RAISE EXCEPTION 'TEST 8 FAILED: Client payment_method was not cleared on insertion!';
  END IF;

  -- 4. Injected metadata keys MUST be sanitized
  IF v_payment.metadata->'custom' ? 'status' THEN
    RAISE EXCEPTION 'TEST 8 FAILED: Client injected status key was not stripped from metadata!';
  END IF;

  -- 5. Trusted amount derived from booking
  IF v_payment.amount <> 15500 THEN
    RAISE EXCEPTION 'TEST 8 FAILED: Expected trusted amount 15500 from booking, found %', v_payment.amount;
  END IF;

  RAISE NOTICE 'TEST 8 PASSED: Payment initiation strictly forces pending status, strips tokens, and sanitizes metadata.';
END $$;

-- ============================================================================
-- TEST CASE 9: Direct Capture Update Blocked Across All Roles
--
-- ARCHITECTURAL NOTICE ON DATABASE ROLES VS JWT CLAIMS:
-- Executing `SET LOCAL ROLE postgres` with `request.jwt.claims = '{"role": "service_role"}'`
-- runs with PostgreSQL superuser privileges (bypassing table-level RLS and grants),
-- while setting mock Supabase JWT claims read by public.is_admin().
-- In production, requests using the service-role key connect as the dedicated
-- PostgreSQL database role `service_role` (a non-superuser with BYPASSRLS attribute).
-- This test verifies that direct updates to 'captured' are blocked even for superusers
-- and service_role contexts, as well as authenticated admins.
-- ============================================================================
DO $$
DECLARE
  v_payment_id uuid := 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  v_blocked boolean;
  v_status text;
  v_err_msg text;
  v_sqlstate text;
  v_has_service_role boolean;
BEGIN
  -- 1. Test direct UPDATE via postgres superuser + service_role claims
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  v_blocked := false;
  BEGIN
    UPDATE public.payments
    SET status = 'captured', paid_at = now()
    WHERE id = v_payment_id;
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'security violation|verify_payment_webhook|only be marked as captured' THEN
        RAISE EXCEPTION 'TEST 9 FAILED: Unexpected error message during direct capture update: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 9 FAILED: Direct update to captured by service_role succeeded without internal transaction signal!';
  END IF;

  -- 2. Test direct UPDATE via authenticated admin
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

  v_blocked := false;
  BEGIN
    UPDATE public.payments
    SET status = 'captured', paid_at = now()
    WHERE id = v_payment_id;
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'security violation|verify_payment_webhook|only be marked as captured' THEN
        RAISE EXCEPTION 'TEST 9 FAILED: Unexpected error message during admin direct capture update: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 9 FAILED: Direct update to captured by admin succeeded without internal transaction signal!';
  END IF;

  -- 3. Dedicated test using actual service_role database role (if present in PostgreSQL catalog)
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') INTO v_has_service_role;
  IF v_has_service_role THEN
    SET LOCAL ROLE service_role;
    v_blocked := false;
    BEGIN
      UPDATE public.payments
      SET status = 'captured', paid_at = now()
      WHERE id = v_payment_id;
    EXCEPTION
      WHEN OTHERS THEN
        v_blocked := true;
        v_err_msg := SQLERRM;
        v_sqlstate := SQLSTATE;
        -- Explicitly verify rejection comes from the security trigger rather than an unrelated database error
        IF v_err_msg !~* 'security violation|verify_payment_webhook|only be marked as captured' AND v_sqlstate <> '42501' THEN
          RAISE EXCEPTION 'TEST 9 FAILED: Unexpected error under actual service_role role: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
        END IF;
    END;

    IF NOT v_blocked THEN
      RAISE EXCEPTION 'TEST 9 FAILED: Actual service_role database role was able to directly capture payment!';
    END IF;
  END IF;

  -- Verify payment status is still pending
  SET LOCAL ROLE postgres;
  SELECT status INTO v_status FROM public.payments WHERE id = v_payment_id;
  IF v_status <> 'pending' THEN
    RAISE EXCEPTION 'TEST 9 FAILED: Payment status changed to "%" despite updates being blocked!', v_status;
  END IF;

  RAISE NOTICE 'TEST 9 PASSED: Direct update to captured strictly blocked across all roles (postgres, service_role, admin) without verify_payment_webhook signal.';
END $$;

-- ============================================================================
-- TEST CASE 10: Sequential Webhook Idempotency & Row Locking Test (Single Session)
--
-- ARCHITECTURAL NOTICE ON CONCURRENCY & TRANSACTION ISOLATION:
-- A single SQL session executing in a single client connection cannot simulate
-- simultaneous competing transactions for SELECT ... FOR UPDATE.
-- In PostgreSQL, row locks are acquired against *other concurrent transactions*.
-- Within a single connection, statements execute sequentially.
-- This test verifies sequential idempotency and transaction-level signal handling.
-- For multi-session concurrency testing across parallel database connections,
-- refer to the companion script: supabase/tests/002_concurrency_procedure.sql
-- ============================================================================
DO $$
DECLARE
  v_payment_id uuid := 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  v_success boolean;
  v_status text;
  v_blocked boolean;
  v_err_msg text;
  v_sqlstate text;
  v_has_service_role boolean;
BEGIN
  -- Use actual service_role database role if available, otherwise postgres with JWT claim
  SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') INTO v_has_service_role;
  IF v_has_service_role THEN
    SET LOCAL ROLE service_role;
  ELSE
    SET LOCAL ROLE postgres;
    SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
  END IF;

  -- 1. Initial webhook capture (acquires SELECT ... FOR UPDATE row lock)
  SELECT public.verify_payment_webhook(
    v_payment_id,
    'pay_rzp_live_test_12345678',
    'sig_rzp_live_test_abcdef987654',
    'upi'
  ) INTO v_success;

  IF NOT v_success THEN
    RAISE EXCEPTION 'TEST 10 FAILED: verify_payment_webhook returned false on initial delivery.';
  END IF;

  SELECT status INTO v_status FROM public.payments WHERE id = v_payment_id;
  IF v_status <> 'captured' THEN
    RAISE EXCEPTION 'TEST 10 FAILED: Expected status "captured", found "%"', v_status;
  END IF;

  -- 2. Duplicate delivery with identical transaction ID (idempotency verification)
  SELECT public.verify_payment_webhook(
    v_payment_id,
    'pay_rzp_live_test_12345678',
    'sig_rzp_live_test_abcdef987654',
    'upi'
  ) INTO v_success;

  IF NOT v_success THEN
    RAISE EXCEPTION 'TEST 10 FAILED: Duplicate webhook delivery failed to return true!';
  END IF;

  -- 3. Negative test: Conflicting transaction ID on already captured payment MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.verify_payment_webhook(
      v_payment_id,
      'pay_rzp_conflicting_fraudulent_id',
      'sig_rzp_live_test_abcdef987654',
      'upi'
    );
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'conflict|already captured with a different transaction id' THEN
        RAISE EXCEPTION 'TEST 10 FAILED: Unexpected error message for conflicting payment transaction: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 10 FAILED: Conflicting transaction ID on captured payment was not rejected!';
  END IF;

  RAISE NOTICE 'TEST 10 PASSED: Webhook captured payment under row lock; duplicate delivery handled idempotently; conflicting transaction ID rejected.';
END $$;

-- ============================================================================
-- TEST CASE 11: Authorized Admin Payment Refund & Audit Logging
-- ============================================================================
DO $$
DECLARE
  v_payment_id uuid := 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  v_status text;
  v_log_count integer;
  v_blocked boolean;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  -- 1. Negative test: Non-admin attempts to process payment refund
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "44444444-4444-4444-4444-444444444444", "role": "authenticated"}';

  v_blocked := false;
  BEGIN
    PERFORM public.admin_process_payment_refund(v_payment_id, 'Unauthorized refund attempt');
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'permission denied|access denied|only administrators' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 11 FAILED: Unexpected error during unauthorized refund call: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 11 FAILED: Non-admin was allowed to execute admin_process_payment_refund!';
  END IF;

  -- 2. Positive test: Authorized admin processes refund
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

  PERFORM public.admin_process_payment_refund(v_payment_id, 'Customer cancellation within 24h window');

  SELECT status INTO v_status FROM public.payments WHERE id = v_payment_id;
  IF v_status <> 'refunded' THEN
    RAISE EXCEPTION 'TEST 11 FAILED: Expected status "refunded", found "%"', v_status;
  END IF;

  -- 3. Verify audit trail recording
  SELECT COUNT(*) INTO v_log_count
  FROM public.admin_activity_logs
  WHERE action = 'admin.payment_refunded' AND entity_id = v_payment_id::text;

  IF v_log_count < 1 THEN
    RAISE EXCEPTION 'TEST 11 FAILED: Refund was not recorded in admin_activity_logs!';
  END IF;

  RAISE NOTICE 'TEST 11 PASSED: Admin payment refund succeeded and action recorded to audit trail; non-admin blocked.';
END $$;

-- ============================================================================
-- TEST CASE 12: Platform Settings Privacy & Visibility Separation
-- ============================================================================
DO $$
DECLARE
  v_public_count integer;
  v_total_count integer;
  v_blocked boolean;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  -- Insert a sensitive internal setting
  INSERT INTO public.platform_settings (key, value, description, is_public)
  VALUES ('internal_payout_gateway_secret', '{"secret": "sec_live_xyz999"}'::jsonb, 'Internal payout API secret', false)
  ON CONFLICT (key) DO UPDATE SET is_public = false;

  -- 1. Anonymous user check: Sensitive internal setting MUST NOT be visible
  SET LOCAL ROLE anon;
  SET LOCAL "request.jwt.claims" = '{"role": "anon"}';

  SELECT COUNT(*) INTO v_public_count
  FROM public.platform_settings
  WHERE key = 'internal_payout_gateway_secret';

  IF v_public_count <> 0 THEN
    RAISE EXCEPTION 'TEST 12 FAILED: Anonymous user was able to read sensitive internal platform setting!';
  END IF;

  -- 2. Authenticated non-admin check: Sensitive internal setting MUST NOT be visible
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  SELECT COUNT(*) INTO v_public_count
  FROM public.platform_settings
  WHERE key = 'internal_payout_gateway_secret';

  IF v_public_count <> 0 THEN
    RAISE EXCEPTION 'TEST 12 FAILED: Ordinary authenticated user was able to read sensitive internal platform setting!';
  END IF;

  -- 3. Negative test: Ordinary user attempts to modify or insert platform settings
  v_blocked := false;
  BEGIN
    INSERT INTO public.platform_settings (key, value, description, is_public)
    VALUES ('malicious_setting', '"hacked"'::jsonb, 'Test setting', true);
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'permission denied|row-level security' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 12 FAILED: Unexpected error inserting platform setting: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 12 FAILED: Ordinary user was able to insert into platform_settings!';
  END IF;

  -- 4. Admin check: Admin MUST be able to query internal settings
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

  SELECT COUNT(*) INTO v_total_count
  FROM public.platform_settings
  WHERE key = 'internal_payout_gateway_secret';

  IF v_total_count <> 1 THEN
    RAISE EXCEPTION 'TEST 12 FAILED: Admin was unable to read internal platform setting!';
  END IF;

  RAISE NOTICE 'TEST 12 PASSED: Platform settings privacy verified (internal settings hidden from anon and ordinary users).';
END $$;

-- ============================================================================
-- TEST CASE 13: Listing Ownership Immutability & Audited Admin Transfer
-- ============================================================================
DO $$
DECLARE
  v_listing_id uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  v_new_owner_id uuid := '55555555-5555-5555-5555-555555555555';
  v_curr_owner uuid;
  v_log_count integer;
  v_blocked boolean;
  v_rows_updated integer;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  -- 1. Owner attempts direct ownership transfer
  -- Must handle BOTH permission/trigger errors and zero-row RLS updates.
  -- Must fail if owner_id changes!
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

  v_rows_updated := 0;
  BEGIN
    UPDATE public.listings SET owner_id = v_new_owner_id WHERE id = v_listing_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION
    WHEN OTHERS THEN
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'security violation|ownership|only be transferred|row-level security|permission denied' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 13 FAILED: Unexpected error during direct ownership change attempt: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  -- Switch to privileged context to verify owner_id is unchanged
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT owner_id INTO v_curr_owner FROM public.listings WHERE id = v_listing_id;
  IF v_curr_owner <> '22222222-2222-2222-2222-222222222222' THEN
    RAISE EXCEPTION 'TEST 13 FAILED: Listing owner_id was changed via direct UPDATE! Found: %', v_curr_owner;
  END IF;

  -- 2. Non-admin caller attempts to execute admin_transfer_listing_ownership (MUST FAIL)
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}';

  v_blocked := false;
  BEGIN
    PERFORM public.admin_transfer_listing_ownership(v_listing_id, v_new_owner_id, 'Unauthorized transfer attempt');
  EXCEPTION
    WHEN OTHERS THEN
      v_blocked := true;
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'permission denied|access denied|only administrators' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 13 FAILED: Unexpected error during non-admin transfer procedure call: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 13 FAILED: Non-admin caller was allowed to execute admin_transfer_listing_ownership!';
  END IF;

  -- 3. Admin executes authorized transfer procedure (MUST SUCCEED)
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';

  PERFORM public.admin_transfer_listing_ownership(v_listing_id, v_new_owner_id, 'Legal transfer of business equipment asset');

  SELECT owner_id INTO v_curr_owner FROM public.listings WHERE id = v_listing_id;
  IF v_curr_owner <> v_new_owner_id THEN
    RAISE EXCEPTION 'TEST 13 FAILED: Listing owner_id was not updated to new owner via admin procedure! Found: %', v_curr_owner;
  END IF;

  -- 4. Verify audit trail record exists
  SELECT COUNT(*) INTO v_log_count
  FROM public.admin_activity_logs
  WHERE action = 'admin.listing_ownership_transferred' AND entity_id = v_listing_id::text;

  IF v_log_count < 1 THEN
    RAISE EXCEPTION 'TEST 13 FAILED: Ownership transfer was not logged in admin_activity_logs!';
  END IF;

  RAISE NOTICE 'TEST 13 PASSED: Direct ownership transfer blocked (permission error or 0-row update); administrative transfer succeeded with audit log.';
END $$;

-- ============================================================================
-- TEST CASE 14: Handover Method Post-Creation Modification Blocked
-- ============================================================================
DO $$
DECLARE
  v_booking_id_2 uuid := 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  v_rows_updated integer;
  v_handover text;
  v_daily_rate numeric;
  v_err_msg text;
  v_sqlstate text;
BEGIN
  -- 1. Attempt to modify handover_method from 'pickup' to 'delivery' after creation
  -- Supports either an expected trigger/permission exception OR an RLS-filtered 0-row update
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  v_rows_updated := 0;
  BEGIN
    UPDATE public.bookings
    SET handover_method = 'delivery'
    WHERE id = v_booking_id_2;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION
    WHEN OTHERS THEN
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'contract violation|booking contract parameters|permission denied|row-level security' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 14 FAILED: Unexpected error modifying handover_method: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  -- Switch to privileged verification context and confirm original value remains unchanged
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT handover_method INTO v_handover FROM public.bookings WHERE id = v_booking_id_2;
  IF v_handover <> 'pickup' THEN
    RAISE EXCEPTION 'TEST 14 FAILED: handover_method was altered to "%"! (expected "pickup")', v_handover;
  END IF;

  -- 2. Attempt to modify contract pricing parameters (daily_rate) after creation
  -- Supports either an expected trigger/permission exception OR an RLS-filtered 0-row update
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  v_rows_updated := 0;
  BEGIN
    UPDATE public.bookings
    SET daily_rate = 100
    WHERE id = v_booking_id_2;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
  EXCEPTION
    WHEN OTHERS THEN
      v_err_msg := SQLERRM;
      v_sqlstate := SQLSTATE;
      IF v_err_msg !~* 'contract violation|booking contract parameters|permission denied|row-level security' AND v_sqlstate <> '42501' THEN
        RAISE EXCEPTION 'TEST 14 FAILED: Unexpected error modifying daily_rate: % (SQLSTATE: %)', v_err_msg, v_sqlstate;
      END IF;
  END;

  -- Switch to privileged verification context and confirm original value remains unchanged
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  SELECT daily_rate INTO v_daily_rate FROM public.bookings WHERE id = v_booking_id_2;
  IF v_daily_rate <> 2500 THEN
    RAISE EXCEPTION 'TEST 14 FAILED: daily_rate was altered to %! (expected 2500)', v_daily_rate;
  END IF;

  RAISE NOTICE 'TEST 14 PASSED: Handover method and pricing contract parameters strictly protected (permission error or 0-row update); original values verified unchanged.';
END $$;

-- ============================================================================
-- TEST CASE 15: Minimum Platform Fee (min_fee_inr) Enforcement
-- ============================================================================
DO $$
DECLARE
  v_cheap_listing_id uuid := 'eeeeeeee-1111-1111-1111-eeeeeeeeeeee';
  v_cheap_booking_id uuid := 'eeeeeeee-2222-2222-2222-eeeeeeeeeeee';
  v_category_id integer;
  v_booking public.bookings%ROWTYPE;
BEGIN
  SELECT id INTO v_category_id FROM public.categories LIMIT 1;
  IF v_category_id IS NULL THEN
    v_category_id := 1;
  END IF;

  -- Deterministically configure platform commission settings before Test 15 min fee clamping
  -- (ensures test does not assume existing database state)
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  INSERT INTO public.platform_settings (key, value, description, is_public)
  VALUES
    ('platform_commission', '{"percentage": 10, "min_fee_inr": 49, "type": "percentage"}'::jsonb, 'Test commission', true)
  ON CONFLICT (key) DO UPDATE SET
    value = EXCLUDED.value,
    is_public = EXCLUDED.is_public;

  -- 1. Create listing with daily_price = 200 INR
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "55555555-5555-5555-5555-555555555555", "role": "authenticated"}';

  INSERT INTO public.listings (
    id, owner_id, category_id, title, slug, description,
    daily_price, security_deposit, condition, status, area, primary_image_url
  )
  VALUES (
    v_cheap_listing_id, '55555555-5555-5555-5555-555555555555', v_category_id,
    'Budget SD Card 128GB', 'budget-sd-card-128gb-test',
    'Fast V90 SD card for professional backup recording.',
    200, 500, 'Like New', 'pending', 'Sector 29', 'https://images.rentit.in/sd.jpg'
  );

  -- Admin approves listing
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "33333333-3333-3333-3333-333333333333", "role": "authenticated"}';
  UPDATE public.listings SET status = 'approved' WHERE id = v_cheap_listing_id;

  -- 2. Renter books 1 day @ 200 INR (10% = 20 INR, which is below min_fee_inr 49)
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';

  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  )
  VALUES (
    v_cheap_booking_id, v_cheap_listing_id,
    '11111111-1111-1111-1111-111111111111', '55555555-5555-5555-5555-555555555555',
    CURRENT_DATE + INTERVAL '20 days', CURRENT_DATE + INTERVAL '20 days',
    1, 200, 200, 0, 500, 700, 'pickup'
  );

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_cheap_booking_id;

  -- 10% of 200 is 20, but min_fee_inr in platform_settings is 49 -> platform_fee must be clamped to 49
  IF v_booking.platform_fee <> 49 THEN
    RAISE EXCEPTION 'TEST 15 FAILED: Expected min platform_fee 49, found %', v_booking.platform_fee;
  END IF;

  -- Total = 200 (rental) + 49 (platform_fee) + 500 (deposit) = 749
  IF v_booking.total_amount <> 749 THEN
    RAISE EXCEPTION 'TEST 15 FAILED: Expected total_amount 749, found %', v_booking.total_amount;
  END IF;

  RAISE NOTICE 'TEST 15 PASSED: Minimum platform fee (min_fee_inr = 49) properly applied for low-value bookings.';
END $$;

-- ============================================================================
-- CLEANUP & TEARDOWN:
-- Always roll back the transaction so that no test rows persist in the database.
-- ============================================================================
ROLLBACK;

\echo '============================================================='
\echo 'ALL 15 SECURITY TEST CASES VERIFIED CLEANLY!'
\echo '============================================================='
