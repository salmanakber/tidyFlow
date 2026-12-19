import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth } from '@/lib/rbac';
import { isPlatformAiAdmin } from '@/lib/coowner/actor';

export const dynamic = 'force-dynamic';

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  if (!isPlatformAiAdmin(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const companyId = Number(params.id);
  if (!Number.isInteger(companyId) || companyId <= 0) {
    return NextResponse.json({ success: false, message: 'Invalid company' }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const enabled = body.enabled === true || body.aiCoownerEnabled === true;
  const company = await prisma.company.update({
    where: { id: companyId },
    data: { aiCoownerEnabled: enabled },
    select: { id: true, name: true, aiCoownerEnabled: true, planTier: true },
  });

  return NextResponse.json({ success: true, data: company });
}
