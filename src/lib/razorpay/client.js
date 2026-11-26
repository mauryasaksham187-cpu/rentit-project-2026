import crypto from 'node:crypto';

const RAZORPAY_API_BASE = 'https://api.razorpay.com/v1';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertServerSide() {
  if (typeof window !== 'undefined') {
    throw new Error('Security violation: Razorpay server SDK utilities cannot run in browser context.');
  }
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Ensures NEXT_PUBLIC_RAZORPAY_KEY_ID and RAZORPAY_KEY_ID never drift across accounts or test/live modes.
 */
export function validateRazorpayKeyConsistency(
  publicKeyId = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
  serverKeyId = process.env.RAZORPAY_KEY_ID
) {
  const pub = typeof publicKeyId === 'string' ? publicKeyId.trim() : '';
  const srv = typeof serverKeyId === 'string' ? serverKeyId.trim() : '';

  if (pub && srv && pub !== srv) {
    throw new Error(
      'Razorpay configuration mismatch: NEXT_PUBLIC_RAZORPAY_KEY_ID does not match RAZORPAY_KEY_ID.'
    );
  }

  return { publicKeyId: pub, serverKeyId: srv };
}

function getRazorpayCredentials() {
  assertServerSide();
  const { serverKeyId } = validateRazorpayKeyConsistency();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!serverKeyId || !keySecret) {
    throw new Error('Razorpay server credentials (RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET) are not configured.');
  }

  return { keyId: serverKeyId, keySecret };
}

export function getPublicRazorpayKeyId() {
  assertServerSide();
  const { publicKeyId, serverKeyId } = validateRazorpayKeyConsistency();
  const keyId = publicKeyId || serverKeyId;
  if (!keyId) {
    throw new Error('NEXT_PUBLIC_RAZORPAY_KEY_ID is not configured.');
  }
  return keyId;
}

/**
 * Converts whole INR integer amounts stored in Supabase to Razorpay paise.
 */
export function convertInrToPaise(amountInr) {
  if (typeof amountInr !== 'number' || !Number.isSafeInteger(amountInr) || amountInr <= 0) {
    throw new Error('Invalid INR amount: expected a positive whole integer.');
  }
  return amountInr * 100;
}

/**
 * Builds a deterministic gateway key satisfying Razorpay X-Refund-Idempotency
 * (>= 10 chars, strictly [A-Za-z0-9_-]) and Razorpay receipt (<= 40 chars).
 */
export function buildRazorpayRefundIdempotencyKey(rawKey) {
  if (typeof rawKey !== 'string' || !rawKey.trim()) {
    throw new Error('Idempotency key is required for Razorpay refund dispatch.');
  }

  const normalized = rawKey.trim();
  if (/^[A-Za-z0-9_-]{10,40}$/.test(normalized)) {
    return normalized;
  }

  const digest = crypto.createHash('sha256').update(normalized, 'utf8').digest('hex').slice(0, 35);
  return `rfnd_${digest}`;
}

/**
 * Constant-time hex HMAC comparison.
 */
function timingSafeHexEquals(expectedHex, suppliedHex) {
  if (typeof expectedHex !== 'string' || typeof suppliedHex !== 'string') {
    return false;
  }

  const normalizedExpected = expectedHex.trim().toLowerCase();
  const normalizedSupplied = suppliedHex.trim().toLowerCase();

  if (!/^[a-f0-9]{64}$/.test(normalizedExpected) || !/^[a-f0-9]{64}$/.test(normalizedSupplied)) {
    return false;
  }

  const bufExpected = Buffer.from(normalizedExpected, 'utf8');
  const bufSupplied = Buffer.from(normalizedSupplied, 'utf8');

  if (bufExpected.length !== bufSupplied.length) {
    return false;
  }

  return crypto.timingSafeEqual(bufExpected, bufSupplied);
}

/**
 * Verifies Razorpay Checkout payment signature:
 * HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)
 */
export function verifyCheckoutSignature({
  orderId,
  paymentId,
  signature,
  keySecret = process.env.RAZORPAY_KEY_SECRET,
}) {
  assertServerSide();

  if (!orderId || !paymentId || !signature || !keySecret) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret.trim())
    .update(`${String(orderId).trim()}|${String(paymentId).trim()}`)
    .digest('hex');

  return timingSafeHexEquals(expectedSignature, signature);
}

/**
 * Verifies Razorpay Webhook signature using exact raw request body string:
 * HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)
 */
export function verifyWebhookSignature({
  rawBody,
  signatureHeader,
  webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET,
}) {
  assertServerSide();

  if (typeof rawBody !== 'string' || rawBody.length === 0 || !signatureHeader || !webhookSecret) {
    return false;
  }

  const expectedSignature = crypto
    .createHmac('sha256', webhookSecret.trim())
    .update(rawBody, 'utf8')
    .digest('hex');

  return timingSafeHexEquals(expectedSignature, signatureHeader);
}

