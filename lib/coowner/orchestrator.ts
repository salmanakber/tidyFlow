import prisma from '@/lib/prisma';
import { combinePermissionModes, jobEligibleForAutoAssign } from './assignment-plan';
import { scanCompanyAlerts } from './alerts';
import { runCompanyAnalysis } from './analysis';
import { answerOpenCollaborations, requestCollaboration } from './collab-runtime';
import { getOrCreateCompanyGuardrails } from './company-settings';
import { executeTool } from './execute-tool';
import { logExecution } from './execution-log';
import { processDueVerifications, resumeApprovedWork } from './followup-engine';
import { verifyKindForWork } from './followup-rules';
import { blockedCleanerIds, chooseCleaner } from './memory-rules';
import { expireOldMemories, listActiveMemories, upsertMemory } from './memory-store';
import { enqueueNotice, flushCompanyNotices, remindPendingApprovals } from './notices';
import { companyPauseState } from './pause';
import { ensureMissingCapabilities } from './permissions';
import { createPrismaRuntime } from './prisma-runtime';
import { requireCompanyId } from './scope';
import { pickRoleAgent, requestPermittedAction, roleForAlertKind } from './shift';
import { companyLocalClock, isInQuietHours } from './time';
import type { CoownerActor } from './types';
import { normalizeDependsOn } from './work-deps';
import { isAutonomyPaused, isOwnerStopped } from './work-status';
import { transitionWorkItem, upsertWorkItem } from './work-items';

const CYCLE_BUDGET_MS = 45_000;
const MAX_WORK_PER_CYCLE = 8;

function overBudget(started: number) {
  return Date.now() - started > CYCLE_BUDGET_MS;
}

async function companyActor(companyId: number): Promise<CoownerActor | null> {
  const user = await prisma.user.findFirst({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    orderBy: { id: 'asc' },
    select: { id: true, role: true },
  });
  if (!user) return null;
  return { userId: user.id, role: String(user.role), companyId };
}

function permissionMode(
  agent: { permissions: Array<{ capability: string; mode: string }> } | null,
  capability: string
) {
  return agent?.permissions.find((row) => row.capability === capability)?.mode || 'off';
}

function backgroundActionMode(
  agent: { permissions: Array<{ capability: string; mode: string }> } | null,
  capability: string
) {
  return combinePermissionModes(permissionMode(agent, 'background.execute'), permissionMode(agent, capability));
}

async function promoteAttention(companyId: number, agents: Array<{ id: number; role: string; status: string }>) {
  const open = await prisma.coownerAttentionItem.findMany({
    where: { companyId, status: { in: ['open', 'acked'] } },
    orderBy: { id: 'asc' },
    take: 40,
  });
  let created = 0;
  for (const item of open) {
    const role = roleForAlertKind(item.kind);
    const agent = pickRoleAgent(agents, role);
    const saved = await upsertWorkItem({
      companyId,
      agentId: agent?.id || item.agentId || null,
      kind: item.kind,
      priority: item.severity === 'high' ? 'high' : item.severity,
      title: item.title,
      description: item.body,
      reason: item.body,
      entityType: item.entityType,
      entityId: item.entityId,
      dedupeKey: `attention:${item.dedupeKey}`,
      source: 'rule',
    });
    if (saved.created) created += 1;
  }
  return created;
}

async function waitForCollaboration(input: {
  companyId: number;
  agent: { id: number; role: string; permissions: Array<{ capability: string; mode: string }> };
  agents: Array<{ id: number; role: string; status: string; permissions: Array<{ capability: string; mode: string }> }>;
  item: { id: number; title: string; entityId: number | null };
  kind: string;
  question: string;
}) {
  const collab = await requestCollaboration({
    companyId: input.companyId,
    fromAgentId: input.agent.id,
    fromRole: input.agent.role,
    kind: input.kind,
    question: input.question,
    workItemId: input.item.id,
    correlationId: `work:${input.item.id}`,
    agents: input.agents,
  });
  if (collab?.status === 'pending') {
    await transitionWorkItem(input.companyId, input.item.id, 'waiting_collab', {
      decisionNote: 'Waiting for another department to answer',
      outcome: 'No action yet. Another agent is checking the facts.',
    });
    return true;
  }
  return false;
}

