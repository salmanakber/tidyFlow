import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { getOrCreateCompanyGuardrails } from '@/lib/coowner/company-settings';
import { listActiveMeetingAgents, startMeeting } from '@/lib/coowner/meetings';
import { serializeAgent } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const [live, settings, agents, history] = await Promise.all([
      prisma.coownerMeeting.findFirst({
        where: { companyId: actor.companyId, hostUserId: actor.userId, status: 'live' },
        orderBy: { id: 'desc' },
      }),
      getOrCreateCompanyGuardrails(actor.companyId),
      listActiveMeetingAgents(actor.companyId),
      prisma.coownerMeeting.findMany({
        where: { companyId: actor.companyId, status: 'ended' },
        orderBy: { endedAt: 'desc' },
        take: 8,
        select: { id: true, title: true, summary: true, decisions: true, actionItems: true, endedAt: true, startedAt: true },
      }),
    ]);
    return NextResponse.json({
      success: true,
      data: {
        live,
        settings: {
          meetingEnabled: settings.meetingEnabled,
          meetingTime: settings.meetingTime,
          meetingNotifyEmail: settings.meetingNotifyEmail,
          meetingNotifySms: settings.meetingNotifySms,
          timezone: settings.timezone,
        },
        agents: agents.map(serializeAgent),
        history,
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const meeting = await startMeeting({
      companyId: actor.companyId,
      userId: actor.userId,
      kind: body.kind === 'scheduled' ? 'scheduled' : 'instant',
    });
    return NextResponse.json({ success: true, data: meeting }, { status: 201 });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
