import { TaskStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { jobEligibleForAutoAssign, planUnassignedAction } from './assignment-plan';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { startOfCompanyLocalDay } from './time';
import { executeTool } from './execute-tool';
import { logExecution } from './execution-log';
import { blockedCleanerIds, chooseCleaner } from './memory-rules';
import { listActiveMemories } from './memory-store';
import { enqueueNotice, flushCompanyNotices } from './notices';
import { companyPauseState } from './pause';
import { createPrismaRuntime } from './prisma-runtime';
import { requireCompanyId } from './scope';
import { pickRoleAgent, requestPermittedAction } from './shift';
import type { CoownerActor } from './types';

const DONE = new Set<string>([TaskStatus.COMPLETED, TaskStatus.APPROVED, TaskStatus.ARCHIVED]);

async function companyActor(companyId: number): Promise<CoownerActor | null> {
  const user = await prisma.user.findFirst({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    orderBy: { id: 'asc' },
    select: { id: true, role: true },
  });
  if (!user) return null;
  return { userId: user.id, role: String(user.role), companyId };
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
      status: { notIn: [TaskStatus.COMPLETED, TaskStatus.APPROVED, TaskStatus.ARCHIVED] },
      scheduledDate: { gte: startOfCompanyLocalDay(guardrails.timezone) },
    },
    select: { id: true, scheduledDate: true },
    take: 40,
    orderBy: { id: 'asc' },
  });
  const eligible = tasks.filter((task) => jobEligibleForAutoAssign(task.scheduledDate, guardrails.timezone));
  let acted = 0;
  for (const task of eligible) {
    if (acted >= 8) break;
    const result = await handleUnassignedTask(scoped, task.id);
    if (result && result.status !== 'skip') acted += 1;
  }
  return { checked: eligible.length };
}

async function handleUnassignedTask(companyId: number, taskId: number) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, companyId },
    select: { id: true, title: true, assignedUserId: true, status: true, propertyId: true, scheduledDate: true },
  });
  if (!task || DONE.has(task.status)) return { status: 'skip' as const };

  const pause = await companyPauseState(companyId);
  const guardrails = await getOrCreateCompanyGuardrails(companyId);
  if (!task.assignedUserId && !jobEligibleForAutoAssign(task.scheduledDate, guardrails.timezone)) {
    return { status: 'skip' as const };
  }
  const awayOff = !pause.autonomousEnabled;
  const agents = await prisma.coownerAgent.findMany({
    where: { companyId, status: 'active' },
    include: { permissions: true },
    orderBy: { id: 'asc' },
  });
  const agent =
    pickRoleAgent(agents, 'dispatcher') ||
    agents.find((row) => row.permissions.find((perm) => perm.capability === 'scheduling.assign')?.mode !== 'off') ||
    null;
  if (!agent) return { status: 'skip' as const };

  const mode = agent.permissions.find((row) => row.capability === 'scheduling.assign')?.mode || 'off';
  const backgroundMode = agent.permissions.find((row) => row.capability === 'background.execute')?.mode || 'off';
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
  await flushCompanyNotices(companyId);
  return { status: outcome.status };
}
