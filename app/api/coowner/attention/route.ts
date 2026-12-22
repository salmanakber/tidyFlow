import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { pageParams } from '@/lib/coowner/needs-you';
import { requireCompanyId } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const status = request.nextUrl.searchParams.get('status') || 'open';
    const { page, pageSize, skip, wantsPage } = pageParams(request.nextUrl.searchParams, 10);
    const where = {
      companyId: requireCompanyId(actor.companyId),
      ...(status === 'all' ? {} : status === 'past' ? { status: { not: 'open' } } : { status }),
    };
    if (!wantsPage) {
      const rows = await prisma.coownerAttentionItem.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
      return NextResponse.json({ success: true, data: rows });
    }
    const [total, items] = await Promise.all([
      prisma.coownerAttentionItem.count({ where }),
      prisma.coownerAttentionItem.findMany({
        where,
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