async function dependenciesReady(companyId: number, dependsOn: unknown) {
  const ids = normalizeDependsOn(dependsOn);
  if (!ids.length) return { ready: true, blocked: false };
  const rows = await prisma.coownerWorkItem.findMany({
    where: { companyId, id: { in: ids } },
    select: { id: true, status: true },
  });
  if (rows.length !== ids.length) return { ready: false, blocked: true };
  if (rows.some((row) => row.status === 'failed' || row.status === 'cancelled')) {
    return { ready: false, blocked: true };
  }
  return { ready: rows.every((row) => row.status === 'completed'), blocked: false };
}

async function executeWorkItem(input: {
  companyId: number;
  actor: CoownerActor;
  quiet: boolean;
  autonomous: boolean;
  followupWaitMinutes: number;
  agents: Array<{
    id: number;
    role: string;
    status: string;
    permissions: Array<{ capability: string; mode: string }>;
  }>;
  item: {
    id: number;
    agentId: number | null;
    kind: string;
    title: string;
    entityType: string | null;
    entityId: number | null;
    attempts: number;
    dependsOn?: unknown;
  };
}) {
  const current = await prisma.coownerWorkItem.findFirst({
    where: { id: input.item.id, companyId: input.companyId },
    select: { evidence: true },
  });
  if (isOwnerStopped(current?.evidence)) {
    await transitionWorkItem(input.companyId, input.item.id, 'pending', {
      decisionNote: 'Owner stopped this work. It is waiting for review.',
    }).catch(() => undefined);
    return;
  }

  const deps = await dependenciesReady(input.companyId, input.item.dependsOn);
  if (deps.blocked) {
    await transitionWorkItem(input.companyId, input.item.id, 'failed', {
      lastError: 'A required earlier task failed or is missing',
      decisionNote: 'This work cannot continue until its dependencies are valid',
    });
    return;
  }
  if (!deps.ready) {
    await transitionWorkItem(input.companyId, input.item.id, 'pending', {
      decisionNote: 'Waiting for an earlier task to finish',
    }).catch(() => undefined);
    return;
  }

  const agent = input.agents.find((row) => row.id === input.item.agentId) || pickRoleAgent(input.agents, roleForAlertKind(input.item.kind) || (input.item.kind === 'meeting_commitment' ? 'operations' : null));
  if (!agent) {
    await transitionWorkItem(input.companyId, input.item.id, 'failed', {
      lastError: 'No active agent owns this work',
      decisionNote: 'No responsible agent was available',
    });
    return;
  }

  await transitionWorkItem(input.companyId, input.item.id, 'planning', {
    decisionNote: `${agent.role} is reviewing the work`,
  });

  const backgroundMode = permissionMode(agent, 'background.execute');
  if (!input.autonomous || backgroundMode === 'off') {
    await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
      decisionNote: 'Recorded for the owner. Autonomous execution is paused.',
      outcome: 'Recommendation only. No action was taken.',
      evidence: { executed: false, reason: 'autonomy_paused' },
    });
    await enqueueNotice({
      companyId: input.companyId,
      kind: 'finding',
      priority: 'normal',
      dedupeKey: `finding:${input.item.id}`,
      title: input.item.title,
      body: 'The agent recorded this and is waiting because autonomous execution is paused.',
      entityType: input.item.entityType,
      entityId: input.item.entityId,
    });
    return;
  }

  if (input.item.kind === 'unassigned_soon' && input.item.entityId) {
    const current = await prisma.task.findFirst({
      where: { id: input.item.entityId, companyId: input.companyId },
      select: { assignedUserId: true, scheduledDate: true },
    });
    if (current?.assignedUserId) {
      await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
        decisionNote: 'The job already has a cleaner',
      });
      await transitionWorkItem(input.companyId, input.item.id, 'completed', {
        decisionNote: 'The job already has a cleaner',
        outcome: 'No assignment was needed',
      });
      return;
    }
    const guardrails = await getOrCreateCompanyGuardrails(input.companyId);
    if (!jobEligibleForAutoAssign(current?.scheduledDate, guardrails.timezone)) {
      await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
        decisionNote: 'Past-dated or undated jobs are not auto-assigned',
      });
      await transitionWorkItem(input.companyId, input.item.id, 'completed', {
        decisionNote: 'Past-dated or undated jobs are not auto-assigned',
        outcome: 'No assignment was made',
      });
      return;
    }
    if (
      await waitForCollaboration({
        companyId: input.companyId,
        agent,
        agents: input.agents,
        item: input.item,
        kind: 'staffing',
        question: `Can staffing support assignment of job ${input.item.entityId}?`,
      })
    ) {
      return;
    }
    const runtime = createPrismaRuntime();
    const recs = await executeTool({
      runtime,
      actor: input.actor,
      agentId: agent.id,
      toolName: 'recommend_cleaners',
      args: { taskId: input.item.entityId },
      reason: 'Background assignment plan',
    });
    const recommendations = ((recs.result as { data?: { recommendations?: Array<{ userId?: number }> } })?.data?.recommendations || []);
    const task = await prisma.task.findFirst({
      where: { id: input.item.entityId, companyId: input.companyId },
      select: { propertyId: true },
    });
    const memories = await listActiveMemories(input.companyId, agent.role);
    const cleanerId = chooseCleaner(recommendations, blockedCleanerIds(memories, task?.propertyId));
    if (!cleanerId) {
      await transitionWorkItem(input.companyId, input.item.id, 'failed', {
        lastError: 'No permitted cleaner was available',
        decisionNote: 'The assignment plan could not find a cleaner who is allowed for this job',
        outcome: 'No assignment was made',
      });
      const { enqueueNotice, flushCompanyNotices } = await import('./notices');
      await enqueueNotice({
        companyId: input.companyId,
        kind: 'finding',
        priority: 'high',
        dedupeKey: `unassigned-alert:task:${input.item.entityId}`,
        title: `${input.item.title}`,
        body: 'No suitable cleaner is free, so the job was left unassigned.',
        entityType: 'task',
        entityId: input.item.entityId,
      });
      await flushCompanyNotices(input.companyId);
      return;
    }
    const mode = backgroundActionMode(agent, 'scheduling.assign');
    const outcome = await requestPermittedAction({
      companyId: input.companyId,
      agentId: agent.id,
      actor: input.actor,
      toolName: 'assign_cleaner',
      args: { taskId: input.item.entityId, cleanerId },
      reason: `Background work: assign job ${input.item.entityId}`,
      permissionMode: mode,
      quiet: false,
      entityId: input.item.entityId,
    });
    await finishActionOutcome(input, agent.id, outcome, {
      cleanerId,
      recommendations: recommendations.slice(0, 3),
      actionId: outcome.actionId,
      approvalId: outcome.approvalId,
    });
    return;
  }

  if ((input.item.kind === 'missing_photos' || input.item.kind === 'late_clock_in' || input.item.kind === 'overdue_job') && input.item.entityId) {
    const task = await prisma.task.findFirst({
      where: { id: input.item.entityId, companyId: input.companyId },
      select: { id: true, title: true, assignedUserId: true },
    });
    if (!task?.assignedUserId) {
      await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
        decisionNote: 'No cleaner is assigned, so the owner needs to review this',
        outcome: 'No message was sent',
      });
      return;
    }
    const message =
      input.item.kind === 'late_clock_in'
        ? `Please clock in for ${task.title}. The scheduled start has passed.`
        : input.item.kind === 'overdue_job'
          ? `Please update ${task.title}. The job is past its expected finish.`
          : `Please upload completion photos for ${task.title}.`;
    const outcome = await requestPermittedAction({
      companyId: input.companyId,
      agentId: agent.id,
      actor: input.actor,
      toolName: 'send_message_to_cleaner',
      args: { cleanerId: task.assignedUserId, taskId: task.id, message },
      reason: `Background work: ${input.item.kind}`,
      permissionMode: backgroundActionMode(agent, 'messaging.cleaners'),
      quiet: input.quiet,
      entityId: task.id,
    });
    await finishActionOutcome(input, agent.id, outcome, {
      cleanerId: task.assignedUserId,
      actionId: outcome.actionId,
      approvalId: outcome.approvalId,
    });
    return;
  }

  if (input.item.kind === 'new_complaint') {
    if (
      await waitForCollaboration({
        companyId: input.companyId,
        agent,
        agents: input.agents,
        item: input.item,
        kind: 'complaint_ops',
        question: input.item.title,
      })
    ) {
      return;
    }
  }
  if (input.item.kind === 'overdue_invoice') {
    if (
      await waitForCollaboration({
        companyId: input.companyId,
        agent,
        agents: input.agents,
        item: input.item,
        kind: 'invoice_dispute',
        question: input.item.title,
      })
    ) {
      return;
    }
  }
  if (input.item.kind === 'meeting_commitment') {
    if (
      await waitForCollaboration({
        companyId: input.companyId,
        agent,
        agents: input.agents,
        item: input.item,
        kind: agent.role === 'hr' ? 'staffing' : 'insight_rollup',
        question: input.item.title,
      })
    ) {
      return;
    }
  }

  await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
    decisionNote: 'The agent reviewed this and is watching for the owner or a later check',
    outcome: 'Recommendation recorded. Completion depends on a later verification.',
    evidence: { executed: false },
    verifyKind: verifyKindForWork(input.item.kind),
    verifyAfter: new Date(Date.now() + input.followupWaitMinutes * 60 * 1000),
  });
  await enqueueNotice({
    companyId: input.companyId,
    kind: 'finding',
    priority: 'normal',
    dedupeKey: `finding:${input.item.id}`,
    title: input.item.title,
    body: 'An agent reviewed this and recorded it for follow-up.',
    entityType: input.item.entityType,
    entityId: input.item.entityId,
  });
}

