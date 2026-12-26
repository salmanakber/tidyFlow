import { TaskStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { combinePermissionModes, jobEligibleForAutoAssign, planUnassignedAction } from './assignment-plan';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { startOfCompanyLocalDay } from './time';
import { executeTool } from './execute-tool';
import { verifyKindForWork } from './followup-rules';
import { logExecution } from './execution-log';
import { blockedCleanerIds, chooseCleaner } from './memory-rules';
import { listActiveMemories } from './memory-store';
import { enqueueNotice, flushCompanyNotices } from './notices';
import { companyPauseState } from './pause';
import { createPrismaRuntime } from './prisma-runtime';
import { requireCompanyId } from './scope';
import { pickRoleAgent, requestPermittedAction } from './shift';
import type { CoownerActor } from './types';
import { transitionWorkItem, upsertWorkItem } from './work-items';
import { isOwnerStopped } from './work-status';

const DONE = new Set<string>([TaskStatus.COMPLETED, TaskStatus.APPROVED, TaskStatus.ARCHIVED, TaskStatus.DRAFT]);
const OPEN_ASSIGNMENT = ['pending', 'planning', 'in_progress', 'waiting_approval', 'waiting_collab', 'failed'];

async function companyActor(companyId: number): Promise<CoownerActor | null> {
  const user = await prisma.user.findFirst({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    orderBy: { id: 'asc' },
    select: { id: true, role: true },
  });
  if (!user) return null;
  return { userId: user.id, role: String(user.role), companyId };
}

async function assignmentWork(companyId: number, taskId: number) {
  return prisma.coownerWorkItem.findFirst({
    where: { companyId, kind: 'unassigned_soon', entityType: 'task', entityId: taskId },
    orderBy: { id: 'desc' },
    select: { id: true, status: true, evidence: true },
  });
}

function assignmentWorkBlocked(item: { status: string; evidence: unknown } | null): boolean {
  if (!item) return false;
  if (item.status === 'cancelled') return true;
  return isOwnerStopped(item.evidence);
}

export async function reactToTaskChange(companyId: number, taskId: number) {
  const scoped = requireCompanyId(companyId);
  try {
    await handleUnassignedTask(scoped, taskId);
  } catch (error) {
    await logExecution({
      companyId: scoped,
      event: 'task_react_failed',
      detail: { taskId, message: error instanceof Error ? error.message : 'Task reaction failed' },
    }).catch(() => undefined);
  }
}

export async function sweepUnassignedJobs(companyId: number) {
  const scoped = requireCompanyId(companyId);
  const guardrails = await getOrCreateCompanyGuardrails(scoped);
  const tasks = await prisma.task.findMany({
    where: {
      companyId: scoped,
      assignedUserId: null,
      status: { notIn: [TaskStatus.COMPLETED, TaskStatus.APPROVED, TaskStatus.ARCHIVED, TaskStatus.DRAFT] },
      scheduledDate: { gte: startOfCompanyLocalDay(guardrails.timezone) },
    },
    select: { id: true, scheduledDate: true },
    take: 120,
    orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
  });
  const eligible = tasks.filter((task) => jobEligibleForAutoAssign(task.scheduledDate, guardrails.timezone));
  const openItems = eligible.length
    ? await prisma.coownerWorkItem.findMany({
        where: {
          companyId: scoped,
          kind: 'unassigned_soon',
          entityType: 'task',
          entityId: { in: eligible.map((task) => task.id) },
          status: { in: OPEN_ASSIGNMENT },
        },
        select: { entityId: true, status: true, evidence: true },
      })
    : [];
  const blocked = new Set(
    openItems.filter((item) => assignmentWorkBlocked(item) || item.status === 'waiting_approval').map((item) => item.entityId)
  );
  let acted = 0;
  let checked = 0;
  for (const task of eligible) {
    if (acted >= 8) break;
    if (blocked.has(task.id)) continue;
    checked += 1;
    const result = await handleUnassignedTask(scoped, task.id);
    if (result && result.status !== 'skip') acted += 1;
  }
  return { checked };
}

async function recordAssignmentWork(input: {
  companyId: number;
  agentId: number;
  task: { id: number; title: string };
  outcome: { status: string; actionId?: number; approvalId?: number };
  cleanerId: number | null;
}) {
  const saved = await upsertWorkItem({
    companyId: input.companyId,
    agentId: input.agentId,
    kind: 'unassigned_soon',
    title: `${input.task.title} is unassigned`,
    description: `Job ${input.task.id} has no cleaner.`,
    reason: `Background assignment for job ${input.task.id}`,
    entityType: 'task',
    entityId: input.task.id,
    dedupeKey: `attention:unassigned_soon:task:${input.task.id}`,
    source: 'rule',
  });
  const item = saved.item;
  if (item.status === 'cancelled' || isOwnerStopped(item.evidence) || item.status === 'completed') return;
  if (item.status === 'pending') {
    await transitionWorkItem(input.companyId, item.id, 'planning', {
      decisionNote: 'Background assignment is checking this job',
    });
  }
  const current = await prisma.coownerWorkItem.findFirst({
    where: { id: item.id, companyId: input.companyId },
    select: { status: true },
  });
  if (!current) return;
  const plan = { cleanerId: input.cleanerId, actionId: input.outcome.actionId || null, approvalId: input.outcome.approvalId || null };
  if (input.outcome.status === 'waiting') {
    if (current.status === 'planning' || current.status === 'in_progress') {
      await transitionWorkItem(input.companyId, item.id, 'waiting_approval', {
        decisionNote: 'The assignment needs owner approval before it can run',
        outcome: 'Waiting for the owner. Nothing has been changed yet.',
        approvalRequired: true,
        plan,
        verifyKind: 'approval',
        verifyAfter: new Date(Date.now() + 60 * 60 * 1000),
      });
    }
    return;
  }
  if (input.outcome.status === 'executed') {
    if (current.status === 'planning' || current.status === 'pending' || current.status === 'failed') {
      if (current.status === 'pending' || current.status === 'failed') {
        await transitionWorkItem(input.companyId, item.id, 'planning', { decisionNote: 'Retrying the assignment' });
      }
      await transitionWorkItem(input.companyId, item.id, 'in_progress', {
        decisionNote: 'The assignment ran. The agent will verify the result.',
        outcome: 'Action attempted. Completion depends on the follow-up check.',
        plan,
        evidence: { executed: true, actionId: input.outcome.actionId || null },
        verifyKind: verifyKindForWork('unassigned_soon'),
        verifyAfter: new Date(Date.now() + 45 * 60 * 1000),
      });
    } else if (current.status === 'in_progress') {
      await prisma.coownerWorkItem.update({
        where: { id: item.id },
        data: {
          plan,
          verifyKind: verifyKindForWork('unassigned_soon'),
          verifyAfter: new Date(Date.now() + 45 * 60 * 1000),
          evidence: { executed: true, actionId: input.outcome.actionId || null },
        },
      });
    }
    return;
  }
  if ((input.outcome.status === 'failed' || input.outcome.status === 'denied') && (current.status === 'planning' || current.status === 'in_progress' || current.status === 'pending')) {
    if (current.status === 'pending') {
      await transitionWorkItem(input.companyId, item.id, 'planning', { decisionNote: 'The assignment could not run' });
    }
    await transitionWorkItem(input.companyId, item.id, 'failed', {
      lastError: input.outcome.status === 'denied' ? 'The assignment was denied' : 'The assignment failed',
      decisionNote: 'The assignment did not complete',
      outcome: 'No assignment was made',
    });
  }
}

async function handleUnassignedTask(companyId: number, taskId: number) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, companyId },
    select: { id: true, title: true, assignedUserId: true, status: true, propertyId: true, scheduledDate: true },
  });
  if (!task || DONE.has(task.status)) return { status: 'skip' as const };

  const existingWork = await assignmentWork(companyId, task.id);
  if (assignmentWorkBlocked(existingWork)) return { status: 'skip' as const };
  if (existingWork?.status === 'waiting_approval') return { status: 'skip' as const };

  const pause = await companyPauseState(companyId);
  const guardrails = await getOrCreateCompanyGuardrails(companyId);
  if (!task.assignedUserId && !jobEligibleForAutoAssign(task.scheduledDate, guardrails.timezone)) {
    return { status: 'skip' as const };
  }
  const awayOff = !pause.autonomousEnabled;
  const agents = await prisma.coownerAgent.findMany({
    where: { companyId, status: 'active', name: { not: 'TidyFlow MCP' } },
    include: { permissions: true },
    orderBy: { id: 'asc' },
  });
  const agent =
    pickRoleAgent(agents, 'dispatcher') ||
    agents.find((row) => row.permissions.find((perm) => perm.capability === 'scheduling.assign')?.mode !== 'off') ||
    null;
  if (!agent) return { status: 'skip' as const };

  const assignMode = agent.permissions.find((row) => row.capability === 'scheduling.assign')?.mode || 'off';
  const backgroundMode = agent.permissions.find((row) => row.capability === 'background.execute')?.mode || 'off';
  const mode = combinePermissionModes(backgroundMode, assignMode);
  const actor = await companyActor(companyId);
  if (!actor) return { status: 'skip' as const };

  const runtime = createPrismaRuntime();
  let cleanerId: number | null = null;
  let recommendations: Array<{ userId?: number; name?: string }> = [];
  if (
    !task.assignedUserId &&
    !pause.emergencyPaused &&
    !awayOff &&
    backgroundMode !== 'off' &&
    (mode === 'auto' || mode === 'ask')
  ) {
    const recs = await executeTool({
      runtime,
      actor,
      agentId: agent.id,
      toolName: 'recommend_cleaners',
      args: { taskId: task.id },
      reason: 'Background assignment plan',
    });
    recommendations = ((recs.result as { data?: { recommendations?: Array<{ userId?: number; name?: string }> } })?.data?.recommendations || []);
    const memories = await listActiveMemories(companyId, agent.role);
    cleanerId = chooseCleaner(recommendations, blockedCleanerIds(memories, task.propertyId));
  }

  const plan = planUnassignedAction({
    paused: pause.emergencyPaused || awayOff || backgroundMode === 'off',
    mode,
    cleanerId,
    alreadyAssigned: Boolean(task.assignedUserId),
  });

  if (plan === 'skip') return { status: 'skip' as const };

  if (plan === 'paused') {
    await enqueueNotice({
      companyId,
      kind: 'finding',
      priority: 'normal',
      dedupeKey: `unassigned-paused:task:${task.id}`,
      title: `${task.title} is unassigned`,
      body: pause.emergencyPaused
        ? 'The job is unassigned. The AI Workforce is paused, so no assignment was made.'
        : awayOff
          ? 'The job is unassigned. Work while you are away is off, so no assignment was made.'
          : `${agent.name} can watch this job, but background work is off, so no assignment was made.`,
      entityType: 'task',
      entityId: task.id,
    });
    await flushCompanyNotices(companyId);
    return { status: 'paused' as const };
  }

  if (plan === 'alert') {
    const reason =
      mode === 'off'
        ? `${agent.name} is not allowed to assign jobs. ${task.title} still needs a cleaner.`
        : `No suitable cleaner is free for ${task.title}.`;
    await enqueueNotice({
      companyId,
      kind: 'finding',
      priority: 'high',
      dedupeKey: `unassigned-alert:task:${task.id}`,
      title: `${task.title} needs a cleaner`,
      body: reason,
      entityType: 'task',
      entityId: task.id,
    });
    await flushCompanyNotices(companyId);
    await logExecution({
      companyId,
      event: 'unassigned_alert',
      detail: { taskId: task.id, reason, mode },
    });
    return { status: 'alert' as const, reason };
  }

  const latest = await prisma.task.findFirst({
    where: { id: task.id, companyId },
    select: { assignedUserId: true },
  });
  if (latest?.assignedUserId) return { status: 'skip' as const };

  const outcome = await requestPermittedAction({
    companyId,
    agentId: agent.id,
    actor,
    toolName: 'assign_cleaner',
    args: { taskId: task.id, cleanerId },
    reason: `Background work: assign job ${task.id}`,
    permissionMode: mode,
    quiet: false,
    entityId: task.id,
  });

  if (outcome.status === 'executed') {
    await enqueueNotice({
      companyId,
      kind: 'action',
      priority: 'normal',
      dedupeKey: `assigned:task:${task.id}`,
      title: `${task.title} was assigned`,
      body: `${agent.name} assigned a cleaner to ${task.title}.`,
      entityType: 'task',
      entityId: task.id,
    });
  } else if (outcome.status === 'waiting') {
    const recommended = recommendations.find((row) => Number(row.userId) === cleanerId);
    await enqueueNotice({
      companyId,
      kind: 'approval',
      priority: 'high',
      dedupeKey: `assign-approval:task:${task.id}`,
      title: `${task.title} needs your approval`,
      body: `${agent.name} recommends ${recommended?.name || 'the best available cleaner'} for ${task.title}. Confirm to assign.`,
      entityType: 'task',
      entityId: task.id,
    });
  } else {
    await logExecution({
      companyId,
      event: 'assign_skipped',
      detail: { taskId: task.id, status: outcome.status },
    });
  }
  await recordAssignmentWork({ companyId, agentId: agent.id, task, outcome, cleanerId }).catch(async (error) => {
    await logExecution({
      companyId,
      event: 'assignment_work_record_failed',
      detail: { taskId: task.id, message: error instanceof Error ? error.message : 'Could not record assignment work' },
    }).catch(() => undefined);
  });
  await flushCompanyNotices(companyId);
  return { status: outcome.status };
}
