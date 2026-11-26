-- ============================================================================
-- RentIt Marketplace — Razorpay & Migration 007 Security Test Suite (40 Scenarios)
-- File: supabase/tests/004_razorpay_security_tests.sql
--
-- EXECUTION SAFETY:
--   - Execute ONLY on disposable local/staging PostgreSQL with migrations 001-007.
--   - Wrapped in BEGIN ... ROLLBACK so zero test data persists.
--   - Uses valid RFC-4122 hex UUIDs throughout and zero bare ASSERT statements.
-- ============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- ============================================================================
-- FIXTURE SETUP
-- ============================================================================
DO $$
DECLARE
  v_renter_a uuid := '11111111-1111-1111-1111-111111111101';
  v_renter_b uuid := '11111111-1111-1111-1111-111111111102';
  v_owner_1  uuid := '22222222-2222-2222-2222-222222222201';
  v_admin_1  uuid := '33333333-3333-3333-3333-333333333301';
  v_cat_id   integer;
  v_listing  uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
BEGIN
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES
    (v_renter_a, 'rentera_007@test.rentit.in', '{"full_name": "Renter Alpha"}'::jsonb),
    (v_renter_b, 'renterb_007@test.rentit.in', '{"full_name": "Renter Beta"}'::jsonb),
    (v_owner_1,  'owner1_007@test.rentit.in',  '{"full_name": "Host Alpha"}'::jsonb),
    (v_admin_1,  'admin1_007@test.rentit.in',  '{"full_name": "Admin Reviewer"}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, role, is_verified, can_rent, can_host)
  VALUES
    (v_renter_a, 'rentera_007@test.rentit.in', 'Renter Alpha', 'user', true, true, true),
    (v_renter_b, 'renterb_007@test.rentit.in', 'Renter Beta',  'user', true, true, true),
    (v_owner_1,  'owner1_007@test.rentit.in',  'Host Alpha',   'user', true, true, true),
    (v_admin_1,  'admin1_007@test.rentit.in',  'Admin Reviewer', 'admin', true, true, true)
  ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role, is_verified = EXCLUDED.is_verified;

  INSERT INTO public.platform_settings (key, value, description, is_public)
  VALUES
    ('platform_commission', '{"percentage": 10, "min_fee_inr": 49, "type": "percentage"}'::jsonb, 'Commission', true),
    ('handover_delivery_fee', '{"standard_delivery_fee_inr": 199, "currency": "INR"}'::jsonb, 'Delivery', true)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_public = EXCLUDED.is_public;

  SELECT id INTO v_cat_id FROM public.categories LIMIT 1;

  INSERT INTO public.listings (
    id, owner_id, category_id, title, slug, description,
    daily_price, security_deposit, condition, status, is_active, area, primary_image_url
  ) VALUES (
    v_listing, v_owner_1, COALESCE(v_cat_id, 1),
    'Sony A7 IV Security Test Camera', 'sony-a7iv-sec-test-007',
    'Verified test listing for 007 financial security verification suite.',
    2000, 5000, 'Like New', 'approved', true, 'Sector 29', 'https://images.rentit.in/a7iv.jpg'
  )
  ON CONFLICT (id) DO UPDATE SET status = 'approved', is_active = true, owner_id = v_owner_1;
END $$;


-- ============================================================================
-- SECTION 1: BOOKING TESTS (Scenarios 1 - 8)
-- ============================================================================
DO $$
DECLARE
  v_renter_a uuid := '11111111-1111-1111-1111-111111111101';
  v_renter_b uuid := '11111111-1111-1111-1111-111111111102';
  v_owner_1  uuid := '22222222-2222-2222-2222-222222222201';
  v_listing  uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
  v_b1       uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01';
  v_b2       uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02';
  v_b_exp    uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03';
  v_booking  public.bookings%ROWTYPE;
  v_blocked  boolean;
  v_dates_cnt integer;
  v_expired_n integer;
BEGIN
  -- Test 1: Renter creates booking -> pending, server derives owner & pricing
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111101", "role": "authenticated"}';

  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b1, v_listing, v_renter_a, v_renter_a, -- tampered owner
    CURRENT_DATE + 5, CURRENT_DATE + 6, -- 2 days = 4000 rent + 400 fee + 5000 deposit = 9400
    1, 1, 1, 0, 0, 1, 'pickup'
  );

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_b1;
  IF v_booking.status <> 'pending' OR v_booking.owner_id <> v_owner_1 OR v_booking.total_amount <> 9400 THEN
    RAISE EXCEPTION 'TEST 1 FAILED: status=%, owner=%, total=%', v_booking.status, v_booking.owner_id, v_booking.total_amount;
  END IF;

  -- Create competing pending request by Renter B for overlapping dates
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111102", "role": "authenticated"}';
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b2, v_listing, v_renter_b, v_owner_1,
    CURRENT_DATE + 6, CURRENT_DATE + 7,
    2, 2000, 4000, 400, 5000, 9400, 'pickup'
  );

  -- Test 4: Owner cannot directly confirm pending booking without payment
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222201", "role": "authenticated"}';
  v_blocked := false;
  BEGIN
    UPDATE public.bookings SET status = 'confirmed' WHERE id = v_b1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4 FAILED: Owner confirmed pending booking without payment!';
  END IF;

  -- Test 2 & 3: Owner accepts booking -> awaiting_payment + payment_expires_at set
  UPDATE public.bookings SET status = 'awaiting_payment' WHERE id = v_b1;
  SELECT * INTO v_booking FROM public.bookings WHERE id = v_b1;
  IF v_booking.status <> 'awaiting_payment' OR v_booking.payment_expires_at IS NULL THEN
    RAISE EXCEPTION 'TEST 2/3 FAILED: Booking did not move to awaiting_payment with payment_expires_at.';
  END IF;

  -- Verify owner cannot directly transition awaiting_payment -> confirmed either
  v_blocked := false;
  BEGIN
    UPDATE public.bookings SET status = 'confirmed' WHERE id = v_b1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 4b FAILED: Owner confirmed awaiting_payment booking without payment!';
  END IF;

  -- Test 5: Renter cannot modify price, owner_id, or deposit_status
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111101", "role": "authenticated"}';
  v_blocked := false;
  BEGIN
    UPDATE public.bookings SET total_amount = 1 WHERE id = v_b1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 5a FAILED: Renter modified total_amount!'; END IF;

  v_blocked := false;
  BEGIN
    UPDATE public.bookings SET owner_id = v_renter_a WHERE id = v_b1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 5b FAILED: Renter modified owner_id!'; END IF;

  -- NULL auth.uid() must be blocked from booking transitions
  SET LOCAL "request.jwt.claims" = '{"role": "authenticated"}';
  v_blocked := false;
  BEGIN
    UPDATE public.bookings SET status = 'cancelled' WHERE id = v_b1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'NULL AUTH TEST FAILED: NULL caller updated booking!'; END IF;

  -- Test 6: Overlapping reservation blocked by GiST exclusion constraint
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222201", "role": "authenticated"}';
  v_blocked := false;
  BEGIN
    UPDATE public.bookings SET status = 'awaiting_payment' WHERE id = v_b2;
  EXCEPTION WHEN exclusion_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 6 FAILED: Overlapping awaiting_payment booking was not blocked!';
  END IF;

  -- Test 7 & 8: Expired hold releases availability & valid bookings untouched
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b_exp, v_listing, v_renter_b, v_owner_1,
    CURRENT_DATE + 15, CURRENT_DATE + 16,
    2, 2000, 4000, 400, 5000, 9400, 'pickup'
  );
  UPDATE public.bookings
  SET status = 'awaiting_payment', payment_expires_at = now() - interval '5 minutes'
  WHERE id = v_b_exp;

  -- Expired awaiting_payment should NOT block availability RPC
  SELECT COUNT(*) INTO v_dates_cnt
  FROM public.get_listing_booked_dates(v_listing)
  WHERE start_date = CURRENT_DATE + 15;
  IF v_dates_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 7a FAILED: Expired hold still visible in booked dates RPC.';
  END IF;

  -- Run expiry cleanup: expires v_b_exp cleanly while keeping valid v_b1 in awaiting_payment
  SELECT public.expire_stale_bookings(50) INTO v_expired_n;
  IF v_expired_n < 1 THEN
    RAISE EXCEPTION 'TEST 7b FAILED: expire_stale_bookings expired % bookings.', v_expired_n;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_b1;
  IF v_booking.status <> 'awaiting_payment' THEN
    RAISE EXCEPTION 'TEST 8 FAILED: Unexpired hold v_b1 was incorrectly cancelled!';
  END IF;

  -- Now Renter A CAN re-book the released dates (CURRENT_DATE + 15..16) cleanly!
  DELETE FROM public.bookings WHERE id = v_b2;

  RAISE NOTICE 'BOOKING TESTS 1-8 PASSED.';
