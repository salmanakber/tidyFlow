import prisma from '@/lib/prisma';
import { isInterruptedFailure } from './idempotency';

const EXECUTING_STALE_MS = 2 * 60 * 1000;

async function alreadyApplied(action: {
  companyId: number;
  toolName: string;
  args: unknown;
}): Promise<boolean> {
  const args = (action.args && typeof action.args === 'object' ? action.args : {}) as Record<string, unknown>;
  if (action.toolName === 'assign_cleaner') {
    const task = await prisma.task.findFirst({
      where: { id: Number(args.taskId), companyId: action.companyId },
      select: { assignedUserId: true },
    });
    return Boolean(task && task.assignedUserId === Number(args.cleanerId));
  }
  if (action.toolName === 'send_message_to_cleaner') {
    const since = new Date(Date.now() - 30 * 60 * 1000);
    const message = String(args.message || '');
    if (args.taskId) {
      const row = await prisma.chatMessage.findFirst({
        where: {
          taskId: Number(args.taskId),
          message,
          createdAt: { gte: since },
        },
        select: { id: true },
      });
      if (row) return true;
    }
    const notice = await prisma.notification.findFirst({
      where: {
        userId: Number(args.cleanerId),
        type: 'coowner_message',
        message,
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    return Boolean(notice);
  }
  if (action.toolName === 'update_supply') {
    const supply = await prisma.supplyItem.findFirst({
      where: { id: Number(args.supplyId), companyId: action.companyId },
      select: { currentStock: true, minStock: true, name: true },
    });
    if (!supply) return false;
    if (args.currentStock != null && supply.currentStock !== Number(args.currentStock)) return false;
    if (args.minStock != null && supply.minStock !== Number(args.minStock)) return false;
    if (args.name && supply.name !== String(args.name)) return false;
    return args.currentStock != null || args.minStock != null || Boolean(args.name);
  }
  return false;
}

export async function recoverInterruptedActions(now = new Date()) {
  const cutoff = new Date(now.getTime() - EXECUTING_STALE_MS);
  const rows = await prisma.coownerAction.findMany({
    where: { status: 'executing', updatedAt: { lte: cutoff } },
    take: 40,
    orderBy: { id: 'asc' },
  });
  let recovered = 0;
  for (const action of rows) {
    const applied = await alreadyApplied(action).catch(() => false);
    await prisma.coownerAction.update({
      where: { id: action.id },
      data: applied
        ? {
            status: 'executed',
            resultSummary: action.resultSummary || 'Reconciled after an interrupted action. The original result was already in place.',
          }
        : {
            status: 'failed',
            resultSummary: 'Interrupted after the action started. Review before retrying so the same change is not sent twice.',
          },
    });
    recovered += 1;
  }
  return recovered;
}

export async function expirePendingApprovals(now = new Date()) {
  const due = await prisma.coownerApproval.findMany({
    where: {
      status: 'pending',
      OR: [{ expiresAt: { lte: now } }, { expiresAt: null, createdAt: { lte: new Date(now.getTime() - 48 * 60 * 60 * 1000) } }],
    },
    take: 50,
    select: { id: true, actionId: true, companyId: true },
  });
  for (const row of due) {
    await prisma.coownerApproval.update({
      where: { id: row.id },
      data: { status: 'expired', decidedAt: now },
    });
    await prisma.coownerAction.updateMany({
      where: { id: row.actionId, companyId: row.companyId, status: { in: ['awaiting_approval', 'proposed', 'approved'] } },
      data: { status: 'failed', resultSummary: 'The approval expired before it was used' },
    });
  }
  return due.length;
}

export { isInterruptedFailure };
