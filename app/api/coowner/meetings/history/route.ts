import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { extractMeetingOutcomes } from '@/lib/coowner/meeting-outcomes';
import { pageParams } from '@/lib/coowner/needs-you';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const { page, pageSize, skip } = pageParams(request.nextUrl.searchParams, 8);
    const where = { companyId: actor.companyId, status: 'ended' as const };
    const [total, history] = await Promise.all([
      prisma.coownerMeeting.count({ where }),
      prisma.coownerMeeting.findMany({
        where,
        orderBy: { endedAt: 'desc' },
        skip,
        take: pageSize,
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
    ]);
    return NextResponse.json({
      success: true,
      data: {
        page,
        pageSize,
        total,
        items: history.map((row) => {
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
