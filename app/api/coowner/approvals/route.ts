import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { pageParams } from '@/lib/coowner/needs-you';
import { listPendingApprovals } from '@/lib/coowner/owner';
import { requireCompanyId } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const agentId = Number(request.nextUrl.searchParams.get('agentId') || 0) || undefined;
    const status = request.nextUrl.searchParams.get('status') || 'pending';
    const { page, pageSize, skip, wantsPage } = pageParams(request.nextUrl.searchParams, 10);
    if (!wantsPage && status === 'pending') {
      const rows = await listPendingApprovals(actor.companyId, agentId);
      return NextResponse.json({ success: true, data: rows });
    }
    const where = {
      companyId: requireCompanyId(actor.companyId),
      ...(agentId ? { agentId } : {}),
      ...(status === 'all' ? {} : status === 'past' ? { status: { not: 'pending' } } : { status }),
    };
    const include = {
      action: true,
      agent: { select: { id: true, name: true, colorPalette: true } },
    };
    if (!wantsPage) {
      const rows = await prisma.coownerApproval.findMany({
        where,
        include,
        orderBy: { createdAt: 'desc' },
        take: 40,
      });
      return NextResponse.json({ success: true, data: rows });
    }
    const [total, items] = await Promise.all([
      prisma.coownerApproval.count({ where }),
      prisma.coownerApproval.findMany({
        where,
        include,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
      }),
    ]);
    return NextResponse.json({ success: true, data: { items, total, page, pageSize } });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
