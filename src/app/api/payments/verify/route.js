import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { verifyCheckoutPayment, PaymentWorkflowError } from '@/lib/payments/service';

export async function POST(request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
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

    const result = await verifyCheckoutPayment({
      user,
      razorpayOrderId: body.razorpay_order_id,
      razorpayPaymentId: body.razorpay_payment_id,
      razorpaySignature: body.razorpay_signature,
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    if (err instanceof PaymentWorkflowError) {
      if (err.statusCode >= 500) {
        console.error('Verify Razorpay checkout workflow error:', err.internalMessage || err.message);
      }
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }

    console.error('Verify Razorpay checkout failed:', err);
    return NextResponse.json(
      { error: 'Unable to verify payment status. Please refresh shortly.' },
      { status: 500 }
    );
  }
}
