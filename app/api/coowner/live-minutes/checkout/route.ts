import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { packById } from '@/lib/coowner/live-minutes';
import { CoownerScopeError } from '@/lib/coowner/scope';
import { buildCompanySlug } from '@/lib/company-slug';
import { getAppOrigin } from '@/lib/domains';
import { createCustomer } from '@/lib/stripe';
import { getStripeClientOrThrow, mapStripeError } from '@/lib/stripe-checkout';
import { stripeRequestOptions } from '@/lib/stripe';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const pack = packById(String(body.packId || ''));
    if (!pack) throw new CoownerScopeError('Choose a minute pack', 400);

    const company = await prisma.company.findUnique({
      where: { id: actor.companyId },
      select: { id: true, name: true },
    });
    if (!company) throw new CoownerScopeError('Company not found', 404);

    const user = await prisma.user.findUnique({
      where: { id: actor.userId },
      select: { email: true },
    });
    const email = String(user?.email || '').trim();
    if (!email.includes('@')) throw new CoownerScopeError('A valid email is required', 400);

    const { stripe } = await getStripeClientOrThrow();
    const billing = await prisma.billingRecord.findFirst({
      where: { companyId: actor.companyId },
      orderBy: { createdAt: 'desc' },
    });
    let customerId = billing?.stripeCustomerId?.trim() || null;
    if (!customerId || !/^cus_[A-Za-z0-9]+$/.test(customerId)) {
      const customer = await createCustomer(email, company.name || `Company ${company.id}`, company.id, stripe);
      customerId = customer.id;
    }

    const slug = buildCompanySlug(company);
    const origin = getAppOrigin();
    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        customer: customerId,
        client_reference_id: String(company.id),
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'usd',
              unit_amount: pack.amountCents,
              product_data: { name: `AI Workforce ${pack.label}` },
            },
          },
        ],
        success_url: `${origin}/${slug}/ai-workforce?liveMinutes=success&session_id={CHECKOUT_SESSION_ID}&tab=usage`,
        cancel_url: `${origin}/${slug}/ai-workforce?liveMinutes=canceled&tab=usage`,
        metadata: {
          kind: 'ai_live_minutes',
          companyId: String(company.id),
          minutes: String(pack.minutes),
          packId: pack.id,
        },
      },
      stripeRequestOptions
    );

    return NextResponse.json({ success: true, data: { url: session.url } });
  } catch (error) {
    if (error instanceof CoownerScopeError) return coownerErrorResponse(error);
    const mapped = mapStripeError(error);
    return NextResponse.json({ success: false, message: mapped.message }, { status: mapped.status });
  }
}
