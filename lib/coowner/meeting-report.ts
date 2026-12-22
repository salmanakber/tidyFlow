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

export function groupCountedPhrases(items: string[]): string[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    const label = String(item || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    const current = counts.get(key);
    if (current) current.count += 1;
    else counts.set(key, { label, count: 1 });
  }
  return [...counts.values()].map((row) => {
    if (row.count < 2) return row.label;
    const unassigned = row.label.match(/^(.+?) is unassigned$/i);
    if (unassigned) return `${row.count} jobs named ${unassigned[1]} are unassigned`;
    return `${row.count} jobs share this status: ${row.label}`;
  });
}

export function coordinatorGreeting(ownerName?: string | null): string {
  const name = String(ownerName || '').trim();
  return name
    ? `Hi ${name}, good to see you. What would you like to check today?`
    : 'Hi, good to see you. What would you like to check today?';
}

export function formatOpeningReport(input: OpeningReportInput): string {
  const completed = groupCountedPhrases(input.completed);
  const pending = groupCountedPhrases(input.pending);
  const blockers = groupCountedPhrases(input.blockers);
  const approvals = groupCountedPhrases(input.approvals);
  const parts: string[] = [];
  if (completed.length) parts.push(`I completed ${completed.slice(0, 3).join('; ')}.`);
  else parts.push('I have no new completed actions since the last meeting.');
  if (pending.length) parts.push(`Still open: ${pending.slice(0, 3).join('; ')}.`);
  if (blockers.length) parts.push(`Needs attention: ${blockers.slice(0, 2).join('; ')}.`);
  if (approvals.length) parts.push(`Waiting for you: ${approvals.slice(0, 2).join('; ')}.`);
  return parts.join(' ');
}

export function coordinatorOpenLine(_agentName: string, _role: string): string {
  return coordinatorGreeting();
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
  const [actions, approvals] = await Promise.all([
    prisma.coownerAction.findMany({
      where: {
        companyId,
        agentId: input.agentId,
        createdAt: { gte: since },
        status: { in: ['executed', 'failed'] },
        riskTier: { not: 'read' },
      },
      orderBy: { id: 'desc' },
      take: 12,
      select: { toolName: true, resultSummary: true, status: true, reason: true },
    }),
    prisma.coownerApproval.findMany({
      where: { companyId, agentId: input.agentId, status: 'pending' },
      include: { action: { select: { toolName: true, reason: true } } },
      take: 4,
    }),
  ]);

  const completed = actions
    .filter((row) => row.status === 'executed')
    .map((row) => row.resultSummary || row.reason || row.toolName);
  const blockers = actions
    .filter((row) => row.status === 'failed')
    .map((row) => row.resultSummary || row.reason || row.toolName);
  const waiting = approvals.map((row) => row.action.reason || row.action.toolName);

  return formatOpeningReport({
    agentName: input.agentName,
    role: getRoleTemplate(input.role).label,
    completed,
    pending: [],
    blockers,
    approvals: waiting,
    recommendations: [],
  });
}
