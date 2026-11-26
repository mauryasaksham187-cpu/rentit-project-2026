import { NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/supabase/admin';
import { createServiceClient } from '@/lib/supabase/service';
import { isValidUuid } from '@/lib/razorpay/client';
import {
  dispatchRefundJob,
  settleDepositForBooking,
  PaymentWorkflowError,
} from '@/lib/payments/service';

const ALLOWED_DEPOSIT_ACTIONS = new Set(['refund_full', 'partial_refund', 'forfeit_full']);
const ALLOWED_REFUND_TYPES = new Set([
  'cancellation',
  'conflict_resolution',
  'deposit_return',
  'customer_satisfaction',
  'other',
]);

function isNonNegativeWholeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export async function POST(request) {
  let adminUser;
  try {
    const session = await verifyAdminSession();
    adminUser = session.user;
  } catch (err) {
    const status = err.message?.includes('Authentication required') ? 401 : 403;
    return NextResponse.json(
      { error: status === 401 ? 'Authentication required.' : 'Administrator access required.' },
      { status }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: 'Invalid JSON request payload.' }, { status: 400 });
  }

  try {
    const action = body.action;

    if (action === 'settle_deposit') {
      if (!isValidUuid(body.bookingId)) {
        return NextResponse.json({ error: 'Valid bookingId UUID is required.' }, { status: 400 });
      }
      if (!ALLOWED_DEPOSIT_ACTIONS.has(body.depositAction)) {
        return NextResponse.json({ error: 'Invalid depositAction.' }, { status: 400 });
      }

      const refundAmount = body.refundAmount === undefined || body.refundAmount === null ? 0 : body.refundAmount;
      const deductionAmount =
        body.deductionAmount === undefined || body.deductionAmount === null ? 0 : body.deductionAmount;

      if (!isNonNegativeWholeInteger(refundAmount) || !isNonNegativeWholeInteger(deductionAmount)) {
        return NextResponse.json(
          { error: 'refundAmount and deductionAmount must be non-negative whole INR integers.' },
          { status: 400 }
        );
      }

      if (body.reason !== undefined && body.reason !== null && typeof body.reason !== 'string') {
        return NextResponse.json({ error: 'reason must be a string.' }, { status: 400 });
      }

      if (
        body.idempotencyKey !== undefined &&
        body.idempotencyKey !== null &&
        (typeof body.idempotencyKey !== 'string' ||
          body.idempotencyKey.trim().length < 3 ||
          body.idempotencyKey.trim().length > 128)
      ) {
        return NextResponse.json(
          { error: 'idempotencyKey must be a string between 3 and 128 characters.' },
          { status: 400 }
        );
      }

      const result = await settleDepositForBooking({
        adminId: adminUser.id,
        bookingId: body.bookingId.trim(),
        depositAction: body.depositAction,
        refundAmount,
        deductionAmount,
        reason: typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : '',
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : null,
      });

      return NextResponse.json(result, { status: 200 });
    }

    if (action === 'retry_refund') {
      if (!isValidUuid(body.refundId)) {
        return NextResponse.json({ error: 'Valid refundId UUID is required.' }, { status: 400 });
      }
      const result = await dispatchRefundJob({ refundId: body.refundId.trim() });
      return NextResponse.json(result, { status: 200 });
    }

    if (action === 'create_and_dispatch') {
      if (body.refundType === 'damage_deduction' || body.isDamageDeduction === true) {
        return NextResponse.json(
          { error: 'Damage deductions are not refunds and cannot be sent to Razorpay refund API.' },
          { status: 400 }
        );
      }

      if (!isValidUuid(body.paymentId)) {
        return NextResponse.json({ error: 'Valid paymentId UUID is required.' }, { status: 400 });
      }

      if (typeof body.amount !== 'number' || !Number.isSafeInteger(body.amount) || body.amount <= 0) {
        return NextResponse.json(
          { error: 'amount must be a positive whole INR integer.' },
          { status: 400 }
        );
      }

      if (typeof body.reason !== 'string' || body.reason.trim().length < 3 || body.reason.trim().length > 1000) {
        return NextResponse.json(
          { error: 'Valid reason (3-1000 characters) is required.' },
          { status: 400 }
        );
      }

      const refundType = body.refundType || 'customer_satisfaction';
      if (!ALLOWED_REFUND_TYPES.has(refundType)) {
        return NextResponse.json({ error: 'Invalid refundType.' }, { status: 400 });
      }

      if (
        typeof body.idempotencyKey !== 'string' ||
        body.idempotencyKey.trim().length < 3 ||
        body.idempotencyKey.trim().length > 128
      ) {
        return NextResponse.json(
          { error: 'Valid idempotencyKey (3-128 characters) is required.' },
          { status: 400 }
        );
      }

      const supabase = createServiceClient();
      const { data: refundId, error: createErr } = await supabase.rpc('create_refund_intent', {
        p_payment_id: body.paymentId.trim(),
        p_amount: body.amount,
        p_reason: body.reason.trim(),
        p_refund_type: refundType,
        p_idempotency_key: body.idempotencyKey.trim(),
        p_created_by: adminUser.id,
      });

      if (createErr || !refundId) {
        console.error('create_refund_intent RPC error:', createErr);
        return NextResponse.json(
          { error: 'Unable to queue refund intent for the supplied payment.', code: 'REFUND_INTENT_REJECTED' },
          { status: 409 }
        );
      }

      const dispatchResult = await dispatchRefundJob({ refundId });
      return NextResponse.json({ refundId, ...dispatchResult }, { status: 200 });
    }

    return NextResponse.json({ error: 'Invalid refund action.' }, { status: 400 });
  } catch (err) {
    if (err instanceof PaymentWorkflowError) {
      if (err.statusCode >= 500) {
        console.error('Admin refund workflow error:', err.internalMessage || err.message);
      }
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }

    console.error('Admin refund endpoint error:', err);
    return NextResponse.json({ error: 'Refund action failed.' }, { status: 500 });
  }
}
