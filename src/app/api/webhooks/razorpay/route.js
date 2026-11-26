import { NextResponse } from 'next/server';
import { handleRazorpayWebhook, PaymentWorkflowError } from '@/lib/payments/service';

export async function POST(request) {
  try {
    const rawBody = await request.text();
    const signatureHeader = request.headers.get('x-razorpay-signature');
    const eventIdHeader = request.headers.get('x-razorpay-event-id');

    const outcome = await handleRazorpayWebhook({
      rawBody,
      signatureHeader,
      eventIdHeader,
    });

    return NextResponse.json(outcome.body, { status: outcome.statusCode });
  } catch (err) {
    if (err instanceof PaymentWorkflowError) {
      if (err.statusCode >= 500) {
        console.error('Razorpay webhook processing error:', err.internalMessage || err.message);
      }
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }

    console.error('Razorpay webhook error:', err);
    return NextResponse.json({ error: 'Webhook processing failed.' }, { status: 500 });
  }
}
