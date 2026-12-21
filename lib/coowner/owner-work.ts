import prisma from '@/lib/prisma';
import { CoownerScopeError, requireCompanyId } from './scope';
import { canTransition, isOpenWorkStatus } from './work-status';
import { transitionWorkItem } from './work-items';

const PRIORITIES = new Set(['low', 'medium', 'high', 'critical']);

export async function ownerControlWork(input: {
  companyId: number;
  workId: number;
  action: string;
  priority?: string;
  agentId?: number;
  note?: string;
}) {
  const companyId = requireCompanyId(input.companyId);
  const item = await prisma.coownerWorkItem.findFirst({
    where: { id: input.workId, companyId },
  });
  if (!item) throw new CoownerScopeError('Work item not found in this company', 404);

  if (input.action === 'priority') {
    if (!isOpenWorkStatus(item.status) && item.status !== 'failed') {
      throw new CoownerScopeError('Priority can only change while the work is still open', 400);
    }
    const priority = String(input.priority || '');
    if (!PRIORITIES.has(priority)) throw new CoownerScopeError('Choose low, medium, high or critical', 400);
    return prisma.coownerWorkItem.update({
      where: { id: item.id },
      data: { priority, decisionNote: `Owner set priority to ${priority}` },
    });
  }

  if (input.action === 'takeover') {
    const agentId = Number(input.agentId);
    const agent = await prisma.coownerAgent.findFirst({
      where: { id: agentId, companyId, status: { in: ['active', 'paused'] } },
      select: { id: true, name: true },
    });
    if (!agent) throw new CoownerScopeError('Choose an agent in this company', 400);
    if (!isOpenWorkStatus(item.status) && item.status !== 'failed') {
      throw new CoownerScopeError('This work can no longer be taken over', 400);
    }
    if (item.status !== 'pending' && item.status !== 'waiting_approval') {
      await transitionWorkItem(companyId, item.id, 'pending', {
        decisionNote: `Owner took over and assigned this to ${agent.name}`,
        evidence: { executed: false, reason: 'owner_takeover' },
      });
    }
    return prisma.coownerWorkItem.update({
      where: { id: item.id },
      data: {
        agentId: agent.id,
        decisionNote: `Owner took over and assigned this to ${agent.name}`,
        evidence: item.status === 'waiting_approval' ? item.evidence ?? undefined : { executed: false, reason: 'owner_takeover' },
      },
    });
  }

  if (input.action === 'stop') {
    if (!['planning', 'in_progress', 'waiting_collab', 'waiting_approval'].includes(item.status)) {
      throw new CoownerScopeError('Only current work can be stopped', 400);
    }
    return transitionWorkItem(companyId, item.id, 'pending', {
      decisionNote: 'Owner stopped the current work. It will wait for review.',
      outcome: 'Stopped by the owner. No further automatic action.',
      evidence: { executed: false, reason: 'owner_stopped' },
    });
  }

  if (input.action === 'cancel') {
    if (!canTransition(item.status, 'cancelled')) {
      throw new CoownerScopeError('This work can no longer be cancelled', 400);
    }
    return transitionWorkItem(companyId, item.id, 'cancelled', {
      decisionNote: input.note || 'Cancelled by the owner',
      outcome: 'Cancelled by the owner',
    });
  }

  if (input.action === 'resolve') {
    if (item.status !== 'failed' && item.status !== 'waiting_approval' && item.status !== 'in_progress') {
      throw new CoownerScopeError('Only blocked or failed work can be resolved here', 400);
    }
    if (item.status === 'failed' || item.status === 'waiting_approval') {
      return transitionWorkItem(companyId, item.id, 'completed', {
        decisionNote: input.note || 'Owner reviewed and resolved this work',
        outcome: 'Resolved by the owner',
        evidence: { verified: true, reason: 'owner_resolved' },
      });
    }
    return transitionWorkItem(companyId, item.id, 'completed', {
      decisionNote: input.note || 'Owner reviewed and resolved this work',
      outcome: 'Resolved by the owner',
      evidence: { verified: true, reason: 'owner_resolved' },
    });
  }

  throw new CoownerScopeError('Unknown work action', 400);
}
