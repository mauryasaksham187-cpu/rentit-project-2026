import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildRazorpayRefundIdempotencyKey,
  convertInrToPaise,
  createRazorpayRefund,
  isValidUuid,
  validateRazorpayKeyConsistency,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  verifyCronSecret,
} from '../src/lib/razorpay/client.js';

import {
  createOrderForBooking,
  verifyCheckoutPayment,
  handleRazorpayWebhook,
  dispatchRefundJob,
  settleDepositForBooking,
  processAdminPayout,
  runCronExpiryAndRefundQueue,
  PaymentWorkflowError,
} from '../src/lib/payments/service.js';

import {
  DEPLOYED_BOOKING_TRANSITIONS,
  ALLOWED_CLIENT_TARGET_STATUSES,
  isAllowedBookingTransition,
  assertAllowedTargetBookingStatus,
  isBookingPaymentCaptured,
} from '../src/lib/bookings/transitions.js';

const WEBHOOK_SECRET = 'whsec_test_rentit_987654321';
const KEY_SECRET = 'rzp_test_secret_123456789';

const BOOKING_ID_1 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb01';
const BOOKING_ID_2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbb02';
const RENTER_ID_1 = '11111111-1111-1111-1111-111111111101';
const OTHER_USER_ID = '11111111-1111-1111-1111-111111111199';
const ADMIN_ID_1 = '33333333-3333-3333-3333-333333333301';
const PAYOUT_ID_1 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const REFUND_ID_1 = 'dddddddd-dddd-dddd-dddd-dddddddddd01';
const REFUND_ID_2 = 'dddddddd-dddd-dddd-dddd-dddddddddd02';
const PAYMENT_ID_1 = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeee01';

