import prisma from '@/lib/prisma';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { enqueueNotice, flushCompanyNotices } from './notices';
import { requireCompanyId } from './scope';
import { companyLocalClock, isInQuietHours } from './time';

export async function notifyPendingApproval(companyId: number, approvalId: number): Promise<boolean> {
  const scoped = requireCompanyId(companyId);
  const approval = await prisma.coownerApproval.findFirst({
    where: { id: approvalId, companyId: scoped, status: 'pending' },
    include: {
      agent: { select: { name: true } },
      action: { select: { toolName: true, reason: true, resultSummary: true } },
    },
  });
  if (!approval || approval.notifiedAt) return false;

  const guardrails = await getOrCreateCompanyGuardrails(scoped);
  const clock = companyLocalClock(guardrails.timezone);
  if (isInQuietHours(clock.hhmm, guardrails.quietHoursStart, guardrails.quietHoursEnd)) {
    return false;
  }

  const title = `${approval.agent.name} needs your approval`;
  const why = approval.action.reason || approval.action.resultSummary || 'This action needs your confirmation.';
  const body = `${approval.agent.name} wants to run ${approval.action.toolName}. ${why}`;

  await enqueueNotice({
    companyId: scoped,
    kind: 'approval',
    priority: 'high',
    dedupeKey: `approval:${approval.id}`,
    title,
    body,
    entityType: 'approval',
    entityId: approval.id,
  });
  await flushCompanyNotices(scoped);
  const notice = await prisma.coownerNotice.findUnique({
    where: { companyId_dedupeKey: { companyId: scoped, dedupeKey: `approval:${approval.id}` } },
  });
  if (notice?.status !== 'delivered') return false;

  await prisma.coownerApproval.update({
    where: { id: approval.id },
    data: { notifiedAt: new Date() },
  });
  return true;
}

export async function flushApprovalNotices(companyId: number): Promise<number> {
  const pending = await prisma.coownerApproval.findMany({
    where: { companyId: requireCompanyId(companyId), status: 'pending', notifiedAt: null },
    select: { id: true },
    take: 20,
  });
  let sent = 0;
  for (const row of pending) {
    if (await notifyPendingApproval(companyId, row.id)) sent += 1;
  }
  return sent;
}