/**
 * Constant-time bearer secret comparison for protected cron endpoints.
 */
export function verifyCronSecret(authHeader, expectedSecret = process.env.CRON_SECRET) {
  assertServerSide();
  if (!authHeader || !expectedSecret) {
    return false;
  }

  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) {
    return false;
  }

  const supplied = authHeader.slice(prefix.length).trim();
  const expected = expectedSecret.trim();
  if (!supplied || !expected) {
    return false;
  }

  const suppliedHash = crypto.createHash('sha256').update(supplied).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(suppliedHash, expectedHash);
}

async function razorpayRequest(
  path,
  { method = 'GET', body = null, headers = {}, timeoutMs = 15000, fetchImpl = fetch } = {}
) {
  const { keyId, keySecret } = getRazorpayCredentials();
  const basicToken = Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  const response = await fetchImpl(`${RAZORPAY_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Basic ${basicToken}`,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const responseText = await response.text();
  let parsed = null;
  try {
    parsed = responseText ? JSON.parse(responseText) : null;
  } catch {
    parsed = null;
  }

  if (!response.ok) {
    const gatewayDesc = parsed?.error?.description || parsed?.error?.reason || `HTTP ${response.status}`;
    const err = new Error(`Razorpay API error (${response.status}): ${gatewayDesc}`);
    err.statusCode = response.status;
    err.gatewayCode = parsed?.error?.code || null;
    throw err;
  }

  return parsed;
}

export async function createRazorpayOrder({ amountPaise, currency = 'INR', receipt, notes = {} }) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('Razorpay order requires a positive integer amount in paise.');
  }
  if (currency !== 'INR') {
    throw new Error('Only INR currency is supported.');
  }

  return razorpayRequest('/orders', {
    method: 'POST',
    body: {
      amount: amountPaise,
      currency: 'INR',
      receipt: String(receipt || '').slice(0, 40),
      notes,
    },
  });
}

export async function fetchRazorpayPayment(paymentId, { timeoutMs = 15000 } = {}) {
  if (!paymentId || typeof paymentId !== 'string' || !paymentId.trim()) {
    throw new Error('Razorpay payment ID is required for provider verification.');
  }
  return razorpayRequest(`/payments/${encodeURIComponent(paymentId.trim())}`, {
    method: 'GET',
    timeoutMs,
  });
}

export async function fetchRazorpayOrderPayments(orderId, { timeoutMs = 15000 } = {}) {
  if (!orderId || typeof orderId !== 'string' || !orderId.trim()) {
    throw new Error('Razorpay order ID is required.');
  }
  return razorpayRequest(`/orders/${encodeURIComponent(orderId.trim())}/payments`, {
    method: 'GET',
    timeoutMs,
  });
}

/**
 * Dispatches an outbound refund to Razorpay using the standard X-Refund-Idempotency header
 * and identical canonical payload across retries. Explicitly blocks damage deductions.
 */
export async function createRazorpayRefund(
  {
    paymentId,
    amountPaise,
    idempotencyKey,
    notes = {},
    speed = 'normal',
  },
  requestOverrides = {}
) {
  if (!paymentId || typeof paymentId !== 'string' || !paymentId.trim()) {
    throw new Error('Razorpay payment ID is required for refund.');
  }
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new Error('Refund amount must be a positive integer in paise.');
  }
  if (!idempotencyKey || typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
    throw new Error('Idempotency key is required for Razorpay refund dispatch.');
  }
  if (notes?.is_damage_deduction === true || notes?.refund_type === 'damage_deduction') {
    throw new Error('Security guard: Damage deductions cannot be dispatched to Razorpay refund endpoint.');
  }

  const gatewayIdempotencyKey = buildRazorpayRefundIdempotencyKey(idempotencyKey);
  const canonicalNotes = {};
  for (const key of Object.keys(notes || {}).sort()) {
    const val = notes[key];
    if (val !== undefined && val !== null) {
      canonicalNotes[key] = String(val).slice(0, 512);
    }
  }

  return razorpayRequest(`/payments/${encodeURIComponent(paymentId.trim())}/refund`, {
    method: 'POST',
    headers: {
      'X-Refund-Idempotency': gatewayIdempotencyKey,
    },
    body: {
      amount: amountPaise,
      speed: speed === 'optimum' ? 'optimum' : 'normal',
      receipt: gatewayIdempotencyKey,
      notes: canonicalNotes,
    },
    ...requestOverrides,
  });
}

export async function fetchRazorpayRefund(refundId, { timeoutMs = 15000 } = {}) {
  if (!refundId || typeof refundId !== 'string' || !refundId.trim()) {
    throw new Error('Razorpay refund ID is required.');
  }
  return razorpayRequest(`/refunds/${encodeURIComponent(refundId.trim())}`, {
    method: 'GET',
    timeoutMs,
  });
}