function signWebhookBody(rawBody, secret = WEBHOOK_SECRET) {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

function signCheckout(orderId, paymentId, secret = KEY_SECRET) {
  return crypto.createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
}

test('Static SQL Security Verification on Migration 007 & 004 Test Suite', () => {
  const migrationPath = path.resolve(
    process.cwd(),
    'supabase/migrations/007_secure_booking_payment_foundation.sql'
  );
  const testSqlPath = path.resolve(
    process.cwd(),
    'supabase/tests/004_razorpay_security_tests.sql'
  );

  const migrationSql = fs.readFileSync(migrationPath, 'utf8');
  const testSql = fs.readFileSync(testSqlPath, 'utf8');

  assert.equal(migrationSql.includes("current_setting('rentit."), false);
  assert.equal(migrationSql.includes('pg_trigger_depth'), false);
  assert.equal(migrationSql.includes('CASCADE'), false);

  assert.equal(migrationSql.includes('DROP FUNCTION IF EXISTS public.verify_payment_webhook'), true);
  assert.equal(migrationSql.includes('DROP FUNCTION IF EXISTS public.admin_process_payment_refund'), true);
  assert.equal(migrationSql.includes('ON CONFLICT (event_id) DO NOTHING'), true);
  assert.equal(migrationSql.includes('idx_payments_one_pending_per_booking'), true);
  assert.equal(migrationSql.includes('record_payment_attempt_failure'), true);
  assert.equal(migrationSql.includes('mark_refund_gateway_submitted'), true);
  assert.equal(migrationSql.includes('acquire_booking_payment_lock'), true);

  // Remediated security invariants across Areas 1-5
  assert.equal(migrationSql.includes('uq_payments_id_booking_id'), true);
  assert.equal(migrationSql.includes('fk_refunds_payment_booking'), true);
  assert.equal(migrationSql.includes('confirm_refund_from_webhook'), true);
  assert.equal(migrationSql.includes("IN ('anon', 'authenticated', 'authenticator')"), true);
  assert.equal(migrationSql.includes('pg_get_indexdef'), true);
  assert.equal(migrationSql.includes('DROP INDEX IF EXISTS public.idx_payments_razorpay_order_id'), false);
  assert.equal(migrationSql.includes('p_lease_token uuid DEFAULT NULL'), false);
  assert.equal(migrationSql.includes('SET search_path = public, pg_temp'), true);

  assert.equal(migrationSql.includes("WHERE booking_id = NEW.id AND status IN ('pending', 'investigating')"), false);
  assert.equal(migrationSql.includes("r.target_type = 'booking'"), true);

  assert.equal(/^\s*ASSERT\s+/m.test(testSql), false);
  assert.equal(testSql.includes('TEST 42'), true);
  assert.equal(testSql.includes('TEST 43'), true);
  assert.equal(testSql.includes('TEST 44'), true);
  const uuidMatches = testSql.match(/[0-9a-zA-Z]{8}-[0-9a-zA-Z]{4}-[0-9a-zA-Z]{4}-[0-9a-zA-Z]{4}-[0-9a-zA-Z]{12}/g) || [];
  for (const uuid of uuidMatches) {
    assert.match(uuid, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  }
});

test('INR conversion, UUID validation, and Razorpay key consistency guards', () => {
  assert.equal(convertInrToPaise(18449), 1844900);
  assert.throws(() => convertInrToPaise(0), /positive whole integer/);
  assert.throws(() => convertInrToPaise(-500), /positive whole integer/);
  assert.throws(() => convertInrToPaise(99.5), /positive whole integer/);
  assert.throws(() => convertInrToPaise('1000'), /positive whole integer/);

  assert.equal(isValidUuid(BOOKING_ID_1), true);
  assert.equal(isValidUuid('not-a-uuid'), false);
  assert.equal(isValidUuid(null), false);

  assert.deepEqual(validateRazorpayKeyConsistency('rzp_test_same', 'rzp_test_same'), {
    publicKeyId: 'rzp_test_same',
    serverKeyId: 'rzp_test_same',
  });
  assert.throws(
    () => validateRazorpayKeyConsistency('rzp_test_abc', 'rzp_live_xyz'),
    /configuration mismatch/i
  );
});

test('Refund idempotency sends X-Refund-Idempotency with deterministic compliant key and identical body', async () => {
  // Colon-bearing DB keys, short keys, and long keys map deterministically to [A-Za-z0-9_-]{10,40}
  const dbKeyWithColon = `conflict-refund:${PAYMENT_ID_1}`;
  const normalizedA = buildRazorpayRefundIdempotencyKey(dbKeyWithColon);
  const normalizedB = buildRazorpayRefundIdempotencyKey(dbKeyWithColon);
  assert.equal(normalizedA, normalizedB);
  assert.match(normalizedA, /^[A-Za-z0-9_-]{10,40}$/);

  const shortNormalized = buildRazorpayRefundIdempotencyKey('dep-1');
  assert.match(shortNormalized, /^[A-Za-z0-9_-]{10,40}$/);

  const uuidKey = '550e8400-e29b-41d4-a716-446655440000';
  assert.equal(buildRazorpayRefundIdempotencyKey(uuidKey), uuidKey);

  const prevId = process.env.RAZORPAY_KEY_ID;
  const prevSecret = process.env.RAZORPAY_KEY_SECRET;
  const prevPub = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_unit_only';
  process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = 'rzp_test_unit_only';
  process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_unit';

  const capturedCalls = [];
  const fakeFetch = async (_url, options) => {
    capturedCalls.push({
      headers: options.headers,
      body: options.body,
    });
    return {
      ok: true,
      status: 200,
      async text() {
        return JSON.stringify({ id: 'rfnd_idem_1', status: 'pending', amount: 500000, currency: 'INR' });
      },
    };
  };

  try {
    await createRazorpayRefund(
      {
        paymentId: 'pay_test_1',
        amountPaise: 500000,
        idempotencyKey: dbKeyWithColon,
        notes: { refund_type: 'conflict_resolution', booking_id: BOOKING_ID_1, idempotency_key: dbKeyWithColon },
      },
      { fetchImpl: fakeFetch }
    );
    await createRazorpayRefund(
      {
        paymentId: 'pay_test_1',
        amountPaise: 500000,
        idempotencyKey: dbKeyWithColon,
        notes: { idempotency_key: dbKeyWithColon, booking_id: BOOKING_ID_1, refund_type: 'conflict_resolution' },
      },
      { fetchImpl: fakeFetch }
    );
  } finally {
    if (prevId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = prevId;
    if (prevSecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = prevSecret;
    if (prevPub === undefined) delete process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
    else process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID = prevPub;
  }

  assert.equal(capturedCalls.length, 2);
  assert.equal(capturedCalls[0].headers['X-Razorpay-Idempotency'], undefined);
  assert.equal(capturedCalls[0].headers['X-Refund-Idempotency'], normalizedA);
  assert.equal(capturedCalls[1].headers['X-Refund-Idempotency'], normalizedA);
  assert.equal(capturedCalls[0].body, capturedCalls[1].body);
});

test('Checkout signature verification vs Webhook signature verification remain isolated', () => {
  const orderId = 'order_Test123';
  const paymentId = 'pay_Test456';
  const checkoutSig = signCheckout(orderId, paymentId, KEY_SECRET);

  assert.equal(
    verifyCheckoutSignature({ orderId, paymentId, signature: checkoutSig, keySecret: KEY_SECRET }),
    true
  );
  assert.equal(
    verifyCheckoutSignature({ orderId, paymentId, signature: 'deadbeef'.repeat(8), keySecret: KEY_SECRET }),
    false
  );

  const rawBody = JSON.stringify({ event: 'payment.captured', id: 'evt_1' });
  const webhookSig = signWebhookBody(rawBody, WEBHOOK_SECRET);
  assert.equal(
    verifyWebhookSignature({ rawBody, signatureHeader: webhookSig, webhookSecret: WEBHOOK_SECRET }),
    true
  );
  assert.equal(
    verifyWebhookSignature({ rawBody: `${rawBody} `, signatureHeader: webhookSig, webhookSecret: WEBHOOK_SECRET }),
    false
  );
  assert.equal(
    verifyWebhookSignature({ rawBody, signatureHeader: checkoutSig, webhookSecret: WEBHOOK_SECRET }),
    false
  );
});

test('Cron bearer verification strictly checks constant-time Bearer secret', () => {
  assert.equal(verifyCronSecret('Bearer super_secret_cron_val', 'super_secret_cron_val'), true);
  assert.equal(verifyCronSecret('Bearer wrong_secret', 'super_secret_cron_val'), false);
  assert.equal(verifyCronSecret('super_secret_cron_val', 'super_secret_cron_val'), false);
  assert.equal(verifyCronSecret(null, 'super_secret_cron_val'), false);
});

function createStatefulOrderMock({ bookingRow, initialPayments = [] }) {
  const payments = [...initialPayments];
  let lockHeld = false;
  let activeToken = null;

  return {
    payments,
    from(table) {
      if (table === 'bookings') {
        return {
          select() { return this; },
          eq() { return this; },
          async single() {
            return { data: bookingRow, error: bookingRow ? null : new Error('Not found') };
          },
        };
      }
      if (table === 'payments') {
        return {
          select() { return this; },
          eq() { return this; },
          async order() {
            return { data: payments, error: null };
          },
          insert(rows) {
            const row = rows[0];
            if (payments.some((p) => p.booking_id === row.booking_id && p.status === 'pending')) {
              return {
                select() {
                  return {
                    async single() {
                      return { data: null, error: { code: '23505', message: 'duplicate pending payment' } };
                    },
                  };
                },
              };
            }
            const inserted = { id: 'pay_db_created', ...row };
            payments.unshift(inserted);
            return {
              select() {
                return {
                  async single() {
                    return { data: inserted, error: null };
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
    async rpc(fn, args) {
      if (fn === 'acquire_booking_payment_lock') {
        const reusable = payments.find(
          (p) => p.status === 'pending' && p.allocation_status === 'unallocated' && (p.razorpay_order_id || p.gateway_order_id)
        );
        if (reusable) {
          return {
            data: [{
              acquired: false,
              lock_token: null,
              reusable_payment_id: reusable.id,
              reusable_order_id: reusable.razorpay_order_id || reusable.gateway_order_id,
              reusable_amount: reusable.amount,
              reusable_currency: reusable.currency,
            }],
            error: null,
          };
        }
        if (lockHeld) {
          return { data: [{ acquired: false, lock_token: null, reusable_order_id: null }], error: null };
        }
        lockHeld = true;
        activeToken = 'lock-tok-1';
        return { data: [{ acquired: true, lock_token: activeToken, reusable_order_id: null }], error: null };
      }
      if (fn === 'release_booking_payment_lock') {
        if (args.p_lock_token === activeToken) {
          lockHeld = false;
          activeToken = null;
        }
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  };
}

test('createOrderForBooking validates authorization/window and serializes concurrent order creation', async () => {
  const futureDate = new Date(Date.now() + 20 * 60 * 1000).toISOString();
  const pastDate = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  await assert.rejects(
    () =>
      createOrderForBooking(
        { user: { id: OTHER_USER_ID }, bookingId: BOOKING_ID_1 },
        {
          getServiceClient: () =>
            createStatefulOrderMock({
              bookingRow: {
                id: BOOKING_ID_1,
                renter_id: RENTER_ID_1,
                status: 'awaiting_payment',
                total_amount: 5400,
                payment_expires_at: futureDate,
              },
            }),
        }
      ),
    (err) => err instanceof PaymentWorkflowError && err.statusCode === 403
  );

  await assert.rejects(
    () =>
      createOrderForBooking(
        { user: { id: RENTER_ID_1 }, bookingId: BOOKING_ID_1 },
        {
          getServiceClient: () =>
            createStatefulOrderMock({
              bookingRow: {
                id: BOOKING_ID_1,
                renter_id: RENTER_ID_1,
                status: 'pending',
                total_amount: 5400,
                payment_expires_at: futureDate,
              },
            }),
        }
      ),
    (err) => err instanceof PaymentWorkflowError && err.statusCode === 409
  );

  await assert.rejects(
    () =>
      createOrderForBooking(
        { user: { id: RENTER_ID_1 }, bookingId: BOOKING_ID_1 },
        {
          getServiceClient: () =>
            createStatefulOrderMock({
              bookingRow: {
                id: BOOKING_ID_1,
                renter_id: RENTER_ID_1,
                status: 'awaiting_payment',
                total_amount: 5400,
                payment_expires_at: pastDate,
              },
            }),
        }
      ),
    (err) => err instanceof PaymentWorkflowError && err.statusCode === 410
  );

  // Concurrent order creation for same booking produces exactly ONE Razorpay order
  const sharedSupabase = createStatefulOrderMock({
    bookingRow: {
      id: BOOKING_ID_2,
      booking_number: 'RNT-202611-CONC1',
      renter_id: RENTER_ID_1,
      status: 'awaiting_payment',
      total_amount: 5400,
      payment_expires_at: futureDate,
    },
  });
  let gatewayCreateCount = 0;
  const deps = {
    getServiceClient: () => sharedSupabase,
    createRazorpayOrder: async (args) => {
      gatewayCreateCount += 1;
      assert.equal(args.amountPaise, 540000);
      await new Promise((r) => setTimeout(r, 25));
      return { id: 'order_rzp_conc_1', amount: 540000, currency: 'INR' };
    },
    getPublicKeyId: () => 'rzp_test_pub_key',
  };

  const [resA, resB] = await Promise.all([
    createOrderForBooking({ user: { id: RENTER_ID_1 }, bookingId: BOOKING_ID_2 }, deps),
    createOrderForBooking({ user: { id: RENTER_ID_1 }, bookingId: BOOKING_ID_2 }, deps),
  ]);

  assert.equal(gatewayCreateCount, 1);
  assert.equal(sharedSupabase.payments.length, 1);
  assert.equal(resA.orderId, 'order_rzp_conc_1');
  assert.equal(resB.orderId, 'order_rzp_conc_1');
});

test('Failed payment attempt preserves pending retryability and allows subsequent captured retry on same order', async () => {
  const orderId = 'order_Retry1';
  const failPayId = 'pay_FailAttempt1';
  const okPayId = 'pay_OkAttempt2';
  const checkoutSig = signCheckout(orderId, okPayId, KEY_SECRET);

  const paymentRow = {
    id: PAYMENT_ID_1,
    booking_id: BOOKING_ID_1,
    payer_id: RENTER_ID_1,
    amount: 3000,
    currency: 'INR',
    gateway: 'razorpay',
    status: 'pending',
    allocation_status: 'unallocated',
    razorpay_order_id: orderId,
    gateway_order_id: orderId,
    gateway_payment_id: null,
    metadata: { booking_number: 'RNT-RETRY-1', failed_attempts: [] },
    booking: { id: BOOKING_ID_1, renter_id: RENTER_ID_1, total_amount: 3000, status: 'awaiting_payment' },
  };

  const supabaseStub = {
    from() {
      return {
        select() { return this; },
        eq(col, val) {
          this._match = val === orderId && col === 'razorpay_order_id';
          return this;
        },
        async maybeSingle() {
          return { data: this._match ? paymentRow : null, error: null };
        },
      };
    },
    async rpc(fn, args) {
      if (fn === 'claim_webhook_event') {
        return { data: [{ status: 'processing', lease_token: 'lt-retry-1', should_process: true }], error: null };
      }
      if (fn === 'record_payment_attempt_failure') {
        assert.equal(paymentRow.status, 'pending');
        paymentRow.metadata.failed_attempts.push({
          payment_id: args.p_gateway_payment_id,
          error_code: args.p_error_code,
        });
        return { data: true, error: null };
      }
      if (fn === 'finalize_webhook_event') {
        return { data: true, error: null };
      }
      if (fn === 'capture_payment_and_confirm_booking') {
        assert.equal(paymentRow.status, 'pending');
        paymentRow.status = 'captured';
        paymentRow.allocation_status = 'allocated';
        paymentRow.gateway_payment_id = args.p_gateway_payment_id;
        return { data: { success: true, status: 'confirmed', booking_status: 'confirmed' }, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  };

  // 1. payment.failed webhook arrives for Attempt 1
  const failBody = JSON.stringify({
    event: 'payment.failed',
    payload: {
      payment: {
        entity: {
          id: failPayId,
          order_id: orderId,
          method: 'card',
          status: 'failed',
          error_code: 'BAD_REQUEST_ERROR',
          error_description: 'Authentication failed',
        },
      },
    },
  });

  const failRes = await handleRazorpayWebhook(
    { rawBody: failBody, signatureHeader: signWebhookBody(failBody), eventIdHeader: 'evt_fail_retry_1' },
    {
      verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
        verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
      getServiceClient: () => supabaseStub,
    }
  );
  assert.equal(failRes.statusCode, 200);
  assert.equal(paymentRow.status, 'pending');
  assert.equal(paymentRow.gateway_payment_id, null);
  assert.equal(paymentRow.metadata.failed_attempts[0].payment_id, failPayId);

  // 2. Uncaptured attempt rejected safely before DB capture
  await assert.rejects(
    () =>
      verifyCheckoutPayment(
        { user: { id: RENTER_ID_1 }, razorpayOrderId: orderId, razorpayPaymentId: okPayId, razorpaySignature: checkoutSig },
        {
          verifyCheckoutSignature: ({ orderId: o, paymentId: p, signature: s }) =>
            verifyCheckoutSignature({ orderId: o, paymentId: p, signature: s, keySecret: KEY_SECRET }),
          getServiceClient: () => supabaseStub,
          fetchRazorpayPayment: async () => ({
            id: okPayId,
            order_id: orderId,
            amount: 300000,
            currency: 'INR',
            status: 'authorized',
            captured: false,
          }),
        }
      ),
    (err) => err.code === 'PAYMENT_NOT_CAPTURED'
  );

  // 3. Successful retry capture against SAME order succeeds cleanly
  const verifyRes = await verifyCheckoutPayment(
    { user: { id: RENTER_ID_1 }, razorpayOrderId: orderId, razorpayPaymentId: okPayId, razorpaySignature: checkoutSig },
    {
      verifyCheckoutSignature: ({ orderId: o, paymentId: p, signature: s }) =>
        verifyCheckoutSignature({ orderId: o, paymentId: p, signature: s, keySecret: KEY_SECRET }),
      getServiceClient: () => supabaseStub,
      fetchRazorpayPayment: async () => ({
        id: okPayId,
        order_id: orderId,
        amount: 300000,
        currency: 'INR',
        status: 'captured',
        captured: true,
        method: 'upi',
      }),
    }
  );

  assert.equal(verifyRes.status, 'confirmed');
  assert.equal(paymentRow.status, 'captured');
  assert.equal(paymentRow.gateway_payment_id, okPayId);
});

test('Concurrent webhook delivery deduplicates without unique error & sanitized errors never leak internals', async () => {
  const payloadObj = {
    event: 'payment.captured',
    payload: {
      payment: {
        entity: {
          id: 'pay_wh_conc_1',
          order_id: 'order_wh_conc_1',
          amount: 250000,
          currency: 'INR',
          status: 'captured',
          captured: true,
          method: 'card',
        },
      },
    },
  };
  const rawBody = JSON.stringify(payloadObj);
  const webhookSig = signWebhookBody(rawBody, WEBHOOK_SECRET);

  let claimedEvent = false;
  let captureCount = 0;

  const concurrentMock = {
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          return {
            data: { id: PAYMENT_ID_1, booking_id: BOOKING_ID_1, amount: 2500, currency: 'INR', razorpay_order_id: 'order_wh_conc_1' },
            error: null,
          };
        },
      };
    },
    async rpc(fn) {
      if (fn === 'claim_webhook_event') {
        if (!claimedEvent) {
          claimedEvent = true;
          return { data: [{ status: 'processing', lease_token: 'tok-conc-1', should_process: true }], error: null };
        }
        return { data: [{ status: 'processing', lease_token: 'tok-conc-1', should_process: false }], error: null };
      }
      if (fn === 'capture_payment_and_confirm_booking') {
        await new Promise((r) => setTimeout(r, 20));
        captureCount += 1;
        return { data: { success: true, status: 'confirmed' }, error: null };
      }
      if (fn === 'finalize_webhook_event') {
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  };

  const deps = {
    verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
      verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
    getServiceClient: () => concurrentMock,
    fetchRazorpayPayment: async () => ({
      id: 'pay_wh_conc_1',
      order_id: 'order_wh_conc_1',
      amount: 250000,
      currency: 'INR',
      status: 'captured',
      captured: true,
      method: 'card',
    }),
  };

  const [r1, r2] = await Promise.all([
    handleRazorpayWebhook({ rawBody, signatureHeader: webhookSig, eventIdHeader: 'evt_conc_001' }, deps),
    handleRazorpayWebhook({ rawBody, signatureHeader: webhookSig, eventIdHeader: 'evt_conc_001' }, deps),
  ]);

  assert.equal(captureCount, 1);
  assert.equal(r1.statusCode, 200);
  assert.equal(r2.statusCode, 200);
  assert.equal(r1.body.deduplicated || r2.body.deduplicated, true);
});

test('Webhook DB-operation failure and finalize failure abort cleanly with sanitized 500 error', async () => {
  const refundWebhookBody = JSON.stringify({
    event: 'refund.processed',
    payload: {
      refund: {
        entity: {
          id: 'rfnd_db_fail_1',
          payment_id: 'pay_parent_1',
          amount: 100000,
          currency: 'INR',
          status: 'processed',
          notes: { idempotency_key: 'deposit-return:test-1' },
        },
      },
    },
  });
  const sig = signWebhookBody(refundWebhookBody);
  const finalizedCalls = [];

  const failingDbMock = {
    from(table) {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() {
          if (table === 'refunds') {
            return {
              data: {
                id: REFUND_ID_1,
                payment_id: PAYMENT_ID_1,
                booking_id: BOOKING_ID_1,
                amount: 1000,
                currency: 'INR',
                idempotency_key: 'deposit-return:test-1',
                gateway_refund_id: 'rfnd_db_fail_1',
              },
              error: null,
            };
          }
          if (table === 'payments') {
            return { data: { id: PAYMENT_ID_1, gateway_payment_id: 'pay_parent_1' }, error: null };
          }
          return { data: null, error: null };
        },
      };
    },
    async rpc(fn, args) {
      if (fn === 'claim_webhook_event') {
        return { data: [{ status: 'processing', lease_token: 'lt-dbfail', should_process: true }], error: null };
      }
      if (fn === 'confirm_refund_processed') {
        throw new Error('Webhook handler MUST NOT call worker confirm_refund_processed');
      }
      if (fn === 'confirm_refund_from_webhook') {
        return { data: null, error: { message: 'FATAL SQL SECRET_TABLE constraint failure' } };
      }
      if (fn === 'finalize_webhook_event') {
        finalizedCalls.push(args.p_success);
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  };

  await assert.rejects(
    () =>
      handleRazorpayWebhook(
        { rawBody: refundWebhookBody, signatureHeader: sig, eventIdHeader: 'evt_rfnd_dbfail_1' },
        {
          verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
            verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
          getServiceClient: () => failingDbMock,
          fetchRazorpayRefund: async () => ({
            id: 'rfnd_db_fail_1',
            payment_id: 'pay_parent_1',
            amount: 100000,
            currency: 'INR',
            status: 'processed',
          }),
        }
      ),
    (err) => {
      assert.equal(err.statusCode, 500);
      assert.equal(err.message, 'Webhook processing failed.');
      assert.equal(err.message.includes('FATAL SQL'), false);
      return true;
    }
  );

  // Must NEVER mark webhook completed on failure; must finalize with p_success = false
  assert.deepEqual(finalizedCalls, [false]);

  // Verify refund.processed webhook calls confirm_refund_from_webhook with reconciled payment_id & INR amount
  let recordedWebhookArgs = null;
  const okWebhookRes = await handleRazorpayWebhook(
    { rawBody: refundWebhookBody, signatureHeader: sig, eventIdHeader: 'evt_rfnd_ok_1' },
    {
      verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
        verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
      getServiceClient: () => ({
        ...failingDbMock,
        async rpc(fn, args) {
          if (fn === 'claim_webhook_event') {
            return { data: [{ status: 'processing', lease_token: 'lt-ok-1', should_process: true }], error: null };
          }
          if (fn === 'confirm_refund_processed') {
            throw new Error('Webhook handler MUST NOT call worker confirm_refund_processed');
          }
          if (fn === 'confirm_refund_from_webhook') {
            recordedWebhookArgs = args;
            return { data: true, error: null };
          }
          if (fn === 'finalize_webhook_event') {
            return { data: true, error: null };
          }
          throw new Error(`Unexpected RPC ${fn}`);
        },
      }),
      fetchRazorpayRefund: async () => ({
        id: 'rfnd_db_fail_1',
        payment_id: 'pay_parent_1',
        amount: 100000,
        currency: 'INR',
        status: 'processed',
      }),
    }
  );
  assert.equal(okWebhookRes.statusCode, 200);
  assert.equal(recordedWebhookArgs?.p_idempotency_key, 'deposit-return:test-1');
  assert.equal(recordedWebhookArgs?.p_gateway_refund_id, 'rfnd_db_fail_1');
  assert.equal(recordedWebhookArgs?.p_gateway_payment_id, 'pay_parent_1');
  assert.equal(recordedWebhookArgs?.p_amount_inr, 1000);
  assert.equal(recordedWebhookArgs?.p_success, true);

  // Verify finalize_webhook_event returning false aborts loudly rather than falsely acknowledging 200 OK
  await assert.rejects(
    () =>
      handleRazorpayWebhook(
        { rawBody: refundWebhookBody, signatureHeader: sig, eventIdHeader: 'evt_rfnd_fin_false' },
        {
          verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
            verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
          getServiceClient: () => ({
            ...failingDbMock,
            async rpc(fn) {
              if (fn === 'claim_webhook_event') {
                return { data: [{ status: 'processing', lease_token: 'lt-fin-false', should_process: true }], error: null };
              }
              if (fn === 'confirm_refund_from_webhook') {
                return { data: true, error: null };
              }
              if (fn === 'finalize_webhook_event') {
                return { data: false, error: null };
              }
              return { data: null, error: null };
            },
          }),
          fetchRazorpayRefund: async () => ({
            id: 'rfnd_db_fail_1',
            payment_id: 'pay_parent_1',
            amount: 100000,
            currency: 'INR',
            status: 'processed',
          }),
        }
      ),
    (err) => err instanceof PaymentWorkflowError && err.statusCode === 500
  );

  // Verify refund.processed webhook rejects provider amount mismatch
  await assert.rejects(
    () =>
      handleRazorpayWebhook(
        { rawBody: refundWebhookBody, signatureHeader: sig, eventIdHeader: 'evt_rfnd_amt_mismatch' },
        {
          verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
            verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
          getServiceClient: () => ({
            ...failingDbMock,
            async rpc(fn) {
              if (fn === 'claim_webhook_event') {
                return { data: [{ status: 'processing', lease_token: 'lt-amt', should_process: true }], error: null };
              }
              if (fn === 'finalize_webhook_event') {
                return { data: true, error: null };
              }
              throw new Error(`confirm_refund_from_webhook must not run on amount mismatch (${fn})`);
            },
          }),
          fetchRazorpayRefund: async () => ({
            id: 'rfnd_db_fail_1',
            payment_id: 'pay_parent_1',
            amount: 50000, // Mismatch against 1000 INR (100000 paise)
            currency: 'INR',
            status: 'processed',
          }),
        }
      ),
    (err) => err instanceof PaymentWorkflowError && err.statusCode === 500
  );

  // Verify payment.failed webhook aborts when record_payment_attempt_failure fails
  const payFailBody = JSON.stringify({
    event: 'payment.failed',
    payload: { payment: { entity: { id: 'pay_f_err', order_id: 'order_f_err', status: 'failed' } } },
  });
  const payFailFin = [];
  await assert.rejects(
    () =>
      handleRazorpayWebhook(
        { rawBody: payFailBody, signatureHeader: signWebhookBody(payFailBody), eventIdHeader: 'evt_pf_err' },
        {
          verifyWebhookSignature: ({ rawBody: b, signatureHeader: s }) =>
            verifyWebhookSignature({ rawBody: b, signatureHeader: s, webhookSecret: WEBHOOK_SECRET }),
          getServiceClient: () => ({
            from() {
              return {
                select() { return this; },
                eq() { return this; },
                async maybeSingle() {
                  return { data: { id: PAYMENT_ID_1, status: 'pending' }, error: null };
                },
              };
            },
            async rpc(fn, args) {
              if (fn === 'claim_webhook_event') {
                return { data: [{ status: 'processing', lease_token: 'lt-pf-err', should_process: true }], error: null };
              }
              if (fn === 'record_payment_attempt_failure') {
                return { data: null, error: { message: 'DB failure updating metadata' } };
              }
              if (fn === 'finalize_webhook_event') {
                payFailFin.push(args.p_success);
                return { data: true, error: null };
              }
              return { data: null, error: null };
            },
          }),
        }
      ),
    (err) => err instanceof PaymentWorkflowError && err.statusCode === 500
  );
  assert.deepEqual(payFailFin, [false]);
});

test('dispatchRefundJob prevents duplicate refunds when gateway_refund_id exists and preserves metadata', async () => {
  await assert.rejects(
    () =>
      dispatchRefundJob(
        { refundId: REFUND_ID_1 },
        {
          getServiceClient: () => ({
            async rpc(fn) {
              if (fn === 'claim_refund_job') {
                return {
                  data: [{
                    refund_id: REFUND_ID_1,
                    booking_id: BOOKING_ID_1,
                    gateway_payment_id: 'pay_1',
                    gateway_refund_id: null,
                    amount: 500,
                    currency: 'INR',
                    refund_type: 'damage_deduction',
                    idempotency_key: 'dmg-1',
                    lease_token: 'lt-dmg-1',
                  }],
                  error: null,
                };
              }
              return { data: true, error: null };
            },
          }),
        }
      ),
    (err) => err.code === 'INVALID_REFUND_TYPE'
  );

  // Simulate persisted refund row whose lease expired after pending rfnd_existing_1 was recorded
  const persistedRefund = {
    id: REFUND_ID_1,
    gateway_refund_id: null,
    status: 'pending',
    metadata: { deposit_action: 'partial_refund', damage_deduction_retained_inr: 2000 },
  };
  let createCalled = 0;
  let fetchCalled = 0;

  const supabaseStub = {
    async rpc(fn, args) {
      if (fn === 'claim_refund_job') {
        return {
          data: [{
            refund_id: REFUND_ID_1,
            booking_id: BOOKING_ID_1,
            gateway_payment_id: 'pay_1',
            gateway_refund_id: persistedRefund.gateway_refund_id,
            amount: 3000,
            currency: 'INR',
            refund_type: 'deposit_return',
            idempotency_key: `deposit-return:${BOOKING_ID_1}`,
            lease_token: 'lt-refund-step',
          }],
          error: null,
        };
      }
      if (fn === 'mark_refund_gateway_submitted') {
        persistedRefund.status = 'processing';
        persistedRefund.gateway_refund_id = args.p_gateway_refund_id;
        persistedRefund.metadata = {
          ...persistedRefund.metadata,
          gateway_status: args.p_gateway_status,
          gateway_idempotency_key: args.p_gateway_idempotency_key,
          awaiting_webhook_confirmation: true,
        };
        return { data: true, error: null };
      }
      if (fn === 'confirm_refund_processed') {
        assert.equal(args.p_lease_token, 'lt-refund-step');
        persistedRefund.status = args.p_success ? 'completed' : 'failed';
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  };

  // First dispatch hits Razorpay create API -> async pending; preserves existing deposit metadata
  const firstDispatch = await dispatchRefundJob(
    { refundId: REFUND_ID_1 },
    {
      getServiceClient: () => supabaseStub,
      createRazorpayRefund: async () => {
        createCalled += 1;
        return { id: 'rfnd_existing_1', status: 'pending', amount: 300000, currency: 'INR', payment_id: 'pay_1' };
      },
      fetchRazorpayRefund: async () => {
        fetchCalled += 1;
        throw new Error('Should not fetch on initial creation');
      },
    }
  );
  assert.equal(createCalled, 1);
  assert.equal(fetchCalled, 0);
  assert.equal(firstDispatch.status, 'processing');
  assert.equal(persistedRefund.gateway_refund_id, 'rfnd_existing_1');
  assert.equal(persistedRefund.metadata.deposit_action, 'partial_refund');
  assert.equal(persistedRefund.metadata.damage_deduction_retained_inr, 2000);

  // Retry after lease expiry with existing gateway_refund_id MUST reconcile via fetchRazorpayRefund, NEVER create again
  const retryDispatch = await dispatchRefundJob(
    { refundId: REFUND_ID_1 },
    {
      getServiceClient: () => supabaseStub,
      createRazorpayRefund: async () => {
        createCalled += 1;
        throw new Error('MUST NOT create duplicate refund when gateway_refund_id exists!');
      },
      fetchRazorpayRefund: async (id) => {
        fetchCalled += 1;
        assert.equal(id, 'rfnd_existing_1');
        return { id: 'rfnd_existing_1', status: 'processed', amount: 300000, currency: 'INR', payment_id: 'pay_1' };
      },
    }
  );

  assert.equal(createCalled, 1);
  assert.equal(fetchCalled, 1);
  assert.equal(retryDispatch.status, 'completed');
  assert.equal(retryDispatch.reconciled, true);
  assert.equal(persistedRefund.status, 'completed');
});

test('settleDepositForBooking, processAdminPayout, and runCronExpiryAndRefundQueue queue fairness & exhausted alerts', async () => {
  let refundGatewayCalled = false;
  const forfeitRes = await settleDepositForBooking(
    { adminId: ADMIN_ID_1, bookingId: BOOKING_ID_1, depositAction: 'forfeit_full', deductionAmount: 5000, reason: 'Lens broken' },
    {
      getServiceClient: () => ({
        async rpc(fn) {
          assert.equal(fn, 'record_deposit_settlement');
          return { data: { success: true, deposit_status: 'forfeited', refund_id: null }, error: null };
        },
      }),
      createRazorpayRefund: async () => {
        refundGatewayCalled = true;
        return {};
      },
    }
  );
  assert.equal(forfeitRes.deposit_status, 'forfeited');
  assert.equal(refundGatewayCalled, false);

  const payoutRes = await processAdminPayout(
    { adminId: ADMIN_ID_1, payoutId: PAYOUT_ID_1, payoutReference: 'UTR123456' },
    {
      getServiceClient: () => ({
        async rpc(fn, args) {
          assert.equal(fn, 'process_owner_payout');
          assert.equal(args.p_processed_by, ADMIN_ID_1);
          return { data: true, error: null };
        },
      }),
    }
  );
  assert.equal(payoutRes.status, 'completed');

  // Cron test: verifies fair ordering query + alert generation on exhausted refunds without failing on success
  const insertedNotifications = [];
  const insertedLogs = [];
  const metadataUpdates = [];

  const cronSupabase = {
    async rpc(fn, args) {
      if (fn === 'expire_stale_bookings') return { data: 2, error: null };
      if (fn === 'claim_refund_job') {
        assert.equal(args.p_refund_id, REFUND_ID_2);
        return {
          data: [{
            refund_id: REFUND_ID_2,
            booking_id: BOOKING_ID_2,
            gateway_payment_id: 'pay_cron_1',
            gateway_refund_id: null,
            amount: 1200,
            currency: 'INR',
            refund_type: 'conflict_resolution',
            idempotency_key: `conflict-refund:${PAYMENT_ID_1}`,
            lease_token: 'lt-cron-1',
          }],
          error: null,
        };
      }
      if (fn === 'confirm_refund_processed') {
        assert.equal(args.p_lease_token, 'lt-cron-1');
        return { data: true, error: null };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
    from(table) {
      if (table === 'refunds') {
        const state = { filters: [] };
        return {
          select() { return this; },
          in(col, vals) { state.in = { col, vals }; return this; },
          eq(col, val) { state.eq = { col, val }; return this; },
          lt(col, val) { state.filters.push({ op: 'lt', col, val }); return this; },
          gte(col, val) { state.filters.push({ op: 'gte', col, val }); return this; },
          order() { return this; },
          async limit() {
            if (state.in) {
              return { data: [{ id: REFUND_ID_2, status: 'pending', attempt_count: 0 }], error: null };
            }
            if (state.eq?.val === 'processing') {
              return { data: [], error: null };
            }
            if (state.eq?.val === 'failed') {
              return {
                data: [{
                  id: REFUND_ID_1,
                  booking_id: BOOKING_ID_1,
                  payment_id: PAYMENT_ID_1,
                  amount: 4500,
                  refund_type: 'cancellation',
                  attempt_count: 5,
                  last_error: 'Timeout',
                  metadata: {},
                }],
                error: null,
              };
            }
            return { data: [], error: null };
          },
          update(payload) {
            return {
              async eq(_col, id) {
                metadataUpdates.push({ id, payload });
                return { error: null };
              },
            };
          },
        };
      }
      if (table === 'profiles') {
        return {
          select() { return this; },
          async eq() { return { data: [{ id: ADMIN_ID_1 }], error: null }; },
        };
      }
      if (table === 'notifications') {
        return {
          async insert(rows) {
            insertedNotifications.push(...rows);
            return { error: null };
          },
        };
      }
      if (table === 'admin_activity_logs') {
        return {
          async insert(rows) {
            insertedLogs.push(...rows);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const cronSummary = await runCronExpiryAndRefundQueue(
    { batchSize: 100 },
    {
      getServiceClient: () => cronSupabase,
      createRazorpayRefund: async () => ({ id: 'rfnd_cron_ok_1', status: 'processed', amount: 120000, currency: 'INR' }),
      now: () => Date.UTC(2026, 10, 26, 12, 0, 0),
    }
  );

  assert.equal(cronSummary.expiredBookings, 2);
  assert.equal(cronSummary.refundsDispatched, 1);
  assert.equal(cronSummary.exhaustedAlertsSent, 1);
  assert.equal(insertedNotifications[0].type, 'refund_retry_exhausted');
  assert.equal(insertedLogs[0].action, 'cron.refund_retries_exhausted');
  assert.ok(metadataUpdates[0].payload.metadata.exhausted_alert_sent_at);
});

test('Production routes and marketplace services never import or expose sampleProducts', () => {
  const srcRoot = path.resolve(process.cwd(), 'src');
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    let files = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        files = files.concat(walk(fullPath));
      } else if (/\.(js|jsx|mjs|ts|tsx)$/i.test(entry.name)) {
        files.push(fullPath);
      }
    }
    return files;
  };

  const sampleFixturePath = path.resolve(srcRoot, 'constants/products.js');
  for (const filePath of walk(srcRoot)) {
    if (path.resolve(filePath) === sampleFixturePath) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    assert.equal(
      content.includes('sampleProducts') || content.includes('@/constants/products'),
      false,
      `Production file must not reference demo sampleProducts: ${path.relative(process.cwd(), filePath)}`
    );
  }
});

test('Renter and owner dashboard queries do not select unmigrated 007 columns against 001-006 schema', () => {
  const bookingsHelper = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/supabase/bookings.js'),
    'utf8'
  );
  const codeWithoutComments = bookingsHelper
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.equal(codeWithoutComments.includes('allocation_status'), false);
  assert.equal(codeWithoutComments.includes('payment_expires_at'), false);
});

test('Pre-007 booking transitions allow pending -> confirmed/cancelled, reject awaiting_payment, and separate payment capture', () => {
  // 1. Deployed 001-006 trigger transition matrix
  assert.deepEqual(DEPLOYED_BOOKING_TRANSITIONS.pending, ['confirmed', 'cancelled']);
  assert.deepEqual(DEPLOYED_BOOKING_TRANSITIONS.confirmed, ['active', 'cancelled']);
  assert.deepEqual(DEPLOYED_BOOKING_TRANSITIONS.active, ['completed', 'disputed']);
  assert.deepEqual(DEPLOYED_BOOKING_TRANSITIONS.completed, []);
  assert.deepEqual(DEPLOYED_BOOKING_TRANSITIONS.cancelled, []);
  assert.deepEqual(DEPLOYED_BOOKING_TRANSITIONS.disputed, []);

  assert.equal(isAllowedBookingTransition('pending', 'confirmed'), true);
  assert.equal(isAllowedBookingTransition('pending', 'cancelled'), true);
  assert.equal(isAllowedBookingTransition('pending', 'awaiting_payment'), false);
  assert.equal(isAllowedBookingTransition('pending', 'active'), false);
  assert.equal(isAllowedBookingTransition('confirmed', 'active'), true);
  assert.equal(isAllowedBookingTransition('confirmed', 'cancelled'), true);
  assert.equal(isAllowedBookingTransition('active', 'completed'), true);
  assert.equal(isAllowedBookingTransition('active', 'disputed'), true);
  assert.equal(isAllowedBookingTransition('completed', 'cancelled'), false);

  // 2. Client target validation explicitly rejects awaiting_payment before DB call
  assert.equal(ALLOWED_CLIENT_TARGET_STATUSES.includes('awaiting_payment'), false);
  assert.equal(assertAllowedTargetBookingStatus('confirmed'), 'confirmed');
  assert.equal(assertAllowedTargetBookingStatus('cancelled'), 'cancelled');
  assert.equal(assertAllowedTargetBookingStatus('active'), 'active');
  assert.equal(assertAllowedTargetBookingStatus('completed'), 'completed');
  assert.throws(
    () => assertAllowedTargetBookingStatus('awaiting_payment'),
    /pending bookings to transition to confirmed or cancelled/i
  );

  // 3. Booking confirmation does NOT mark payment as captured
  assert.equal(isBookingPaymentCaptured({ status: 'confirmed', payments: [] }), false);
  assert.equal(
    isBookingPaymentCaptured({ status: 'confirmed', payments: [{ status: 'pending' }] }),
    false
  );
  assert.equal(
    isBookingPaymentCaptured({ status: 'confirmed', payments: [{ status: 'failed' }] }),
    false
  );
  assert.equal(
    isBookingPaymentCaptured({ status: 'confirmed', payments: [{ status: 'captured' }] }),
    true
  );

  // 4. Static regression check: dashboards & bookings helper never transition to awaiting_payment
  const bookingsHelper = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/supabase/bookings.js'),
    'utf8'
  );
  const myListingsPage = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/my-listings/page.js'),
    'utf8'
  );
  const myBookingsPage = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/my-bookings/page.js'),
    'utf8'
  );

  for (const [label, src] of [
    ['bookings.js', bookingsHelper],
    ['my-listings/page.js', myListingsPage],
    ['my-bookings/page.js', myBookingsPage],
  ]) {
    assert.equal(
      /updateBookingStatus\([^)]*['"]awaiting_payment['"]/.test(src),
      false,
      `${label} must not call updateBookingStatus with awaiting_payment`
    );
  }
  assert.equal(
    /updateBookingStatus\(bookingId,\s*['"]confirmed['"]\)/.test(myListingsPage),
    true,
    'Owner acceptance must transition pending -> confirmed'
  );
});
