import { NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/razorpay/client';
import { PaymentWorkflowError, runCronExpiryAndRefundQueue } from '@/lib/payments/service';

async function runExpirySweep(request) {
  const authHeader = request.headers.get('authorization');

  if (!verifyCronSecret(authHeader)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const summary = await runCronExpiryAndRefundQueue({ batchSize: 100 });
    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    if (err instanceof PaymentWorkflowError) {
      console.error('Booking expiry cron error:', err.internalMessage || err.message);
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.statusCode });
    }

    console.error('Booking expiry cron failed:', err);
    return NextResponse.json({ error: 'Cron execution failed.' }, { status: 500 });
  }
}

export async function GET(request) {
  return runExpirySweep(request);
}

export async function POST(request) {
  return runExpirySweep(request);
}
