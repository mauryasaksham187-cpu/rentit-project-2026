-- ============================================================================
-- RentIt Marketplace — Payment Webhook Concurrency Verification Procedure
-- File: supabase/tests/002_concurrency_procedure.sql
--
-- ============================================================================
-- CRITICAL ENVIRONMENT NOTICE & SAFETY WARNING:
-- DO NOT EXECUTE THIS PROCEDURE AGAINST A PRODUCTION DATABASE.
--
-- This procedure is designed EXCLUSIVELY for a disposable local development
-- or CI test database (e.g., Supabase CLI local container, Docker PostgreSQL).
-- It requires two simultaneous database connections (Terminal 1 & Terminal 2)
-- to test transactional row locking under concurrent webhook deliveries.
-- Running manual multi-session procedures on live production violates safety
-- protocols and risks corrupting live customer payments.
-- ============================================================================
--
-- HOW THIS CONCURRENCY TEST WORKS:
-- In PostgreSQL, transactions execute sequentially within a single connection.
-- A single-session SQL script cannot test row-level lock contention (SELECT ... FOR UPDATE)
-- between concurrent transactions, because row locks only block COMPETING connections.
-- Therefore, true concurrency verification requires two independent database sessions:
--
--   Step A: Fixture setup (run once in Terminal 1 or via \i)
--   SAFETY GUARD: Automatically halts \i so Steps B-G are never run sequentially!
--   Step B: Session 1 commands (Terminal 1 initiates capture, locks row)
--   Step C: Session 2 commands (Terminal 2 attempts capture, BLOCKS on lock)
--   Step D: Session 1 commit (Terminal 1 commits, releases lock)
--   Step E: Session 2 commit & verification (Terminal 2 unblocks, returns true, commits)
--   Step F: Fraud collision test (Verifies conflicting payment ID rejection)
--   Step G: Cleanup (Safely removes all test fixtures)
--
-- ============================================================================

\set ON_ERROR_STOP on


-- ============================================================================
-- STEP A: FIXTURE SETUP (Run Once)
--
-- EXECUTE IN: Terminal 1 (or any single session, or via \i) ONCE before testing.
-- This block initializes test users, an approved listing, a booking, and resets
-- payment record 'cccccccc-dddd-dddd-dddd-cccccccccccc' to 'pending'.
-- This section is completely self-contained and safe to rerun at any time.
-- ============================================================================

BEGIN;

-- Establish trusted service_role execution context for test fixture setup
SET LOCAL "request.jwt.claim.role" = 'service_role';
SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
SET LOCAL ROLE postgres;

DO $$
DECLARE
  v_renter_id uuid := 'cccccccc-1111-1111-1111-cccccccccccc';
  v_owner_id uuid  := 'cccccccc-2222-2222-2222-cccccccccccc';
  v_listing_id uuid := 'cccccccc-aaaa-aaaa-aaaa-cccccccccccc';
  v_booking_id uuid := 'cccccccc-bbbb-bbbb-bbbb-cccccccccccc';
  v_payment_id uuid := 'cccccccc-dddd-dddd-dddd-cccccccccccc';
  v_category_id integer;
