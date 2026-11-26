-- ============================================================================
-- RENTIT DATABASE MIGRATION 007
-- File: supabase/migrations/007_secure_booking_payment_foundation.sql
-- Description: Production-Hardened Financial Foundation, Booking State Machine,
--              Razorpay Order & Webhook Idempotency, Lease Ownership, Cumulative
--              Refunds, Deposit Settlement, Expiry Holds, and Payout Protection.
--
-- TARGET SCHEMA: PostgreSQL 15+ / Supabase (Migrations 001-006 applied)
-- IMPORTANT: Review preflight checks carefully before executing against production.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 0. PREFLIGHT SAFETY & EXPLICIT OBJECT INSPECTION CHECKS
-- Aborts immediately if the target database schema diverges from expectations.
-- ============================================================================
DO $$
DECLARE
  v_missing_table text;
  v_pg_cron_installed boolean;
  v_status_ck_count integer;
  v_status_ck_name text;
  v_status_ck_def text;
  v_invalid_booking_count integer;
  v_excl_count integer;
  v_excl_name text;
  v_excl_def text;
  v_overlap_count integer;
  v_notif_ck_count integer;
  v_notif_ck_name text;
  v_notif_ck_def text;
  v_invalid_notif_count integer;
  v_dup_payout_count integer;
  v_dup_pay_id_count integer;
  v_dup_order_id_count integer;
  v_dup_rzp_order_id_count integer;
  v_dup_idem_key_count integer;
  v_dup_pending_booking_count integer;
  v_idx_rec record;
  v_idx_name text;
  v_expected_col text;
  v_expected_pred text;
  v_has_col boolean;
BEGIN
  -- 1. Verify all prerequisite tables from Migrations 001-006 exist
  FOREACH v_missing_table IN ARRAY ARRAY[
    'profiles', 'categories', 'listings', 'listing_images', 'bookings',
    'reviews', 'wishlist', 'payments', 'payouts', 'reports',
    'platform_settings', 'admin_activity_logs',
    'booking_messages', 'booking_coordination', 'notifications'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_tables
      WHERE schemaname = 'public' AND tablename = v_missing_table
    ) THEN
      RAISE EXCEPTION 'PREFLIGHT FAILED: Required table public.% does not exist. Apply migrations 001-006 first.', v_missing_table;
    END IF;
  END LOOP;

  -- 2. Verify required GiST exclusion extension
  IF NOT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'
  ) THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Required extension "btree_gist" is not installed.';
  END IF;

  -- 3. Safely inspect pg_cron availability (informational only; do not assume installed)
  SELECT EXISTS (
    SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'
  ) INTO v_pg_cron_installed;

  IF v_pg_cron_installed THEN
    RAISE NOTICE 'PREFLIGHT INFO: pg_cron extension IS installed. Expiry will still run safely via /api/cron/expire-bookings or an explicit cron.schedule call.';
  ELSE
    RAISE NOTICE 'PREFLIGHT INFO: pg_cron extension is NOT installed. Use /api/cron/expire-bookings (Vercel Cron) to invoke expire_stale_bookings().';
  END IF;

  -- 4. Inspect bookings.status CHECK constraint explicitly (exact count & definition)
  SELECT COUNT(*) INTO v_status_ck_count
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'c'
    AND a.attname = 'status'
    AND array_length(c.conkey, 1) = 1;

  IF v_status_ck_count <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Expected exactly 1 single-column CHECK constraint on public.bookings.status, found %.', v_status_ck_count;
  END IF;

  SELECT c.conname, pg_get_constraintdef(c.oid)
  INTO v_status_ck_name, v_status_ck_def
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'c'
    AND a.attname = 'status'
    AND array_length(c.conkey, 1) = 1;

  IF v_status_ck_def ~* 'NOT\s+IN|<>|!=' OR
     v_status_ck_def NOT LIKE '%pending%' OR
     v_status_ck_def NOT LIKE '%confirmed%' OR
     v_status_ck_def NOT LIKE '%active%' OR
     v_status_ck_def NOT LIKE '%completed%' OR
     v_status_ck_def NOT LIKE '%cancelled%' OR
     v_status_ck_def NOT LIKE '%disputed%' THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Unexpected bookings.status constraint "%" definition: %', v_status_ck_name, v_status_ck_def;
  END IF;

  SELECT COUNT(*) INTO v_invalid_booking_count
  FROM public.bookings
  WHERE status NOT IN ('pending', 'awaiting_payment', 'confirmed', 'active', 'completed', 'cancelled', 'disputed');

  IF v_invalid_booking_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % booking row(s) incompatible with the new status constraint.', v_invalid_booking_count;
  END IF;

  -- 5. Inspect GiST exclusion constraint explicitly (count, name, columns, predicate, overlaps)
  SELECT COUNT(*) INTO v_excl_count
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'x';

  IF v_excl_count <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Expected exactly 1 exclusion constraint on public.bookings, found %.', v_excl_count;
  END IF;

  SELECT c.conname, pg_get_constraintdef(c.oid)
  INTO v_excl_name, v_excl_def
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'x';

  IF v_excl_name <> 'no_overlapping_confirmed_bookings' THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Unexpected exclusion constraint name "%" (expected "no_overlapping_confirmed_bookings").', v_excl_name;
  END IF;

  IF v_excl_def !~* '^EXCLUDE USING gist' OR
     v_excl_def NOT ILIKE '%listing_id WITH =%' OR
     v_excl_def !~* 'daterange\(\s*start_date\s*,\s*end_date\s*,\s*''\[\]''' OR
     v_excl_def NOT ILIKE '%WITH &&%' OR
     v_excl_def NOT ILIKE '%WHERE%' OR
     v_excl_def NOT ILIKE '%confirmed%' OR
     v_excl_def NOT ILIKE '%active%' OR
     v_excl_def ILIKE '%pending%' OR
     v_excl_def ILIKE '%cancelled%' OR
     v_excl_def ILIKE '%completed%' OR
     v_excl_def ILIKE '%disputed%' THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Exclusion constraint definition "%" does not match expected daterange(start_date, end_date, ''[]'') with listing_id and confirmed/active predicate.', v_excl_def;
  END IF;

  SELECT COUNT(*) INTO v_overlap_count
  FROM public.bookings b1
  JOIN public.bookings b2
    ON b1.listing_id = b2.listing_id
   AND b1.id < b2.id
   AND daterange(b1.start_date, b1.end_date, '[]') && daterange(b2.start_date, b2.end_date, '[]')
  WHERE b1.status IN ('awaiting_payment', 'confirmed', 'active')
    AND b2.status IN ('awaiting_payment', 'confirmed', 'active');

  IF v_overlap_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % overlapping booking pair(s) in awaiting_payment/confirmed/active status.', v_overlap_count;
  END IF;

  -- 6. Inspect notifications.type CHECK constraint
  SELECT COUNT(*) INTO v_notif_ck_count
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'notifications'
    AND c.contype = 'c'
    AND a.attname = 'type'
    AND array_length(c.conkey, 1) = 1;

  IF v_notif_ck_count <> 1 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Expected exactly 1 single-column CHECK constraint on public.notifications.type, found %.', v_notif_ck_count;
  END IF;

  SELECT c.conname, pg_get_constraintdef(c.oid)
  INTO v_notif_ck_name, v_notif_ck_def
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'notifications'
    AND c.contype = 'c'
    AND a.attname = 'type'
    AND array_length(c.conkey, 1) = 1;

  IF v_notif_ck_def ~* 'NOT\s+IN|<>|!=' OR
     v_notif_ck_def NOT LIKE '%new_message%' OR
     v_notif_ck_def NOT LIKE '%booking_accepted%' OR
     v_notif_ck_def NOT LIKE '%booking_rejected%' OR
     v_notif_ck_def NOT LIKE '%booking_active%' OR
     v_notif_ck_def NOT LIKE '%booking_completed%' OR
     v_notif_ck_def NOT LIKE '%coordination_updated%' THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Unexpected notifications.type constraint "%" definition: %', v_notif_ck_name, v_notif_ck_def;
  END IF;

  SELECT COUNT(*) INTO v_invalid_notif_count
  FROM public.notifications
  WHERE type NOT IN (
    'new_message',
    'booking_accepted',
    'booking_awaiting_payment',
    'booking_rejected',
    'booking_active',
    'booking_completed',
    'booking_expired',
    'payment_received',
    'payment_conflict_refund',
    'refund_retry_exhausted',
    'booking_disputed',
    'coordination_updated'
  );

  IF v_invalid_notif_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % notification row(s) incompatible with updated type constraint.', v_invalid_notif_count;
  END IF;

  -- 7. Check for duplicate payouts/payments before adding unique constraints
  SELECT COUNT(*) INTO v_dup_payout_count
  FROM (
    SELECT booking_id FROM public.payouts GROUP BY booking_id HAVING COUNT(*) > 1
  ) dup;

  IF v_dup_payout_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % duplicate booking_id group(s) in public.payouts.', v_dup_payout_count;
  END IF;

  SELECT COUNT(*) INTO v_dup_pay_id_count
  FROM (
    SELECT gateway_payment_id FROM public.payments
    WHERE gateway_payment_id IS NOT NULL
    GROUP BY gateway_payment_id HAVING COUNT(*) > 1
  ) dup;

  IF v_dup_pay_id_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % duplicate gateway_payment_id(s) in public.payments.', v_dup_pay_id_count;
  END IF;

  SELECT COUNT(*) INTO v_dup_order_id_count
  FROM (
    SELECT gateway_order_id FROM public.payments
    WHERE gateway_order_id IS NOT NULL
    GROUP BY gateway_order_id HAVING COUNT(*) > 1
  ) dup;

  IF v_dup_order_id_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % duplicate gateway_order_id(s) in public.payments.', v_dup_order_id_count;
  END IF;

  SELECT COUNT(*) INTO v_dup_pending_booking_count
  FROM (
    SELECT booking_id FROM public.payments
    WHERE status = 'pending'
    GROUP BY booking_id HAVING COUNT(*) > 1
  ) dup;

  IF v_dup_pending_booking_count > 0 THEN
    RAISE EXCEPTION 'PREFLIGHT FAILED: Found % booking(s) with multiple pending payment rows.', v_dup_pending_booking_count;
  END IF;

  -- Check optional pre-existing razorpay_order_id / idempotency_key column duplicates
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'razorpay_order_id'
  ) INTO v_has_col;

  IF v_has_col THEN
    EXECUTE 'SELECT COUNT(*) FROM (SELECT razorpay_order_id FROM public.payments WHERE razorpay_order_id IS NOT NULL GROUP BY razorpay_order_id HAVING COUNT(*) > 1) d'
      INTO v_dup_rzp_order_id_count;
    IF v_dup_rzp_order_id_count > 0 THEN
      RAISE EXCEPTION 'PREFLIGHT FAILED: Found % duplicate razorpay_order_id(s) in public.payments.', v_dup_rzp_order_id_count;
    END IF;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'idempotency_key'
  ) INTO v_has_col;

  IF v_has_col THEN
    EXECUTE 'SELECT COUNT(*) FROM (SELECT idempotency_key FROM public.payments WHERE idempotency_key IS NOT NULL GROUP BY idempotency_key HAVING COUNT(*) > 1) d'
      INTO v_dup_idem_key_count;
    IF v_dup_idem_key_count > 0 THEN
      RAISE EXCEPTION 'PREFLIGHT FAILED: Found % duplicate idempotency_key(s) in public.payments.', v_dup_idem_key_count;
    END IF;
  END IF;

  -- 8. Inspect existing payment/booking index definitions before touching or reusing them
  FOR v_idx_name, v_expected_col, v_expected_pred IN
    VALUES
      ('idx_payments_razorpay_order_id', 'btree (razorpay_order_id)', 'WHERE\s+\(+razorpay_order_id\s+IS\s+NOT\s+NULL\)+'),
      ('idx_payments_idempotency_key', 'btree (idempotency_key)', 'WHERE\s+\(+idempotency_key\s+IS\s+NOT\s+NULL\)+'),
      ('idx_payments_gateway_payment_id', 'btree (gateway_payment_id)', 'WHERE\s+\(+gateway_payment_id\s+IS\s+NOT\s+NULL\)+'),
      ('idx_payments_one_pending_per_booking', 'btree (booking_id)', 'WHERE\s+\(+status\s*=\s*''pending''(::text)?\)+')
  LOOP
    SELECT
      i.indisunique,
      pg_get_indexdef(c.oid) AS idx_def,
      EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = c.oid) AS has_constraint
    INTO v_idx_rec
    FROM pg_class c
    JOIN pg_namespace n ON c.relnamespace = n.oid
    JOIN pg_index i ON i.indexrelid = c.oid
    WHERE n.nspname = 'public'
      AND c.relname = v_idx_name
      AND c.relkind = 'i';

    IF FOUND THEN
      IF v_idx_rec.has_constraint THEN
        RAISE EXCEPTION 'PREFLIGHT FAILED: Index "%" backs an existing constraint and cannot be modified.', v_idx_name;
      END IF;
      IF NOT v_idx_rec.indisunique OR
         position(('ON public.payments USING ' || v_expected_col) in v_idx_rec.idx_def) = 0 OR
         v_idx_rec.idx_def !~* v_expected_pred THEN
        RAISE EXCEPTION 'PREFLIGHT FAILED: Existing index "%" has unexpected definition: %', v_idx_name, v_idx_rec.idx_def;
      END IF;
    END IF;
  END LOOP;

  RAISE NOTICE 'PREFLIGHT PASSED: Schema, constraints (% / % / %), and existing rows verified cleanly.',
    v_status_ck_name, v_excl_name, v_notif_ck_name;
END $$;


-- ============================================================================
-- 1. SCHEMA EXTENSIONS & UNIQUE CONSTRAINTS
-- Non-destructive additions to existing tables
-- ============================================================================

-- A. Bookings Table: Payment Hold Expiry Window
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS payment_expires_at timestamptz;

COMMENT ON COLUMN public.bookings.payment_expires_at IS
  'Timestamp when the awaiting_payment reservation hold expires (default 30 minutes after host acceptance).';

CREATE INDEX IF NOT EXISTS idx_bookings_awaiting_payment_expiry
  ON public.bookings (status, payment_expires_at)
  WHERE status = 'awaiting_payment';

-- B. Payments Table: Allocation Separation, Idempotency Key & Unique Order/Payment Indexes
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS allocation_status text NOT NULL DEFAULT 'unallocated',
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS razorpay_order_id text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public' AND t.relname = 'payments' AND c.conname = 'chk_payments_allocation_status'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT chk_payments_allocation_status
      CHECK (allocation_status IN ('unallocated', 'allocated', 'conflict_refund_pending', 'released'));
  END IF;
END $$;

UPDATE public.payments
SET razorpay_order_id = gateway_order_id
WHERE gateway = 'razorpay'
  AND gateway_order_id IS NOT NULL
  AND razorpay_order_id IS NULL;