async function resumePausedWork(
  companyId: number,
  autonomous: boolean,
  agents: Array<{ id: number; role: string; status: string; permissions: Array<{ capability: string; mode: string }> }>
) {
  if (!autonomous) return 0;
  const items = await prisma.coownerWorkItem.findMany({
    where: { companyId, status: 'in_progress' },
    take: 40,
  });
  let resumed = 0;
  for (const item of items) {
    if (!isAutonomyPaused(item.evidence)) continue;
    const roleAgent = pickRoleAgent(agents, roleForAlertKind(item.kind));
    const owner = agents.find((agent) => agent.id === item.agentId) || roleAgent;
    const agent = roleAgent || owner;
    if (!agent || permissionMode(agent, 'background.execute') === 'off') continue;
    if (item.agentId !== agent.id) {
      await prisma.coownerWorkItem.update({
        where: { id: item.id },
        data: { agentId: agent.id },
      });
    }
    await transitionWorkItem(companyId, item.id, 'pending', {
      decisionNote: 'Autonomous work is available again. The agent will review this.',
      outcome: 'Queued for review. No action has been taken yet.',
      evidence: { executed: false, reason: 'resumed_after_pause' },
    });
    resumed += 1;
  }
  return resumed;
}

async function finishActionOutcome(
  input: {
    companyId: number;
    followupWaitMinutes: number;
    item: { id: number; kind: string; title: string; entityType: string | null; entityId: number | null };
  },
  agentId: number,
    outcome: { status: 'executed' | 'waiting' | 'skipped' | 'failed' | 'denied'; actionId?: number; approvalId?: number },
  plan: Record<string, unknown>
) {
  if (outcome.status === 'waiting') {
    await transitionWorkItem(input.companyId, input.item.id, 'waiting_approval', {
      decisionNote: 'The action needs owner approval before it can run',
      outcome: 'Waiting for the owner. Nothing has been changed yet.',
      approvalRequired: true,
      plan,
      verifyKind: 'approval',
      verifyAfter: new Date(Date.now() + 60 * 60 * 1000),
    });
    return;
  }
  if (outcome.status === 'failed' || outcome.status === 'denied') {
    await transitionWorkItem(input.companyId, input.item.id, 'failed', {
      lastError: outcome.status === 'denied' ? 'The action was denied' : 'The action failed',
      decisionNote: 'The permitted action did not complete',
      outcome: 'The action did not run successfully',
      plan,
    });
    return;
  }
  if (outcome.status === 'skipped') {
    await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
      decisionNote: 'The action was skipped because permission is off, quiet hours apply, or the same action is already open',
      outcome: 'No new action was taken',
      plan,
      verifyKind: verifyKindForWork(input.item.kind),
      verifyAfter: new Date(Date.now() + input.followupWaitMinutes * 60 * 1000),
    });
    return;
  }
  await transitionWorkItem(input.companyId, input.item.id, 'in_progress', {
    decisionNote: 'The permitted action ran. The agent will verify the result.',
    outcome: 'Action attempted. Completion depends on the follow-up check.',
    plan,
    evidence: { executed: true, actionId: outcome.actionId || null },
    verifyKind: verifyKindForWork(input.item.kind),
    verifyAfter: new Date(Date.now() + input.followupWaitMinutes * 60 * 1000),
  });
  await upsertMemory({
    companyId: input.companyId,
    agentId,
    kind: 'action_outcome',
    key: `attempt:${input.item.id}`,
    content: `${input.item.title}: action executed and waiting for verification.`,
    source: 'background',
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });
}

