import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { requireCompanyId } from '@/lib/coowner/scope';
import { displayWorkStatus } from '@/lib/coowner/work-deps';
import { companyPauseState } from '@/lib/coowner/pause';
import { ownerControlWork } from '@/lib/coowner/owner-work';
import { pageParams } from '@/lib/coowner/needs-you';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const companyId = requireCompanyId(actor.companyId);
    const agentId = Number(request.nextUrl.searchParams.get('agentId') || 0) || undefined;
    const status = request.nextUrl.searchParams.get('status') || undefined;
    const from = request.nextUrl.searchParams.get('from');
    const to = request.nextUrl.searchParams.get('to');
    const { page, pageSize, skip, wantsPage } = pageParams(request.nextUrl.searchParams, 12);
    const where = {
      companyId,
      ...(agentId ? { agentId } : {}),
      ...(status ? { status } : {}),
      ...(from || to
        ? {
            updatedAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
    };
    const [rows, total, pause] = await Promise.all([
      prisma.coownerWorkItem.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: wantsPage ? skip : 0,
        take: wantsPage ? pageSize : from || to ? 500 : 60,
        include: { agent: { select: { id: true, name: true, role: true } } },
      }),
      wantsPage ? prisma.coownerWorkItem.count({ where }) : Promise.resolve(0),
      companyPauseState(companyId),
    ]);
    const items = rows.map((row) => ({
      ...row,
      displayStatus: displayWorkStatus({
        status: row.status,
        evidence: row.evidence,
        paused: pause.emergencyPaused,
      }),
    }));
    return NextResponse.json({
      success: true,
      data: wantsPage ? { items, total, page, pageSize } : items,
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const data = await ownerControlWork({
      companyId: actor.companyId,
      workId: Number(body.id),
      action: String(body.action || ''),
      priority: body.priority,
      agentId: body.agentId == null ? undefined : Number(body.agentId),
      note: body.note,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
