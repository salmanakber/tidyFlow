import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { getOrCreateCompanyGuardrails } from '@/lib/coowner/company-settings';
import { warmMeetingDigests } from '@/lib/coowner/meeting-digest';
import { extractMeetingOutcomes } from '@/lib/coowner/meeting-outcomes';
import { listActiveMeetingAgents, startMeeting } from '@/lib/coowner/meetings';
import { serializeAgent } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const [live, settings, agents, history, host, attention] = await Promise.all([
      prisma.coownerMeeting.findFirst({
        where: { companyId: actor.companyId, hostUserId: actor.userId, status: 'live' },
        orderBy: { id: 'desc' },
      }),
      getOrCreateCompanyGuardrails(actor.companyId),
      listActiveMeetingAgents(actor.companyId),
      prisma.coownerMeeting.findMany({
        where: { companyId: actor.companyId, status: 'ended' },
        orderBy: { endedAt: 'desc' },
        take: 3,
        select: {
          id: true,
          title: true,
          summary: true,
          decisions: true,
          actionItems: true,
          endedAt: true,
          startedAt: true,
          messages: { select: { speakerKind: true, content: true, agent: { select: { name: true } } } },
        },
      }),
      prisma.user.findUnique({ where: { id: actor.userId }, select: { firstName: true } }),
      prisma.coownerAttentionItem.findMany({
        where: { companyId: actor.companyId, status: 'open' },
        orderBy: { id: 'desc' },
        take: 6,
        select: { id: true, title: true, severity: true },
      }),
    ]);
    if (live) warmMeetingDigests(actor, live.id);
    return NextResponse.json({
      success: true,
      data: {
        live,
        hostName: host?.firstName || null,
        attention,
        settings: {
          meetingEnabled: settings.meetingEnabled,
          meetingTime: settings.meetingTime,
          meetingNotifyEmail: settings.meetingNotifyEmail,
          meetingNotifySms: settings.meetingNotifySms,
          timezone: settings.timezone,
        },
        agents: agents.map(serializeAgent),
        history: history.map((row) => {
          const names = new Set<string>(['You']);
          for (const message of row.messages) {
            if (message.speakerKind === 'agent' && message.agent?.name) names.add(message.agent.name);
          }
          const durationSeconds =
            row.startedAt && row.endedAt ? Math.max(0, Math.round((row.endedAt.getTime() - row.startedAt.getTime()) / 1000)) : 0;
          const outcomes = row.summary ? null : extractMeetingOutcomes(row.messages);
          return {
            id: row.id,
            title: row.title,
            summary: row.summary || outcomes?.summary || 'Short check-in, no decisions',
            decisions: row.decisions || outcomes?.decisions || [],
            actionItems: row.actionItems || outcomes?.actionItems || [],
            endedAt: row.endedAt,
            startedAt: row.startedAt,
            durationSeconds,
            participants: [...names],
          };
        }),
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
    warmMeetingDigests(actor, meeting.id);
    return NextResponse.json({ success: true, data: meeting }, { status: 201 });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
