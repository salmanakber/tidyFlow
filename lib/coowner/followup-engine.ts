import prisma from '@/lib/prisma';
import { canRetryFollowup, verifyOutcome } from './followup-rules';
import { enqueueNotice } from './notices';
import { requireCompanyId } from './scope';
import { transitionWorkItem } from './work-items';
import { upsertMemory } from './memory-store';

async function loadTask(companyId: number, taskId: number) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, companyId },
    select: {
      id: true,
      status: true,
      assignedUserId: true,
      startedAt: true,
      photos: { select: { id: true } },
      taskAssignments: { select: { startedAt: true } },
    },
  });
  if (!task) return null;
  return {
    assignedUserId: task.assignedUserId,
    startedAt: task.startedAt,
    assignmentStartedAt: task.taskAssignments.find((row) => row.startedAt)?.startedAt || null,
    photoCount: task.photos.length,
    status: task.status,
  };
}

export async function resumeApprovedWork(companyId: number) {
  const scoped = requireCompanyId(companyId);
  const waiting = await prisma.coownerWorkItem.findMany({
    where: { companyId: scoped, status: 'waiting_approval' },
    take: 20,
  });
  let resumed = 0;
  for (const item of waiting) {
    const plan = (item.plan || {}) as { actionId?: number; approvalId?: number };
    const recent = plan.actionId
      ? await prisma.coownerAction.findFirst({
          where: { id: plan.actionId, companyId: scoped },
        })
      : null;
    if (!recent) continue;
    if (plan.approvalId) {
      const approval = await prisma.coownerApproval.findFirst({
        where: { id: plan.approvalId, companyId: scoped, actionId: recent.id },
        select: { status: true },
      });
      if (!approval) continue;
      if (approval.status === 'pending') continue;
      if (approval.status === 'expired') {
        await transitionWorkItem(scoped, item.id, 'failed', {
          outcome: 'The approval expired before it was used.',
          decisionNote: 'Approval expired',
        });
        resumed += 1;
        continue;
      }
    }
    if (recent.status === 'declined') {
      await transitionWorkItem(scoped, item.id, 'cancelled', {
        outcome: 'The owner declined the action.',
        decisionNote: 'Approval declined',
      });
      resumed += 1;
      continue;
    }
    if (recent.status === 'executed' || recent.status === 'approved') {
      await transitionWorkItem(scoped, item.id, 'in_progress', {
        outcome: 'The approved action ran. The agent will verify the result.',
        decisionNote: 'Owner approved the action',
        evidence: { executed: true, actionId: recent.id, approvalId: plan.approvalId || null },
        verifyKind: item.verifyKind === 'approval' ? (item.kind === 'unassigned_soon' ? 'assignment' : item.verifyKind) : item.verifyKind,
        verifyAfter: new Date(Date.now() + 45 * 60 * 1000),
      });
      resumed += 1;
    }
  }
  return resumed;
}

export async function processDueVerifications(companyId: number, now = new Date()) {
  const scoped = requireCompanyId(companyId);
  const due = await prisma.coownerWorkItem.findMany({
    where: {
      companyId: scoped,
      status: { in: ['in_progress', 'waiting_approval'] },
      verifyAfter: { lte: now },
      verifyKind: { not: null },
    },
    take: 30,
  });

  let resolved = 0;
  let retried = 0;
  for (const item of due) {
    const task = item.entityType === 'task' && item.entityId ? await loadTask(scoped, item.entityId) : null;
    const invoice =
      item.entityType === 'invoice' && item.entityId
        ? await prisma.clientInvoice.findFirst({
            where: { id: item.entityId, companyId: scoped },
            select: { status: true },
          })
        : null;
    const complaintOpen =
      item.entityType === 'note' && item.entityId
        ? Boolean(
            await prisma.note.findFirst({
              where: {
                id: item.entityId,
                status: { in: ['OPEN', 'IN_PROGRESS'] },
                OR: [{ task: { companyId: scoped } }, { property: { companyId: scoped } }],
              },
              select: { id: true },
            })
          )
        : null;
    const planApprovalId = Number((item.plan as { approvalId?: number } | null)?.approvalId || 0) || null;
    const approval =
      item.verifyKind === 'approval' && (planApprovalId || item.entityId)
        ? await prisma.coownerApproval.findFirst({
            where: { id: planApprovalId || item.entityId || 0, companyId: scoped },
            select: { status: true },
          })
        : null;

    let staffingResolved: boolean | null = null;
    if (item.verifyKind === 'staffing') {
      const open = await prisma.coownerAttentionItem.count({
        where: { companyId: scoped, kind: 'staffing_gap', status: { in: ['open', 'acked'] } },
      });
      staffingResolved = open === 0;
    }

    const plan = (item.plan || {}) as { cleanerId?: number };
    const outcome = verifyOutcome({
      kind: item.verifyKind || '',
      task,
      invoiceStatus: invoice?.status,
      complaintOpen,
      staffingResolved,
      approvalStatus: approval?.status,
      expectedCleanerId: plan.cleanerId || null,
    });

    if (outcome.resolved) {
      await transitionWorkItem(scoped, item.id, 'completed', {
        outcome: outcome.detail,
        decisionNote: 'Verified after the action',
        evidence: { verified: true, detail: outcome.detail },
        verifyAfter: null,
      });
      await upsertMemory({
        companyId: scoped,
        agentId: item.agentId,
        kind: 'action_outcome',
        key: `work:${item.id}`,
        content: `${item.title}: ${outcome.detail}`,
        source: 'followup',
        expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
      });
      resolved += 1;
      continue;
    }

    if (item.status === 'waiting_approval') {
      await prisma.coownerWorkItem.update({
        where: { id: item.id },
        data: { verifyAfter: new Date(now.getTime() + 60 * 60 * 1000), decisionNote: outcome.detail },
      });
      continue;
    }

    if (canRetryFollowup(item.attempts)) {
      await transitionWorkItem(scoped, item.id, 'pending', {
        outcome: outcome.detail,
        decisionNote: 'Verification failed. The agent will try again.',
        lastError: outcome.detail,
        attempts: item.attempts + 1,
        verifyAfter: null,
      });
      retried += 1;
      continue;
    }

    await transitionWorkItem(scoped, item.id, 'failed', {
      outcome: outcome.detail,
      decisionNote: 'The problem is still unresolved after follow-up.',
      lastError: outcome.detail,
      evidence: { verified: false, detail: outcome.detail },
    });
    await enqueueNotice({
      companyId: scoped,
      kind: 'unresolved',
      priority: item.priority === 'critical' || item.priority === 'high' ? 'high' : 'normal',
      dedupeKey: `unresolved:${item.id}`,
      title: `${item.title} is still unresolved`,
      body: outcome.detail,
      entityType: item.entityType,
      entityId: item.entityId,
    });
  }

  return { resolved, retried, checked: due.length };
}
