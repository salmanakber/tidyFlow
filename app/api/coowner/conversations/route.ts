import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { createConversation } from '@/lib/coowner/conversations';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { requireCompanyId } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const agentId = Number(request.nextUrl.searchParams.get('agentId') || 0);
    const rows = await prisma.coownerConversation.findMany({
      where: {
        companyId: requireCompanyId(actor.companyId),
        userId: actor.userId,
        ...(agentId ? { agentId } : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 30,
    });
    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const conversation = await createConversation({
      companyId: actor.companyId,
      agentId: Number(body.agentId),
      userId: actor.userId,
      title: body.title,
    });
    return NextResponse.json({ success: true, data: conversation }, { status: 201 });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
