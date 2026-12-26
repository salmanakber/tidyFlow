import prisma from '@/lib/prisma';
import { extractMeetingOutcomes } from './meeting-outcomes';
import { upsertMemory } from './memory-store';
import { pickRoleAgent } from './shift';
import { requireCompanyId } from './scope';
import { upsertWorkItem } from './work-items';

export async function recordMeetingOutcomes(companyId: number, meetingId: number) {
  const scoped = requireCompanyId(companyId);
  const meeting = await prisma.coownerMeeting.findFirst({
    where: { id: meetingId, companyId: scoped },
    include: { messages: { orderBy: { id: 'asc' } } },
  });
  if (!meeting) return null;

  const outcomes = extractMeetingOutcomes(meeting.messages);
  const saved = await prisma.coownerMeeting.update({
    where: { id: meeting.id },
    data: {
      summary: outcomes.summary,
      decisions: outcomes.decisions,
      actionItems: outcomes.actionItems,
    },
  });

  const agents = await prisma.coownerAgent.findMany({
    where: { companyId: scoped, status: 'active', name: { not: 'TidyFlow MCP' } },
    select: { id: true, role: true, status: true },
  });

  for (const decision of outcomes.decisions) {
    await upsertMemory({
      companyId: scoped,
      role: decision.role || null,
      kind: 'business_decision',
      key: `meeting:${meeting.id}:decision:${decision.text.slice(0, 40)}`,
      content: decision.text,
      source: 'meeting',
    });
  }

  for (const [index, item] of outcomes.actionItems.entries()) {
    const agent = pickRoleAgent(agents, item.role);
    await upsertWorkItem({
      companyId: scoped,
      agentId: agent?.id || null,
      kind: 'meeting_commitment',
      priority: 'high',
      title: item.title,
      description: item.title,
      reason: `Assigned during meeting ${meeting.id}`,
      dedupeKey: `meeting:${meeting.id}:action:${index}`,
      source: 'meeting',
      dueAt: item.dueHint === 'tomorrow' ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null,
    });
    await upsertMemory({
      companyId: scoped,
      agentId: agent?.id || null,
      role: item.role,
      kind: 'commitment',
      key: `meeting:${meeting.id}:action:${index}`,
      content: item.title,
      source: 'meeting',
    });
  }

  return saved;
}
