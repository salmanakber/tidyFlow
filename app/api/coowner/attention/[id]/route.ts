import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { scopedIdWhere } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const nextStatus = String(body.status || 'acked');
    if (!['acked', 'dismissed', 'resolved'].includes(nextStatus)) {
      return NextResponse.json({ success: false, message: 'Invalid status' }, { status: 400 });
    }
    const existing = await prisma.coownerAttentionItem.findFirst({
      where: scopedIdWhere(actor.companyId, Number(params.id)),
    });
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Attention item not found' }, { status: 404 });
    }
    const row = await prisma.coownerAttentionItem.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        resolvedAt: nextStatus === 'acked' ? existing.resolvedAt : new Date(),
      },
    });
    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
