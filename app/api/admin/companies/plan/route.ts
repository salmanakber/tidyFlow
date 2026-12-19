import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/rbac';
import { UserRole } from '@prisma/client';
import { enableAiWorkforceForPlan } from '@/lib/coowner/plan-access';

function isPlatformAdmin(role: any) {
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.DEVELOPER ||
    role === UserRole.ADMIN_UNIQUE
  );
}

export async function PATCH(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth || !isPlatformAdmin(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const body = await request.json();
  const { companyId, planTier, bypassBilling, subscriptionStatus } = body;
  if (!companyId || !planTier) {
    return NextResponse.json({ success: false, message: 'companyId and planTier required' }, { status: 400 });
  }

  const tier = String(planTier).toUpperCase();
  if (!['STARTUP', 'STANDARD', 'PREMIUM'].includes(tier)) {
    return NextResponse.json({ success: false, message: 'Invalid plan tier' }, { status: 400 });
  }

  const data: Record<string, unknown> = {
    planTier: tier,
    pendingPlanTier: null,
    pendingPlanEffectiveAt: null,
  };

  // Admin complimentary access — skip Stripe; company is treated as entitled
  if (bypassBilling === true) {
    data.subscriptionStatus = 'active';
    data.isTrialActive = false;
    data.trialEndsAt = null;
  } else if (subscriptionStatus) {
    data.subscriptionStatus = String(subscriptionStatus);
  }

  const company = await prisma.company.update({
    where: { id: Number(companyId) },
    data,
    select: {
      id: true,
      name: true,
      planTier: true,
      subscriptionStatus: true,
      isTrialActive: true,
      trialEndsAt: true,
    },
  });

  await enableAiWorkforceForPlan(company.id, company.planTier);

  return NextResponse.json({ success: true, data: company });
}

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth || !isPlatformAdmin(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const companies = await prisma.company.findMany({
    select: { id: true, name: true, planTier: true, subscriptionStatus: true },
    orderBy: { name: 'asc' },
  });

  return NextResponse.json({ success: true, data: companies });
}
