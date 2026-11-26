/**
 * Booking lifecycle state transitions and payment-status helpers aligned with
 * deployed PostgreSQL migrations 001-006 (enforce_booking_transitions).
 */

export const DEPLOYED_BOOKING_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['confirmed', 'cancelled']),
  confirmed: Object.freeze(['active', 'cancelled']),
  active: Object.freeze(['completed', 'disputed']),
  completed: Object.freeze([]),
  cancelled: Object.freeze([]),
  disputed: Object.freeze([]),
});

export const ALLOWED_CLIENT_TARGET_STATUSES = Object.freeze([
  'confirmed',
  'active',
  'completed',
  'cancelled',
]);

/**
 * Checks whether transitioning from currentStatus -> targetStatus is permitted
 * under the currently deployed database trigger (migrations 001-006).
 */
export function isAllowedBookingTransition(currentStatus, targetStatus) {
  const allowed = DEPLOYED_BOOKING_TRANSITIONS[currentStatus];
  return Array.isArray(allowed) ? allowed.includes(targetStatus) : false;
}

/**
 * Validates that a client-requested target status is supported by the deployed schema
 * (explicitly rejecting unmigrated statuses such as awaiting_payment).
 */
export function assertAllowedTargetBookingStatus(targetStatus) {
  if (targetStatus === 'awaiting_payment') {
    throw new Error(
      'Cannot transition to awaiting_payment: the current database schema requires pending bookings to transition to confirmed or cancelled.'
    );
  }
  if (!ALLOWED_CLIENT_TARGET_STATUSES.includes(targetStatus)) {
    throw new Error(`Unsupported booking status transition target: ${String(targetStatus || '')}.`);
  }
  return targetStatus;
}

/**
 * Distinguishes booking confirmation from payment completion.
 * A booking with status = 'confirmed' is NOT considered paid unless it has
 * a payment row whose status is 'captured'.
 */
export function isBookingPaymentCaptured(booking) {
  if (!booking || !Array.isArray(booking.payments)) {
    return false;
  }
  return booking.payments.some((payment) => payment?.status === 'captured');
}
