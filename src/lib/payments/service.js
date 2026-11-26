import { createServiceClient } from '../supabase/service.js';
import {
  buildRazorpayRefundIdempotencyKey,
  convertInrToPaise,
  createRazorpayOrder,
  createRazorpayRefund,
  fetchRazorpayPayment,
  fetchRazorpayRefund,
  getPublicRazorpayKeyId,
  isValidUuid,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from '../razorpay/client.js';

export class PaymentWorkflowError extends Error {
  constructor(message, statusCode = 400, code = 'PAYMENT_ERROR', internalMessage = null) {
    super(message);
    this.name = 'PaymentWorkflowError';
    this.statusCode = statusCode;
    this.code = code;
    this.internalMessage = internalMessage || message;
  }
}

const perBookingOrderMutex = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getDefaultDeps(overrides = {}) {
  return {
    getServiceClient: overrides.getServiceClient || createServiceClient,
    createRazorpayOrder: overrides.createRazorpayOrder || createRazorpayOrder,
    fetchRazorpayPayment: overrides.fetchRazorpayPayment || fetchRazorpayPayment,
    createRazorpayRefund: overrides.createRazorpayRefund || createRazorpayRefund,
    fetchRazorpayRefund: overrides.fetchRazorpayRefund || fetchRazorpayRefund,
    verifyCheckoutSignature: overrides.verifyCheckoutSignature || verifyCheckoutSignature,
    verifyWebhookSignature: overrides.verifyWebhookSignature || verifyWebhookSignature,
    getPublicKeyId: overrides.getPublicKeyId || getPublicRazorpayKeyId,
    now: overrides.now || (() => Date.now()),
    sleep: overrides.sleep || sleep,
  };
}

/**
 * Runs concurrent tasks for the same bookingId sequentially within this Node runtime
 * so callers serialize without ever sharing another caller's response payload.
 */
async function withPerBookingMutex(bookingId, task) {
  const prev = perBookingOrderMutex.get(bookingId) || Promise.resolve();
  let releaseNext;
  const next = new Promise((resolve) => {
    releaseNext = resolve;
  });
  const chained = prev.then(() => next);
  perBookingOrderMutex.set(bookingId, chained);

  await prev;
  try {
    return await task();
  } finally {
    releaseNext();
    if (perBookingOrderMutex.get(bookingId) === chained) {
      perBookingOrderMutex.delete(bookingId);
    }
  }
}

/**
 * Maps internal Postgres/RPC error strings into safe public responses without leaking schema internals.
 */
function mapSafeRpcError(err, fallbackMessage, fallbackStatus = 409, fallbackCode = 'OPERATION_FAILED') {
  const raw = String(err?.message || '');
  const lower = raw.toLowerCase();

  if (lower.includes('not found')) {
    return new PaymentWorkflowError('Requested financial record was not found.', 404, 'NOT_FOUND', raw);
  }
  if (lower.includes('forbidden') || lower.includes('access denied') || lower.includes('not an active admin')) {
    return new PaymentWorkflowError('Operation is not permitted for this account.', 403, 'FORBIDDEN', raw);
  }
  if (lower.includes('already captured') || lower.includes('already settled') || lower.includes('already completed') || lower.includes('conflict')) {
    return new PaymentWorkflowError('Conflicting or already finalized financial state.', 409, 'STATE_CONFLICT', raw);
  }
  if (lower.includes('expired') || lower.includes('awaiting_payment')) {
    return new PaymentWorkflowError('Booking payment window is no longer valid.', 409, 'INVALID_BOOKING_STATUS', raw);
  }
  if (lower.includes('cumulative refund limit')) {
    return new PaymentWorkflowError('Requested refund exceeds remaining captured balance.', 409, 'REFUND_LIMIT_EXCEEDED', raw);
  }
  if (lower.includes('damage deduction')) {
    return new PaymentWorkflowError('Damage deductions cannot be processed as gateway refunds.', 400, 'INVALID_REFUND_TYPE', raw);
  }
  if (lower.includes('open or under_review report') || lower.includes('dispute clearance')) {
    return new PaymentWorkflowError('Payout cannot be released while an active dispute exists.', 409, 'PAYOUT_DISPUTE_HOLD', raw);
  }
  if (lower.includes('refund clearance') || lower.includes('unresolved refund')) {
    return new PaymentWorkflowError('Payout cannot be released while unresolved refunds exist.', 409, 'PAYOUT_REFUND_HOLD', raw);
  }
  if (lower.includes('deposit clearance') || lower.includes('security deposit')) {
    return new PaymentWorkflowError('Payout cannot be released until the security deposit is settled.', 409, 'PAYOUT_DEPOSIT_HOLD', raw);
  }
  if (lower.includes('requires completed booking') || lower.includes('booking status = completed')) {
    return new PaymentWorkflowError('Action requires the booking to be in completed status.', 409, 'BOOKING_NOT_COMPLETED', raw);
  }
  if (lower.includes('payout transaction reference') || lower.includes('payout reference')) {
    return new PaymentWorkflowError('A valid payout reference (minimum 3 characters) is required.', 400, 'INVALID_REFERENCE', raw);
  }
  if (lower.includes('failure reason')) {
    return new PaymentWorkflowError('A failure reason (minimum 3 characters) is required.', 400, 'INVALID_REASON', raw);
  }
  if (lower.includes('order mismatch') || lower.includes('amount mismatch') || lower.includes('currency')) {
    return new PaymentWorkflowError('Payment details did not match booking contract.', 400, 'PAYMENT_CONTRACT_MISMATCH', raw);
  }

  return new PaymentWorkflowError(fallbackMessage, fallbackStatus, fallbackCode, raw);
}

/**
 * Parameterized payment lookup by razorpay_order_id with legacy gateway_order_id fallback.
 */
async function findPaymentByOrderId(supabase, orderId, selectColumns) {
  const cleanOrderId = String(orderId || '').trim();
  if (!cleanOrderId) {
    return null;
  }

  const { data: primary, error: primaryErr } = await supabase
    .from('payments')
    .select(selectColumns)
    .eq('razorpay_order_id', cleanOrderId)
    .maybeSingle();

  if (primaryErr) {
    throw new Error(`Payment lookup failed: ${primaryErr.message}`);
  }
  if (primary) {
    return primary;
  }

  const { data: fallback, error: fallbackErr } = await supabase
    .from('payments')
    .select(selectColumns)
    .eq('gateway_order_id', cleanOrderId)
    .maybeSingle();

  if (fallbackErr) {
    throw new Error(`Payment fallback lookup failed: ${fallbackErr.message}`);
  }

  return fallback || null;
}

/**
 * Finds reusable or already-captured payments for a booking.
 */
async function loadBookingPaymentState(supabase, booking) {
  const { data: existingPayments, error: existingErr } = await supabase
    .from('payments')
    .select('id, status, amount, currency, allocation_status, razorpay_order_id, gateway_order_id')
    .eq('booking_id', booking.id)
    .order('created_at', { ascending: false });

  if (existingErr) {
    throw new PaymentWorkflowError(
      'Failed to verify existing payment records.',
      500,
      'DB_ERROR',
      existingErr.message
    );
  }

  const alreadyCaptured = (existingPayments || []).find((p) => p.status === 'captured');
  const reusablePending = (existingPayments || []).find(
    (p) =>
      p.status === 'pending' &&
      p.allocation_status === 'unallocated' &&
      p.amount === booking.total_amount &&
      p.currency === 'INR' &&
      (p.razorpay_order_id || p.gateway_order_id)
  );

  return { alreadyCaptured, reusablePending };
}

function formatOrderResponse(paymentRow, booking, amountPaise, deps) {
  return {
    orderId: paymentRow.razorpay_order_id || paymentRow.gateway_order_id || paymentRow.reusable_order_id,
    paymentId: paymentRow.id || paymentRow.reusable_payment_id,
    amountPaise,
    amountInr: booking.total_amount,
    currency: 'INR',
    keyId: deps.getPublicKeyId(),
    expiresAt: booking.payment_expires_at,
    bookingNumber: booking.booking_number,
  };
}

/**
 * Creates (or reuses an active pending) Razorpay order strictly from database booking state.
 * Serialized per booking both in-process and across instances via Postgres lock + partial unique index.
 */
export async function createOrderForBooking({ user, bookingId }, depOverrides = {}) {
  const deps = getDefaultDeps(depOverrides);

  if (!user?.id) {
    throw new PaymentWorkflowError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  if (!isValidUuid(bookingId)) {
    throw new PaymentWorkflowError('Valid bookingId is required.', 400, 'INVALID_INPUT');
  }

  const cleanBookingId = bookingId.trim();

  return withPerBookingMutex(cleanBookingId, async () => {
    const supabase = deps.getServiceClient();

    const { data: booking, error: bookingErr } = await supabase
      .from('bookings')
      .select('id, booking_number, listing_id, renter_id, owner_id, total_amount, status, payment_expires_at')
      .eq('id', cleanBookingId)
      .single();

    if (bookingErr || !booking) {
      throw new PaymentWorkflowError('Booking not found.', 404, 'BOOKING_NOT_FOUND', bookingErr?.message);
    }

    if (booking.renter_id !== user.id) {
      throw new PaymentWorkflowError('Forbidden: You can only pay for your own booking.', 403, 'FORBIDDEN');
    }

    if (booking.status !== 'awaiting_payment') {
      throw new PaymentWorkflowError(
        `Booking cannot accept payment in "${booking.status}" status.`,
        409,
        'INVALID_BOOKING_STATUS'
      );
    }

    if (!booking.payment_expires_at || new Date(booking.payment_expires_at).getTime() <= deps.now()) {
      throw new PaymentWorkflowError(
        'Payment window has expired. Please submit a fresh booking request.',
        410,
        'PAYMENT_WINDOW_EXPIRED'
      );
    }

    if (!Number.isSafeInteger(booking.total_amount) || booking.total_amount <= 0) {
      throw new PaymentWorkflowError('Invalid booking total amount.', 400, 'INVALID_AMOUNT');
    }

    const amountPaise = convertInrToPaise(booking.total_amount);

    const initialState = await loadBookingPaymentState(supabase, booking);
    if (initialState.alreadyCaptured) {
      throw new PaymentWorkflowError('A captured payment already exists for this booking.', 409, 'ALREADY_PAID');
    }
    if (initialState.reusablePending) {
      return formatOrderResponse(initialState.reusablePending, booking, amountPaise, deps);
    }

    // Acquire distributed DB lock across serverless workers before calling Razorpay API
    let acquiredLockToken = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const { data: lockRows, error: lockErr } = await supabase.rpc('acquire_booking_payment_lock', {
        p_booking_id: booking.id,
        p_renter_id: user.id,
      });

      if (lockErr) {
        console.error('Failed acquiring booking payment lock:', lockErr);
        throw mapSafeRpcError(
          lockErr,
          'Unable to serialize payment order creation.',
          500,
          'ORDER_LOCK_FAILED'
        );
      }

      const lockRow = Array.isArray(lockRows) ? lockRows[0] : lockRows;
      if (lockRow?.reusable_order_id) {
        return formatOrderResponse(lockRow, booking, amountPaise, deps);
      }

      if (lockRow?.acquired && lockRow?.lock_token) {
        acquiredLockToken = lockRow.lock_token;
        break;
      }

      await deps.sleep(200);
    }

    if (!acquiredLockToken) {
      throw new PaymentWorkflowError(
        'Another payment session is already initializing for this booking. Please retry shortly.',
        409,
        'ORDER_CREATION_IN_PROGRESS'
      );
    }

    try {
      const lockedState = await loadBookingPaymentState(supabase, booking);
      if (lockedState.alreadyCaptured) {
        throw new PaymentWorkflowError('A captured payment already exists for this booking.', 409, 'ALREADY_PAID');
      }
      if (lockedState.reusablePending) {
        return formatOrderResponse(lockedState.reusablePending, booking, amountPaise, deps);
      }

      const order = await deps.createRazorpayOrder({
        amountPaise,
        currency: 'INR',
        receipt: booking.booking_number,
        notes: {
          booking_id: booking.id,
          booking_number: booking.booking_number,
          renter_id: booking.renter_id,
        },
      });

      if (!order?.id || order.currency !== 'INR' || order.amount !== amountPaise) {
        throw new PaymentWorkflowError(
          'Payment gateway returned an invalid order response.',
          502,
          'GATEWAY_MISMATCH'
        );
      }

      const { data: insertedPayment, error: insertErr } = await supabase
        .from('payments')
        .insert([
          {
            booking_id: booking.id,
            payer_id: booking.renter_id,
            amount: booking.total_amount,
            currency: 'INR',
            gateway: 'razorpay',
            gateway_order_id: order.id,
            razorpay_order_id: order.id,
            status: 'pending',
            allocation_status: 'unallocated',
            idempotency_key: `order:${booking.id}:${order.id}`,
            metadata: {
              razorpay_receipt: booking.booking_number,
              amount_paise: amountPaise,
            },
          },
        ])
        .select('id, razorpay_order_id, gateway_order_id, amount, currency')
        .single();

      if (insertErr || !insertedPayment) {
        if (insertErr?.code === '23505') {
          const raceState = await loadBookingPaymentState(supabase, booking);
          if (raceState.reusablePending) {
            return formatOrderResponse(raceState.reusablePending, booking, amountPaise, deps);
          }
          if (raceState.alreadyCaptured) {
            throw new PaymentWorkflowError('A captured payment already exists for this booking.', 409, 'ALREADY_PAID');
          }
        }

        console.error('Failed persisting payment intent:', insertErr);
        throw new PaymentWorkflowError(
          'Unable to persist payment order.',
          500,
          'PAYMENT_INSERT_FAILED',
          insertErr?.message
        );
      }

      return formatOrderResponse(insertedPayment, booking, amountPaise, deps);
    } finally {
      const { error: releaseErr } = await supabase.rpc('release_booking_payment_lock', {
        p_booking_id: booking.id,
        p_lock_token: acquiredLockToken,
      });
      if (releaseErr) {
        console.warn('Notice releasing booking payment lock:', releaseErr.message);
      }
    }
  });
}

/**
 * Verifies Razorpay checkout callback server-side:
 * 1. Verifies user ownership.
 * 2. Verifies Checkout HMAC signature.
 * 3. Independently queries Razorpay API for captured payment state, amount, currency, order ID.
 * 4. Delegates atomic capture/confirmation (or late-capture conflict queueing) to Postgres RPC.
 */
export async function verifyCheckoutPayment(
  { user, razorpayOrderId, razorpayPaymentId, razorpaySignature },
  depOverrides = {}
) {
  const deps = getDefaultDeps(depOverrides);

  if (!user?.id) {
    throw new PaymentWorkflowError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  const cleanOrderId = typeof razorpayOrderId === 'string' ? razorpayOrderId.trim() : '';
  const cleanPaymentId = typeof razorpayPaymentId === 'string' ? razorpayPaymentId.trim() : '';
  const cleanSignature = typeof razorpaySignature === 'string' ? razorpaySignature.trim() : '';

  if (!cleanOrderId || !cleanPaymentId || !cleanSignature) {
    throw new PaymentWorkflowError('Missing Razorpay verification fields.', 400, 'INVALID_INPUT');
  }

  const isSignatureValid = deps.verifyCheckoutSignature({
    orderId: cleanOrderId,
    paymentId: cleanPaymentId,
    signature: cleanSignature,
  });

  if (!isSignatureValid) {
    throw new PaymentWorkflowError('Invalid payment signature.', 401, 'INVALID_SIGNATURE');
  }

  const supabase = deps.getServiceClient();

  let payment;
  try {
    payment = await findPaymentByOrderId(
      supabase,
      cleanOrderId,
      `
        id,
        booking_id,
        payer_id,
        amount,
        currency,
        gateway,
        status,
        allocation_status,
        razorpay_order_id,
        gateway_order_id,
        booking:bookings (
          id,
          renter_id,
          total_amount,
          status,
          payment_expires_at
        )
      `
    );
  } catch (lookupErr) {
    console.error('Checkout payment lookup failed:', lookupErr);
    throw new PaymentWorkflowError('Failed to verify payment order record.', 500, 'DB_ERROR', lookupErr.message);
  }

  if (!payment || !payment.booking) {
    throw new PaymentWorkflowError('Payment order record not found.', 404, 'PAYMENT_NOT_FOUND');
  }

  if (payment.payer_id !== user.id || payment.booking.renter_id !== user.id) {
    throw new PaymentWorkflowError('Forbidden: Payment belongs to another user.', 403, 'FORBIDDEN');
  }

  if (payment.gateway !== 'razorpay' || payment.currency !== 'INR') {
    throw new PaymentWorkflowError('Invalid payment gateway or currency.', 400, 'GATEWAY_MISMATCH');
  }

  let providerPayment;
  try {
    providerPayment = await deps.fetchRazorpayPayment(cleanPaymentId);
  } catch (gatewayErr) {
    console.error('Provider payment lookup failed:', gatewayErr);
    throw new PaymentWorkflowError(
      'Unable to confirm payment status with payment gateway right now.',
      502,
      'GATEWAY_VERIFY_FAILED',
      gatewayErr.message
    );
  }

  if (!providerPayment || providerPayment.id !== cleanPaymentId) {
    throw new PaymentWorkflowError('Provider payment ID mismatch.', 400, 'PAYMENT_ID_MISMATCH');
  }

  const storedOrderId = payment.razorpay_order_id || payment.gateway_order_id;
  if (!providerPayment.order_id || providerPayment.order_id !== storedOrderId) {
    throw new PaymentWorkflowError('Provider order_id mismatch.', 400, 'ORDER_ID_MISMATCH');
  }

  if (providerPayment.currency !== 'INR') {
    throw new PaymentWorkflowError('Provider currency must be INR.', 400, 'CURRENCY_MISMATCH');
  }

  const expectedPaise = convertInrToPaise(payment.booking.total_amount);
  if (providerPayment.amount !== expectedPaise || payment.amount !== payment.booking.total_amount) {
    throw new PaymentWorkflowError('Payment amount does not match booking total.', 400, 'AMOUNT_MISMATCH');
  }

  if (providerPayment.status !== 'captured' || providerPayment.captured !== true) {
    throw new PaymentWorkflowError(
      'Payment has not been captured by the payment gateway yet.',
      409,
      'PAYMENT_NOT_CAPTURED',
      `Gateway status: ${providerPayment.status}`
    );
  }

  const { data: captureResult, error: rpcErr } = await supabase.rpc(
    'capture_payment_and_confirm_booking',
    {
      p_payment_id: payment.id,
      p_gateway_payment_id: providerPayment.id,
      p_gateway_order_id: providerPayment.order_id,
      p_gateway_signature: cleanSignature,
      p_payment_method: providerPayment.method || 'razorpay',
      p_amount_inr: payment.booking.total_amount,
      p_currency: 'INR',
    }
  );

  if (rpcErr || !captureResult) {
    console.error('capture_payment_and_confirm_booking RPC error:', rpcErr);
    throw mapSafeRpcError(rpcErr, 'Payment confirmation failed.', 409, 'CAPTURE_FAILED');
  }

  return captureResult;
}

/**
 * Finds local refund row matching a verified provider refund using gateway_refund_id,
 * notes.idempotency_key, or normalized receipt/gateway_idempotency_key.
 */
async function findLocalRefundForWebhook(supabase, providerRefund, webhookRefundEntity) {
  const selectFields = 'id, payment_id, booking_id, amount, currency, idempotency_key, gateway_refund_id, status';

  const { data: byGatewayId, error: byGwErr } = await supabase
    .from('refunds')
    .select(selectFields)
    .eq('gateway_refund_id', providerRefund.id)
    .maybeSingle();

  if (byGwErr) {
    throw new Error(`Refund lookup by gateway_refund_id failed: ${byGwErr.message}`);
  }
  if (byGatewayId) {
    return byGatewayId;
  }

  const notesKey =
    (typeof providerRefund.notes?.idempotency_key === 'string' && providerRefund.notes.idempotency_key.trim()) ||
    (typeof webhookRefundEntity?.notes?.idempotency_key === 'string' && webhookRefundEntity.notes.idempotency_key.trim()) ||
    null;

  if (notesKey) {
    const { data: byNotesKey, error: byNotesErr } = await supabase
      .from('refunds')
      .select(selectFields)
      .eq('idempotency_key', notesKey)
      .maybeSingle();

    if (byNotesErr) {
      throw new Error(`Refund lookup by notes idempotency_key failed: ${byNotesErr.message}`);
    }
    if (byNotesKey) {
      return byNotesKey;
    }
  }

  const receiptKey =
    (typeof providerRefund.receipt === 'string' && providerRefund.receipt.trim()) ||
    (typeof webhookRefundEntity?.receipt === 'string' && webhookRefundEntity.receipt.trim()) ||
    null;

  if (receiptKey) {
    const { data: byReceiptIdem, error: byReceiptErr } = await supabase
      .from('refunds')
      .select(selectFields)
      .eq('idempotency_key', receiptKey)
      .maybeSingle();

    if (byReceiptErr) {
      throw new Error(`Refund lookup by receipt failed: ${byReceiptErr.message}`);
    }
    if (byReceiptIdem) {
      return byReceiptIdem;
    }

    const { data: byGatewayKeyMeta, error: byMetaErr } = await supabase
      .from('refunds')
      .select(selectFields)
      .contains('metadata', { gateway_idempotency_key: receiptKey })
      .maybeSingle();

    if (byMetaErr) {
      throw new Error(`Refund lookup by gateway_idempotency_key metadata failed: ${byMetaErr.message}`);
    }
    if (byGatewayKeyMeta) {
      return byGatewayKeyMeta;
    }
  }

  return null;
}

/**
 * Processes an authenticated Razorpay webhook with atomic lease claiming,
 * provider-side payment/refund verification, checked DB operations, and lease-verified finalization.
 */
export async function handleRazorpayWebhook(
  { rawBody, signatureHeader, eventIdHeader },
  depOverrides = {}
) {
  const deps = getDefaultDeps(depOverrides);

  if (!deps.verifyWebhookSignature({ rawBody, signatureHeader })) {
    throw new PaymentWorkflowError('Invalid Razorpay webhook signature.', 401, 'INVALID_WEBHOOK_SIGNATURE');
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    throw new PaymentWorkflowError('Malformed JSON webhook payload.', 400, 'INVALID_JSON');
  }

  const eventType = payload?.event;
  const eventId = (eventIdHeader || payload?.id || '').trim();
  if (!eventId || !eventType) {
    throw new PaymentWorkflowError('Missing webhook event ID or event type.', 400, 'MISSING_EVENT_META');
  }

  const paymentEntity = payload?.payload?.payment?.entity || null;
  const refundEntity = payload?.payload?.refund?.entity || null;
  const entityId = paymentEntity?.id || refundEntity?.id || payload?.payload?.order?.entity?.id || null;

  const supabase = deps.getServiceClient();

  const sanitizedPayload = {
    event: eventType,
    account_id: payload?.account_id || null,
    created_at: payload?.created_at || null,
    payment_id: paymentEntity?.id || null,
    order_id: paymentEntity?.order_id || payload?.payload?.order?.entity?.id || null,
    refund_id: refundEntity?.id || null,
    status: paymentEntity?.status || refundEntity?.status || null,
    amount: paymentEntity?.amount || refundEntity?.amount || null,
    currency: paymentEntity?.currency || refundEntity?.currency || null,
  };

  const { data: claimRows, error: claimErr } = await supabase.rpc('claim_webhook_event', {
    p_event_id: eventId,
    p_event_type: eventType,
    p_entity_id: entityId,
    p_payload: sanitizedPayload,
  });

  if (claimErr) {
    console.error('claim_webhook_event RPC error:', claimErr);
    throw new PaymentWorkflowError(
      'Unable to claim webhook event.',
      500,
      'CLAIM_FAILED',
      claimErr.message
    );
  }

  const claim = Array.isArray(claimRows) ? claimRows[0] : claimRows;
  if (!claim?.should_process) {
    return {
      statusCode: 200,
      body: { ok: true, deduplicated: true, status: claim?.status || 'already_handled' },
    };
  }

  const leaseToken = claim.lease_token;

  try {
    let outcome = { handled: true, eventType };

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      if (!paymentEntity?.id || !paymentEntity?.order_id) {
        throw new Error('Webhook missing payment entity ID or order_id.');
      }

      if (paymentEntity.status !== 'captured' || paymentEntity.captured !== true) {
        throw new Error(`Ignoring non-captured payment status: ${paymentEntity.status}`);
      }

      const providerPayment = await deps.fetchRazorpayPayment(paymentEntity.id, { timeoutMs: 4000 });
      if (
        !providerPayment ||
        providerPayment.id !== paymentEntity.id ||
        providerPayment.order_id !== paymentEntity.order_id ||
        providerPayment.status !== 'captured' ||
        providerPayment.captured !== true ||
        providerPayment.currency !== 'INR'
      ) {
        throw new Error('Provider-side Razorpay payment verification failed for webhook event.');
      }

      const paymentRow = await findPaymentByOrderId(
        supabase,
        providerPayment.order_id,
        'id, booking_id, amount, currency, razorpay_order_id, gateway_order_id'
      );

      if (!paymentRow) {
        throw new Error(`No local payment record found for Razorpay order ${providerPayment.order_id}.`);
      }

      const expectedPaise = convertInrToPaise(paymentRow.amount);
      if (providerPayment.amount !== expectedPaise) {
        throw new Error(
          `Amount mismatch: Razorpay captured ${providerPayment.amount} paise, expected ${expectedPaise} paise.`
        );
      }

      // Note: Never pass X-Razorpay-Signature (webhook HMAC) into p_gateway_signature.
      const { data: captureResult, error: captureErr } = await supabase.rpc(
        'capture_payment_and_confirm_booking',
        {
          p_payment_id: paymentRow.id,
          p_gateway_payment_id: providerPayment.id,
          p_gateway_order_id: providerPayment.order_id,
          p_gateway_signature: null,
          p_payment_method: providerPayment.method || 'razorpay',
          p_amount_inr: paymentRow.amount,
          p_currency: 'INR',
        }
      );

      if (captureErr || !captureResult) {
        throw new Error(`Capture RPC error: ${captureErr?.message || 'Empty RPC response'}`);
      }

      outcome = captureResult;
    } else if (eventType === 'payment.failed') {
      if (!paymentEntity?.order_id) {
        throw new Error('payment.failed webhook missing order_id.');
      }

      const paymentRow = await findPaymentByOrderId(
        supabase,
        paymentEntity.order_id,
        'id, status, razorpay_order_id, gateway_order_id'
      );

      if (paymentRow) {
        // Record failed attempt in metadata while keeping order status = 'pending' so retries succeed
        const { data: recorded, error: recordErr } = await supabase.rpc(
          'record_payment_attempt_failure',
          {
            p_payment_id: paymentRow.id,
            p_gateway_payment_id: paymentEntity.id || null,
            p_payment_method: paymentEntity.method || null,
            p_error_code: paymentEntity.error_code || null,
            p_error_description: paymentEntity.error_description || null,
            p_error_source: paymentEntity.error_source || null,
            p_error_step: paymentEntity.error_step || null,
            p_error_reason: paymentEntity.error_reason || null,
            p_webhook_event_id: eventId,
          }
        );

        if (recordErr || recorded !== true) {
          throw new Error(
            `Failed recording payment attempt failure: ${recordErr?.message || 'Returned false'}`
          );
        }
      }

      outcome = { handled: true, eventType, retryAllowed: true };
    } else if (eventType === 'refund.processed' || eventType === 'refund.failed') {
      if (!refundEntity?.id) {
        throw new Error(`Webhook ${eventType} missing refund entity ID.`);
      }

      // Independent provider verification of actual refund status, currency, amount, and payment_id
      const providerRefund = await deps.fetchRazorpayRefund(refundEntity.id, { timeoutMs: 4000 });
      const expectedGatewayStatus = eventType === 'refund.processed' ? 'processed' : 'failed';

      if (
        !providerRefund ||
        providerRefund.id !== refundEntity.id ||
        providerRefund.currency !== 'INR' ||
        providerRefund.status !== expectedGatewayStatus
      ) {
        throw new Error(
          `Provider-side refund verification failed for ${refundEntity.id} (status=${providerRefund?.status}, currency=${providerRefund?.currency}).`
        );
      }

      const refundRow = await findLocalRefundForWebhook(supabase, providerRefund, refundEntity);
      if (!refundRow?.idempotency_key) {
        throw new Error(`No local refund record matched Razorpay refund ${providerRefund.id}.`);
      }

      if (refundRow.currency !== 'INR') {
        throw new Error(`Local refund ${refundRow.id} has non-INR currency ${refundRow.currency}.`);
      }

      const expectedRefundPaise = convertInrToPaise(refundRow.amount);
      if (providerRefund.amount !== expectedRefundPaise) {
        throw new Error(
          `Refund amount mismatch: Razorpay reported ${providerRefund.amount} paise, expected ${expectedRefundPaise} paise.`
        );
      }

      const { data: parentPayment, error: parentErr } = await supabase
        .from('payments')
        .select('id, gateway_payment_id')
        .eq('id', refundRow.payment_id)
        .maybeSingle();

      if (parentErr || !parentPayment?.gateway_payment_id) {
        throw new Error(
          `Failed verifying parent payment for refund ${refundRow.id}: ${parentErr?.message || 'Missing gateway_payment_id'}`
        );
      }

      if (providerRefund.payment_id && parentPayment.gateway_payment_id !== providerRefund.payment_id) {
        throw new Error(
          `Refund parent payment mismatch: gateway reported ${providerRefund.payment_id}, expected ${parentPayment.gateway_payment_id}.`
        );
      }

      const verifiedGatewayPaymentId = providerRefund.payment_id || parentPayment.gateway_payment_id;

      const { data: confirmed, error: confirmErr } = await supabase.rpc('confirm_refund_from_webhook', {
        p_idempotency_key: refundRow.idempotency_key,
        p_gateway_refund_id: providerRefund.id,
        p_gateway_payment_id: verifiedGatewayPaymentId,
        p_amount_inr: refundRow.amount,
        p_success: eventType === 'refund.processed',
        p_error_message: eventType === 'refund.failed' ? 'Razorpay refund failed' : null,
      });

      if (confirmErr || confirmed !== true) {
        throw new Error(
          `confirm_refund_from_webhook failed for ${refundRow.id}: ${confirmErr?.message || 'Returned false'}`
        );
      }

      outcome = {
        handled: true,
        eventType,
        refundId: refundRow.id,
        gatewayRefundId: providerRefund.id,
      };
    }

    const { data: finalized, error: finalizeErr } = await supabase.rpc('finalize_webhook_event', {
      p_event_id: eventId,
      p_lease_token: leaseToken,
      p_success: true,
      p_error_message: null,
    });

    if (finalizeErr || finalized !== true) {
      throw new Error(
        `Failed finalizing webhook event ${eventId}: ${finalizeErr?.message || 'Lease expired or lost'}`
      );
    }

    return {
      statusCode: 200,
      body: { ok: true, result: outcome },
    };
  } catch (err) {
    console.error(`Webhook ${eventType} (${eventId}) failed:`, err);

    const { data: failFinalized, error: failFinalizeErr } = await supabase.rpc('finalize_webhook_event', {
      p_event_id: eventId,
      p_lease_token: leaseToken,
      p_success: false,
      p_error_message: err?.internalMessage || err?.message || 'Webhook processing failure',
    });

    if (failFinalizeErr || failFinalized !== true) {
      console.error(`Failed marking webhook ${eventId} as failed:`, failFinalizeErr);
    }

    throw new PaymentWorkflowError(
      'Webhook processing failed.',
      500,
      'WEBHOOK_PROCESSING_ERROR',
      err?.internalMessage || err?.message
    );
  }
}

/**
 * Atomically claims a pending/failed/expired-lease refund job, reconciles existing gateway_refund_id
 * before ever issuing a new refund, and persists state without clobbering metadata or silencing DB errors.
 */
export async function dispatchRefundJob({ refundId = null }, depOverrides = {}) {
  if (refundId !== null && !isValidUuid(refundId)) {
    throw new PaymentWorkflowError('Valid refundId UUID is required.', 400, 'INVALID_INPUT');
  }

  const deps = getDefaultDeps(depOverrides);
  const supabase = deps.getServiceClient();

  const { data: claimedRows, error: claimErr } = await supabase.rpc('claim_refund_job', {
    p_refund_id: refundId,
  });

  if (claimErr) {
    console.error('claim_refund_job RPC error:', claimErr);
    throw new PaymentWorkflowError(
      'Failed to claim refund job.',
      500,
      'REFUND_CLAIM_FAILED',
      claimErr.message
    );
  }

  const job = Array.isArray(claimedRows) ? claimedRows[0] : claimedRows;
  if (!job) {
    return { processed: false, reason: 'no_eligible_refund_job' };
  }

  if (job.refund_type === 'damage_deduction') {
    const { data: dmgDone, error: dmgErr } = await supabase.rpc('confirm_refund_processed', {
      p_idempotency_key: job.idempotency_key,
      p_gateway_refund_id: null,
      p_success: false,
      p_error_message: 'Damage deductions cannot be refunded via Razorpay.',
      p_lease_token: job.lease_token,
    });
    if (dmgErr || dmgDone !== true) {
      console.error('Failed marking damage_deduction refund invalid:', dmgErr);
    }
    throw new PaymentWorkflowError(
      'Damage deductions cannot be sent to Razorpay refund API.',
      400,
      'INVALID_REFUND_TYPE'
    );
  }

  const expectedPaise = convertInrToPaise(job.amount);
  const gatewayIdempotencyKey = buildRazorpayRefundIdempotencyKey(job.idempotency_key);
  let leaseLost = false;
  let knownGatewayRefundId =
    typeof job.gateway_refund_id === 'string' && job.gateway_refund_id.trim()
      ? job.gateway_refund_id.trim()
      : null;

  try {
    let gatewayRefund;
    let reconciledExisting = false;

    if (knownGatewayRefundId) {
      // Never create another Razorpay refund when gateway_refund_id already exists: reconcile via GET /refunds/{id}
      gatewayRefund = await deps.fetchRazorpayRefund(knownGatewayRefundId);
      reconciledExisting = true;
    } else {
      gatewayRefund = await deps.createRazorpayRefund({
        paymentId: job.gateway_payment_id,
        amountPaise: expectedPaise,
        idempotencyKey: job.idempotency_key,
        notes: {
          booking_id: job.booking_id,
          refund_type: job.refund_type,
          idempotency_key: job.idempotency_key,
        },
      });
    }

    if (!gatewayRefund?.id) {
      throw new Error('Razorpay refund API returned no refund ID.');
    }

    if (knownGatewayRefundId && gatewayRefund.id !== knownGatewayRefundId) {
      throw new Error(
        `Reconciled refund ID mismatch: expected ${knownGatewayRefundId}, got ${gatewayRefund.id}.`
      );
    }

    if (gatewayRefund.currency && gatewayRefund.currency !== 'INR') {
      throw new Error(`Unexpected Razorpay refund currency: ${gatewayRefund.currency}`);
    }

    if (gatewayRefund.amount !== undefined && gatewayRefund.amount !== null && gatewayRefund.amount !== expectedPaise) {
      throw new Error(
        `Razorpay refund amount (${gatewayRefund.amount} paise) mismatches expected (${expectedPaise} paise).`
      );
    }

    if (gatewayRefund.payment_id && gatewayRefund.payment_id !== job.gateway_payment_id) {
      throw new Error(
        `Razorpay refund payment_id (${gatewayRefund.payment_id}) mismatches (${job.gateway_payment_id}).`
      );
    }

    knownGatewayRefundId = gatewayRefund.id;

    if (gatewayRefund.status === 'processed') {
      const { data: confirmed, error: confirmErr } = await supabase.rpc('confirm_refund_processed', {
        p_idempotency_key: job.idempotency_key,
        p_gateway_refund_id: gatewayRefund.id,
        p_success: true,
        p_error_message: null,
        p_lease_token: job.lease_token,
      });

      if (confirmErr) {
        throw new Error(confirmErr.message);
      }

      if (confirmed !== true) {
        leaseLost = true;
        return {
          processed: false,
          confirmed: false,
          reason: 'lease_lost',
          refundId: job.refund_id,
          gatewayRefundId: gatewayRefund.id,
        };
      }

      return {
        processed: true,
        confirmed: true,
        reconciled: reconciledExisting,
        status: 'completed',
        refundId: job.refund_id,
        gatewayRefundId: gatewayRefund.id,
      };
    }

    if (gatewayRefund.status === 'pending' || gatewayRefund.status === 'created') {
      // Gateway holds async settlement; record gateway_refund_id, extend lease, merge metadata without overwriting deposit audit fields
      const { data: markedPending, error: markErr } = await supabase.rpc(
        'mark_refund_gateway_submitted',
        {
          p_idempotency_key: job.idempotency_key,
          p_lease_token: job.lease_token,
          p_gateway_refund_id: gatewayRefund.id,
          p_gateway_status: gatewayRefund.status,
          p_gateway_idempotency_key: gatewayIdempotencyKey,
        }
      );

      if (markErr) {
        throw new Error(markErr.message);
      }

      if (markedPending !== true) {
        leaseLost = true;
        return {
          processed: false,
          confirmed: false,
          reason: 'lease_lost',
          refundId: job.refund_id,
          gatewayRefundId: gatewayRefund.id,
        };
      }

      return {
        processed: true,
        confirmed: false,
        reconciled: reconciledExisting,
        status: 'processing',
        refundId: job.refund_id,
        gatewayRefundId: gatewayRefund.id,
      };
    }

    if (gatewayRefund.status === 'failed') {
      const failureDesc = gatewayRefund.failure_reason || 'Razorpay reported refund status failed.';
      const { data: markedFailed, error: failErr } = await supabase.rpc('confirm_refund_processed', {
        p_idempotency_key: job.idempotency_key,
        p_gateway_refund_id: gatewayRefund.id,
        p_success: false,
        p_error_message: failureDesc,
        p_lease_token: job.lease_token,
      });

      if (failErr || markedFailed !== true) {
        console.error('Failed persisting gateway refund.failed state:', failErr);
        throw new Error(failErr?.message || 'Unable to record gateway refund failure.');
      }

      throw new PaymentWorkflowError(
        'Refund was rejected by the payment gateway.',
        502,
        'REFUND_GATEWAY_FAILED',
        failureDesc
      );
    }

    throw new Error(`Unexpected Razorpay refund status: ${gatewayRefund.status}`);
  } catch (err) {
    console.error(`dispatchRefundJob failed for refund ${job.refund_id}:`, err);

    if (!leaseLost && !(err instanceof PaymentWorkflowError && err.code === 'REFUND_GATEWAY_FAILED')) {
      const { data: recordedFail, error: recordFailErr } = await supabase.rpc(
        'confirm_refund_processed',
        {
          p_idempotency_key: job.idempotency_key,
          p_gateway_refund_id: knownGatewayRefundId,
          p_success: false,
          p_error_message: err?.internalMessage || err?.message || 'Refund gateway call failed',
          p_lease_token: job.lease_token,
        }
      );

      if (recordFailErr || recordedFail !== true) {
        console.error(`Failed updating error state for refund ${job.refund_id}:`, recordFailErr);
      }
    }

    if (err instanceof PaymentWorkflowError) {
      throw err;
    }

    throw new PaymentWorkflowError(
      'Unable to process refund with payment gateway right now.',
      502,
      'REFUND_DISPATCH_FAILED',
      err?.message
    );
  }
}

export async function expireStaleBookingHolds({ batchSize = 100 } = {}, depOverrides = {}) {
  const deps = getDefaultDeps(depOverrides);
  const supabase = deps.getServiceClient();

  const { data, error } = await supabase.rpc('expire_stale_bookings', {
    p_batch_size: batchSize,
  });

  if (error) {
    console.error('expire_stale_bookings RPC error:', error);
    throw new PaymentWorkflowError('Booking expiry sweep failed.', 500, 'EXPIRY_FAILED', error.message);
  }

  return Number(data || 0);
}

export async function settleDepositForBooking(
  { adminId, bookingId, depositAction, refundAmount = 0, deductionAmount = 0, reason = '', idempotencyKey = null },
  depOverrides = {}
) {
  const deps = getDefaultDeps(depOverrides);
  if (!isValidUuid(adminId)) {
    throw new PaymentWorkflowError('Valid admin user ID is required.', 401, 'UNAUTHORIZED');
  }
  if (!isValidUuid(bookingId)) {
    throw new PaymentWorkflowError('Valid bookingId is required.', 400, 'INVALID_INPUT');
  }

  const supabase = deps.getServiceClient();
  const { data, error } = await supabase.rpc('record_deposit_settlement', {
    p_booking_id: bookingId.trim(),
    p_deposit_action: depositAction,
    p_refund_amount: refundAmount,
    p_deduction_amount: deductionAmount,
    p_reason: reason,
    p_idempotency_key: idempotencyKey,
    p_admin_id: adminId,
  });

  if (error || !data) {
    console.error('record_deposit_settlement RPC error:', error);
    throw mapSafeRpcError(error, 'Deposit settlement failed.', 409, 'SETTLEMENT_FAILED');
  }

  let dispatchResult = null;
  if (data?.refund_id) {
    try {
      dispatchResult = await dispatchRefundJob({ refundId: data.refund_id }, depOverrides);
    } catch (dispatchErr) {
      console.warn(`Deferred deposit refund dispatch for ${data.refund_id}:`, dispatchErr?.internalMessage || dispatchErr?.message);
      dispatchResult = {
        processed: false,
        deferred: true,
        errorCode: dispatchErr?.code || 'REFUND_DISPATCH_DEFERRED',
      };
    }
  }

  return { ...data, dispatchResult };
}

export async function processAdminPayout(
  { adminId, payoutId, payoutReference = '', action = 'complete', failureReason = '' },
  depOverrides = {}
) {
  const deps = getDefaultDeps(depOverrides);
  if (!isValidUuid(adminId)) {
    throw new PaymentWorkflowError('Valid admin user ID is required.', 401, 'UNAUTHORIZED');
  }
  if (!isValidUuid(payoutId)) {
    throw new PaymentWorkflowError('Valid payoutId is required.', 400, 'INVALID_INPUT');
  }

  const supabase = deps.getServiceClient();

  if (action === 'fail') {
    const { data, error } = await supabase.rpc('mark_payout_failed', {
      p_payout_id: payoutId.trim(),
      p_failure_reason: failureReason,
      p_admin_id: adminId,
    });

    if (error || data !== true) {
      console.error('mark_payout_failed RPC error:', error);
      throw mapSafeRpcError(error, 'Failed to mark payout as failed.', 409, 'PAYOUT_FAIL_ERROR');
    }
    return { success: true, status: 'failed' };
  }

  const { data, error } = await supabase.rpc('process_owner_payout', {
    p_payout_id: payoutId.trim(),
    p_payout_reference: payoutReference,
    p_processed_by: adminId,
  });

  if (error || data !== true) {
    console.error('process_owner_payout RPC error:', error);
    throw mapSafeRpcError(error, 'Payout completion blocked by eligibility guards.', 409, 'PAYOUT_REJECTED');
  }

  return { success: true, status: 'completed' };
}

/**
 * Runs scheduled booking expiry plus fair refund retry queue and exhausted-retry admin alerts.
 * Fair ordering (attempt_count ASC, updated_at ASC) prevents stuck retries from starving fresh refunds.
 */
export async function runCronExpiryAndRefundQueue({ batchSize = 100 } = {}, depOverrides = {}) {
  const deps = getDefaultDeps(depOverrides);
  const supabase = deps.getServiceClient();
  const nowIso = new Date(deps.now()).toISOString();

  const expiredBookings = await expireStaleBookingHolds({ batchSize }, depOverrides);

  const { data: pendingRefunds, error: pendingErr } = await supabase
    .from('refunds')
    .select('id, status, attempt_count, updated_at, gateway_refund_id')
    .in('status', ['pending', 'failed'])
    .lt('attempt_count', 5)
    .order('attempt_count', { ascending: true })
    .order('updated_at', { ascending: true })
    .limit(10);

  if (pendingErr) {
    console.error('Cron pending refund query failed:', pendingErr);
    throw new PaymentWorkflowError('Failed querying pending refunds.', 500, 'CRON_QUERY_FAILED', pendingErr.message);
  }

  const { data: staleProcessingRefunds, error: staleErr } = await supabase
    .from('refunds')
    .select('id, status, attempt_count, lease_expires_at, gateway_refund_id')
    .eq('status', 'processing')
    .lt('lease_expires_at', nowIso)
    .lt('attempt_count', 8)
    .order('attempt_count', { ascending: true })
    .order('lease_expires_at', { ascending: true })
    .limit(5);

  if (staleErr) {
    console.error('Cron stale processing refund query failed:', staleErr);
    throw new PaymentWorkflowError(
      'Failed querying stale processing refunds.',
      500,
      'CRON_QUERY_FAILED',
      staleErr.message
    );
  }

  const candidateIds = [];
  const seenIds = new Set();
  for (const row of [...(pendingRefunds || []), ...(staleProcessingRefunds || [])]) {
    if (row?.id && !seenIds.has(row.id) && candidateIds.length < 10) {
      seenIds.add(row.id);
      candidateIds.push(row.id);
    }
  }

  let refundsDispatched = 0;
  let refundsFailed = 0;
  for (const refundId of candidateIds) {
    try {
      const res = await dispatchRefundJob({ refundId }, depOverrides);
      if (res?.processed) {
        refundsDispatched += 1;
      }
    } catch (refundErr) {
      refundsFailed += 1;
      console.warn(
        `Deferred refund retry notice for ${refundId}:`,
        refundErr?.internalMessage || refundErr?.message
      );
    }
  }

  // Alert administrators once for any refund that has exhausted automated retries
  const { data: failedRefunds, error: failedErr } = await supabase
    .from('refunds')
    .select('id, booking_id, payment_id, amount, refund_type, attempt_count, last_error, metadata')
    .eq('status', 'failed')
    .gte('attempt_count', 5)
    .limit(20);

  if (failedErr) {
    console.error('Cron exhausted refund query failed:', failedErr);
    throw new PaymentWorkflowError(
      'Failed scanning exhausted refunds.',
      500,
      'CRON_ALERT_QUERY_FAILED',
      failedErr.message
    );
  }

  const unalerted = (failedRefunds || []).filter((r) => !r.metadata?.exhausted_alert_sent_at);
  let exhaustedAlertsSent = 0;

  if (unalerted.length > 0) {
    const { data: admins, error: adminsErr } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'admin');

    if (adminsErr) {
      console.error('Cron admin profile lookup failed:', adminsErr);
      throw new PaymentWorkflowError(
        'Failed looking up admins for exhausted refund alerts.',
        500,
        'CRON_ADMIN_LOOKUP_FAILED',
        adminsErr.message
      );
    }

    for (const refund of unalerted) {
      if ((admins || []).length > 0) {
        const notifRows = admins.map((admin) => ({
          user_id: admin.id,
          booking_id: refund.booking_id,
          type: 'refund_retry_exhausted',
          title: 'Refund Retries Exhausted • Manual Review Needed',
          message: `Refund ${refund.id} (${refund.refund_type}, INR ${refund.amount}) failed ${refund.attempt_count} attempts and requires manual admin intervention.`,
          link: '/admin',
        }));

        const { error: notifErr } = await supabase.from('notifications').insert(notifRows);
        if (notifErr) {
          console.error(`Failed inserting admin alert notifications for refund ${refund.id}:`, notifErr);
          throw new PaymentWorkflowError(
            'Failed recording exhausted refund alert.',
            500,
            'CRON_ALERT_FAILED',
            notifErr.message
          );
        }
      }

      const { error: logErr } = await supabase.from('admin_activity_logs').insert([
        {
          admin_id: null,
          action: 'cron.refund_retries_exhausted',
          entity_type: 'refund',
          entity_id: refund.id,
          details: {
            booking_id: refund.booking_id,
            payment_id: refund.payment_id,
            amount: refund.amount,
            refund_type: refund.refund_type,
            attempt_count: refund.attempt_count,
          },
        },
      ]);
      if (logErr) {
        console.error(`Failed writing admin_activity_logs for exhausted refund ${refund.id}:`, logErr);
        throw new PaymentWorkflowError(
          'Failed auditing exhausted refund alert.',
          500,
          'CRON_AUDIT_FAILED',
          logErr.message
        );
      }

      const mergedMetadata = {
        ...(refund.metadata && typeof refund.metadata === 'object' ? refund.metadata : {}),
        exhausted_alert_sent_at: nowIso,
        exhausted_attempt_count: refund.attempt_count,
      };

      const { error: metaErr } = await supabase
        .from('refunds')
        .update({ metadata: mergedMetadata })
        .eq('id', refund.id);

      if (metaErr) {
        console.error(`Failed persisting alert marker for refund ${refund.id}:`, metaErr);
        throw new PaymentWorkflowError(
          'Failed marking exhausted refund alert state.',
          500,
          'CRON_ALERT_MARK_FAILED',
          metaErr.message
        );
      }

      exhaustedAlertsSent += 1;
    }
  }

  return {
    ok: true,
    expiredBookings,
    refundsDispatched,
    refundsFailed,
    exhaustedAlertsSent,
    executedAt: nowIso,
  };
}