export async function runCompanyCycle(companyId: number, jobId?: number | null, now = new Date()) {
  const scoped = requireCompanyId(companyId);
  const started = Date.now();
  const guardrails = await getOrCreateCompanyGuardrails(scoped);
  const pause = await companyPauseState(scoped);
  const clock = companyLocalClock(guardrails.timezone, now);
  const quiet = isInQuietHours(clock.hhmm, guardrails.quietHoursStart, guardrails.quietHoursEnd);

  await logExecution({ companyId: scoped, jobId, event: 'cycle_started' });
  await expireOldMemories(scoped, now);

  const scan = await scanCompanyAlerts(scoped, now, { deferActions: true, skipNotify: true });
  const agentIds = await prisma.coownerAgent.findMany({
    where: { companyId: scoped, status: 'active', name: { not: 'TidyFlow MCP' } },
    select: { id: true },
  });
  for (const row of agentIds) {
    await ensureMissingCapabilities(scoped, row.id);
  }
  const agents = await prisma.coownerAgent.findMany({
    where: { companyId: scoped, status: 'active', name: { not: 'TidyFlow MCP' } },
    include: { permissions: true },
    orderBy: { id: 'asc' },
  });
  const promoted = await promoteAttention(scoped, agents);

  let analysisCreated = 0;
  if (pause.backgroundAiEnabled && Date.now() - started < CYCLE_BUDGET_MS) {
    try {
      const analysis = await runCompanyAnalysis({
        companyId: scoped,
        dateKey: clock.dateKey,
        dailyLimit: guardrails.dailyAnalysisLimit,
        agents,
      });
      analysisCreated = analysis.created;
      if (analysis.skipped) {
        await logExecution({
          companyId: scoped,
          jobId,
          event: 'analysis_skipped',
          detail: { reason: analysis.reason || 'skipped' },
        });
      }
    } catch (error) {
      await logExecution({
        companyId: scoped,
        jobId,
        event: 'analysis_failed',
        detail: { message: error instanceof Error ? error.message : 'analysis failed' },
      });
    }
  }

  if (!pause.emergencyPaused && !overBudget(started)) {
    await answerOpenCollaborations(scoped);
  }
  if (!overBudget(started)) {
    await resumePausedWork(scoped, pause.autonomousEnabled, agents);
  }
  const { sweepUnassignedJobs } = await import('./react-to-task');
  if (!overBudget(started)) {
    await sweepUnassignedJobs(scoped);
  }
  const failedUnassigned = overBudget(started)
    ? []
    : await prisma.coownerWorkItem.findMany({
        where: { companyId: scoped, kind: 'unassigned_soon', status: 'failed' },
        select: { id: true, entityId: true },
        take: 20,
      });
  for (const item of failedUnassigned) {
    if (!item.entityId) continue;
    const task = await prisma.task.findFirst({
      where: { id: item.entityId, companyId: scoped },
      select: { assignedUserId: true },
    });
    if (task && !task.assignedUserId) {
      await transitionWorkItem(scoped, item.id, 'pending', {
        decisionNote: 'Retrying assignment because the job is still unassigned',
      });
    }
  }

  const work = { attempted: 0, failed: 0, waiting: 0, executed: 0, skipped: 0, unverified: 0 };
  const actor = await companyActor(scoped);
  if (actor && !overBudget(started)) {
    const pending = await prisma.coownerWorkItem.findMany({
      where: { companyId: scoped, status: { in: ['pending', 'planning'] } },
      orderBy: { id: 'asc' },
      take: 40,
    });
    const rank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
    pending.sort((a, b) => (rank[b.priority] || 0) - (rank[a.priority] || 0) || a.id - b.id);
    for (const item of pending.slice(0, MAX_WORK_PER_CYCLE)) {
      if (overBudget(started)) break;
      work.attempted += 1;
      try {
        await executeWorkItem({
          companyId: scoped,
          actor,
          quiet,
          autonomous: pause.autonomousEnabled,
          followupWaitMinutes: guardrails.followupWaitMinutes,
          agents,
          item,
        });
      } catch (error) {
        await transitionWorkItem(scoped, item.id, 'failed', {
          lastError: error instanceof Error ? error.message : 'Work failed',
          decisionNote: 'The work item failed and was left for review',
        }).catch(() => undefined);
      }
      const after = await prisma.coownerWorkItem.findFirst({
        where: { id: item.id, companyId: scoped },
        select: { status: true, evidence: true },
      });
      const evidence = (after?.evidence || {}) as { executed?: boolean; verified?: boolean };
      if (after?.status === 'failed') work.failed += 1;
      else if (after?.status === 'waiting_approval') work.waiting += 1;
      else if (evidence.executed === true && evidence.verified !== true) work.unverified += 1;
      else if (evidence.executed === true) work.executed += 1;
      else work.skipped += 1;
    }
  }

  if (!pause.emergencyPaused && !overBudget(started)) {
    await resumeApprovedWork(scoped);
  }
  const verification = overBudget(started) ? { resolved: 0, retried: 0, checked: 0 } : await processDueVerifications(scoped, now);
  if (!overBudget(started)) await remindPendingApprovals(scoped, now);
  const notices = overBudget(started) ? 0 : await flushCompanyNotices(scoped, now);

  const result = {
    created: scan.created + promoted + analysisCreated,
    verification,
    notices,
    skipped: scan.skipped,
    paused: pause.emergencyPaused,
    budgetExceeded: overBudget(started),
    work,
  };
  await logExecution({ companyId: scoped, jobId, event: 'cycle_finished', detail: result });
  return result;
}
