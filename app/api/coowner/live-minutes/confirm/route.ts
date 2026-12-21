import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { creditPurchasedMinutes } from '@/lib/coowner/live-minutes';
import { CoownerScopeError } from '@/lib/coowner/scope';
import { getStripeClientOrThrow } from '@/lib/stripe-checkout';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const sessionId = String(body.sessionId || '').trim();
    if (!sessionId.startsWith('cs_')) throw new CoownerScopeError('Checkout session required', 400);

    const { stripe } = await getStripeClientOrThrow();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.metadata?.kind !== 'ai_live_minutes') {
      throw new CoownerScopeError('This checkout is not a minute purchase', 400);
    }
    if (Number(session.metadata?.companyId) !== actor.companyId) {
      throw new CoownerScopeError('This purchase belongs to another company', 403);
    }
    if (session.payment_status !== 'paid') {
      throw new CoownerScopeError('Payment is not complete yet', 402);
    }
    const data = await creditPurchasedMinutes({
      companyId: actor.companyId,
      minutes: Number(session.metadata?.minutes || 0),
      stripeSessionId: session.id,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