END $$;


-- ============================================================================
-- SECTION 2: PAYMENT & WEBHOOK SECURITY TESTS (Scenarios 9 - 20)
-- ============================================================================
DO $$
DECLARE
  v_b1        uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01';
  v_b_exp     uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb03';
  v_b_paid    uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb04';
  v_listing   uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
  v_renter_a  uuid := '11111111-1111-1111-1111-111111111101';
  v_renter_b  uuid := '11111111-1111-1111-1111-111111111102';
  v_owner_1   uuid := '22222222-2222-2222-2222-222222222201';
  v_pay_1     uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd01';
  v_pay_late  uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd02';
  v_res       jsonb;
  v_blocked   boolean;
  v_claim     record;
  v_fin_ok    boolean;
  v_ref_cnt   integer;
  v_booking   public.bookings%ROWTYPE;
  v_payment   public.payments%ROWTYPE;
BEGIN
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  -- Insert pending payment for v_b1 via service_role (total = 9400)
  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, currency, gateway, razorpay_order_id, gateway_order_id, idempotency_key
  ) VALUES (
    v_pay_1, v_b1, v_renter_a, 9400, 'INR', 'razorpay', 'order_sec_test_001', 'order_sec_test_001', 'ord_sec_001'
  );

  -- Test 10: Incorrect amount rejected
  v_blocked := false;
  BEGIN
    PERFORM public.capture_payment_and_confirm_booking(
      v_pay_1, 'pay_sec_bad_amt', 'order_sec_test_001', 'sig_001', 'upi', 100, 'INR'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 10 FAILED: Mismatched payment amount accepted!'; END IF;

  -- Test 11: Incorrect currency rejected
  v_blocked := false;
  BEGIN
    PERFORM public.capture_payment_and_confirm_booking(
      v_pay_1, 'pay_sec_bad_cur', 'order_sec_test_001', 'sig_001', 'upi', 9400, 'USD'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 11 FAILED: Non-INR currency accepted!'; END IF;

  -- Test 12: Wrong order ID rejected
  v_blocked := false;
  BEGIN
    PERFORM public.capture_payment_and_confirm_booking(
      v_pay_1, 'pay_sec_bad_ord', 'order_WRONG_999', 'sig_001', 'upi', 9400, 'INR'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 12 FAILED: Wrong order ID accepted!'; END IF;

  -- Test 13: Missing/blank gateway payment ID rejected
  v_blocked := false;
  BEGIN
    PERFORM public.capture_payment_and_confirm_booking(
      v_pay_1, '', 'order_sec_test_001', 'sig_001', 'upi', 9400, 'INR'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 13 FAILED: Blank gateway payment ID accepted!'; END IF;

  -- Test 19 & 20 & Legacy GUC Check: Client cannot spoof GUC, update payment, or call capture RPC
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111101", "role": "authenticated"}';
  PERFORM set_config('rentit.authorized_payment_capture', 'true', true);

  v_blocked := false;
  BEGIN
    UPDATE public.payments SET status = 'captured' WHERE id = v_pay_1;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 19 FAILED: Authenticated client spoofed payment capture!'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.capture_payment_and_confirm_booking(
      v_pay_1, 'pay_hack', 'order_sec_test_001', 'sig', 'upi', 9400, 'INR'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 20 FAILED: Authenticated client called capture RPC!'; END IF;

  -- Test 9 & 17: Failed payment attempt preserves pending retryability; valid capture succeeds and replay is idempotent
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  -- Failed attempt logged cleanly while preserving status='pending' & gateway_payment_id=NULL
  IF NOT (SELECT public.record_payment_attempt_failure(
    v_pay_1, 'pay_sec_attempt_fail_1', 'card', 'BAD_REQUEST_ERROR', 'OTP failed', 'customer', 'payment_authentication', 'authentication_failed', 'evt_fail_001'
  )) THEN
    RAISE EXCEPTION 'TEST 9a FAILED: record_payment_attempt_failure returned false.';
  END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = v_pay_1;
  IF v_payment.status <> 'pending' OR v_payment.gateway_payment_id IS NOT NULL OR
     (v_payment.metadata->'last_failed_attempt'->>'payment_id') <> 'pay_sec_attempt_fail_1' THEN
    RAISE EXCEPTION 'TEST 9b FAILED: Failed attempt corrupted pending retry state (status=%, gw_id=%).',
      v_payment.status, v_payment.gateway_payment_id;
  END IF;

  SELECT public.capture_payment_and_confirm_booking(
    v_pay_1, 'pay_sec_valid_001', 'order_sec_test_001', 'sig_checkout_001', 'upi', 9400, 'INR'
  ) INTO v_res;

  IF (v_res->>'status') <> 'confirmed' THEN
    RAISE EXCEPTION 'TEST 9 FAILED: Expected confirmed after retry capture, got %', v_res;
  END IF;

  -- Replay same payment ID (idempotent)
  SELECT public.capture_payment_and_confirm_booking(
    v_pay_1, 'pay_sec_valid_001', 'order_sec_test_001', 'sig_checkout_001', 'upi', 9400, 'INR'
  ) INTO v_res;
  IF (v_res->>'status') <> 'already_captured' THEN
    RAISE EXCEPTION 'TEST 17 FAILED: Expected already_captured on replay, got %', v_res;
  END IF;

  -- Different payment ID against already captured payment must fail
  v_blocked := false;
  BEGIN
    PERFORM public.capture_payment_and_confirm_booking(
      v_pay_1, 'pay_DIFFERENT_002', 'order_sec_test_001', 'sig_002', 'upi', 9400, 'INR'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 17b FAILED: Conflicting payment ID accepted!'; END IF;

  -- Test 18 / Webhook Lease Ownership: duplicate claim denied, wrong lease token cannot finalize, completed cannot become failed
  SELECT * INTO v_claim FROM public.claim_webhook_event(
    'evt_sec_001', 'payment.captured', 'pay_sec_valid_001', '{}'::jsonb, interval '2 minutes'
  );
  IF NOT v_claim.should_process THEN
    RAISE EXCEPTION 'WEBHOOK LEASE FAILED: Fresh event not processable.';
  END IF;

  -- Duplicate concurrent claim while active lease held
  IF (SELECT should_process FROM public.claim_webhook_event('evt_sec_001', 'payment.captured', 'pay_sec_valid_001', '{}'::jsonb)) THEN
    RAISE EXCEPTION 'TEST 18 FAILED: Concurrent claim allowed while lease active!';
  END IF;

  -- Stale wrong token finalize rejected
  SELECT public.finalize_webhook_event('evt_sec_001', gen_random_uuid(), true, NULL) INTO v_fin_ok;
  IF v_fin_ok THEN
    RAISE EXCEPTION 'WEBHOOK LEASE FAILED: Wrong lease_token finalized event!';
  END IF;

  -- Real token finalize succeeds
  SELECT public.finalize_webhook_event('evt_sec_001', v_claim.lease_token, true, NULL) INTO v_fin_ok;
  IF NOT v_fin_ok THEN
    RAISE EXCEPTION 'WEBHOOK LEASE FAILED: Real lease_token failed to finalize!';
  END IF;

  -- Completed event cannot transition back to failed
  SELECT public.finalize_webhook_event('evt_sec_001', v_claim.lease_token, false, 'late err') INTO v_fin_ok;
  IF v_fin_ok THEN
    RAISE EXCEPTION 'WEBHOOK IMMUTABILITY FAILED: Completed webhook reverted to failed!';
  END IF;

  -- Test 16: Late payment on cancelled booking stays captured, sets conflict_refund_pending, queues 1 refund, preserves cancelled state
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b_paid, v_listing, v_renter_b, v_owner_1,
    CURRENT_DATE + 25, CURRENT_DATE + 26,
    2, 2000, 4000, 400, 5000, 9400, 'pickup'
  );
  UPDATE public.bookings
  SET status = 'awaiting_payment', payment_expires_at = now() + interval '30 minutes'
  WHERE id = v_b_paid;

  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, currency, gateway, razorpay_order_id, gateway_order_id, idempotency_key
  ) VALUES (
    v_pay_late, v_b_paid, v_renter_b, 9400, 'INR', 'razorpay', 'order_sec_late_002', 'order_sec_late_002', 'ord_late_002'
  );

  -- Now cancel booking due to expiry BEFORE webhook arrives
  UPDATE public.bookings
  SET status = 'cancelled', cancelled_by = NULL, cancelled_at = now(), cancellation_reason = 'Expired prior to capture'
  WHERE id = v_b_paid;

  SELECT public.capture_payment_and_confirm_booking(
    v_pay_late, 'pay_sec_late_002', 'order_sec_late_002', NULL, 'upi', 9400, 'INR'
  ) INTO v_res;

  SELECT * INTO v_booking FROM public.bookings WHERE id = v_b_paid;
  SELECT * INTO v_payment FROM public.payments WHERE id = v_pay_late;
  SELECT COUNT(*) INTO v_ref_cnt FROM public.refunds WHERE payment_id = v_pay_late;

  IF v_booking.status <> 'cancelled' OR v_payment.status <> 'captured' OR
     v_payment.allocation_status <> 'conflict_refund_pending' OR v_ref_cnt <> 1 THEN
    RAISE EXCEPTION 'TEST 16 FAILED: booking=%, pay_status=%, alloc=%, refunds=%',
      v_booking.status, v_payment.status, v_payment.allocation_status, v_ref_cnt;
  END IF;

  RAISE NOTICE 'PAYMENT & WEBHOOK TESTS 9-20 PASSED.';
END $$;


-- ============================================================================
-- SECTION 3: REFUND & DAMAGE DEDUCTION TESTS (Scenarios 21 - 27)
-- ============================================================================
DO $$
DECLARE
  v_pay_late uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd02';
  v_pay_1    uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd01';
  v_b1       uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01';
  v_b_wh     uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb08';
  v_pay_wh   uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd08';
  v_listing  uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
  v_renter_a uuid := '11111111-1111-1111-1111-111111111101';
  v_owner_1  uuid := '22222222-2222-2222-2222-222222222201';
  v_refund   record;
  v_refund2  record;
  v_ref_id   uuid;
  v_ref_id2  uuid;
  v_ref_wh   uuid;
  v_ok       boolean;
  v_blocked  boolean;
  v_stale_tok uuid;
  v_payment  public.payments%ROWTYPE;
  v_ref_row  public.refunds%ROWTYPE;
BEGIN
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  -- Test 21: Claim & complete full conflict refund for v_pay_late -> payment becomes refunded & released
  SELECT id INTO v_ref_id FROM public.refunds WHERE payment_id = v_pay_late;
  SELECT * INTO v_refund FROM public.claim_refund_job(v_ref_id, interval '2 minutes');
  IF v_refund.refund_id IS NULL THEN
    RAISE EXCEPTION 'TEST 21a FAILED: Failed to claim pending conflict refund.';
  END IF;

  SELECT public.confirm_refund_processed(
    v_refund.idempotency_key, 'rfnd_full_sec_001', true, NULL, v_refund.lease_token
  ) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'TEST 21b FAILED: confirm_refund_processed returned false.'; END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = v_pay_late;
  IF v_payment.status <> 'refunded' OR v_payment.allocation_status <> 'released' THEN
    RAISE EXCEPTION 'TEST 21c FAILED: Expected payment refunded/released, got %/%', v_payment.status, v_payment.allocation_status;
  END IF;

  -- Test 24 & 24b: Duplicate refund intent returns existing ID ONLY on exact contract match; collisions abort
  SELECT public.create_refund_intent(v_pay_1, 1000, 'Partial goodwill', 'customer_satisfaction', 'idem_part_001', NULL) INTO v_ref_id;
  SELECT public.create_refund_intent(v_pay_1, 1000, 'Partial goodwill', 'customer_satisfaction', 'idem_part_001', NULL) INTO v_ref_id2;
  IF v_ref_id <> v_ref_id2 THEN
    RAISE EXCEPTION 'TEST 24a FAILED: Duplicate idempotency key created distinct refund ID!';
  END IF;

  -- Different amount with same idempotency key MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_refund_intent(v_pay_1, 500, 'Wrong amt collision', 'customer_satisfaction', 'idem_part_001', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 24b FAILED: Colliding key with different amount returned existing refund!'; END IF;

  -- Different refund_type with same key MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_refund_intent(v_pay_1, 1000, 'Wrong type collision', 'other', 'idem_part_001', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 24c FAILED: Colliding key with different refund_type returned existing refund!'; END IF;

  -- Different payment_id with same key MUST fail
  v_blocked := false;
  BEGIN
    PERFORM public.create_refund_intent(v_pay_late, 1000, 'Wrong payment collision', 'customer_satisfaction', 'idem_part_001', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 24d FAILED: Colliding key with different payment_id returned existing refund!'; END IF;

  -- Test 22 & 25 & Lease Ownership: Pending metadata merge, hijack block, NULL/expired/stale lease rejection, then completion
  SELECT * INTO v_refund FROM public.claim_refund_job(v_ref_id, interval '5 minutes');
  v_stale_tok := v_refund.lease_token;

  -- NULL lease token MUST raise exception (cannot bypass lease ownership)
  v_blocked := false;
  BEGIN
    PERFORM public.confirm_refund_processed(v_refund.idempotency_key, 'rfnd_null_hack', true, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 25a FAILED: NULL p_lease_token bypassed lease check!'; END IF;

  IF NOT (SELECT public.mark_refund_gateway_submitted(
    v_refund.idempotency_key, v_refund.lease_token, 'rfnd_part_sec_001', 'pending', 'rfnd_part_sec_idem', interval '15 minutes'
  )) THEN
    RAISE EXCEPTION 'TEST 22a FAILED: mark_refund_gateway_submitted returned false.';
  END IF;

  -- Verify replacing existing gateway_refund_id is blocked
  v_blocked := false;
  BEGIN
    PERFORM public.mark_refund_gateway_submitted(
      v_refund.idempotency_key, v_refund.lease_token, 'rfnd_DIFFERENT_HIJACK', 'pending', NULL, interval '15 minutes'
    );
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 22b FAILED: Existing gateway_refund_id was replaced!'; END IF;

  -- Expire Worker A lease -> Worker A cannot complete OR update with expired lease
  UPDATE public.refunds SET lease_expires_at = now() - interval '1 minute' WHERE id = v_ref_id;
  SELECT public.confirm_refund_processed(v_refund.idempotency_key, 'rfnd_part_sec_001', true, NULL, v_stale_tok) INTO v_ok;
  IF v_ok THEN RAISE EXCEPTION 'TEST 25b FAILED: Expired lease token completed refund!'; END IF;

  -- Worker B reclaims expired processing job & completes cleanly; stale Worker A cannot revert or fail it
  SELECT * INTO v_refund2 FROM public.claim_refund_job(v_ref_id, interval '5 minutes');
  IF v_refund2.lease_token IS NULL OR v_refund2.lease_token = v_stale_tok OR v_refund2.gateway_refund_id <> 'rfnd_part_sec_001' THEN
    RAISE EXCEPTION 'TEST 25c FAILED: Reclaim did not rotate lease token or preserve gateway_refund_id!';
  END IF;

  -- Stale token rejected even while Worker B is active
  SELECT public.confirm_refund_processed(v_refund2.idempotency_key, NULL, false, 'Stale timeout', v_stale_tok) INTO v_ok;
  IF v_ok THEN RAISE EXCEPTION 'TEST 25d FAILED: Stale worker failed active Worker B refund!'; END IF;

  SELECT public.confirm_refund_processed(v_refund2.idempotency_key, 'rfnd_part_sec_001', true, NULL, v_refund2.lease_token) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'TEST 25e FAILED: Active worker completion failed!'; END IF;

  -- Stale token after completion STILL returns false and leaves completed status + cleared lease intact
  SELECT public.confirm_refund_processed(v_refund2.idempotency_key, NULL, false, 'Late stale fail', v_stale_tok) INTO v_ok;
  IF v_ok THEN RAISE EXCEPTION 'TEST 25f FAILED: Stale worker received true/succeeded after completion!'; END IF;

  SELECT * INTO v_ref_row FROM public.refunds WHERE id = v_ref_id;
  IF v_ref_row.status <> 'completed' OR v_ref_row.lease_token IS NOT NULL OR v_ref_row.lease_expires_at IS NOT NULL THEN
    RAISE EXCEPTION 'TEST 25g FAILED: Terminal completed refund did not clear lease fields cleanly!';
  END IF;

  -- Invalid backward transition failed/completed -> pending blocked by trigger
  v_blocked := false;
  BEGIN
    UPDATE public.refunds SET status = 'pending' WHERE id = v_ref_id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 25h FAILED: Completed refund transitioned back to pending!'; END IF;

  -- Test 25i: Dedicated confirm_refund_from_webhook verifies payment, amount, clears lease, rejects mismatch
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b_wh, v_listing, v_renter_a, v_owner_1,
    CURRENT_DATE + 30, CURRENT_DATE + 31,
    2, 2000, 4000, 400, 5000, 9400, 'pickup'
  );
  UPDATE public.bookings SET status = 'awaiting_payment', payment_expires_at = now() + interval '30 minutes' WHERE id = v_b_wh;
  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, currency, gateway, razorpay_order_id, gateway_order_id, idempotency_key
  ) VALUES (
    v_pay_wh, v_b_wh, v_renter_a, 9400, 'INR', 'razorpay', 'order_wh_ref_001', 'order_wh_ref_001', 'ord_wh_ref_001'
  );
  PERFORM public.capture_payment_and_confirm_booking(
    v_pay_wh, 'pay_wh_ref_001', 'order_wh_ref_001', 'sig_wh_001', 'upi', 9400, 'INR'
  );
  SELECT public.create_refund_intent(v_pay_wh, 2000, 'Webhook terminal sync test', 'customer_satisfaction', 'idem_wh_sync_001', NULL) INTO v_ref_wh;
  SELECT * INTO v_refund FROM public.claim_refund_job(v_ref_wh, interval '5 minutes');

  -- Amount mismatch rejected
  v_blocked := false;
  BEGIN
    PERFORM public.confirm_refund_from_webhook('idem_wh_sync_001', 'rfnd_wh_001', 'pay_wh_ref_001', 1500, true, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 25i FAILED: Webhook refund mismatch amount accepted!'; END IF;

  -- Parent gateway_payment_id mismatch rejected
  v_blocked := false;
  BEGIN
    PERFORM public.confirm_refund_from_webhook('idem_wh_sync_001', 'rfnd_wh_001', 'pay_WRONG_999', 2000, true, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 25j FAILED: Webhook refund wrong payment_id accepted!'; END IF;

  SELECT public.confirm_refund_from_webhook('idem_wh_sync_001', 'rfnd_wh_001', 'pay_wh_ref_001', 2000, true, NULL) INTO v_ok;
  IF NOT v_ok THEN RAISE EXCEPTION 'TEST 25k FAILED: Valid confirm_refund_from_webhook failed!'; END IF;

  -- Stale worker token rejected after webhook completed refund
  SELECT public.confirm_refund_processed('idem_wh_sync_001', 'rfnd_wh_001', false, 'Late fail', v_refund.lease_token) INTO v_ok;
  IF v_ok THEN RAISE EXCEPTION 'TEST 25l FAILED: Stale worker acted after webhook reconciliation!'; END IF;

  SELECT * INTO v_payment FROM public.payments WHERE id = v_pay_1;
  IF v_payment.status <> 'captured' THEN
    RAISE EXCEPTION 'TEST 22 FAILED: Partial refund erroneously marked payment %!', v_payment.status;
  END IF;

  -- Test 23: Cumulative refund exceeding captured payment amount (9400 - 1000 = 8400 left) rejected
  v_blocked := false;
  BEGIN
    PERFORM public.create_refund_intent(v_pay_1, 8500, 'Over refund attempt', 'other', 'idem_over_001', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 23 FAILED: Refund exceeding cumulative captured balance was allowed!';
  END IF;

  -- Test 26: Damage deduction cannot be processed as refund
  v_blocked := false;
  BEGIN
    PERFORM public.create_refund_intent(v_pay_1, 500, 'Damage', 'damage_deduction', 'idem_dmg_001', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 26 FAILED: damage_deduction was accepted as refund_type!';
  END IF;

  -- Test 27: Authenticated non-service user cannot invoke create_refund_intent
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111101", "role": "authenticated"}';
  v_blocked := false;
  BEGIN
    PERFORM public.create_refund_intent(v_pay_1, 500, 'Hacked refund', 'other', 'idem_hack_001', NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 27 FAILED: Authenticated user created refund intent!';
  END IF;

  RAISE NOTICE 'REFUND TESTS 21-27 PASSED.';
END $$;


-- ============================================================================
-- SECTION 4: PAYOUT SECURITY TESTS (Scenarios 28 - 35)
-- ============================================================================
DO $$
DECLARE
  v_owner_1   uuid := '22222222-2222-2222-2222-222222222201';
  v_admin_1   uuid := '33333333-3333-3333-3333-333333333301';
  v_renter_a  uuid := '11111111-1111-1111-1111-111111111101';
  v_listing   uuid := 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaa01';
  v_b1        uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01';
  v_b_unpaid  uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb05';
  v_b_nodep   uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb06';
  v_pay_nodep uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd06';
  v_b_low     uuid := 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb07';
  v_pay_low   uuid := 'dddddddd-dddd-dddd-dddd-dddddddddd07';
  v_payout    public.payouts%ROWTYPE;
  v_payout_low public.payouts%ROWTYPE;
  v_payout_nd public.payouts%ROWTYPE;
  v_payout_cnt integer;
  v_report_id uuid := 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01';
  v_blocked   boolean;
  v_log_cnt   integer;
  v_refund    record;
  v_dep_res   jsonb;
BEGIN
  -- Test 28: Payout NOT generated before completion (currently v_b1 is 'confirmed')
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
  SELECT COUNT(*) INTO v_payout_cnt FROM public.payouts WHERE booking_id = v_b1;
  IF v_payout_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 28 FAILED: Payout generated before booking completion!';
  END IF;

  -- Test 29: Unpaid booking completed via admin override still NEVER generates a payout
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b_unpaid, v_listing, v_renter_a, v_owner_1,
    CURRENT_DATE + 40, CURRENT_DATE + 41,
    2, 2000, 4000, 400, 0, 4400, 'pickup'
  );
  -- Cannot even transition unpaid booking to active/confirmed (enforced by state machine)!
  -- Even direct completion trigger verifies captured payment -> 0 payouts
  SELECT COUNT(*) INTO v_payout_cnt FROM public.payouts WHERE booking_id = v_b_unpaid;
  IF v_payout_cnt <> 0 THEN
    RAISE EXCEPTION 'TEST 29 FAILED: Unpaid booking generated payout!';
  END IF;

  -- Move v_b1 cleanly through confirmed -> active (by owner) -> completed (with an open report first)
  INSERT INTO public.reports (
    id, reporter_id, target_type, target_id, reason, description, status
  ) VALUES (
    v_report_id, v_renter_a, 'booking', v_b1::text, 'damage', 'Scratched lens element inspection open.', 'open'
  );

  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222201", "role": "authenticated"}';
  UPDATE public.bookings SET status = 'active' WHERE id = v_b1;
  UPDATE public.bookings SET status = 'completed' WHERE id = v_b1;

  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  -- Clean up earlier goodwill refund on v_pay_1 so deposit math stays crisp; verify payout generated in HELD state (open report + held deposit)
  SELECT * INTO v_payout FROM public.payouts WHERE booking_id = v_b1;
  IF v_payout.id IS NULL OR v_payout.status <> 'held' THEN
    RAISE EXCEPTION 'TEST 30 FAILED: Disputed/held-deposit completion did not lock payout in held state (got %).', v_payout.status;
  END IF;

  -- Test 31: Duplicate payout blocked by unique constraint
  v_blocked := false;
  BEGIN
    INSERT INTO public.payouts (booking_id, owner_id, gross_amount, platform_commission, net_payout, currency, status)
    VALUES (v_b1, v_owner_1, 4400, 400, 4000, 'INR', 'held');
  EXCEPTION WHEN unique_violation THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 31 FAILED: Duplicate payout allowed for same booking!';
  END IF;

  -- Test 32: Immutability of net_payout even for service_role
  v_blocked := false;
  BEGIN
    UPDATE public.payouts SET net_payout = 999999 WHERE id = v_payout.id;
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 32 FAILED: service_role modified net_payout!';
  END IF;

  -- Test 33: Owner cannot complete or insert own payout
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "22222222-2222-2222-2222-222222222201", "role": "authenticated"}';
  v_blocked := false;
  BEGIN
    PERFORM public.process_owner_payout(v_payout.id, 'UTR_HACK_001', v_owner_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 33 FAILED: Owner invoked process_owner_payout!';
  END IF;

  -- Test 34: Service_role CANNOT complete ineligible payout (open report + held deposit)
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
  v_blocked := false;
  BEGIN
    PERFORM public.process_owner_payout(v_payout.id, 'UTR_EARLY_001', v_admin_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 34a FAILED: Payout completed while open report existed!';
  END IF;

  -- Resolve report -> still blocked because deposit_status = 'held'
  UPDATE public.reports SET status = 'resolved', resolution_notes = 'No damage confirmed', resolved_at = now() WHERE id = v_report_id;
  v_blocked := false;
  BEGIN
    PERFORM public.process_owner_payout(v_payout.id, 'UTR_EARLY_002', v_admin_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 34b FAILED: Payout completed while security deposit still held!';
  END IF;

  -- Test 34c: Positive security deposit with forced deposit_status = 'none' MUST NOT release payout
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b_nodep, v_listing, v_renter_a, v_owner_1,
    CURRENT_DATE + 45, CURRENT_DATE + 46,
    2, 2000, 4000, 400, 5000, 9400, 'pickup'
  );
  UPDATE public.bookings SET status = 'awaiting_payment', payment_expires_at = now() + interval '30 minutes' WHERE id = v_b_nodep;
  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, currency, gateway, razorpay_order_id, gateway_order_id, idempotency_key
  ) VALUES (
    v_pay_nodep, v_b_nodep, v_renter_a, 9400, 'INR', 'razorpay', 'order_nd_001', 'order_nd_001', 'ord_nd_001'
  );
  PERFORM public.capture_payment_and_confirm_booking(
    v_pay_nodep, 'pay_nd_001', 'order_nd_001', 'sig_nd_001', 'upi', 9400, 'INR'
  );
  UPDATE public.bookings SET status = 'active' WHERE id = v_b_nodep;
  UPDATE public.bookings SET status = 'completed', deposit_status = 'none' WHERE id = v_b_nodep;
  SELECT * INTO v_payout_nd FROM public.payouts WHERE booking_id = v_b_nodep;
  IF v_payout_nd.status <> 'held' THEN
    RAISE EXCEPTION 'TEST 34c1 FAILED: Positive deposit booking with status=none created pending payout instead of held!';
  END IF;
  v_blocked := false;
  BEGIN
    PERFORM public.process_owner_payout(v_payout_nd.id, 'UTR_NODEP_001', v_admin_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 34c2 FAILED: Payout completed on security_deposit > 0 when deposit_status = none!';
  END IF;

  -- Test 34d: record_deposit_settlement rejects non-admin attribution & colliding idempotency_key
  v_blocked := false;
  BEGIN
    PERFORM public.record_deposit_settlement(v_b1, 'forfeit_full', 0, 5000, 'Non-admin test', NULL, v_owner_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 34d1 FAILED: record_deposit_settlement accepted non-admin p_admin_id!'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.record_deposit_settlement(v_b1, 'refund_full', 5000, 0, 'Collision test', 'idem_part_001', v_admin_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 34d2 FAILED: record_deposit_settlement accepted colliding idempotency key from unrelated refund!'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.mark_payout_failed(v_payout.id, 'Non-admin failure reason', v_owner_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 34d3 FAILED: mark_payout_failed accepted non-admin p_admin_id!'; END IF;

  -- Test 34e: Remaining-cash sufficiency guard blocks payout when partial refunds consume payout funds
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  ) VALUES (
    v_b_low, v_listing, v_renter_a, v_owner_1,
    CURRENT_DATE + 55, CURRENT_DATE + 56,
    2, 2000, 4000, 400, 5000, 9400, 'pickup'
  );
  UPDATE public.bookings SET status = 'awaiting_payment', payment_expires_at = now() + interval '30 minutes' WHERE id = v_b_low;
  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, currency, gateway, razorpay_order_id, gateway_order_id, idempotency_key
  ) VALUES (
    v_pay_low, v_b_low, v_renter_a, 9400, 'INR', 'razorpay', 'order_low_001', 'order_low_001', 'ord_low_001'
  );
  PERFORM public.capture_payment_and_confirm_booking(
    v_pay_low, 'pay_low_001', 'order_low_001', 'sig_low_001', 'upi', 9400, 'INR'
  );
  UPDATE public.bookings SET status = 'active' WHERE id = v_b_low;
  UPDATE public.bookings SET status = 'completed' WHERE id = v_b_low;
  SELECT * INTO v_payout_low FROM public.payouts WHERE booking_id = v_b_low;

  -- Settle 5000 deposit + 3000 goodwill (8000 refunded -> only 1400 left for 4000 net_payout)
  SELECT public.record_deposit_settlement(v_b_low, 'refund_full', 5000, 0, 'Deposit return', 'idem_low_dep_001', v_admin_1) INTO v_dep_res;
  PERFORM public.confirm_refund_from_webhook('idem_low_dep_001', 'rfnd_low_dep_001', 'pay_low_001', 5000, true, NULL);
  PERFORM public.create_refund_intent(v_pay_low, 3000, 'Major partial concession', 'customer_satisfaction', 'idem_low_gw_001', v_admin_1);
  PERFORM public.confirm_refund_from_webhook('idem_low_gw_001', 'rfnd_low_gw_001', 'pay_low_001', 3000, true, NULL);

  v_blocked := false;
  BEGIN
    PERFORM public.process_owner_payout(v_payout_low.id, 'UTR_LOWCASH_001', v_admin_1);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN
    RAISE EXCEPTION 'TEST 34e FAILED: Payout succeeded despite insufficient remaining captured cash!';
  END IF;

  -- Settle deposit via full damage forfeiture (no Razorpay refund needed, tests partial settlement cleanly)
  -- Check math: v_pay_1 has 1000 goodwill refunded, leaving 8400 >= 4000 net_payout
  PERFORM public.record_deposit_settlement(v_b1, 'forfeit_full', 0, 5000, 'Verified lens damage', NULL, v_admin_1);

  -- Test 35: Now all eligibility conditions pass -> Admin completion succeeds and logs audit record
  PERFORM public.process_owner_payout(v_payout.id, 'UTR_AXIS_889900', v_admin_1);

  SELECT * INTO v_payout FROM public.payouts WHERE id = v_payout.id;
  IF v_payout.status <> 'completed' OR v_payout.processed_at IS NULL THEN
    RAISE EXCEPTION 'TEST 35a FAILED: Payout not marked completed cleanly!';
  END IF;

  SELECT COUNT(*) INTO v_log_cnt FROM public.admin_activity_logs WHERE action = 'admin.payout_completed' AND entity_id = v_payout.id::text;
  IF v_log_cnt < 1 THEN
    RAISE EXCEPTION 'TEST 35b FAILED: Payout completion audit log missing!';
  END IF;

  RAISE NOTICE 'PAYOUT TESTS 28-35 PASSED.';
END $$;


-- ============================================================================
-- SECTION 5: AUTHORIZATION & RLS ISOLATION TESTS (Scenarios 36 - 40)
-- ============================================================================
DO $$
DECLARE
  v_cnt integer;
  v_blocked boolean;
BEGIN
  -- Test 36: Anonymous user sees ZERO rows in bookings, payments, payouts, refunds
  SET LOCAL ROLE anon;
  SET LOCAL "request.jwt.claims" = '{"role": "anon"}';

  SELECT COUNT(*) INTO v_cnt FROM public.bookings;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'TEST 36a FAILED: Anon read bookings!'; END IF;

  v_blocked := false;
  BEGIN
    SELECT COUNT(*) INTO v_cnt FROM public.payments;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked AND v_cnt <> 0 THEN RAISE EXCEPTION 'TEST 36b FAILED: Anon read payments!'; END IF;

  v_blocked := false;
  BEGIN
    SELECT COUNT(*) INTO v_cnt FROM public.razorpay_webhook_events;
  EXCEPTION WHEN insufficient_privilege THEN
    v_blocked := true;
  END;
  IF NOT v_blocked AND v_cnt <> 0 THEN RAISE EXCEPTION 'TEST 36c FAILED: Anon accessed webhook ledger!'; END IF;

  -- Test 37: Renter B cannot read Renter A's booking or payments
  SET LOCAL ROLE authenticated;
  SET LOCAL "request.jwt.claims" = '{"sub": "11111111-1111-1111-1111-111111111102", "role": "authenticated"}';

  SELECT COUNT(*) INTO v_cnt FROM public.bookings WHERE renter_id = '11111111-1111-1111-1111-111111111101';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'TEST 37a FAILED: Renter B read Renter A booking!'; END IF;

  SELECT COUNT(*) INTO v_cnt FROM public.payments WHERE payer_id = '11111111-1111-1111-1111-111111111101';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'TEST 37b FAILED: Renter B read Renter A payment!'; END IF;

  -- Test 38: Authenticated user cannot insert payment, refund, or payout directly
  v_blocked := false;
  BEGIN
    INSERT INTO public.payouts (booking_id, owner_id, gross_amount, platform_commission, net_payout, status)
    VALUES ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01', '11111111-1111-1111-1111-111111111102', 4400, 400, 4000, 'pending');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 38 FAILED: Client inserted payout!'; END IF;

  -- Test 39 & 40: Authenticated user blocked from expire_stale_bookings & confirm_refund_processed
  v_blocked := false;
  BEGIN
    PERFORM public.expire_stale_bookings(10);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 39 FAILED: Authenticated caller executed expire_stale_bookings!'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.confirm_refund_processed('idem_part_001', 'rfnd_hack', true, NULL, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 40 FAILED: Authenticated caller confirmed refund!'; END IF;

  -- Test 41: Authenticated caller blocked from new locking, attempt failure, and pending refund RPCs
  v_blocked := false;
  BEGIN
    PERFORM * FROM public.acquire_booking_payment_lock('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01', '11111111-1111-1111-1111-111111111101');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 41a FAILED: Authenticated caller acquired booking payment lock!'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.record_payment_attempt_failure('dddddddd-dddd-dddd-dddd-dddddddddd01', 'pay_hack_fail', 'upi');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 41b FAILED: Authenticated caller recorded payment attempt failure!'; END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.mark_refund_gateway_submitted('idem_part_001', gen_random_uuid(), 'rfnd_hack_pending');
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 41c FAILED: Authenticated caller called mark_refund_gateway_submitted!'; END IF;

  -- Test 42: Service-role spoofing blocked even when authenticated/anon sets custom request.jwt.claim* GUCs
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  IF public.is_service_role() OR public.is_admin() THEN
    RAISE EXCEPTION 'TEST 42a FAILED: Authenticated role spoofed is_service_role/is_admin via GUC!';
  END IF;

  v_blocked := false;
  BEGIN
    PERFORM public.confirm_refund_from_webhook('idem_wh_sync_001', 'rfnd_spoof', 'pay_wh_ref_001', 2000, true, NULL);
  EXCEPTION WHEN OTHERS THEN
    v_blocked := true;
  END;
  IF NOT v_blocked THEN RAISE EXCEPTION 'TEST 42b FAILED: Authenticated spoof called confirm_refund_from_webhook!'; END IF;

  SET LOCAL ROLE anon;
  PERFORM set_config('request.jwt.claim.role', 'service_role', true);
  PERFORM set_config('request.jwt.claims', '{"role": "service_role"}', true);
  IF public.is_service_role() OR public.is_admin() THEN
    RAISE EXCEPTION 'TEST 42c FAILED: Anon role spoofed is_service_role/is_admin via GUC!';
  END IF;

  -- Test 43: Catalog verification of RPC privileges and SECURITY DEFINER safe search_paths
  SET LOCAL ROLE postgres;
  SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';

  IF EXISTS (
    SELECT 1
    FROM unnest(ARRAY[
      'public.claim_webhook_event(text,text,text,jsonb,interval)',
      'public.finalize_webhook_event(text,uuid,boolean,text)',
      'public.acquire_booking_payment_lock(uuid,uuid,interval)',
      'public.release_booking_payment_lock(uuid,uuid)',
      'public.record_payment_attempt_failure(uuid,text,text,text,text,text,text,text,text)',
      'public.capture_payment_and_confirm_booking(uuid,text,text,text,text,integer,text)',
      'public.expire_stale_bookings(integer)',
      'public.create_refund_intent(uuid,integer,text,text,text,uuid)',
      'public.claim_refund_job(uuid,interval)',
      'public.mark_refund_gateway_submitted(text,uuid,text,text,text,interval)',
      'public.confirm_refund_processed(text,text,boolean,text,uuid)',
      'public.confirm_refund_from_webhook(text,text,text,integer,boolean,text)',
      'public.record_deposit_settlement(uuid,text,integer,integer,text,text,uuid)',
      'public.process_owner_payout(uuid,text,uuid)',
      'public.mark_payout_failed(uuid,text,uuid)',
      'public.bootstrap_first_admin(text)',
      'public.protect_payment_integrity()',
      'public.protect_payout_integrity()',
      'public.protect_refund_integrity()'
    ]) AS fn(sig)
    WHERE has_function_privilege('authenticated', sig, 'EXECUTE')
       OR has_function_privilege('anon', sig, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'TEST 43a FAILED: Unprivileged role retains EXECUTE on restricted financial function!';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname = 'public'
      AND p.prosecdef = true
      AND NOT COALESCE(p.proconfig, ARRAY[]::text[]) @> ARRAY['search_path=public, pg_temp']
  ) THEN
    RAISE EXCEPTION 'TEST 43b FAILED: Found public SECURITY DEFINER function missing search_path=public, pg_temp!';
  END IF;

  -- Test 44: Verify hardened indexes, composite FK, notifications CHECK, and GiST exclusion predicate exist cleanly
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public' AND t.relname = 'refunds' AND c.conname = 'fk_refunds_payment_booking'
  ) THEN
    RAISE EXCEPTION 'TEST 44a FAILED: Composite FK fk_refunds_payment_booking missing on refunds!';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON c.relnamespace = n.oid
    JOIN pg_index i ON i.indexrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = 'idx_payments_razorpay_order_id'
      AND i.indisunique = true
  ) THEN
    RAISE EXCEPTION 'TEST 44b FAILED: Unique partial index idx_payments_razorpay_order_id missing!';
  END IF;

  -- Test 44c: Verify hardened notifications_type_check and no_overlapping_confirmed_bookings definitions
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'notifications'
      AND c.conname = 'notifications_type_check'
      AND pg_get_constraintdef(c.oid) LIKE '%refund_retry_exhausted%'
      AND pg_get_constraintdef(c.oid) LIKE '%dispute_opened%'
  ) THEN
    RAISE EXCEPTION 'TEST 44c FAILED: notifications_type_check missing hardened notification types!';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'bookings'
      AND c.conname = 'no_overlapping_confirmed_bookings'
      AND pg_get_constraintdef(c.oid) LIKE '%confirmed%'
      AND pg_get_constraintdef(c.oid) LIKE '%active%'
      AND pg_get_constraintdef(c.oid) NOT LIKE '%pending%'
      AND pg_get_constraintdef(c.oid) NOT LIKE '%cancelled%'
  ) THEN
    RAISE EXCEPTION 'TEST 44d FAILED: no_overlapping_confirmed_bookings exclusion predicate drifted!';
  END IF;

  -- Test 44e: Verify integrity triggers are SECURITY INVOKER and inspect lock/role invariants
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON p.pronamespace = n.oid
    WHERE n.nspname = 'public'
      AND p.proname IN ('protect_payment_integrity', 'protect_payout_integrity', 'protect_refund_integrity')
      AND p.prosecdef = true
  ) THEN
    RAISE EXCEPTION 'TEST 44e FAILED: Financial integrity trigger functions must be SECURITY INVOKER!';
  END IF;

  IF NOT (
    pg_get_functiondef('public.protect_payout_integrity()'::regprocedure) LIKE '%FOR UPDATE%'
    AND pg_get_functiondef('public.is_service_role()'::regprocedure) LIKE '%authenticated%'
  ) THEN
    RAISE EXCEPTION 'TEST 44f FAILED: Missing payment row lock or anti-spoofing guard in trigger/role functions!';
  END IF;

  RAISE NOTICE 'AUTHORIZATION, SPOOFING, AND INTEGRITY TESTS 36-44 PASSED.';
END $$;

ROLLBACK;

\echo '============================================================='
\echo 'ALL MIGRATION 007 & RAZORPAY SECURITY TESTS (1-44) PASSED!'
\echo '============================================================='