UPDATE public.payments
SET allocation_status = 'allocated'
WHERE status = 'captured'
  AND allocation_status = 'unallocated';

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_idempotency_key
  ON public.payments (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_razorpay_order_id
  ON public.payments (razorpay_order_id)
  WHERE razorpay_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_gateway_payment_id
  ON public.payments (gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_one_pending_per_booking
  ON public.payments (booking_id)
  WHERE status = 'pending';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public' AND t.relname = 'payments' AND c.conname = 'uq_payments_id_booking_id'
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT uq_payments_id_booking_id UNIQUE (id, booking_id);
  END IF;
END $$;

COMMENT ON COLUMN public.payments.allocation_status IS
  'Separates gateway capture from rental allocation. conflict_refund_pending marks captured late payments requiring full refund.';

-- C. Payouts Table: Unique Payout Per Booking Constraint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public' AND t.relname = 'payouts' AND c.conname = 'uq_payouts_booking_id'
  ) THEN
    ALTER TABLE public.payouts
      ADD CONSTRAINT uq_payouts_booking_id UNIQUE (booking_id);
  END IF;
END $$;


-- ============================================================================
-- 2. NEW FINANCIAL & IDEMPOTENCY LEDGER TABLES
-- ============================================================================

-- A. Razorpay Webhook Event Ledger (Concurrency, Atomic Leases & Replay Defense)
CREATE TABLE IF NOT EXISTS public.razorpay_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id text NOT NULL,
  event_type text NOT NULL,
  entity_id text,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'processing' CHECK (status IN ('processing', 'completed', 'failed')),
  lease_token uuid NOT NULL DEFAULT gen_random_uuid(),
  lease_expires_at timestamptz NOT NULL,
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  error_message text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_razorpay_webhook_events_event_id UNIQUE (event_id)
);

CREATE INDEX IF NOT EXISTS idx_razorpay_webhook_events_lease
  ON public.razorpay_webhook_events (status, lease_expires_at)
  WHERE status = 'processing';

DROP TRIGGER IF EXISTS trg_razorpay_webhook_events_updated_at ON public.razorpay_webhook_events;
CREATE TRIGGER trg_razorpay_webhook_events_updated_at
  BEFORE UPDATE ON public.razorpay_webhook_events
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.razorpay_webhook_events IS
  'Durable webhook delivery ledger using lease_token ownership to ensure exactly-once payment side effects.';

-- B. Refunds Ledger (Full/Partial Cumulative Audit Trail & Job Claiming)
CREATE TABLE IF NOT EXISTS public.refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.payments(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  amount integer NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  refund_type text NOT NULL DEFAULT 'cancellation'
    CHECK (refund_type IN ('cancellation', 'conflict_resolution', 'deposit_return', 'customer_satisfaction', 'other')),
  gateway text NOT NULL DEFAULT 'razorpay' CHECK (gateway = 'razorpay'),
  gateway_refund_id text,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  lease_token uuid,
  lease_expires_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_refunds_payment_booking
    FOREIGN KEY (payment_id, booking_id) REFERENCES public.payments (id, booking_id) ON DELETE RESTRICT,
  CONSTRAINT uq_refunds_idempotency_key UNIQUE (idempotency_key),
  CONSTRAINT uq_refunds_gateway_refund_id UNIQUE (gateway_refund_id)
);

CREATE INDEX IF NOT EXISTS idx_refunds_payment_id ON public.refunds (payment_id);
CREATE INDEX IF NOT EXISTS idx_refunds_booking_id ON public.refunds (booking_id);
CREATE INDEX IF NOT EXISTS idx_refunds_pending_jobs
  ON public.refunds (status, lease_expires_at)
  WHERE status IN ('pending', 'failed', 'processing');

DROP TRIGGER IF EXISTS trg_refunds_updated_at ON public.refunds;
CREATE TRIGGER trg_refunds_updated_at
  BEFORE UPDATE ON public.refunds
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON TABLE public.refunds IS
  'Audit ledger for outbound Razorpay refunds. Damage deductions are handled via deposit settlement and never dispatched here.';

-- C. Per-Booking Payment Order Creation Lock (Prevents Parallel Duplicate Gateway Orders)
CREATE TABLE IF NOT EXISTS public.booking_payment_locks (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id) ON DELETE RESTRICT,
  lock_token uuid NOT NULL,
  locked_until timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_booking_payment_locks_updated_at ON public.booking_payment_locks;
CREATE TRIGGER trg_booking_payment_locks_updated_at
  BEFORE UPDATE ON public.booking_payment_locks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- ============================================================================
-- 3. INSPECTED CONSTRAINT REPLACEMENTS (BOOKINGS, GIST, NOTIFICATIONS)
-- ============================================================================

-- A. Replace Bookings Status CHECK Constraint to include 'awaiting_payment'
DO $$
DECLARE
  v_con_name text;
  v_count integer;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'c'
    AND a.attname = 'status'
    AND array_length(c.conkey, 1) = 1;

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Constraint replacement aborted: Expected 1 bookings.status CHECK constraint, found %.', v_count;
  END IF;

  SELECT c.conname INTO v_con_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'c'
    AND a.attname = 'status'
    AND array_length(c.conkey, 1) = 1;

  EXECUTE format('ALTER TABLE public.bookings DROP CONSTRAINT %I', v_con_name);

  ALTER TABLE public.bookings
    ADD CONSTRAINT chk_bookings_status
    CHECK (status IN ('pending', 'awaiting_payment', 'confirmed', 'active', 'completed', 'cancelled', 'disputed'));
END $$;

-- B. Replace GiST Exclusion Constraint to include unexpired/active 'awaiting_payment' holds
-- Inclusive boundary '[]' preserved intentionally for RentIt inclusive rental_days = (end - start) + 1.
DO $$
DECLARE
  v_excl_count integer;
BEGIN
  SELECT COUNT(*) INTO v_excl_count
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  WHERE n.nspname = 'public'
    AND t.relname = 'bookings'
    AND c.contype = 'x'
    AND c.conname = 'no_overlapping_confirmed_bookings';

  IF v_excl_count <> 1 THEN
    RAISE EXCEPTION 'Constraint replacement aborted: Expected 1 no_overlapping_confirmed_bookings constraint, found %.', v_excl_count;
  END IF;

  ALTER TABLE public.bookings DROP CONSTRAINT no_overlapping_confirmed_bookings;

  ALTER TABLE public.bookings
    ADD CONSTRAINT no_overlapping_confirmed_bookings
    EXCLUDE USING gist (
      listing_id WITH =,
      daterange(start_date, end_date, '[]') WITH &&
    )
    WHERE (status IN ('awaiting_payment', 'confirmed', 'active'));
END $$;

-- C. Replace Notifications Type CHECK Constraint safely
DO $$
DECLARE
  v_con_name text;
  v_count integer;
BEGIN
  SELECT COUNT(*) INTO v_count
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'notifications'
    AND c.contype = 'c'
    AND a.attname = 'type'
    AND array_length(c.conkey, 1) = 1;

  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Constraint replacement aborted: Expected 1 notifications.type CHECK constraint, found %.', v_count;
  END IF;

  SELECT c.conname INTO v_con_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  JOIN pg_namespace n ON t.relnamespace = n.oid
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
  WHERE n.nspname = 'public'
    AND t.relname = 'notifications'
    AND c.contype = 'c'
    AND a.attname = 'type'
    AND array_length(c.conkey, 1) = 1;

  EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', v_con_name);

  ALTER TABLE public.notifications
    ADD CONSTRAINT chk_notifications_type
    CHECK (type IN (
      'new_message',
      'booking_accepted',
      'booking_awaiting_payment',
      'booking_rejected',
      'booking_active',
      'booking_completed',
      'booking_expired',
      'payment_received',
      'payment_conflict_refund',
      'refund_retry_exhausted',
      'booking_disputed',
      'coordination_updated'
    ));
END $$;


-- ============================================================================
-- 4. CORE ROLE AUTHORIZATION HELPERS (SAFE SEARCH_PATH, NO CUSTOM GUC FLAGS)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.is_service_role()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_pg_role text;
  v_claims_raw text;
  v_claims jsonb;
  v_jwt_role text;
  v_is_super boolean := false;
BEGIN
  -- 1. Unprivileged PostgREST roles can NEVER escalate to service_role via custom GUCs
  v_pg_role := NULLIF(trim(current_setting('role', true)), '');
  IF v_pg_role IN ('anon', 'authenticated', 'authenticator') THEN
    RETURN false;
  END IF;

  -- 2. Parse verified JWT claims payload first when present
  v_claims_raw := NULLIF(trim(current_setting('request.jwt.claims', true)), '');
  IF v_claims_raw IS NOT NULL THEN
    BEGIN
      v_claims := v_claims_raw::jsonb;
      v_jwt_role := NULLIF(trim(v_claims->>'role'), '');
    EXCEPTION WHEN OTHERS THEN
      v_jwt_role := NULL;
    END;
  END IF;

  -- Only check legacy claim GUC if request.jwt.claims was not set
  IF v_jwt_role IS NULL AND v_claims_raw IS NULL THEN
    v_jwt_role := NULLIF(trim(current_setting('request.jwt.claim.role', true)), '');
  END IF;

  IF v_jwt_role IS NULL AND v_claims_raw IS NULL THEN
    BEGIN
      v_jwt_role := auth.role();
    EXCEPTION WHEN OTHERS THEN
      v_jwt_role := NULL;
    END;
  END IF;

  -- 3. PostgREST service_role execution (SET LOCAL ROLE service_role)
  IF v_pg_role = 'service_role' THEN
    IF v_jwt_role IS NOT NULL AND v_jwt_role <> 'service_role' THEN
      RETURN false;
    END IF;
    RETURN true;
  END IF;

  -- 4. Superuser migration / isolated SQL test sessions (SET LOCAL ROLE postgres + service_role claim)
  SELECT COALESCE(r.rolsuper, false)
  INTO v_is_super
  FROM pg_roles r
  WHERE r.rolname = session_user;

  IF v_is_super AND (v_pg_role IS NULL OR v_pg_role IN ('none', 'postgres', 'supabase_admin')) THEN
    RETURN COALESCE(v_jwt_role = 'service_role', false);
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
DECLARE
  v_uid uuid;
BEGIN
  IF public.is_service_role() THEN
    RETURN true;
  END IF;

  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RETURN false;
  END IF;

  RETURN COALESCE(
    (SELECT role = 'admin' FROM public.profiles WHERE id = v_uid),
    false
  );
END;
$$;


-- ============================================================================
-- 5. REMOVE LEGACY GUC-BASED PAYMENT FUNCTIONS & HARDEN LEGACY SEARCH PATHS
-- ============================================================================

REVOKE ALL ON FUNCTION public.verify_payment_webhook(uuid, text, text, text) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.verify_payment_webhook(uuid, text, text, text);

