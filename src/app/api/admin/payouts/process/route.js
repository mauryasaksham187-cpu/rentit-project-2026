import { NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/supabase/admin';
import { isValidUuid } from '@/lib/razorpay/client';
import { processAdminPayout, PaymentWorkflowError } from '@/lib/payments/service';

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

  const action = body.action === undefined ? 'complete' : body.action;
  if (action !== 'complete' && action !== 'fail') {
    return NextResponse.json({ error: 'Invalid payout action. Allowed: complete, fail.' }, { status: 400 });
  }

  if (!isValidUuid(body.payoutId)) {
    return NextResponse.json({ error: 'Valid payoutId UUID is required.' }, { status: 400 });
  }

  if (action === 'complete') {
    if (typeof body.payoutReference !== 'string' || body.payoutReference.trim().length < 3 || body.payoutReference.trim().length > 120) {
      return NextResponse.json(
        { error: 'Valid payoutReference (3-120 characters) is required.' },
        { status: 400 }
      );
    }
  } else if (typeof body.failureReason !== 'string' || body.failureReason.trim().length < 3 || body.failureReason.trim().length > 1000) {
    return NextResponse.json(
      { error: 'Valid failureReason (3-1000 characters) is required.' },
      { status: 400 }
    );
  }

  try {
    const result = await processAdminPayout({
      adminId: adminUser.id,
      payoutId: body.payoutId.trim(),
      payoutReference: action === 'complete' ? body.payoutReference.trim() : '',
      action,
      failureReason: action === 'fail' ? body.failureReason.trim() : '',
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof PaymentWorkflowError) {
      if (err.statusCode >= 500) {
        console.error('Admin payout workflow error:', err.internalMessage || err.message);
      }
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }

    console.error('Admin payout processing failed:', err);
    return NextResponse.json({ error: 'Failed to process payout.' }, { status: 500 });
  }
}
