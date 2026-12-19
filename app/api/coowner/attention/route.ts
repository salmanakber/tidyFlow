import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { requireCompanyId } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const status = request.nextUrl.searchParams.get('status') || 'open';
    const rows = await prisma.coownerAttentionItem.findMany({
      where: {
        companyId: requireCompanyId(actor.companyId),
        ...(status === 'all' ? {} : { status }),
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
