import prisma from '@/lib/prisma';
import { getRoleTemplate } from './roles';
import { requireCompanyId } from './scope';

export type OpeningReportInput = {
  agentName: string;
  role: string;
  completed: string[];
  pending: string[];
  blockers: string[];
  approvals: string[];
  recommendations: string[];
};

export function formatOpeningReport(input: OpeningReportInput): string {
  const role = getRoleTemplate(input.role).label;
  const parts = [`${input.agentName}, ${role}.`];
  if (input.completed.length) parts.push(`Completed: ${input.completed.slice(0, 3).join('; ')}.`);
  else parts.push('I have no new completed actions since the last meeting.');
  if (input.pending.length) parts.push(`Still open: ${input.pending.slice(0, 3).join('; ')}.`);
  if (input.blockers.length) parts.push(`Needs attention: ${input.blockers.slice(0, 2).join('; ')}.`);
  if (input.approvals.length) parts.push(`Waiting for you: ${input.approvals.slice(0, 2).join('; ')}.`);
  if (input.recommendations.length) parts.push(`I recommend: ${input.recommendations.slice(0, 2).join('; ')}.`);
  return parts.join(' ');
}

export function coordinatorOpenLine(agentName: string, role: string): string {
  return `${agentName}, ${getRoleTemplate(role).label}, opening the meeting. Each teammate will report real work since the last meeting, then we will take your questions.`;
}

export async function meetingReportSince(companyId: number, meetingId: number): Promise<Date> {
  const previous = await prisma.coownerMeeting.findFirst({
    where: { companyId: requireCompanyId(companyId), status: 'ended', id: { not: meetingId } },
    orderBy: { endedAt: 'desc' },
    select: { endedAt: true },
  });
  return previous?.endedAt || new Date(Date.now() - 24 * 60 * 60 * 1000);
}

export async function buildAgentOpeningReport(input: {
  companyId: number;
  meetingId: number;
  agentId: number;
  agentName: string;
  role: string;
}): Promise<string> {
  const companyId = requireCompanyId(input.companyId);
  const since = await meetingReportSince(companyId, input.meetingId);
  const [actions, approvals, attention, work] = await Promise.all([
    prisma.coownerAction.findMany({
      where: {
        companyId,
        agentId: input.agentId,
        createdAt: { gte: since },
        status: { in: ['executed', 'failed'] },
        riskTier: { not: 'read' },
      },
      orderBy: { id: 'desc' },
      take: 8,
      select: { toolName: true, resultSummary: true, status: true },
    }),
    prisma.coownerApproval.findMany({
      where: { companyId, agentId: input.agentId, status: 'pending' },
      include: { action: { select: { toolName: true, reason: true } } },
      take: 4,
    }),
    prisma.coownerAttentionItem.findMany({
      where: { companyId, agentId: input.agentId, status: 'open' },
      orderBy: { id: 'desc' },
      take: 6,
      select: { title: true, severity: true },
    }),
    prisma.coownerWorkItem.findMany({
      where: { companyId, agentId: input.agentId, status: { in: ['pending', 'in_progress', 'waiting_approval', 'failed', 'completed'] } },
      orderBy: { id: 'desc' },
      take: 8,
      select: { title: true, status: true, outcome: true },
    }),
  ]);

  const completed = [
    ...actions.filter((row) => row.status === 'executed').map((row) => row.resultSummary || row.toolName),
    ...work.filter((row) => row.status === 'completed').map((row) => row.outcome || row.title),
  ];
  const blockers = [
    ...actions.filter((row) => row.status === 'failed').map((row) => row.resultSummary || row.toolName),
    ...work.filter((row) => row.status === 'failed').map((row) => row.title),
    ...attention.filter((row) => row.severity === 'high').map((row) => row.title),
  ];
  const pending = [
    ...attention.filter((row) => row.severity !== 'high').map((row) => row.title),
    ...work.filter((row) => ['pending', 'in_progress', 'waiting_approval'].includes(row.status)).map((row) => row.title),
  ];
  const waiting = approvals.map((row) => row.action.reason || row.action.toolName);
  const recommendations = attention.slice(0, 2).map((row) => `review ${row.title}`);

  return formatOpeningReport({
    agentName: input.agentName,
    role: input.role,
    completed,
    pending,
    blockers,
    approvals: waiting,
    recommendations,
  });
}
