import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { requireCompanyId } from '@/lib/coowner/scope';
import { displayWorkStatus } from '@/lib/coowner/work-deps';
import { companyPauseState } from '@/lib/coowner/pause';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const companyId = requireCompanyId(actor.companyId);
    const agentId = Number(request.nextUrl.searchParams.get('agentId') || 0) || undefined;
    const status = request.nextUrl.searchParams.get('status') || undefined;
    const [rows, pause] = await Promise.all([
      prisma.coownerWorkItem.findMany({
        where: {
          companyId,
          ...(agentId ? { agentId } : {}),
          ...(status ? { status } : {}),
        },
        orderBy: { id: 'desc' },
        take: 60,
        include: { agent: { select: { id: true, name: true, role: true } } },
      }),
      companyPauseState(companyId),
    ]);
    return NextResponse.json({
      success: true,
      data: rows.map((row) => ({
        ...row,
        displayStatus: displayWorkStatus({
          status: row.status,
          evidence: row.evidence,
          paused: pause.emergencyPaused || !pause.autonomousEnabled,
        }),
      })),
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