REVOKE ALL ON FUNCTION public.admin_process_payment_refund(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.admin_process_payment_refund(uuid, text);

REVOKE ALL ON FUNCTION public.admin_correct_payment_status(uuid, text, text) FROM PUBLIC, anon, authenticated, service_role;
DROP FUNCTION IF EXISTS public.admin_correct_payment_status(uuid, text, text);

-- Harden legacy bootstrap_first_admin to require verified is_service_role() + safe search_path
CREATE OR REPLACE FUNCTION public.bootstrap_first_admin(admin_email text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_admin_count integer;
  v_user_id uuid;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: bootstrap_first_admin can only be executed from the trusted service_role execution context.';
  END IF;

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
    admin_id, action, entity_type, entity_id, details
  ) VALUES (
    v_user_id,
    'system.bootstrap_first_admin',
    'profile',
    v_user_id::text,
    jsonb_build_object('bootstrapped_email', admin_email, 'executed_by', 'service_role')
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_first_admin(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bootstrap_first_admin(text) TO service_role;

-- Harden search_path = public, pg_temp on all pre-007 SECURITY DEFINER functions
ALTER FUNCTION public.set_updated_at() SET search_path = public, pg_temp;
ALTER FUNCTION public.handle_new_user() SET search_path = public, pg_temp;
ALTER FUNCTION public.update_my_phone(text) SET search_path = public, pg_temp;
ALTER FUNCTION public.grant_admin_role(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.admin_transfer_listing_ownership(uuid, uuid, text) SET search_path = public, pg_temp;
ALTER FUNCTION public.enforce_listing_integrity() SET search_path = public, pg_temp;
ALTER FUNCTION public.enforce_listing_image_moderation() SET search_path = public, pg_temp;
ALTER FUNCTION public.validate_review_integrity() SET search_path = public, pg_temp;
ALTER FUNCTION public.handle_new_booking_message_notification() SET search_path = public, pg_temp;


-- ============================================================================
-- 6. PROFILE & REVIEW RATING SECURITY (ZERO CUSTOM GUC AUTHORIZATION)
-- Preserves existing profile update compatibility (phone, full_name, etc.)
-- while locking all privileged/aggregate fields via database verification.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actual_rating numeric(3,2);
  v_actual_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    NEW.id := OLD.id;
    NEW.role := OLD.role;
    NEW.is_verified := OLD.is_verified;
    NEW.is_super_owner := OLD.is_super_owner;
    NEW.can_rent := OLD.can_rent;
    NEW.can_host := OLD.can_host;
    NEW.email := OLD.email;
    NEW.created_at := OLD.created_at;

    -- Verify rating & review_count match real reviews instead of trusting a GUC flag
    IF (NEW.rating IS DISTINCT FROM OLD.rating) OR (NEW.review_count IS DISTINCT FROM OLD.review_count) THEN
      SELECT
        COALESCE(ROUND(AVG(r.rating)::numeric, 2), 5.00),
        COUNT(*)::integer
      INTO v_actual_rating, v_actual_count
      FROM public.reviews r
      JOIN public.listings l ON l.id = r.listing_id
      WHERE l.owner_id = NEW.id AND r.is_public = true;

      IF (NEW.rating IS DISTINCT FROM v_actual_rating) OR (NEW.review_count IS DISTINCT FROM v_actual_count) THEN
        NEW.rating := OLD.rating;
        NEW.review_count := OLD.review_count;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_review_aggregates()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_listing_id uuid;
  v_owner_id uuid;
  v_new_rating numeric(3,2);
  v_new_count integer;
BEGIN
  v_listing_id := COALESCE(NEW.listing_id, OLD.listing_id);

  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = v_listing_id;

  IF v_owner_id IS NOT NULL THEN
    SELECT
      COALESCE(ROUND(AVG(r.rating)::numeric, 2), 5.00),
      COUNT(*)::integer
    INTO v_new_rating, v_new_count
    FROM public.reviews r
    JOIN public.listings l ON l.id = r.listing_id
    WHERE l.owner_id = v_owner_id AND r.is_public = true;

    UPDATE public.profiles
    SET
      rating = v_new_rating,
      review_count = v_new_count,
      updated_at = now()
    WHERE id = v_owner_id;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;


-- ============================================================================
-- 7. BOOKING STATE MACHINE & NULL-SAFE CONTRACT IMMUTABILITY
-- ============================================================================

-- A. Booking Creation (Fixed search_path)
CREATE OR REPLACE FUNCTION public.process_booking_creation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
  SELECT * INTO v_listing FROM public.listings WHERE id = NEW.listing_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The selected rental listing does not exist.';
  END IF;

  IF v_listing.status <> 'approved' OR NOT v_listing.is_active THEN
    RAISE EXCEPTION 'This gear listing is currently not available for booking.';
  END IF;

  NEW.owner_id := v_listing.owner_id;

  IF NEW.renter_id = NEW.owner_id THEN
    RAISE EXCEPTION 'You cannot book your own equipment listing.';
  END IF;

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
  NEW.daily_rate := v_listing.daily_price;
  NEW.rental_amount := NEW.daily_rate * NEW.rental_days;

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

  IF v_commission_pct < 0 OR v_commission_pct > 100 THEN
    v_commission_pct := 10;
  END IF;
  IF v_min_fee_inr < 0 THEN
    v_min_fee_inr := 49;
  END IF;

  NEW.platform_fee := ROUND((NEW.rental_amount * (v_commission_pct / 100.0))::numeric);
  IF NEW.platform_fee < v_min_fee_inr THEN
    NEW.platform_fee := v_min_fee_inr;
  END IF;

  NEW.security_deposit := v_listing.security_deposit;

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

  IF NEW.booking_number IS NULL OR NEW.booking_number = '' THEN
    NEW.booking_number := 'RNT-' || TO_CHAR(now(), 'YYYYMM') || '-' || UPPER(SUBSTRING(gen_random_uuid()::text FROM 1 FOR 6));
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending';
    NEW.deposit_status := CASE WHEN NEW.security_deposit > 0 THEN 'held' ELSE 'none' END;
    NEW.payment_expires_at := NULL;
    NEW.cancelled_by := NULL;
    NEW.cancelled_at := NULL;
    NEW.cancellation_reason := NULL;
  END IF;

  RETURN NEW;
END;
$$;

-- B. Contract Field Immutability (Null-Safe IS DISTINCT FROM + Deposit Lock)
CREATE OR REPLACE FUNCTION public.protect_booking_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    IF (NEW.id IS DISTINCT FROM OLD.id) OR
       (NEW.listing_id IS DISTINCT FROM OLD.listing_id) OR
       (NEW.renter_id IS DISTINCT FROM OLD.renter_id) OR
       (NEW.owner_id IS DISTINCT FROM OLD.owner_id) OR
       (NEW.start_date IS DISTINCT FROM OLD.start_date) OR
       (NEW.end_date IS DISTINCT FROM OLD.end_date) OR
       (NEW.rental_days IS DISTINCT FROM OLD.rental_days) OR
       (NEW.handover_method IS DISTINCT FROM OLD.handover_method) OR
       (NEW.delivery_fee IS DISTINCT FROM OLD.delivery_fee) OR
       (NEW.daily_rate IS DISTINCT FROM OLD.daily_rate) OR
       (NEW.rental_amount IS DISTINCT FROM OLD.rental_amount) OR
       (NEW.platform_fee IS DISTINCT FROM OLD.platform_fee) OR
       (NEW.security_deposit IS DISTINCT FROM OLD.security_deposit) OR
       (NEW.total_amount IS DISTINCT FROM OLD.total_amount) OR
       (NEW.booking_number IS DISTINCT FROM OLD.booking_number) OR
       (NEW.deposit_status IS DISTINCT FROM OLD.deposit_status) OR
       (NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
      RAISE EXCEPTION 'Contract violation: Core booking contract, pricing, and deposit fields cannot be modified after creation.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- C. State Machine Transitions (BEFORE UPDATE)
-- Enforces strict NULL-safe authorization & requires captured + allocated payment for confirmed/active.
CREATE OR REPLACE FUNCTION public.enforce_booking_transitions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_service boolean;
  v_is_admin boolean;
  v_caller_id uuid;
  v_has_captured_payment boolean;
BEGIN
  v_is_service := public.is_service_role();
  v_is_admin := public.is_admin();
  v_caller_id := auth.uid();

  -- Even trusted admins/service_role MUST NOT confirm or activate a booking without a captured, allocated payment!
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('confirmed', 'active') THEN
    SELECT EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.booking_id = OLD.id
        AND p.payer_id = OLD.renter_id
        AND p.amount = OLD.total_amount
        AND p.currency = 'INR'
        AND p.gateway = 'razorpay'
        AND p.status = 'captured'
        AND p.allocation_status = 'allocated'
    ) INTO v_has_captured_payment;

    IF NOT v_has_captured_payment THEN
      RAISE EXCEPTION 'Security guard: Booking cannot enter "%" status without a captured, allocated Razorpay payment matching total_amount.', NEW.status;
    END IF;
  END IF;

  -- 1. Service-role & Admin override (after payment invariant check above)
  IF v_is_service OR v_is_admin THEN
    RETURN NEW;
  END IF;

  -- 2. Strict NULL-safe participant verification (blocks anonymous auth.uid() IS NULL)
  IF v_caller_id IS NULL OR
     (v_caller_id IS DISTINCT FROM OLD.renter_id AND v_caller_id IS DISTINCT FROM OLD.owner_id) THEN
    RAISE EXCEPTION 'Access denied: Only authenticated booking participants or administrators can update booking records.';
  END IF;

  -- 3. Terminal status lockdown
  IF OLD.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Terminal status lockdown: Booking in % status cannot be modified.', OLD.status;
  END IF;

  -- 4. Disputed status lockdown
  IF OLD.status = 'disputed' THEN
    RAISE EXCEPTION 'Disputed bookings are locked and can only be resolved by administrators.';
  END IF;

  -- 5. Same-status updates (Notes updates only; lock lifecycle columns)
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    NEW.cancellation_reason := OLD.cancellation_reason;
    NEW.cancelled_by := OLD.cancelled_by;
    NEW.cancelled_at := OLD.cancelled_at;
    NEW.payment_expires_at := OLD.payment_expires_at;

    IF NEW.handover_notes IS DISTINCT FROM OLD.handover_notes THEN
      IF OLD.status NOT IN ('pending', 'awaiting_payment', 'confirmed', 'active') THEN
        RAISE EXCEPTION 'Handover notes cannot be modified in % status.', OLD.status;
      END IF;
    END IF;

    IF NEW.return_notes IS DISTINCT FROM OLD.return_notes THEN
      IF OLD.status IS DISTINCT FROM 'active' THEN
        RAISE EXCEPTION 'Return notes can only be recorded during an active rental.';
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- 6. Prevent non-cancellation updates from tampering with cancellation/expiry fields
  IF NEW.status IS DISTINCT FROM 'cancelled' THEN
    NEW.cancellation_reason := OLD.cancellation_reason;
    NEW.cancelled_by := OLD.cancelled_by;
    NEW.cancelled_at := OLD.cancelled_at;
  END IF;

  IF NOT (OLD.status = 'pending' AND NEW.status = 'awaiting_payment') THEN
    NEW.payment_expires_at := OLD.payment_expires_at;
  END IF;

  -- PENDING TRANSITIONS:
  IF OLD.status = 'pending' THEN
    IF NEW.status = 'awaiting_payment' THEN
      IF v_caller_id IS DISTINCT FROM OLD.owner_id THEN
        RAISE EXCEPTION 'Unauthorized: Only the equipment owner can accept a booking request.';
      END IF;
      NEW.payment_expires_at := now() + interval '30 minutes';
    ELSIF NEW.status = 'confirmed' THEN
      RAISE EXCEPTION 'Security violation: Owners cannot confirm a pending booking without payment. Accepting moves the booking to awaiting_payment.';
    ELSIF NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now();
      NEW.cancelled_by := v_caller_id;
      IF NEW.cancellation_reason IS NULL OR trim(NEW.cancellation_reason) = '' THEN
        NEW.cancellation_reason := CASE
          WHEN v_caller_id = OLD.owner_id THEN 'Booking request declined by equipment owner.'
          ELSE 'Booking request cancelled by renter.'
        END;
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid transition: Pending requests can only transition to awaiting_payment or cancelled.';
    END IF;
    RETURN NEW;
  END IF;

  -- AWAITING_PAYMENT TRANSITIONS:
  IF OLD.status = 'awaiting_payment' THEN
    IF NEW.status = 'confirmed' THEN
      RAISE EXCEPTION 'Security violation: Direct client transition to confirmed is blocked. Confirmation requires backend payment verification.';
    ELSIF NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now();
      NEW.cancelled_by := v_caller_id;
      IF NEW.cancellation_reason IS NULL OR trim(NEW.cancellation_reason) = '' THEN
        NEW.cancellation_reason := 'Cancelled before payment completion.';
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid transition: awaiting_payment can only transition to confirmed (via backend verification) or cancelled.';
    END IF;
    RETURN NEW;
  END IF;

  -- CONFIRMED TRANSITIONS:
  IF OLD.status = 'confirmed' THEN
    IF NEW.status = 'active' THEN
      IF v_caller_id IS DISTINCT FROM OLD.owner_id THEN
        RAISE EXCEPTION 'Unauthorized: Only the equipment owner can activate the booking upon gear handover.';
      END IF;
      -- Payment existence already verified above
    ELSIF NEW.status = 'cancelled' THEN
      NEW.cancelled_at := now();
      NEW.cancelled_by := v_caller_id;
      IF NEW.cancellation_reason IS NULL OR trim(NEW.cancellation_reason) = '' THEN
        NEW.cancellation_reason := 'Reservation cancelled by ' || CASE WHEN v_caller_id = OLD.owner_id THEN 'owner' ELSE 'renter' END;
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid transition: Confirmed bookings can only transition to active or cancelled.';
    END IF;
    RETURN NEW;
  END IF;

  -- ACTIVE TRANSITIONS:
  IF OLD.status = 'active' THEN
    IF NEW.status = 'completed' THEN
      IF v_caller_id IS DISTINCT FROM OLD.owner_id THEN
        RAISE EXCEPTION 'Unauthorized: Only the equipment owner can verify return and complete the rental.';
      END IF;
    ELSIF NEW.status = 'disputed' THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Invalid transition: Active rentals can only transition to completed or disputed.';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Invalid booking state transition from % to %.', OLD.status, NEW.status;
END;
$$;


-- ============================================================================
-- 8. PAYMENT INITIATION & INTEGRITY TRIGGERS (SERVICE-ROLE CONTROLLED)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.process_payment_initiation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_order_id text;
  v_has_captured boolean;
BEGIN
  -- 1. Only trusted backend service_role should create payment records
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Payments must be initiated via the trusted backend order API.';
  END IF;

  -- 2. Lock and verify booking exists and is ready for payment
  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = NEW.booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced rental booking % does not exist.', NEW.booking_id;
  END IF;

  IF v_booking.status IS DISTINCT FROM 'awaiting_payment' THEN
    RAISE EXCEPTION 'Payment hold denied: Booking status is "%" (expected awaiting_payment).', v_booking.status;
  END IF;

  IF v_booking.payment_expires_at IS NULL THEN
    RAISE EXCEPTION 'Payment hold denied: Booking % has no payment_expires_at timestamp.', v_booking.id;
  END IF;

  IF v_booking.payment_expires_at <= now() THEN
    RAISE EXCEPTION 'Payment hold denied: Booking payment window has expired.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE booking_id = v_booking.id AND status = 'captured'
  ) INTO v_has_captured;

  IF v_has_captured THEN
    RAISE EXCEPTION 'Payment conflict: Booking % already has a captured payment.', v_booking.id;
  END IF;

  -- 3. Authoritatively derive financial and participant values
  NEW.payer_id := v_booking.renter_id;
  NEW.amount := v_booking.total_amount;
  NEW.currency := 'INR';
  NEW.gateway := 'razorpay';

  -- 4. Force initial pending / unallocated state
  NEW.status := 'pending';
  NEW.allocation_status := 'unallocated';
  NEW.gateway_payment_id := NULL;
  NEW.gateway_signature := NULL;
  NEW.payment_method := NULL;
  NEW.paid_at := NULL;

  -- 5. Sync Razorpay order ID (required for backend checkout orders)
  v_order_id := NULLIF(trim(COALESCE(NEW.razorpay_order_id, NEW.gateway_order_id)), '');
  IF v_order_id IS NULL OR length(v_order_id) > 100 THEN
    RAISE EXCEPTION 'Invalid Razorpay order ID supplied during payment initiation.';
  END IF;
  NEW.razorpay_order_id := v_order_id;
  NEW.gateway_order_id := v_order_id;

  IF NEW.metadata IS NULL OR jsonb_typeof(NEW.metadata) <> 'object' THEN
    NEW.metadata := jsonb_build_object('booking_number', v_booking.booking_number, 'initiated_at', now());
  ELSE
    NEW.metadata := jsonb_build_object('booking_number', v_booking.booking_number, 'initiated_at', now()) || NEW.metadata;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_process_payment_initiation ON public.payments;
CREATE TRIGGER trg_process_payment_initiation
  BEFORE INSERT ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.process_payment_initiation();

CREATE OR REPLACE FUNCTION public.protect_payment_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- 1. Strict service_role check (no GUC flags, no client/browser updates)
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Payment records can only be updated by trusted backend payment workers.';
  END IF;

  -- 2. Immutable identity & amount attributes (raise explicit exception if tampered)
  IF (NEW.id IS DISTINCT FROM OLD.id) OR
     (NEW.booking_id IS DISTINCT FROM OLD.booking_id) OR
     (NEW.payer_id IS DISTINCT FROM OLD.payer_id) OR
     (NEW.amount IS DISTINCT FROM OLD.amount) OR
     (NEW.currency IS DISTINCT FROM OLD.currency) OR
     (NEW.gateway IS DISTINCT FROM OLD.gateway) OR
     (NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'Payment immutability violation: Core payment identity, amount, currency, and gateway cannot be modified.';
  END IF;

  -- 3. Strict payment status state machine
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'pending' AND NEW.status NOT IN ('captured', 'failed') THEN
      RAISE EXCEPTION 'Invalid payment transition: Pending payment cannot transition directly to %.', NEW.status;
    ELSIF OLD.status = 'captured' AND NEW.status <> 'refunded' THEN
      RAISE EXCEPTION 'Invalid payment transition: Captured payment can only transition to refunded (not %).', NEW.status;
    ELSIF OLD.status IN ('refunded', 'failed') THEN
      RAISE EXCEPTION 'Terminal payment state: % payments cannot transition to %.', OLD.status, NEW.status;
    END IF;
  END IF;

  -- 4. Validate allocation_status transitions
  IF NEW.allocation_status IS DISTINCT FROM OLD.allocation_status THEN
    IF OLD.allocation_status = 'unallocated' AND NEW.allocation_status NOT IN ('allocated', 'conflict_refund_pending') THEN
      RAISE EXCEPTION 'Invalid allocation transition: unallocated -> % is prohibited.', NEW.allocation_status;
    ELSIF OLD.allocation_status IN ('allocated', 'conflict_refund_pending') AND NEW.allocation_status <> 'released' THEN
      RAISE EXCEPTION 'Invalid allocation transition: % -> % is prohibited.', OLD.allocation_status, NEW.allocation_status;
    ELSIF OLD.allocation_status = 'released' THEN
      RAISE EXCEPTION 'Terminal allocation state: released cannot change.';
    END IF;
  END IF;

  -- 5. Requirements when capturing
  IF NEW.status = 'captured' AND OLD.status = 'pending' THEN
    IF NEW.gateway <> 'razorpay' OR NEW.currency <> 'INR' THEN
      RAISE EXCEPTION 'Invalid payment capture: Only INR Razorpay payments are supported.';
    END IF;

    IF NEW.gateway_payment_id IS NULL OR trim(NEW.gateway_payment_id) = '' THEN
      RAISE EXCEPTION 'Invalid payment capture: gateway_payment_id is required.';
    END IF;

    IF NEW.allocation_status NOT IN ('allocated', 'conflict_refund_pending') THEN
      RAISE EXCEPTION 'Invalid payment capture: allocation_status must be allocated or conflict_refund_pending.';
    END IF;

    NEW.paid_at := COALESCE(NEW.paid_at, now());
  END IF;

  -- 6. Once captured/refunded, lock gateway payment references
  IF OLD.status IN ('captured', 'refunded') THEN
    IF (NEW.gateway_payment_id IS DISTINCT FROM OLD.gateway_payment_id) OR
       (NEW.razorpay_order_id IS DISTINCT FROM OLD.razorpay_order_id) OR
       (NEW.gateway_order_id IS DISTINCT FROM OLD.gateway_order_id) OR
       (NEW.paid_at IS DISTINCT FROM OLD.paid_at) THEN
      RAISE EXCEPTION 'Captured payment references and paid_at timestamp are immutable.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_payment_integrity ON public.payments;
CREATE TRIGGER trg_protect_payment_integrity
  BEFORE UPDATE ON public.payments
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_payment_integrity();


-- ============================================================================
-- 9. PAYOUT GENERATION & COMPREHENSIVE PAYOUT INTEGRITY
-- Booking completion financial accounting:
--   gross_amount = rental_amount + platform_fee + COALESCE(delivery_fee, 0)
--   platform_commission = platform_fee
--   net_payout = gross_amount - platform_commission  (= rental_amount + delivery_fee)
-- Security deposit is held/settled separately via deposit_status & refunds/forfeiture.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_booking_payout_generation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_has_valid_payment boolean;
  v_gross integer;
  v_commission integer;
  v_net integer;
  v_has_open_dispute boolean;
  v_has_unresolved_refund boolean;
  v_deposit_pending boolean;
  v_initial_status text;
  v_notes text;
BEGIN
  -- 1. Only trigger when active rental transitions to completed
  IF NOT (OLD.status = 'active' AND NEW.status = 'completed') THEN
    RETURN NEW;
  END IF;

  -- 2. Verify payment is genuinely captured & allocated for this booking
  SELECT EXISTS (
    SELECT 1 FROM public.payments p
    WHERE p.booking_id = NEW.id
      AND p.payer_id = NEW.renter_id
      AND p.amount = NEW.total_amount
      AND p.currency = 'INR'
      AND p.gateway = 'razorpay'
      AND p.status = 'captured'
      AND p.allocation_status = 'allocated'
  ) INTO v_has_valid_payment;

  IF NOT v_has_valid_payment THEN
    -- Never generate a payout for an unpaid or conflict-allocated booking
    RETURN NEW;
  END IF;

  -- 3. Idempotent one-payout-per-booking guard
  IF EXISTS (SELECT 1 FROM public.payouts WHERE booking_id = NEW.id) THEN
    RETURN NEW;
  END IF;

  -- 4. Authoritative payout financial math
  v_gross := NEW.rental_amount + NEW.platform_fee + COALESCE(NEW.delivery_fee, 0);
  v_commission := NEW.platform_fee;
  v_net := v_gross - v_commission;

  -- 5. Inspect reports using actual public.reports schema (target_type, target_id, status IN ('open', 'under_review'))
  SELECT EXISTS (
    SELECT 1 FROM public.reports r
    WHERE r.target_type = 'booking'
      AND (r.target_id = NEW.id::text OR r.target_id = NEW.booking_number)
      AND r.status IN ('open', 'under_review')
  ) INTO v_has_open_dispute;

  -- 6. Check unresolved refunds
  SELECT EXISTS (
    SELECT 1 FROM public.refunds rf
    WHERE rf.booking_id = NEW.id
      AND rf.status IN ('pending', 'processing', 'failed')
  ) INTO v_has_unresolved_refund;

  -- 7. Check whether security deposit still awaits settlement
  v_deposit_pending := (NEW.security_deposit > 0 AND NEW.deposit_status NOT IN ('refunded', 'forfeited', 'partially_refunded'));

  IF v_has_open_dispute THEN
    v_initial_status := 'held';
    v_notes := 'Payout held automatically due to open dispute or report.';
  ELSIF v_has_unresolved_refund THEN
    v_initial_status := 'held';
    v_notes := 'Payout held automatically until pending refund settles.';
  ELSIF v_deposit_pending THEN
    v_initial_status := 'held';
    v_notes := 'Payout held awaiting security deposit settlement inspection.';
  ELSE
    v_initial_status := 'pending';
    v_notes := 'Eligible for owner disbursement following clean rental completion.';
  END IF;

  INSERT INTO public.payouts (
    booking_id,
    owner_id,
    gross_amount,
    platform_commission,
    net_payout,
    currency,
    payout_method,
    status,
    notes
  ) VALUES (
    NEW.id,
    NEW.owner_id,
    v_gross,
    v_commission,
    v_net,
    'INR',
    'bank_transfer',
    v_initial_status,
    v_notes
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_payout_generation ON public.bookings;
CREATE TRIGGER trg_booking_payout_generation
  AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_booking_payout_generation();

CREATE OR REPLACE FUNCTION public.protect_payout_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_expected_gross integer;
  v_expected_commission integer;
  v_expected_net integer;
  v_allocated_payment_amount integer;
  v_has_valid_payment boolean;
  v_has_conflict_payment boolean;
  v_has_open_dispute boolean;
  v_has_unresolved_refund boolean;
  v_total_refunds integer;
  v_remaining_funds integer;
  v_needs_clearance boolean;
  v_invoker_is_super boolean := false;
BEGIN
  -- Strict execution context guard (works under SECURITY INVOKER for both service_role & internal postgres trigger)
  IF TG_OP = 'UPDATE' AND NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Payout updates require service_role execution context.';
  END IF;

  IF TG_OP = 'INSERT' AND NOT public.is_service_role() THEN
    SELECT COALESCE(r.rolsuper, false) INTO v_invoker_is_super
    FROM pg_roles r WHERE r.rolname = current_user;

    IF NOT v_invoker_is_super THEN
      RAISE EXCEPTION 'Access denied: Direct payout creation is prohibited.';
    END IF;
  END IF;

  -- 1. INSERT PROTECTIONS
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Integrity error: Referenced booking % does not exist.', NEW.booking_id;
    END IF;

    -- Serialize concurrently with any refund operation on this booking's payment(s)
    PERFORM 1 FROM public.payments WHERE booking_id = NEW.booking_id ORDER BY id FOR UPDATE;

    IF v_booking.status IS DISTINCT FROM 'completed' THEN
      RAISE EXCEPTION 'Eligibility violation: Payout cannot be created for non-completed booking (status: %).', v_booking.status;
    END IF;

    IF NEW.owner_id IS DISTINCT FROM v_booking.owner_id THEN
      RAISE EXCEPTION 'Integrity violation: Payout owner_id must match booking owner_id.';
    END IF;

    IF NEW.currency IS DISTINCT FROM 'INR' THEN
      RAISE EXCEPTION 'Integrity violation: Payout currency must be INR.';
    END IF;

    -- Prevent direct insertion into processing or completed
    IF NEW.status IN ('processing', 'completed') THEN
      RAISE EXCEPTION 'Security violation: Payout cannot be inserted directly into % status.', NEW.status;
    END IF;

    -- Verify payment captured & allocated
    SELECT EXISTS (
      SELECT 1 FROM public.payments p
      WHERE p.booking_id = NEW.booking_id
        AND p.payer_id = v_booking.renter_id
        AND p.amount = v_booking.total_amount
        AND p.currency = 'INR'
        AND p.gateway = 'razorpay'
        AND p.status = 'captured'
        AND p.allocation_status = 'allocated'
    ) INTO v_has_valid_payment;

    IF NOT v_has_valid_payment THEN
      RAISE EXCEPTION 'Eligibility violation: Cannot generate payout without a captured, allocated payment.';
    END IF;

    -- Validate financial calculations strictly against booking
    v_expected_gross := v_booking.rental_amount + v_booking.platform_fee + COALESCE(v_booking.delivery_fee, 0);
    v_expected_commission := v_booking.platform_fee;
    v_expected_net := v_expected_gross - v_expected_commission;

    IF (NEW.gross_amount IS DISTINCT FROM v_expected_gross) OR
       (NEW.platform_commission IS DISTINCT FROM v_expected_commission) OR
       (NEW.net_payout IS DISTINCT FROM v_expected_net) OR
       (NEW.net_payout < 0) THEN
      RAISE EXCEPTION 'Financial violation: Payout amounts (gross=%, commission=%, net=%) do not match booking math (expected %, %, %).',
        NEW.gross_amount, NEW.platform_commission, NEW.net_payout,
        v_expected_gross, v_expected_commission, v_expected_net;
    END IF;

    -- If inserting directly as pending (eligible for payout), verify clearance & cash sufficiency guards too
    IF NEW.status = 'pending' THEN
      SELECT EXISTS (
        SELECT 1 FROM public.reports r
        WHERE r.target_type = 'booking'
          AND (r.target_id = v_booking.id::text OR r.target_id = v_booking.booking_number)
          AND r.status IN ('open', 'under_review')
      ) INTO v_has_open_dispute;

      IF v_has_open_dispute THEN
        RAISE EXCEPTION 'Dispute guard: Payout cannot start in pending while open reports exist; must be held.';
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.refunds rf
        WHERE rf.booking_id = v_booking.id
          AND rf.status IN ('pending', 'processing', 'failed')
      ) INTO v_has_unresolved_refund;

      IF v_has_unresolved_refund THEN
        RAISE EXCEPTION 'Refund guard: Payout cannot start in pending while unresolved refunds exist; must be held.';
      END IF;

      IF v_booking.security_deposit > 0 AND v_booking.deposit_status NOT IN ('refunded', 'forfeited', 'partially_refunded') THEN
        RAISE EXCEPTION 'Deposit guard: Payout cannot start in pending while security deposit awaits settlement (status: %); must be held.', v_booking.deposit_status;
      END IF;

      SELECT COALESCE(MAX(p.amount), 0) INTO v_allocated_payment_amount
      FROM public.payments p
      WHERE p.booking_id = NEW.booking_id
        AND p.payer_id = v_booking.renter_id
        AND p.amount = v_booking.total_amount
        AND p.currency = 'INR'
        AND p.gateway = 'razorpay'
        AND p.status = 'captured'
        AND p.allocation_status = 'allocated';

      SELECT COALESCE(SUM(rf.amount), 0) INTO v_total_refunds
      FROM public.refunds rf
      WHERE rf.booking_id = v_booking.id
        AND rf.status IN ('pending', 'processing', 'completed');

      v_remaining_funds := v_allocated_payment_amount - v_total_refunds;
      IF v_remaining_funds < NEW.net_payout THEN
        RAISE EXCEPTION 'Financial sufficiency guard: Remaining captured funds (% INR) are insufficient for net payout (% INR).',
          v_remaining_funds, NEW.net_payout;
      END IF;
    END IF;

    NEW.processed_at := NULL;
    NEW.processed_by := NULL;
    NEW.payout_reference := NULL;

    RETURN NEW;
  END IF;

  -- 2. UPDATE PROTECTIONS
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'completed' THEN
      RAISE EXCEPTION 'Terminal payout: Completed payouts are immutable and cannot be modified or reopened.';
    END IF;

    -- Financial and ownership fields are strictly immutable even for service_role
    IF (NEW.id IS DISTINCT FROM OLD.id) OR
       (NEW.booking_id IS DISTINCT FROM OLD.booking_id) OR
       (NEW.owner_id IS DISTINCT FROM OLD.owner_id) OR
       (NEW.gross_amount IS DISTINCT FROM OLD.gross_amount) OR
       (NEW.platform_commission IS DISTINCT FROM OLD.platform_commission) OR
       (NEW.net_payout IS DISTINCT FROM OLD.net_payout) OR
       (NEW.currency IS DISTINCT FROM OLD.currency) OR
       (NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
      RAISE EXCEPTION 'Payout immutability violation: Financial and ownership fields on payouts cannot be modified after creation.';
    END IF;

    v_needs_clearance :=
      (NEW.status IN ('processing', 'completed')) OR
      (NEW.status = 'pending' AND OLD.status IS DISTINCT FROM 'pending');

    IF v_needs_clearance THEN
      SELECT * INTO v_booking FROM public.bookings WHERE id = OLD.booking_id FOR UPDATE;
      IF NOT FOUND OR v_booking.status IS DISTINCT FROM 'completed' THEN
        RAISE EXCEPTION 'Eligibility violation: Payout requires booking status = completed (found %).', v_booking.status;
      END IF;

      -- Consistent lock order: bookings -> payments -> refunds serializes against create_refund_intent & protect_refund_integrity
      PERFORM 1 FROM public.payments WHERE booking_id = OLD.booking_id ORDER BY id FOR UPDATE;

      IF v_booking.owner_id IS DISTINCT FROM OLD.owner_id THEN
        RAISE EXCEPTION 'Ownership violation: Booking owner no longer matches payout owner.';
      END IF;

      v_expected_gross := v_booking.rental_amount + v_booking.platform_fee + COALESCE(v_booking.delivery_fee, 0);
      v_expected_commission := v_booking.platform_fee;
      v_expected_net := v_expected_gross - v_expected_commission;

      IF (OLD.gross_amount IS DISTINCT FROM v_expected_gross) OR
         (OLD.platform_commission IS DISTINCT FROM v_expected_commission) OR
         (OLD.net_payout IS DISTINCT FROM v_expected_net) THEN
        RAISE EXCEPTION 'Financial integrity violation: Existing payout row amounts disagree with booking record.';
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.booking_id = OLD.booking_id
          AND p.payer_id = v_booking.renter_id
          AND p.amount = v_booking.total_amount
          AND p.currency = 'INR'
          AND p.gateway = 'razorpay'
          AND p.status = 'captured'
          AND p.allocation_status = 'allocated'
      ),
      COALESCE((
        SELECT MAX(p.amount) FROM public.payments p
        WHERE p.booking_id = OLD.booking_id
          AND p.payer_id = v_booking.renter_id
          AND p.amount = v_booking.total_amount
          AND p.currency = 'INR'
          AND p.gateway = 'razorpay'
          AND p.status = 'captured'
          AND p.allocation_status = 'allocated'
      ), 0)
      INTO v_has_valid_payment, v_allocated_payment_amount;

      SELECT EXISTS (
        SELECT 1 FROM public.payments p
        WHERE p.booking_id = OLD.booking_id
          AND p.allocation_status = 'conflict_refund_pending'
      ) INTO v_has_conflict_payment;

      IF NOT v_has_valid_payment OR v_has_conflict_payment THEN
        RAISE EXCEPTION 'Payment guard: Cannot release payout without a verified, non-conflicted captured payment.';
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.reports r
        WHERE r.target_type = 'booking'
          AND (r.target_id = OLD.booking_id::text OR r.target_id = v_booking.booking_number)
          AND r.status IN ('open', 'under_review')
      ) INTO v_has_open_dispute;

      IF v_has_open_dispute THEN
        RAISE EXCEPTION 'Dispute clearance error: Cannot release payout while an open or under_review report exists.';
      END IF;

      SELECT EXISTS (
        SELECT 1 FROM public.refunds rf
        WHERE rf.booking_id = OLD.booking_id
          AND rf.status IN ('pending', 'processing', 'failed')
      ) INTO v_has_unresolved_refund;

      IF v_has_unresolved_refund THEN
        RAISE EXCEPTION 'Refund clearance error: Cannot release payout while pending, processing, or failed refunds exist.';
      END IF;

      IF v_booking.security_deposit > 0 AND v_booking.deposit_status NOT IN ('refunded', 'forfeited', 'partially_refunded') THEN
        RAISE EXCEPTION 'Deposit clearance error: Positive security deposit must be settled (current status: %) before payout release.', v_booking.deposit_status;
      END IF;

      SELECT COALESCE(SUM(rf.amount), 0) INTO v_total_refunds
      FROM public.refunds rf
      WHERE rf.booking_id = OLD.booking_id
        AND rf.status IN ('pending', 'processing', 'completed');

      v_remaining_funds := v_allocated_payment_amount - v_total_refunds;
      IF v_remaining_funds < OLD.net_payout THEN
        RAISE EXCEPTION 'Financial sufficiency error: Remaining captured funds (% INR) after refunds (% INR) are insufficient for net payout (% INR).',
          v_remaining_funds, v_total_refunds, OLD.net_payout;
      END IF;
    END IF;

    -- processed_at lifecycle
    IF NEW.status = 'completed' THEN
      IF NEW.payout_reference IS NULL OR length(trim(NEW.payout_reference)) < 3 THEN
        RAISE EXCEPTION 'Payout reference (min 3 characters) is required when completing a payout.';
      END IF;
      NEW.processed_at := now();
    ELSE
      NEW.processed_at := NULL;
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_payout_integrity ON public.payouts;
CREATE TRIGGER trg_protect_payout_integrity
  BEFORE INSERT OR UPDATE ON public.payouts
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_payout_integrity();


-- ============================================================================
-- 10. REFUND INTEGRITY & CUMULATIVE REFUND ENFORCEMENT
-- ============================================================================

CREATE OR REPLACE FUNCTION public.protect_refund_integrity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_reserved_refunds integer;
  v_completed_refunds integer;
  v_invoker_is_super boolean := false;
BEGIN
  -- 0. Execution context guard: updates require service_role; inserts require service_role or internal postgres trigger
  IF TG_OP = 'UPDATE' AND NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Refund updates require service_role execution context.';
  END IF;

  IF TG_OP = 'INSERT' AND NOT public.is_service_role() THEN
    SELECT COALESCE(r.rolsuper, false) INTO v_invoker_is_super
    FROM pg_roles r WHERE r.rolname = current_user;

    IF NOT v_invoker_is_super THEN
      RAISE EXCEPTION 'Access denied: Direct refund creation is prohibited.';
    END IF;
  END IF;

  -- 1. Lock parent payment (also serializes against payout clearance)
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = NEW.payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced payment record % does not exist.', NEW.payment_id;
  END IF;

  IF v_payment.status NOT IN ('captured', 'refunded') THEN
    RAISE EXCEPTION 'Invalid payment state: Cannot refund payment in "%" status.', v_payment.status;
  END IF;

  -- 2. Verify booking linkage & currency match parent payment
  IF NEW.booking_id IS DISTINCT FROM v_payment.booking_id THEN
    RAISE EXCEPTION 'Refund integrity error: Refund booking_id (%) must match payment booking_id (%).',
      NEW.booking_id, v_payment.booking_id;
  END IF;

  IF NEW.currency IS DISTINCT FROM 'INR' OR v_payment.currency IS DISTINCT FROM 'INR' THEN
    RAISE EXCEPTION 'Refund currency must be INR.';
  END IF;

  -- 3. Explicit rejection of damage deductions on refunds ledger
  IF (NEW.metadata IS NOT NULL AND (NEW.metadata->>'is_damage_deduction') = 'true') THEN
    RAISE EXCEPTION 'Invalid operation: Damage deductions are retained forfeitures, not gateway refunds.';
  END IF;

  -- 4. Sum other reserved refunds (pending/processing/completed) for cumulative cap check
  SELECT
    COALESCE(SUM(CASE WHEN status IN ('pending', 'processing', 'completed') THEN amount ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN status = 'completed' THEN amount ELSE 0 END), 0)
  INTO v_reserved_refunds, v_completed_refunds
  FROM public.refunds
  WHERE payment_id = NEW.payment_id
    AND id IS DISTINCT FROM NEW.id;

  IF NEW.status IN ('pending', 'processing', 'completed') THEN
    IF (v_reserved_refunds + NEW.amount) > v_payment.amount THEN
      RAISE EXCEPTION 'Cumulative refund limit exceeded: Requested (% INR) plus reserved refunds (% INR) exceeds captured payment (% INR).',
        NEW.amount, v_reserved_refunds, v_payment.amount;
    END IF;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Security violation: New refund records must start in pending status (got %).', NEW.status;
    END IF;
    NEW.processed_at := NULL;
    NEW.gateway_refund_id := NULL;
    NEW.lease_token := NULL;
    NEW.lease_expires_at := NULL;
    RETURN NEW;
  END IF;

  -- 5. UPDATE state machine, immutability & completion sync
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'completed' THEN
      RAISE EXCEPTION 'Completed refunds are immutable and cannot be modified.';
    END IF;

    IF (NEW.id IS DISTINCT FROM OLD.id) OR
       (NEW.payment_id IS DISTINCT FROM OLD.payment_id) OR
       (NEW.booking_id IS DISTINCT FROM OLD.booking_id) OR
       (NEW.amount IS DISTINCT FROM OLD.amount) OR
       (NEW.currency IS DISTINCT FROM OLD.currency) OR
       (NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key) OR
       (NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
      RAISE EXCEPTION 'Refund immutability violation: Core refund amount, linkage, and idempotency key cannot be modified.';
    END IF;

    IF OLD.gateway_refund_id IS NOT NULL AND NEW.gateway_refund_id IS DISTINCT FROM OLD.gateway_refund_id THEN
      RAISE EXCEPTION 'Refund immutability violation: gateway_refund_id (%) cannot be replaced once assigned.', OLD.gateway_refund_id;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'pending' THEN
        RAISE EXCEPTION 'Invalid refund transition: Refund cannot revert from % back to pending.', OLD.status;
      END IF;
      IF OLD.status = 'pending' AND NEW.status NOT IN ('processing', 'completed', 'failed') THEN
        RAISE EXCEPTION 'Invalid refund transition: pending -> % is prohibited.', NEW.status;
      ELSIF OLD.status = 'processing' AND NEW.status NOT IN ('completed', 'failed') THEN
        RAISE EXCEPTION 'Invalid refund transition: processing -> % is prohibited.', NEW.status;
      ELSIF OLD.status = 'failed' AND NEW.status NOT IN ('processing', 'completed') THEN
        RAISE EXCEPTION 'Invalid refund transition: failed -> % is prohibited.', NEW.status;
      END IF;
    END IF;

    IF NEW.status = 'completed' AND OLD.status <> 'completed' THEN
      IF NEW.gateway_refund_id IS NULL OR trim(NEW.gateway_refund_id) = '' THEN
        RAISE EXCEPTION 'Gateway refund confirmation ID is required before marking a refund completed.';
      END IF;

      NEW.processed_at := now();
      NEW.lease_token := NULL;
      NEW.lease_expires_at := NULL;

      -- Only mark payment as refunded once cumulative COMPLETED refunds reach payment.amount
      IF (v_completed_refunds + NEW.amount) >= v_payment.amount THEN
        UPDATE public.payments
        SET
          status = 'refunded',
          allocation_status = CASE
            WHEN allocation_status IN ('allocated', 'conflict_refund_pending') THEN 'released'
            ELSE allocation_status
          END,
          updated_at = now()
        WHERE id = NEW.payment_id;
      END IF;
    ELSIF NEW.status = 'failed' THEN
      NEW.lease_token := NULL;
      NEW.lease_expires_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_refund_integrity ON public.refunds;
CREATE TRIGGER trg_protect_refund_integrity
  BEFORE INSERT OR UPDATE ON public.refunds
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_refund_integrity();


-- ============================================================================
-- 11. AUTOMATIC CANCELLATION REFUND QUEUE & LIFECYCLE NOTIFICATIONS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_booking_cancellation_refund()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_existing_refunds integer;
  v_remaining integer;
BEGIN
  IF NOT (OLD.status IS DISTINCT FROM 'cancelled' AND NEW.status = 'cancelled') THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE booking_id = NEW.id
    AND status = 'captured'
  ORDER BY created_at DESC
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_existing_refunds
  FROM public.refunds
  WHERE payment_id = v_payment.id
    AND status IN ('pending', 'processing', 'completed');

  v_remaining := v_payment.amount - v_existing_refunds;

  IF v_remaining > 0 THEN
    INSERT INTO public.refunds (
      payment_id,
      booking_id,
      amount,
      currency,
      reason,
      refund_type,
      idempotency_key,
      status,
      created_by
    ) VALUES (
      v_payment.id,
      NEW.id,
      v_remaining,
      'INR',
      COALESCE(NULLIF(trim(NEW.cancellation_reason), ''), 'Confirmed reservation cancelled; refund queued.'),
      'cancellation',
      'cancel-refund:' || v_payment.id::text,
      'pending',
      NEW.cancelled_by
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_cancellation_refund ON public.bookings;
CREATE TRIGGER trg_booking_cancellation_refund
  AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_booking_cancellation_refund();

CREATE OR REPLACE FUNCTION public.handle_booking_lifecycle_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_listing_title text;
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  SELECT title INTO v_listing_title
  FROM public.listings
  WHERE id = NEW.listing_id;

  v_listing_title := COALESCE(v_listing_title, 'Equipment Rental');

  -- Case 1: pending -> awaiting_payment (Host accepted; renter must pay)
  IF OLD.status = 'pending' AND NEW.status = 'awaiting_payment' THEN
    INSERT INTO public.notifications (
      user_id, booking_id, type, title, message, link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_awaiting_payment',
      'Request Accepted • Complete Payment',
      'The host accepted your request for "' || v_listing_title || '". Complete payment within 30 minutes to confirm your booking.',
      '/my-bookings'
    );
  END IF;

  -- Case 2: awaiting_payment -> confirmed is notified by capture_payment_and_confirm_booking(),
  -- but fallback cleanly if confirmed directly after payment verification.

  -- Case 3: -> cancelled
  IF NEW.status = 'cancelled' THEN
    IF NEW.cancelled_by IS NULL AND OLD.status = 'awaiting_payment' THEN
      INSERT INTO public.notifications (
        user_id, booking_id, type, title, message, link
      ) VALUES (
        NEW.renter_id,
        NEW.id,
        'booking_expired',
        'Reservation Hold Expired',
        'Your 30-minute payment window for "' || v_listing_title || '" expired and the reserved dates were released.',
        '/my-bookings'
      );
    ELSIF NEW.cancelled_by IS NOT DISTINCT FROM NEW.owner_id THEN
      INSERT INTO public.notifications (
        user_id, booking_id, type, title, message, link
      ) VALUES (
        NEW.renter_id,
        NEW.id,
        'booking_rejected',
        'Booking Request Declined',
        COALESCE(NEW.cancellation_reason, 'Your rental request was declined by the equipment owner.'),
        '/my-bookings'
      );
    ELSIF NEW.cancelled_by IS NOT DISTINCT FROM NEW.renter_id THEN
      INSERT INTO public.notifications (
        user_id, booking_id, type, title, message, link
      ) VALUES (
        NEW.owner_id,
        NEW.id,
        'booking_rejected',
        'Reservation Cancelled by Renter',
        COALESCE(NEW.cancellation_reason, 'The renter cancelled their reservation for "' || v_listing_title || '".'),
        '/my-listings'
      );
    END IF;
  END IF;

  -- Case 4: confirmed -> active
  IF OLD.status = 'confirmed' AND NEW.status = 'active' THEN
    INSERT INTO public.notifications (
      user_id, booking_id, type, title, message, link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_active',
      'Equipment Handed Over • Rental Active',
      'Your rental for "' || v_listing_title || '" is now active. Return is scheduled on ' || NEW.end_date || '.',
      '/my-bookings'
    );
  END IF;

  -- Case 5: active -> completed
  IF OLD.status = 'active' AND NEW.status = 'completed' THEN
    INSERT INTO public.notifications (
      user_id, booking_id, type, title, message, link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_completed',
      'Rental Completed • Return Verified',
      'Equipment return for "' || v_listing_title || '" has been verified by the host. Thank you for renting on RentIt!',
      '/my-bookings'
    );
  END IF;

  -- Case 6: active -> disputed
  IF OLD.status = 'active' AND NEW.status = 'disputed' THEN
    INSERT INTO public.notifications (
      user_id, booking_id, type, title, message, link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_disputed',
      'Rental Marked as Disputed',
      'Booking for "' || v_listing_title || '" has been placed in dispute review. Payouts are frozen until resolved.',
      '/my-bookings'
    ), (
      NEW.owner_id,
      NEW.id,
      'booking_disputed',
      'Rental Dispute Opened',
      'Booking for "' || v_listing_title || '" is under dispute review. Payout is held pending resolution.',
      '/my-listings'
    );
  END IF;

  RETURN NEW;
END;
$$;


-- ============================================================================
-- 12. PRIVILEGED SERVICE-ROLE FINANCIAL & WORKER RPC FUNCTIONS
-- ============================================================================

-- A. Webhook Claim with Concurrency-Safe Insert & Unique Lease Token Ownership
CREATE OR REPLACE FUNCTION public.claim_webhook_event(
  p_event_id text,
  p_event_type text,
  p_entity_id text,
  p_payload jsonb,
  p_lease_duration interval DEFAULT interval '2 minutes'
)
RETURNS TABLE (
  status text,
  lease_token uuid,
  should_process boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_existing public.razorpay_webhook_events%ROWTYPE;
  v_new_token uuid := gen_random_uuid();
  v_inserted_token uuid;
  v_attempt integer;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Webhook claim requires service_role execution context.';
  END IF;

  IF p_event_id IS NULL OR trim(p_event_id) = '' THEN
    RAISE EXCEPTION 'Event ID is required.';
  END IF;

  FOR v_attempt IN 1..2 LOOP
    INSERT INTO public.razorpay_webhook_events (
      event_id, event_type, entity_id, payload,
      status, lease_token, lease_expires_at, attempt_count, received_at
    ) VALUES (
      p_event_id, COALESCE(p_event_type, 'unknown'), p_entity_id, COALESCE(p_payload, '{}'::jsonb),
      'processing', v_new_token, now() + p_lease_duration, 1, now()
    )
    ON CONFLICT (event_id) DO NOTHING
    RETURNING razorpay_webhook_events.lease_token INTO v_inserted_token;

    IF v_inserted_token IS NOT NULL THEN
      RETURN QUERY SELECT 'processing'::text, v_inserted_token, true;
      RETURN;
    END IF;

    SELECT * INTO v_existing
    FROM public.razorpay_webhook_events
    WHERE event_id = p_event_id
    FOR UPDATE;

    IF FOUND THEN
      EXIT;
    END IF;
  END LOOP;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Failed to claim or lock webhook event %.', p_event_id;
  END IF;

  IF v_existing.status = 'completed' THEN
    RETURN QUERY SELECT 'completed'::text, v_existing.lease_token, false;
    RETURN;
  END IF;

  IF v_existing.status = 'processing' AND v_existing.lease_expires_at > now() THEN
    RETURN QUERY SELECT 'processing'::text, v_existing.lease_token, false;
    RETURN;
  END IF;

  -- Expired lease or failed delivery: reclaim atomically with fresh lease_token
  UPDATE public.razorpay_webhook_events
  SET
    event_type = COALESCE(p_event_type, event_type),
    entity_id = COALESCE(p_entity_id, entity_id),
    payload = COALESCE(p_payload, payload),
    status = 'processing',
    lease_token = v_new_token,
    lease_expires_at = now() + p_lease_duration,
    attempt_count = attempt_count + 1,
    error_message = NULL,
    updated_at = now()
  WHERE event_id = p_event_id;

  RETURN QUERY SELECT 'processing'::text, v_new_token, true;
  RETURN;
END;
$$;

-- B. Lease-Verified Finalize Webhook Event
CREATE OR REPLACE FUNCTION public.finalize_webhook_event(
  p_event_id text,
  p_lease_token uuid,
  p_success boolean,
  p_error_message text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_updated integer;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Webhook finalization requires service_role execution context.';
  END IF;

  IF p_event_id IS NULL OR p_lease_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.razorpay_webhook_events
  SET
    status = CASE WHEN p_success THEN 'completed' ELSE 'failed' END,
    processed_at = CASE WHEN p_success THEN now() ELSE processed_at END,
    error_message = CASE WHEN p_success THEN NULL ELSE left(COALESCE(p_error_message, 'Unknown error'), 2000) END,
    updated_at = now()
  WHERE event_id = p_event_id
    AND lease_token = p_lease_token
    AND status = 'processing';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;

-- B2. Per-Booking Payment Order Serialization Lock (Distributed Concurrency Guard)
CREATE OR REPLACE FUNCTION public.acquire_booking_payment_lock(
  p_booking_id uuid,
  p_renter_id uuid,
  p_lease_duration interval DEFAULT interval '20 seconds'
)
RETURNS TABLE (
  acquired boolean,
  lock_token uuid,
  reusable_payment_id uuid,
  reusable_order_id text,
  reusable_amount integer,
  reusable_currency text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_pending public.payments%ROWTYPE;
  v_new_token uuid := gen_random_uuid();
  v_acquired_token uuid;
  v_has_captured boolean;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Payment order lock requires service_role execution context.';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found.';
  END IF;

  IF v_booking.renter_id IS DISTINCT FROM p_renter_id THEN
    RAISE EXCEPTION 'Forbidden: Payment lock caller does not match booking renter.';
  END IF;

  IF v_booking.status IS DISTINCT FROM 'awaiting_payment' THEN
    RAISE EXCEPTION 'Booking cannot accept payment in "%" status.', v_booking.status;
  END IF;

  IF v_booking.payment_expires_at IS NULL OR v_booking.payment_expires_at <= now() THEN
    RAISE EXCEPTION 'Payment window has expired.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE booking_id = v_booking.id AND status = 'captured'
  ) INTO v_has_captured;

  IF v_has_captured THEN
    RAISE EXCEPTION 'A captured payment already exists for this booking.';
  END IF;

  SELECT * INTO v_pending
  FROM public.payments p
  WHERE p.booking_id = v_booking.id
    AND p.status = 'pending'
    AND p.allocation_status = 'unallocated'
    AND p.amount = v_booking.total_amount
    AND p.currency = 'INR'
    AND COALESCE(NULLIF(trim(p.razorpay_order_id), ''), NULLIF(trim(p.gateway_order_id), '')) IS NOT NULL
  ORDER BY p.created_at DESC
  LIMIT 1;

  IF FOUND THEN
    RETURN QUERY SELECT
      false,
      NULL::uuid,
      v_pending.id,
      COALESCE(NULLIF(trim(v_pending.razorpay_order_id), ''), NULLIF(trim(v_pending.gateway_order_id), '')),
      v_pending.amount,
      v_pending.currency;
    RETURN;
  END IF;

  INSERT INTO public.booking_payment_locks (booking_id, lock_token, locked_until)
  VALUES (v_booking.id, v_new_token, now() + p_lease_duration)
  ON CONFLICT (booking_id) DO UPDATE
    SET lock_token = EXCLUDED.lock_token,
        locked_until = EXCLUDED.locked_until,
        updated_at = now()
  WHERE public.booking_payment_locks.locked_until <= now()
  RETURNING public.booking_payment_locks.lock_token INTO v_acquired_token;

  IF v_acquired_token IS NOT NULL THEN
    RETURN QUERY SELECT true, v_acquired_token, NULL::uuid, NULL::text, NULL::integer, NULL::text;
    RETURN;
  END IF;

  RETURN QUERY SELECT false, NULL::uuid, NULL::uuid, NULL::text, NULL::integer, NULL::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_booking_payment_lock(
  p_booking_id uuid,
  p_lock_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Releasing payment lock requires service_role execution context.';
  END IF;

  IF p_booking_id IS NULL OR p_lock_token IS NULL THEN
    RETURN false;
  END IF;

  DELETE FROM public.booking_payment_locks
  WHERE booking_id = p_booking_id
    AND lock_token = p_lock_token;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$$;

-- B3. Record Individual Failed Payment Attempt Without Terminating Order Retries
CREATE OR REPLACE FUNCTION public.record_payment_attempt_failure(
  p_payment_id uuid,
  p_gateway_payment_id text,
  p_payment_method text DEFAULT NULL,
  p_error_code text DEFAULT NULL,
  p_error_description text DEFAULT NULL,
  p_error_source text DEFAULT NULL,
  p_error_step text DEFAULT NULL,
  p_error_reason text DEFAULT NULL,
  p_webhook_event_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_existing_meta jsonb;
  v_attempts jsonb;
  v_clean_attempt_id text;
  v_attempt_entry jsonb;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Recording failed payment attempts requires service_role execution context.';
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record % not found.', p_payment_id;
  END IF;

  -- Never overwrite or disrupt already captured/refunded orders if an out-of-order failure event arrives
  IF v_payment.status <> 'pending' THEN
    RETURN true;
  END IF;

  v_clean_attempt_id := NULLIF(trim(COALESCE(p_gateway_payment_id, '')), '');
  v_existing_meta := CASE
    WHEN v_payment.metadata IS NOT NULL AND jsonb_typeof(v_payment.metadata) = 'object' THEN v_payment.metadata
    ELSE '{}'::jsonb
  END;

  v_attempts := CASE
    WHEN jsonb_typeof(v_existing_meta->'failed_attempts') = 'array' THEN v_existing_meta->'failed_attempts'
    ELSE '[]'::jsonb
  END;

  IF v_clean_attempt_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_attempts) elem
    WHERE elem->>'payment_id' = v_clean_attempt_id
  ) THEN
    RETURN true;
  END IF;

  v_attempt_entry := jsonb_build_object(
    'payment_id', v_clean_attempt_id,
    'method', NULLIF(trim(COALESCE(p_payment_method, '')), ''),
    'error_code', NULLIF(trim(COALESCE(p_error_code, '')), ''),
    'error_description', left(NULLIF(trim(COALESCE(p_error_description, '')), ''), 500),
    'error_source', NULLIF(trim(COALESCE(p_error_source, '')), ''),
    'error_step', NULLIF(trim(COALESCE(p_error_step, '')), ''),
    'error_reason', left(NULLIF(trim(COALESCE(p_error_reason, '')), ''), 500),
    'webhook_event_id', NULLIF(trim(COALESCE(p_webhook_event_id, '')), ''),
    'failed_at', now()
  );

  -- Keep bounded array (most recent 20 failed attempts) while leaving status = 'pending' for retry
  v_attempts := (
    SELECT COALESCE(jsonb_agg(e ORDER BY ord), '[]'::jsonb)
    FROM (
      SELECT value AS e, ordinality AS ord
      FROM jsonb_array_elements(v_attempts || jsonb_build_array(v_attempt_entry)) WITH ORDINALITY
      ORDER BY ordinality DESC
      LIMIT 20
    ) trimmed
  );

  UPDATE public.payments
  SET
    metadata = v_existing_meta || jsonb_build_object(
      'failed_attempts', v_attempts,
      'last_failed_attempt', v_attempt_entry,
      'failed_attempt_count', COALESCE((v_existing_meta->>'failed_attempt_count')::integer, 0) + 1
    ),
    updated_at = now()
  WHERE id = v_payment.id;

  RETURN true;
END;
$$;

-- C. Capture Payment & Confirm Booking (Authoritative Backend Capture Path)
CREATE OR REPLACE FUNCTION public.capture_payment_and_confirm_booking(
  p_payment_id uuid,
  p_gateway_payment_id text,
  p_gateway_order_id text,
  p_gateway_signature text DEFAULT NULL,
  p_payment_method text DEFAULT 'razorpay',
  p_amount_inr integer DEFAULT NULL,
  p_currency text DEFAULT 'INR'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_booking public.bookings%ROWTYPE;
  v_listing_title text;
  v_expected_order_id text;
  v_clean_payment_id text;
  v_clean_order_id text;
  v_other_captured boolean;
  v_refund_id uuid;
  v_admin record;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Payment capture requires service_role execution context.';
  END IF;

  v_clean_payment_id := NULLIF(trim(p_gateway_payment_id), '');
  v_clean_order_id := NULLIF(trim(p_gateway_order_id), '');

  IF v_clean_payment_id IS NULL OR v_clean_order_id IS NULL THEN
    RAISE EXCEPTION 'Both gateway payment ID and gateway order ID are required.';
  END IF;

  IF UPPER(COALESCE(trim(p_currency), '')) <> 'INR' THEN
    RAISE EXCEPTION 'Unsupported currency "%": only INR is accepted.', p_currency;
  END IF;

  -- 1. Lock payment & booking deterministically
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment record % not found.', p_payment_id;
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = v_payment.booking_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Associated booking % not found.', v_payment.booking_id;
  END IF;

  -- 2. Verify order, payer, gateway, currency & amount match DB contract
  v_expected_order_id := NULLIF(trim(COALESCE(v_payment.razorpay_order_id, v_payment.gateway_order_id)), '');
  IF v_expected_order_id IS NULL OR v_expected_order_id IS DISTINCT FROM v_clean_order_id THEN
    RAISE EXCEPTION 'Order mismatch: Expected Razorpay order "%" for payment %, got "%".',
      v_expected_order_id, p_payment_id, v_clean_order_id;
  END IF;

  IF v_payment.gateway IS DISTINCT FROM 'razorpay' THEN
    RAISE EXCEPTION 'Gateway mismatch: Payment % uses gateway "%", expected razorpay.', p_payment_id, v_payment.gateway;
  END IF;

  IF v_payment.payer_id IS DISTINCT FROM v_booking.renter_id THEN
    RAISE EXCEPTION 'Payer mismatch on payment %.', p_payment_id;
  END IF;

  IF v_payment.amount IS DISTINCT FROM v_booking.total_amount THEN
    RAISE EXCEPTION 'Amount mismatch: Payment row (% INR) disagrees with booking total (% INR).',
      v_payment.amount, v_booking.total_amount;
  END IF;

  IF p_amount_inr IS NOT NULL AND p_amount_inr IS DISTINCT FROM v_payment.amount THEN
    RAISE EXCEPTION 'Captured amount mismatch: Provider amount (% INR) does not match booking total (% INR).',
      p_amount_inr, v_payment.amount;
  END IF;

  -- 3. Idempotent replay or conflict on already captured payment
  IF v_payment.status = 'captured' THEN
    IF v_payment.gateway_payment_id IS NOT DISTINCT FROM v_clean_payment_id THEN
      RETURN jsonb_build_object(
        'success', true,
        'status', 'already_captured',
        'booking_status', v_booking.status,
        'allocation_status', v_payment.allocation_status
      );
    ELSE
      RAISE EXCEPTION 'Conflict: Payment % already captured under gateway ID %.',
        p_payment_id, v_payment.gateway_payment_id;
    END IF;
  END IF;

  IF v_payment.status <> 'pending' THEN
    RAISE EXCEPTION 'Invalid payment state: Payment % is in terminal status "%".', p_payment_id, v_payment.status;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.payments
    WHERE booking_id = v_booking.id
      AND id <> v_payment.id
      AND status = 'captured'
      AND allocation_status = 'allocated'
  ) INTO v_other_captured;

  SELECT title INTO v_listing_title FROM public.listings WHERE id = v_booking.listing_id;
  v_listing_title := COALESCE(v_listing_title, 'Equipment Rental');

  -- 4. LATE / CANCELLED / CONFLICT CAPTURE PATH
  IF v_booking.status = 'cancelled' OR
     v_other_captured OR
     (v_booking.status = 'awaiting_payment' AND v_booking.payment_expires_at IS NOT NULL AND v_booking.payment_expires_at < now()) THEN

    UPDATE public.payments
    SET
      status = 'captured',
      allocation_status = 'conflict_refund_pending',
      gateway_payment_id = v_clean_payment_id,
      gateway_order_id = v_clean_order_id,
      razorpay_order_id = v_clean_order_id,
      gateway_signature = COALESCE(NULLIF(trim(p_gateway_signature), ''), gateway_signature),
      payment_method = COALESCE(NULLIF(trim(p_payment_method), ''), payment_method, 'razorpay'),
      paid_at = now(),
      updated_at = now()
    WHERE id = p_payment_id;

    -- Handle already-cancelled bookings WITHOUT updating their terminal status again
    IF v_booking.status = 'awaiting_payment' THEN
      UPDATE public.bookings
      SET
        status = 'cancelled',
        cancelled_by = NULL,
        cancelled_at = now(),
        cancellation_reason = 'Late payment captured after 30-minute hold expiration; full refund queued.',
        updated_at = now()
      WHERE id = v_booking.id;
    END IF;

    -- Queue exactly ONE full refund using stable idempotency key
    INSERT INTO public.refunds (
      payment_id,
      booking_id,
      amount,
      currency,
      reason,
      refund_type,
      idempotency_key,
      status
    ) VALUES (
      v_payment.id,
      v_booking.id,
      v_payment.amount,
      'INR',
      'Automatic full refund queued for late or conflicting payment capture on cancelled/expired booking.',
      'conflict_resolution',
      'conflict-refund:' || v_payment.id::text,
      'pending'
    )
    ON CONFLICT (idempotency_key) DO NOTHING;

    SELECT id INTO v_refund_id
    FROM public.refunds
    WHERE idempotency_key = 'conflict-refund:' || v_payment.id::text;

    -- Notify renter & admins
    INSERT INTO public.notifications (
      user_id, booking_id, type, title, message, link
    ) VALUES (
      v_booking.renter_id,
      v_booking.id,
      'payment_conflict_refund',
      'Payment Received After Expiry • Refund Queued',
      'Your payment of ₹' || v_payment.amount || ' for "' || v_listing_title || '" arrived after the hold expired. A full refund has been queued automatically.',
      '/my-bookings'
    );

    FOR v_admin IN SELECT id FROM public.profiles WHERE role = 'admin' LOOP
      INSERT INTO public.notifications (
        user_id, booking_id, type, title, message, link
      ) VALUES (
        v_admin.id,
        v_booking.id,
        'payment_conflict_refund',
        'Conflict Capture Refund Required',
        'Late capture for booking ' || v_booking.booking_number || ' (₹' || v_payment.amount || ') queued refund ID ' || COALESCE(v_refund_id::text, 'N/A') || '.',
        '/admin'
      );
    END LOOP;

    RETURN jsonb_build_object(
      'success', true,
      'status', 'late_capture_conflict',
      'booking_status', CASE WHEN v_booking.status = 'awaiting_payment' THEN 'cancelled' ELSE v_booking.status END,
      'allocation_status', 'conflict_refund_pending',
      'refund_id', v_refund_id
    );
  END IF;

  -- 5. Enforce non-null payment_expires_at & awaiting_payment state for normal capture
  IF v_booking.status IS DISTINCT FROM 'awaiting_payment' THEN
    RAISE EXCEPTION 'Capture denied: Booking % is in status "%" (expected awaiting_payment).', v_booking.id, v_booking.status;
  END IF;

  IF v_booking.payment_expires_at IS NULL THEN
    RAISE EXCEPTION 'Capture denied: Booking % has NULL payment_expires_at window.', v_booking.id;
  END IF;

  -- 6. NORMAL CAPTURE & CONFIRMATION
  UPDATE public.payments
  SET
    status = 'captured',
    allocation_status = 'allocated',
    gateway_payment_id = v_clean_payment_id,
    gateway_order_id = v_clean_order_id,
    razorpay_order_id = v_clean_order_id,
    gateway_signature = COALESCE(NULLIF(trim(p_gateway_signature), ''), gateway_signature),
    payment_method = COALESCE(NULLIF(trim(p_payment_method), ''), payment_method, 'razorpay'),
    paid_at = now(),
    updated_at = now()
  WHERE id = p_payment_id;

  UPDATE public.bookings
  SET
    status = 'confirmed',
    updated_at = now()
  WHERE id = v_booking.id;

  INSERT INTO public.notifications (
    user_id, booking_id, type, title, message, link
  ) VALUES
  (
    v_booking.renter_id,
    v_booking.id,
    'booking_accepted',
    'Booking Confirmed! Payment Verified',
    'Your payment for "' || v_listing_title || '" is confirmed. Coordinate pickup or delivery with the host.',
    '/my-bookings'
  ),
  (
    v_booking.owner_id,
    v_booking.id,
    'payment_received',
    'Payment Received • Ready for Handover',
    'Renter paid for "' || v_listing_title || '" (' || v_booking.booking_number || '). Prepare equipment for handover.',
    '/my-listings'
  );

  RETURN jsonb_build_object(
    'success', true,
    'status', 'confirmed',
    'booking_status', 'confirmed',
    'allocation_status', 'allocated'
  );
END;
$$;

-- D. Batch-Safe Expiry Worker Function
CREATE OR REPLACE FUNCTION public.expire_stale_bookings(
  p_batch_size integer DEFAULT 50
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_expired_count integer := 0;
  v_rec record;
  v_has_captured boolean;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: expire_stale_bookings requires service_role execution context.';
  END IF;

  FOR v_rec IN
    SELECT id
    FROM public.bookings
    WHERE status = 'awaiting_payment'
      AND payment_expires_at IS NOT NULL
      AND payment_expires_at < now()
    ORDER BY payment_expires_at ASC
    LIMIT GREATEST(1, LEAST(COALESCE(p_batch_size, 50), 500))
    FOR UPDATE SKIP LOCKED
  LOOP
    -- Never expire a booking that somehow already has a captured allocated payment
    SELECT EXISTS (
      SELECT 1 FROM public.payments
      WHERE booking_id = v_rec.id
        AND status = 'captured'
        AND allocation_status = 'allocated'
    ) INTO v_has_captured;

    IF NOT v_has_captured THEN
      UPDATE public.bookings
      SET
        status = 'cancelled',
        cancelled_by = NULL,
        cancelled_at = now(),
        cancellation_reason = 'Payment window expired (auto-cancelled by system).',
        updated_at = now()
      WHERE id = v_rec.id
        AND status = 'awaiting_payment';

      v_expired_count := v_expired_count + 1;
    END IF;
  END LOOP;

  RETURN v_expired_count;
END;
$$;

-- E. Create Refund Intent (Strictly service_role; verifies payment/booking/amount/type on idempotency replay)
CREATE OR REPLACE FUNCTION public.create_refund_intent(
  p_payment_id uuid,
  p_amount integer,
  p_reason text,
  p_refund_type text,
  p_idempotency_key text,
  p_created_by uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payment public.payments%ROWTYPE;
  v_existing public.refunds%ROWTYPE;
  v_refund_id uuid;
  v_clean_key text;
  v_is_valid_admin boolean;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Refund creation requires service_role execution context.';
  END IF;

  IF p_created_by IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_created_by AND role = 'admin'
    ) INTO v_is_valid_admin;

    IF NOT v_is_valid_admin THEN
      RAISE EXCEPTION 'Authorization error: p_created_by (%) is not an active admin account.', p_created_by;
    END IF;
  END IF;

  v_clean_key := NULLIF(trim(p_idempotency_key), '');
  IF v_clean_key IS NULL THEN
    RAISE EXCEPTION 'Idempotency key is required to create a refund intent.';
  END IF;

  IF p_refund_type IS NULL OR p_refund_type NOT IN ('cancellation', 'conflict_resolution', 'deposit_return', 'customer_satisfaction', 'other') THEN
    RAISE EXCEPTION 'Invalid refund_type "%". Damage deductions cannot be queued as gateway refunds.', p_refund_type;
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be a positive whole INR integer.';
  END IF;

  -- Lock parent payment first (canonical lock order: payments -> refunds)
  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = p_payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Referenced payment % does not exist.', p_payment_id;
  END IF;

  INSERT INTO public.refunds (
    payment_id,
    booking_id,
    amount,
    currency,
    reason,
    refund_type,
    idempotency_key,
    status,
    created_by
  ) VALUES (
    v_payment.id,
    v_payment.booking_id,
    p_amount,
    v_payment.currency,
    p_reason,
    p_refund_type,
    v_clean_key,
    'pending',
    p_created_by
  )
  ON CONFLICT (idempotency_key) DO NOTHING
  RETURNING id INTO v_refund_id;

  IF v_refund_id IS NOT NULL THEN
    RETURN v_refund_id;
  END IF;

  SELECT * INTO v_existing
  FROM public.refunds
  WHERE idempotency_key = v_clean_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Failed to create or locate refund for idempotency key "%".', v_clean_key;
  END IF;

  IF v_existing.payment_id IS DISTINCT FROM v_payment.id OR
     v_existing.booking_id IS DISTINCT FROM v_payment.booking_id OR
     v_existing.amount IS DISTINCT FROM p_amount OR
     v_existing.refund_type IS DISTINCT FROM p_refund_type THEN
    RAISE EXCEPTION 'Idempotency conflict: Key "%" is already bound to a different refund record.', v_clean_key;
  END IF;

  RETURN v_existing.id;
END;
$$;

-- F. Atomic Refund Job Claiming with Lease Token & Existing Gateway ID Visibility
DROP FUNCTION IF EXISTS public.claim_refund_job(uuid, interval);
CREATE OR REPLACE FUNCTION public.claim_refund_job(
  p_refund_id uuid DEFAULT NULL,
  p_lease_duration interval DEFAULT interval '5 minutes'
)
RETURNS TABLE (
  refund_id uuid,
  payment_id uuid,
  booking_id uuid,
  gateway_payment_id text,
  gateway_refund_id text,
  amount integer,
  currency text,
  reason text,
  refund_type text,
  idempotency_key text,
  lease_token uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
  v_gateway_payment_id text;
  v_new_token uuid := gen_random_uuid();
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Refund job claiming requires service_role execution context.';
  END IF;

  IF p_refund_id IS NOT NULL THEN
    SELECT * INTO v_refund
    FROM public.refunds r
    WHERE r.id = p_refund_id
      AND (r.status IN ('pending', 'failed') OR (r.status = 'processing' AND r.lease_expires_at < now()))
    FOR UPDATE SKIP LOCKED;
  ELSE
    SELECT * INTO v_refund
    FROM public.refunds r
    WHERE r.status IN ('pending', 'failed')
       OR (r.status = 'processing' AND r.lease_expires_at < now())
    ORDER BY r.attempt_count ASC, r.created_at ASC
    LIMIT 1
    FOR UPDATE SKIP LOCKED;
  END IF;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT p.gateway_payment_id INTO v_gateway_payment_id
  FROM public.payments p
  WHERE p.id = v_refund.payment_id;

  IF v_gateway_payment_id IS NULL OR trim(v_gateway_payment_id) = '' THEN
    RAISE EXCEPTION 'Cannot claim refund %: parent payment % has no gateway_payment_id.', v_refund.id, v_refund.payment_id;
  END IF;

  UPDATE public.refunds
  SET
    status = 'processing',
    lease_token = v_new_token,
    lease_expires_at = now() + p_lease_duration,
    attempt_count = attempt_count + 1,
    last_error = NULL,
    updated_at = now()
  WHERE id = v_refund.id;

  RETURN QUERY SELECT
    v_refund.id,
    v_refund.payment_id,
    v_refund.booking_id,
    v_gateway_payment_id,
    v_refund.gateway_refund_id,
    v_refund.amount,
    v_refund.currency,
    v_refund.reason,
    v_refund.refund_type,
    v_refund.idempotency_key,
    v_new_token;
END;
$$;

-- F2. Record Gateway Refund Pending Settlement Without Clobbering Existing Metadata
CREATE OR REPLACE FUNCTION public.mark_refund_gateway_submitted(
  p_idempotency_key text,
  p_lease_token uuid,
  p_gateway_refund_id text,
  p_gateway_status text DEFAULT 'pending',
  p_gateway_idempotency_key text DEFAULT NULL,
  p_lease_duration interval DEFAULT interval '15 minutes'
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
  v_clean_gw_id text;
  v_patch jsonb;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Recording pending refund settlement requires service_role execution context.';
  END IF;

  v_clean_gw_id := NULLIF(trim(COALESCE(p_gateway_refund_id, '')), '');
  IF v_clean_gw_id IS NULL THEN
    RAISE EXCEPTION 'Gateway refund ID is required.';
  END IF;

  IF p_lease_token IS NULL THEN
    RAISE EXCEPTION 'Worker lease token is required.';
  END IF;

  SELECT * INTO v_refund
  FROM public.refunds
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund with idempotency key % not found.', p_idempotency_key;
  END IF;

  IF v_refund.status IS DISTINCT FROM 'processing' OR
     v_refund.lease_token IS DISTINCT FROM p_lease_token OR
     (v_refund.lease_expires_at IS NOT NULL AND v_refund.lease_expires_at < now()) THEN
    RETURN false;
  END IF;

  IF v_refund.gateway_refund_id IS NOT NULL AND v_refund.gateway_refund_id IS DISTINCT FROM v_clean_gw_id THEN
    RAISE EXCEPTION 'Conflict: Refund % already linked to gateway_refund_id %.', v_refund.id, v_refund.gateway_refund_id;
  END IF;

  v_patch := jsonb_build_object(
    'gateway_status', COALESCE(NULLIF(trim(p_gateway_status), ''), 'pending'),
    'awaiting_webhook_confirmation', true,
    'last_gateway_sync_at', now()
  );

  IF p_gateway_idempotency_key IS NOT NULL AND trim(p_gateway_idempotency_key) <> '' THEN
    v_patch := v_patch || jsonb_build_object('gateway_idempotency_key', trim(p_gateway_idempotency_key));
  END IF;

  UPDATE public.refunds
  SET
    status = 'processing',
    gateway_refund_id = COALESCE(gateway_refund_id, v_clean_gw_id),
    lease_expires_at = now() + p_lease_duration,
    last_error = NULL,
    metadata = COALESCE(metadata, '{}'::jsonb) || v_patch,
    updated_at = now()
  WHERE id = v_refund.id;

  RETURN true;
END;
$$;

-- G. Confirm Refund Processed (Strict Active Worker Lease Ownership — NULL Rejected)
DROP FUNCTION IF EXISTS public.confirm_refund_processed(text, text, boolean, text, uuid);
CREATE OR REPLACE FUNCTION public.confirm_refund_processed(
  p_idempotency_key text,
  p_gateway_refund_id text,
  p_success boolean,
  p_error_message text,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
  v_clean_gw_id text;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Refund confirmation requires service_role execution context.';
  END IF;

  IF p_lease_token IS NULL THEN
    RAISE EXCEPTION 'Worker lease token is required for confirm_refund_processed.';
  END IF;

  v_clean_gw_id := NULLIF(trim(COALESCE(p_gateway_refund_id, '')), '');

  SELECT * INTO v_refund
  FROM public.refunds
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund with idempotency key % not found.', p_idempotency_key;
  END IF;

  -- Strictly verify active, unexpired worker lease ownership BEFORE any other checks
  IF v_refund.status IS DISTINCT FROM 'processing' OR
     v_refund.lease_token IS DISTINCT FROM p_lease_token OR
     (v_refund.lease_expires_at IS NOT NULL AND v_refund.lease_expires_at < now()) THEN
    RETURN false;
  END IF;

  IF v_refund.gateway_refund_id IS NOT NULL AND v_clean_gw_id IS NOT NULL AND
     v_refund.gateway_refund_id IS DISTINCT FROM v_clean_gw_id THEN
    RAISE EXCEPTION 'Conflict: Refund % already linked to different gateway_refund_id %.', v_refund.id, v_refund.gateway_refund_id;
  END IF;

  IF p_success AND COALESCE(v_clean_gw_id, v_refund.gateway_refund_id) IS NULL THEN
    RAISE EXCEPTION 'Gateway refund ID is required to complete refund %.', v_refund.id;
  END IF;

  UPDATE public.refunds
  SET
    status = CASE WHEN p_success THEN 'completed' ELSE 'failed' END,
    gateway_refund_id = COALESCE(v_clean_gw_id, gateway_refund_id),
    lease_token = NULL,
    lease_expires_at = NULL,
    last_error = CASE WHEN p_success THEN NULL ELSE left(COALESCE(p_error_message, 'Gateway refund failed'), 2000) END,
    metadata = CASE
      WHEN p_error_message IS NOT NULL AND NOT p_success
      THEN COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('last_error', p_error_message, 'failed_at', now(), 'awaiting_webhook_confirmation', false)
      WHEN p_success
      THEN COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('gateway_status', 'processed', 'awaiting_webhook_confirmation', false)
      ELSE COALESCE(metadata, '{}'::jsonb)
    END,
    updated_at = now()
  WHERE id = v_refund.id;

  RETURN true;
END;
$$;

-- G2. Reconcile Terminal Refund Status Strictly from Verified Razorpay Webhook
CREATE OR REPLACE FUNCTION public.confirm_refund_from_webhook(
  p_idempotency_key text,
  p_gateway_refund_id text,
  p_gateway_payment_id text,
  p_amount_inr integer,
  p_success boolean,
  p_error_message text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_refund public.refunds%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_clean_gw_refund_id text;
  v_clean_gw_payment_id text;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Webhook refund reconciliation requires service_role execution context.';
  END IF;

  v_clean_gw_refund_id := NULLIF(trim(COALESCE(p_gateway_refund_id, '')), '');
  v_clean_gw_payment_id := NULLIF(trim(COALESCE(p_gateway_payment_id, '')), '');

  IF v_clean_gw_refund_id IS NULL OR v_clean_gw_payment_id IS NULL THEN
    RAISE EXCEPTION 'Both verified gateway_refund_id and gateway_payment_id are required.';
  END IF;

  IF p_amount_inr IS NULL OR p_amount_inr <= 0 THEN
    RAISE EXCEPTION 'Positive whole INR refund amount is required.';
  END IF;

  SELECT * INTO v_refund
  FROM public.refunds
  WHERE idempotency_key = p_idempotency_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Refund with idempotency key % not found.', p_idempotency_key;
  END IF;

  SELECT * INTO v_payment
  FROM public.payments
  WHERE id = v_refund.payment_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent payment % not found.', v_refund.payment_id;
  END IF;

  IF v_payment.gateway_payment_id IS DISTINCT FROM v_clean_gw_payment_id THEN
    RAISE EXCEPTION 'Payment mismatch: Expected gateway_payment_id %, got %.', v_payment.gateway_payment_id, v_clean_gw_payment_id;
  END IF;

  IF p_amount_inr IS DISTINCT FROM v_refund.amount THEN
    RAISE EXCEPTION 'Amount mismatch: Expected % INR for refund %, got % INR.', v_refund.amount, v_refund.id, p_amount_inr;
  END IF;

  IF v_refund.gateway_refund_id IS NOT NULL AND v_refund.gateway_refund_id IS DISTINCT FROM v_clean_gw_refund_id THEN
    RAISE EXCEPTION 'Conflict: Refund % already bound to gateway_refund_id %.', v_refund.id, v_refund.gateway_refund_id;
  END IF;

  IF v_refund.status = 'completed' THEN
    IF NOT p_success THEN
      RAISE EXCEPTION 'Conflict: Cannot fail already completed refund %.', v_refund.id;
    END IF;
    RETURN true;
  END IF;

  UPDATE public.refunds
  SET
    status = CASE WHEN p_success THEN 'completed' ELSE 'failed' END,
    gateway_refund_id = COALESCE(gateway_refund_id, v_clean_gw_refund_id),
    lease_token = NULL,
    lease_expires_at = NULL,
    last_error = CASE WHEN p_success THEN NULL ELSE left(COALESCE(p_error_message, 'Razorpay refund failed'), 2000) END,
    metadata = COALESCE(metadata, '{}'::jsonb) || CASE
      WHEN p_success THEN jsonb_build_object(
        'gateway_status', 'processed',
        'awaiting_webhook_confirmation', false,
        'reconciled_via', 'webhook'
      )
      ELSE jsonb_build_object(
        'gateway_status', 'failed',
        'last_error', COALESCE(p_error_message, 'Razorpay refund failed'),
        'failed_at', now(),
        'awaiting_webhook_confirmation', false,
        'reconciled_via', 'webhook'
      )
    END,
    updated_at = now()
  WHERE id = v_refund.id;

  RETURN true;
END;
$$;

-- H. Deposit Settlement & Damage Deduction (Separates Forfeiture from Refunds)
CREATE OR REPLACE FUNCTION public.record_deposit_settlement(
  p_booking_id uuid,
  p_deposit_action text, -- 'refund_full' | 'partial_refund' | 'forfeit_full'
  p_refund_amount integer DEFAULT 0,
  p_deduction_amount integer DEFAULT 0,
  p_reason text DEFAULT '',
  p_idempotency_key text DEFAULT NULL,
  p_admin_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_existing_refund public.refunds%ROWTYPE;
  v_refund_id uuid := NULL;
  v_new_deposit_status text;
  v_clean_reason text;
  v_key text;
  v_is_valid_admin boolean;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: Deposit settlement requires service_role execution context.';
  END IF;

  IF p_admin_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_admin_id AND role = 'admin'
    ) INTO v_is_valid_admin;

    IF NOT v_is_valid_admin THEN
      RAISE EXCEPTION 'Authorization error: p_admin_id (%) is not an active admin account.', p_admin_id;
    END IF;
  END IF;

  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking % not found.', p_booking_id;
  END IF;

  IF v_booking.status IS DISTINCT FROM 'completed' THEN
    RAISE EXCEPTION 'Deposit settlement requires completed booking (current status: %).', v_booking.status;
  END IF;

  IF v_booking.deposit_status NOT IN ('held', 'none') THEN
    RAISE EXCEPTION 'Deposit already settled (deposit_status: %).', v_booking.deposit_status;
  END IF;

  IF v_booking.security_deposit = 0 THEN
    UPDATE public.bookings SET deposit_status = 'none', updated_at = now() WHERE id = v_booking.id;
    RETURN jsonb_build_object('success', true, 'deposit_status', 'none', 'refund_id', NULL);
  END IF;

  v_clean_reason := NULLIF(trim(p_reason), '');
  IF v_clean_reason IS NULL OR length(v_clean_reason) < 3 THEN
    v_clean_reason := 'Post-return security deposit settlement (' || p_deposit_action || ')';
  END IF;

  IF p_deposit_action = 'refund_full' THEN
    IF p_refund_amount IS DISTINCT FROM v_booking.security_deposit OR COALESCE(p_deduction_amount, 0) <> 0 THEN
      RAISE EXCEPTION 'Full deposit refund requires refund_amount = % and deduction_amount = 0.', v_booking.security_deposit;
    END IF;
    v_new_deposit_status := 'refunded';
  ELSIF p_deposit_action = 'forfeit_full' THEN
    IF COALESCE(p_refund_amount, 0) <> 0 OR p_deduction_amount IS DISTINCT FROM v_booking.security_deposit THEN
      RAISE EXCEPTION 'Full forfeiture requires refund_amount = 0 and deduction_amount = %.', v_booking.security_deposit;
    END IF;
    v_new_deposit_status := 'forfeited';
  ELSIF p_deposit_action = 'partial_refund' THEN
    IF COALESCE(p_refund_amount, 0) <= 0 OR COALESCE(p_deduction_amount, 0) <= 0 OR
       (p_refund_amount + p_deduction_amount) IS DISTINCT FROM v_booking.security_deposit THEN
      RAISE EXCEPTION 'Partial deposit settlement must satisfy refund_amount > 0, deduction_amount > 0, sum = %.', v_booking.security_deposit;
    END IF;
    v_new_deposit_status := 'partially_refunded';
  ELSE
    RAISE EXCEPTION 'Invalid deposit_action "%". Allowed: refund_full, partial_refund, forfeit_full.', p_deposit_action;
  END IF;

  -- Only queue Razorpay refund for actual refundable deposit portion (NEVER for deduction_amount!)
  IF p_refund_amount > 0 THEN
    SELECT * INTO v_payment
    FROM public.payments
    WHERE booking_id = v_booking.id
      AND status = 'captured'
      AND allocation_status = 'allocated'
    LIMIT 1
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cannot queue deposit return: no captured allocated payment exists for booking %.', v_booking.id;
    END IF;

    v_key := COALESCE(NULLIF(trim(p_idempotency_key), ''), 'deposit-return:' || v_booking.id::text);

    INSERT INTO public.refunds (
      payment_id,
      booking_id,
      amount,
      currency,
      reason,
      refund_type,
      idempotency_key,
      status,
      metadata,
      created_by
    ) VALUES (
      v_payment.id,
      v_booking.id,
      p_refund_amount,
      'INR',
      v_clean_reason,
      'deposit_return',
      v_key,
      'pending',
      jsonb_build_object('deposit_action', p_deposit_action, 'damage_deduction_retained_inr', p_deduction_amount),
      p_admin_id
    )
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id INTO v_refund_id;

    IF v_refund_id IS NULL THEN
      SELECT * INTO v_existing_refund
      FROM public.refunds
      WHERE idempotency_key = v_key
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Failed to create or locate deposit return refund for key "%".', v_key;
      END IF;

      IF v_existing_refund.payment_id IS DISTINCT FROM v_payment.id OR
         v_existing_refund.booking_id IS DISTINCT FROM v_booking.id OR
         v_existing_refund.amount IS DISTINCT FROM p_refund_amount OR
         v_existing_refund.refund_type IS DISTINCT FROM 'deposit_return' THEN
        RAISE EXCEPTION 'Idempotency conflict: Deposit key "%" belongs to a different booking or refund record.', v_key;
      END IF;

      v_refund_id := v_existing_refund.id;
    END IF;
  END IF;

  UPDATE public.bookings
  SET deposit_status = v_new_deposit_status, updated_at = now()
  WHERE id = v_booking.id;

  INSERT INTO public.admin_activity_logs (
    admin_id, action, entity_type, entity_id, details
  ) VALUES (
    p_admin_id,
    'admin.deposit_settled',
    'booking',
    v_booking.id::text,
    jsonb_build_object(
      'deposit_action', p_deposit_action,
      'deposit_status', v_new_deposit_status,
      'refund_amount_inr', p_refund_amount,
      'damage_deduction_inr', p_deduction_amount,
      'reason', v_clean_reason,
      'refund_id', v_refund_id
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'deposit_status', v_new_deposit_status,
    'refund_id', v_refund_id,
    'damage_deduction_inr', p_deduction_amount
  );
END;
$$;

-- I. Process Owner Payout (Revalidates Eligibility + Audits Admin Action)
CREATE OR REPLACE FUNCTION public.process_owner_payout(
  p_payout_id uuid,
  p_payout_reference text,
  p_processed_by uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payout public.payouts%ROWTYPE;
  v_clean_ref text;
  v_is_valid_admin boolean;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: process_owner_payout requires service_role execution context.';
  END IF;

  v_clean_ref := NULLIF(trim(p_payout_reference), '');
  IF v_clean_ref IS NULL OR length(v_clean_ref) < 3 THEN
    RAISE EXCEPTION 'Payout transaction reference (min 3 characters) is required to complete payout.';
  END IF;

  IF p_processed_by IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_processed_by AND role = 'admin'
    ) INTO v_is_valid_admin;

    IF NOT v_is_valid_admin THEN
      RAISE EXCEPTION 'Authorization error: p_processed_by (%) is not an active admin account.', p_processed_by;
    END IF;
  END IF;

  SELECT * INTO v_payout
  FROM public.payouts
  WHERE id = p_payout_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout record % not found.', p_payout_id;
  END IF;

  IF v_payout.status = 'completed' THEN
    IF v_payout.payout_reference IS DISTINCT FROM v_clean_ref THEN
      RAISE EXCEPTION 'Conflict: Payout % already completed under reference %.', p_payout_id, v_payout.payout_reference;
    END IF;
    RETURN true;
  END IF;

  -- protect_payout_integrity() trigger automatically re-validates booking completion,
  -- captured+allocated payment, zero disputes, zero unresolved refunds, deposit clearance, and math!
  UPDATE public.payouts
  SET
    status = 'completed',
    payout_reference = v_clean_ref,
    processed_by = p_processed_by,
    updated_at = now()
  WHERE id = p_payout_id;

  INSERT INTO public.admin_activity_logs (
    admin_id, action, entity_type, entity_id, details
  ) VALUES (
    p_processed_by,
    'admin.payout_completed',
    'payout',
    p_payout_id::text,
    jsonb_build_object(
      'booking_id', v_payout.booking_id,
      'owner_id', v_payout.owner_id,
      'gross_amount', v_payout.gross_amount,
      'platform_commission', v_payout.platform_commission,
      'net_payout', v_payout.net_payout,
      'payout_reference', v_clean_ref
    )
  );

  RETURN true;
END;
$$;

-- J. Mark Payout Failed (Admin / Disbursement Worker Failure Handling)
CREATE OR REPLACE FUNCTION public.mark_payout_failed(
  p_payout_id uuid,
  p_failure_reason text,
  p_admin_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_payout public.payouts%ROWTYPE;
  v_is_valid_admin boolean;
BEGIN
  IF NOT public.is_service_role() THEN
    RAISE EXCEPTION 'Access denied: mark_payout_failed requires service_role execution context.';
  END IF;

  IF p_admin_id IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1 FROM public.profiles WHERE id = p_admin_id AND role = 'admin'
    ) INTO v_is_valid_admin;

    IF NOT v_is_valid_admin THEN
      RAISE EXCEPTION 'Authorization error: p_admin_id (%) is not an active admin account.', p_admin_id;
    END IF;
  END IF;

  IF p_failure_reason IS NULL OR length(trim(p_failure_reason)) < 3 THEN
    RAISE EXCEPTION 'Failure reason (min 3 characters) is required.';
  END IF;

  SELECT * INTO v_payout FROM public.payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout % not found.', p_payout_id;
  END IF;

  UPDATE public.payouts
  SET
    status = 'failed',
    notes = trim(p_failure_reason),
    processed_by = p_admin_id,
    updated_at = now()
  WHERE id = p_payout_id;

  INSERT INTO public.admin_activity_logs (
    admin_id, action, entity_type, entity_id, details
  ) VALUES (
    p_admin_id,
    'admin.payout_failed',
    'payout',
    p_payout_id::text,
    jsonb_build_object('booking_id', v_payout.booking_id, 'reason', trim(p_failure_reason))
  );

  RETURN true;
END;
$$;

-- K. Public Booking Availability RPC (Blocks confirmed, active, and UNEXPIRED awaiting_payment)
CREATE OR REPLACE FUNCTION public.get_listing_booked_dates(p_listing_id uuid)
RETURNS TABLE (
  start_date date,
  end_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
STABLE
AS $$
BEGIN
  IF p_listing_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.listings
    WHERE id = p_listing_id
      AND status = 'approved'
      AND is_active = true
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    b.start_date,
    b.end_date
  FROM public.bookings b
  WHERE b.listing_id = p_listing_id
    AND (
      b.status IN ('confirmed', 'active')
      OR (
        b.status = 'awaiting_payment'
        AND b.payment_expires_at IS NOT NULL
        AND b.payment_expires_at > now()
      )
    )
    AND b.end_date >= CURRENT_DATE
  ORDER BY b.start_date ASC;
END;
$$;


-- ============================================================================
-- 13. ROW LEVEL SECURITY POLICIES & LEAST-PRIVILEGE TABLE/FUNCTION GRANTS
-- ============================================================================

-- A. Webhook Events & Order Locks: Strictly Service Role
ALTER TABLE public.razorpay_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.razorpay_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.razorpay_webhook_events TO service_role;

ALTER TABLE public.booking_payment_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.booking_payment_locks FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.booking_payment_locks TO service_role;

-- B. Payments Table: Client Read-Only (via RLS), Writes Exclusively via service_role
REVOKE ALL ON TABLE public.payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payments TO authenticated;
GRANT ALL ON TABLE public.payments TO service_role;

-- C. Payouts Table: Owners View Own (via RLS), Writes Exclusively via service_role / Triggers
REVOKE ALL ON TABLE public.payouts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payouts TO authenticated;
GRANT ALL ON TABLE public.payouts TO service_role;

-- D. Refunds Table: Participant / Admin SELECT only; Writes Exclusively via service_role
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.refunds FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.refunds TO authenticated;
GRANT ALL ON TABLE public.refunds TO service_role;

DROP POLICY IF EXISTS "Participants and admins can view refunds" ON public.refunds;
CREATE POLICY "Participants and admins can view refunds"
  ON public.refunds FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = refunds.booking_id
        AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  );

-- E. Booking Messages: Preserve chat & allow chat during awaiting_payment
DROP POLICY IF EXISTS "Participants can send booking messages" ON public.booking_messages;
CREATE POLICY "Participants can send booking messages"
  ON public.booking_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.id = booking_messages.booking_id
          AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
          AND b.status IN ('awaiting_payment', 'confirmed', 'active', 'completed', 'disputed')
      )
      OR public.is_admin()
    )
  );

-- F. Explicit Least-Privilege Function Grants
REVOKE ALL ON FUNCTION public.is_service_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_service_role() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.claim_webhook_event(text, text, text, jsonb, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_webhook_event(text, text, text, jsonb, interval) TO service_role;

REVOKE ALL ON FUNCTION public.finalize_webhook_event(text, uuid, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finalize_webhook_event(text, uuid, boolean, text) TO service_role;

REVOKE ALL ON FUNCTION public.acquire_booking_payment_lock(uuid, uuid, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_booking_payment_lock(uuid, uuid, interval) TO service_role;

REVOKE ALL ON FUNCTION public.release_booking_payment_lock(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_booking_payment_lock(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.record_payment_attempt_failure(uuid, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_payment_attempt_failure(uuid, text, text, text, text, text, text, text, text) TO service_role;

REVOKE ALL ON FUNCTION public.capture_payment_and_confirm_booking(uuid, text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_payment_and_confirm_booking(uuid, text, text, text, text, integer, text) TO service_role;

REVOKE ALL ON FUNCTION public.expire_stale_bookings(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_bookings(integer) TO service_role;

REVOKE ALL ON FUNCTION public.create_refund_intent(uuid, integer, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_refund_intent(uuid, integer, text, text, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.claim_refund_job(uuid, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_refund_job(uuid, interval) TO service_role;

REVOKE ALL ON FUNCTION public.mark_refund_gateway_submitted(text, uuid, text, text, text, interval) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_refund_gateway_submitted(text, uuid, text, text, text, interval) TO service_role;

REVOKE ALL ON FUNCTION public.confirm_refund_processed(text, text, boolean, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_refund_processed(text, text, boolean, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.confirm_refund_from_webhook(text, text, text, integer, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_refund_from_webhook(text, text, text, integer, boolean, text) TO service_role;

REVOKE ALL ON FUNCTION public.record_deposit_settlement(uuid, text, integer, integer, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_deposit_settlement(uuid, text, integer, integer, text, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.process_owner_payout(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_owner_payout(uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.mark_payout_failed(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_payout_failed(uuid, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.get_listing_booked_dates(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_listing_booked_dates(uuid) TO anon, authenticated, service_role;

-- Trigger helper functions (revoked from anon/PUBLIC)
REVOKE ALL ON FUNCTION public.protect_profile_fields() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.protect_profile_fields() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.update_review_aggregates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_review_aggregates() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.process_booking_creation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_booking_creation() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.protect_booking_immutable_fields() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.protect_booking_immutable_fields() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.enforce_booking_transitions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enforce_booking_transitions() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.process_payment_initiation() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_payment_initiation() TO service_role;

REVOKE ALL ON FUNCTION public.protect_payment_integrity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_payment_integrity() TO service_role;

REVOKE ALL ON FUNCTION public.handle_booking_payout_generation() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_booking_payout_generation() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.protect_payout_integrity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_payout_integrity() TO service_role;

REVOKE ALL ON FUNCTION public.protect_refund_integrity() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_refund_integrity() TO service_role;

REVOKE ALL ON FUNCTION public.handle_booking_cancellation_refund() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_booking_cancellation_refund() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.handle_booking_lifecycle_notification() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.handle_booking_lifecycle_notification() TO authenticated, service_role;

COMMIT;