BEGIN
  -- 1. Ensure test users exist in auth.users and public.profiles
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES
    (v_renter_id, 'renter.conc@test.rentit.in', '{"full_name": "Concurrent Renter"}'::jsonb),
    (v_owner_id, 'owner.conc@test.rentit.in', '{"full_name": "Concurrent Owner"}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, role, can_rent, can_host)
  VALUES
    (v_renter_id, 'renter.conc@test.rentit.in', 'Concurrent Renter', 'user', true, true),
    (v_owner_id, 'owner.conc@test.rentit.in', 'Concurrent Owner', 'user', true, true)
  ON CONFLICT (id) DO UPDATE SET
    role = 'user',
    is_verified = false;

  SELECT id INTO v_category_id FROM public.categories LIMIT 1;

  -- 2. Ensure test listing exists and is approved (with valid condition)
  INSERT INTO public.listings (
    id, owner_id, category_id, title, slug, description,
    daily_price, security_deposit, condition, status, area, primary_image_url
  )
  VALUES (
    v_listing_id, v_owner_id, COALESCE(v_category_id, 1),
    'Cinema Drone Pro Kit', 'cinema-drone-pro-test', 'Professional 8K aerial filming drone.',
    4000, 10000, 'Like New', 'approved', 'Indiranagar', 'https://images.rentit.in/drone.jpg'
  )
  ON CONFLICT (id) DO UPDATE SET
    condition = 'Like New',
    status = 'approved',
    owner_id = v_owner_id;

  -- 3. Ensure test booking exists in accepted/pending status
  INSERT INTO public.bookings (
    id, listing_id, renter_id, owner_id, start_date, end_date,
    rental_days, daily_rate, rental_amount, platform_fee, security_deposit, total_amount, handover_method
  )
  VALUES (
    v_booking_id, v_listing_id, v_renter_id, v_owner_id,
    CURRENT_DATE + INTERVAL '5 days', CURRENT_DATE + INTERVAL '7 days',
    2, 4000, 8000, 800, 10000, 18800, 'pickup'
  )
  ON CONFLICT (id) DO UPDATE SET
    status = 'pending',
    total_amount = 18800;

  -- 4. Repeatable Payment State Reset:
  -- Reset status to 'pending', clear all gateway tokens, payment methods, metadata, and timestamps
  INSERT INTO public.payments (
    id, booking_id, payer_id, amount, status, metadata
  )
  VALUES (
    v_payment_id, v_booking_id, v_renter_id, 18800, 'pending', '{}'::jsonb
  )
  ON CONFLICT (id) DO UPDATE SET
    status = 'pending',
    amount = 18800,
    gateway_order_id = NULL,
    gateway_payment_id = NULL,
    gateway_signature = NULL,
    payment_method = NULL,
    metadata = '{}'::jsonb,
    paid_at = NULL,
    updated_at = now();
END $$;

COMMIT;

\echo '----------------------------------------------------------------------------'
\echo 'STEP A COMPLETE: Fixtures initialized. Payment record is reset to pending.'
\echo '----------------------------------------------------------------------------'


-- ============================================================================
-- SAFETY GUARD: PREVENT ACCIDENTAL BATCH / SEQUENTIAL EXECUTION VIA \i OR psql -f
-- ============================================================================
-- STOP! Do NOT execute this file directly using `\i` or `psql -f`.
--
-- Concurrency testing requires TWO SIMULTANEOUS client connections
-- (Terminal 1 & Terminal 2) to demonstrate transactional row locking.
-- Running both sessions sequentially in a single connection cannot simulate
-- true lock contention and is strictly blocked by the guard below.
--
-- Step A fixture setup has been completed above.
-- To run the test, open TWO separate terminal windows and copy-paste the
-- isolated SQL blocks from Step B onwards as instructed.
-- ============================================================================

DO $$
BEGIN
  RAISE EXCEPTION 'SAFETY HALT: Concurrency verification requires two separate terminal connections. Step A setup is complete! Do not run this file sequentially with \i or psql -f. Instead, open Terminal 1 and Terminal 2 side-by-side, and copy Steps B through G into their respective terminals.';
END $$;


-- ============================================================================
-- STEP B: SESSION 1 COMMANDS (First Webhook Delivery)
--
-- EXECUTE IN: TERMINAL 1 ONLY
--
-- Instructions:
-- 1. Open Terminal 1 and ensure it is connected to your local test database.
-- 2. Copy and paste the block below into Terminal 1.
-- 3. This begins a transaction, establishes trusted service_role authorization,
--    and executes verify_payment_webhook().
-- 4. It acquires an exclusive row-level lock (SELECT ... FOR UPDATE) and updates
--    the payment record to 'captured' inside the uncommitted transaction.
-- ============================================================================

BEGIN;

-- Establish trusted service_role authorization context
SET LOCAL "request.jwt.claim.role" = 'service_role';
SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
SET LOCAL ROLE postgres;

SELECT public.verify_payment_webhook(
  'cccccccc-dddd-dddd-dddd-cccccccccccc',
  'pay_rzp_concurrent_txn_001',
  'sig_rzp_concurrent_sig_001',
  'upi'
);

-- +--------------------------------------------------------------------------+
-- | EXPECTED OUTPUT IN TERMINAL 1:                                           |
-- |                                                                          |
-- |  verify_payment_webhook                                                  |
-- | ------------------------                                                 |
-- |  t                                                                       |
-- | (1 row)                                                                  |
-- +--------------------------------------------------------------------------+
-- | CRITICAL: DO NOT COMMIT TERMINAL 1 YET!                                  |
-- | Leaving this transaction open holds the exclusive row lock on payment.   |
-- | Now switch directly to Terminal 2 to execute Step C.                     |
-- +--------------------------------------------------------------------------+


-- ============================================================================
-- STEP C: SESSION 2 COMMANDS (Concurrent Duplicate Webhook)
--
-- EXECUTE IN: TERMINAL 2 ONLY (while Terminal 1 is still uncommitted)
--
-- Instructions:
-- 1. Open Terminal 2 and connect to your local test database.
-- 2. Copy and paste the block below into Terminal 2.
-- 3. Terminal 2 attempts to verify the duplicate webhook with the same payment ID.
-- 4. Because Terminal 1 holds the exclusive row lock (FOR UPDATE), Terminal 2
--    will immediately BLOCK and wait. It will NOT return a prompt right away.
-- ============================================================================

BEGIN;

-- Establish trusted service_role authorization context
SET LOCAL "request.jwt.claim.role" = 'service_role';
SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
SET LOCAL ROLE postgres;

-- Attempt duplicate delivery on the same payment record:
SELECT public.verify_payment_webhook(
  'cccccccc-dddd-dddd-dddd-cccccccccccc',
  'pay_rzp_concurrent_txn_001',
  'sig_rzp_concurrent_sig_001',
  'upi'
);

-- +--------------------------------------------------------------------------+
-- | EXPECTED BEHAVIOR IN TERMINAL 2:                                         |
-- |                                                                          |
-- | The query BLOCKS and HANGS waiting for the row lock held by Terminal 1.   |
-- | This proves PostgreSQL has successfully serialized access to the payment.|
-- | Do not cancel or press Ctrl+C in Terminal 2.                             |
-- | Now switch back to Terminal 1 to execute Step D.                         |
-- +--------------------------------------------------------------------------+


-- ============================================================================
-- STEP D: SESSION 1 COMMIT (Release Row Lock)
--
-- EXECUTE IN: TERMINAL 1 ONLY
--
-- Instructions:
-- 1. Switch back to Terminal 1.
-- 2. Copy and paste COMMIT; to commit Session 1 and release the row-level lock.
-- ============================================================================

COMMIT;

-- +--------------------------------------------------------------------------+
-- | EXPECTED OUTPUT IN TERMINAL 1:                                           |
-- | COMMIT                                                                   |
-- |                                                                          |
-- | Terminal 1 has committed and released its lock.                          |
-- | Immediately look over at Terminal 2 for Step E!                          |
-- +--------------------------------------------------------------------------+


-- ============================================================================
-- STEP E: SESSION 2 COMMIT & VERIFICATION (Unblocking & Idempotency)
--
-- OBSERVE & EXECUTE IN: TERMINAL 2 ONLY
--
-- Instructions:
-- 1. Look at Terminal 2: the moment Terminal 1 committed, Terminal 2 UNBLOCKED!
-- 2. PostgreSQL re-read the payment row (now status = 'captured').
-- 3. verify_payment_webhook() recognized that the gateway_payment_id matches
--    ('pay_rzp_concurrent_txn_001') and returned true (idempotent success).
-- 4. Now paste COMMIT; into Terminal 2 to complete Session 2.
-- ============================================================================

-- +--------------------------------------------------------------------------+
-- | OBSERVED OUTPUT IN TERMINAL 2 (immediately upon Terminal 1 commit):      |
-- |                                                                          |
-- |  verify_payment_webhook                                                  |
-- | ------------------------                                                 |
-- |  t                                                                       |
-- | (1 row)                                                                  |
-- +--------------------------------------------------------------------------+

COMMIT;

-- +--------------------------------------------------------------------------+
-- | EXPECTED OUTPUT IN TERMINAL 2:                                           |
-- | COMMIT                                                                   |
-- |                                                                          |
-- | CONCURRENCY RACE-CONDITION DEFENSE VERIFIED SUCCESSFULLY!                |
-- | Neither transaction overwrote the other or created duplicate side-effects|
-- +--------------------------------------------------------------------------+


-- ============================================================================
-- STEP F: FRAUD COLLISION TEST (Conflicting Transaction ID)
--
-- EXECUTE IN: EITHER TERMINAL (Terminal 1 or Terminal 2)
--
-- Instructions:
-- 1. Copy and paste the block below into either terminal.
-- 2. This simulates an attacker or faulty gateway sending a webhook for an
--    already-captured payment, but with a DIFFERENT gateway transaction ID.
-- 3. The procedure MUST reject this attempt with a conflict exception.
-- 4. The exception intentionally aborts the transaction block; issuing
--    ROLLBACK returns the session to a clean state.
-- ============================================================================

BEGIN;

SET LOCAL "request.jwt.claim.role" = 'service_role';
SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
SET LOCAL ROLE postgres;

SELECT public.verify_payment_webhook(
  'cccccccc-dddd-dddd-dddd-cccccccccccc',
  'pay_rzp_FRAUDULENT_CONFLICTING_ID',
  'sig_rzp_invalid',
  'upi'
);

-- +--------------------------------------------------------------------------+
-- | EXPECTED RESULT (Intentional Error):                                     |
-- | ERROR: Conflict: Payment cccccccc-dddd-dddd-dddd-cccccccccccc is already |
-- |        captured with a different transaction ID.                         |
-- +--------------------------------------------------------------------------+

ROLLBACK;

-- +--------------------------------------------------------------------------+
-- | EXPECTED OUTPUT:                                                         |
-- | ROLLBACK                                                                 |
-- +--------------------------------------------------------------------------+


-- ============================================================================
-- STEP G: CLEANUP & TEARDOWN
--
-- EXECUTE IN: EITHER TERMINAL
--
-- Instructions:
-- Copy and paste the block below to safely remove all concurrency test data
-- from the test database.
-- ============================================================================

BEGIN;

SET LOCAL "request.jwt.claim.role" = 'service_role';
SET LOCAL "request.jwt.claims" = '{"role": "service_role"}';
SET LOCAL ROLE postgres;

DELETE FROM public.payments WHERE id = 'cccccccc-dddd-dddd-dddd-cccccccccccc';
DELETE FROM public.bookings WHERE id = 'cccccccc-bbbb-bbbb-bbbb-cccccccccccc';
DELETE FROM public.listings WHERE id = 'cccccccc-aaaa-aaaa-aaaa-cccccccccccc';
DELETE FROM public.profiles WHERE id IN ('cccccccc-1111-1111-1111-cccccccccccc', 'cccccccc-2222-2222-2222-cccccccccccc') OR email IN ('renter.conc@test.rentit.in', 'owner.conc@test.rentit.in');
DELETE FROM auth.users WHERE id IN ('cccccccc-1111-1111-1111-cccccccccccc', 'cccccccc-2222-2222-2222-cccccccccccc') OR email IN ('renter.conc@test.rentit.in', 'owner.conc@test.rentit.in');

COMMIT;

\echo '----------------------------------------------------------------------------'
\echo 'STEP G COMPLETE: All concurrency test fixtures safely removed from database.'
\echo '----------------------------------------------------------------------------'
