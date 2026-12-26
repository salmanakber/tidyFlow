import prisma from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';
import { sendEmail } from '@/lib/email';
import { getCompanySupplyForecast } from '@/lib/supply-forecast';
import { getOrCreateCompanyGuardrails, isPrismaUniqueConflict, type CoownerCompanyGuardrails } from './company-settings';
import { executeTool } from './execute-tool';
import { isAiCoownerEnabled, isAiCoownerGloballyEnabled } from './flags';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getCoownerPlatformSettings } from './platform-settings';
import { createPrismaRuntime } from './prisma-runtime';
import { requireCompanyId } from './scope';
import { flushApprovalNotices } from './approval-notify';
import { combinePermissionModes } from './assignment-plan';
import { pickRoleAgent, requestPermittedAction, roleForAlertKind, scanRoleWatch } from './shift';
import { companyLocalClock, isInQuietHours } from './time';
import type { CoownerActor } from './types';

const DONE = new Set(['COMPLETED', 'APPROVED', 'ARCHIVED']);
const PHOTO_STATUSES = new Set(['SUBMITTED', 'COMPLETED', 'QA_REVIEW']);

export type AlertKind =
  | 'late_clock_in'
  | 'overdue_job'
  | 'missing_photos'
  | 'unassigned_soon'
  | 'low_supply'
  | 'new_complaint'
  | 'followup_photos'
  | 'pending_booking'
  | 'overdue_invoice'
  | 'staffing_gap'
  | 'insight_pressure';

export type AlertDraft = {
  kind: AlertKind;
  severity: 'low' | 'medium' | 'high';
  title: string;
  body: string;
  entityType: string;
  entityId: number;
  dedupeKey: string;
  capability?: string;
  suggestedAction?: Record<string, unknown>;
};

export type AlertSnapshot = {
  now: Date;
  dateKey: string;
  graceMinutes: number;
  tasks: Array<{
    id: number;
    title: string;
    status: string;
    scheduledDate: Date | null;
    assignedUserId: number | null;
    estimatedDurationMinutes: number | null;
    startedAt: Date | null;
    assignmentStartedAt: Date | null;
    photoCount: number;
  }>;
  supplies: Array<{ id: number; name: string; currentStock: number; minStock: number }>;
  complaints: Array<{ id: number; taskId: number | null; createdAt: Date }>;
  bookings?: Array<{ id: number; guestName: string; requestedStart: Date; status: string }>;
};

function minutesLate(now: Date, scheduled: Date, graceMinutes: number): boolean {
  return now.getTime() >= scheduled.getTime() + graceMinutes * 60 * 1000;
}

export function evaluateAlertRules(snapshot: AlertSnapshot): AlertDraft[] {
  const drafts: AlertDraft[] = [];
  for (const task of snapshot.tasks) {
    const started = task.startedAt || task.assignmentStartedAt;
    if (
      task.assignedUserId &&
      task.scheduledDate &&
      !started &&
      !DONE.has(task.status) &&
      task.status !== 'IN_PROGRESS' &&
      minutesLate(snapshot.now, task.scheduledDate, snapshot.graceMinutes)
    ) {
      drafts.push({
        kind: 'late_clock_in',
        severity: 'high',
        title: `Cleaner has not started ${task.title}`,
        body: `Job ${task.id} started more than ${snapshot.graceMinutes} minutes ago and nobody has clocked in.`,
        entityType: 'task',
        entityId: task.id,
        dedupeKey: `late_clock_in:task:${task.id}:${snapshot.dateKey}`,
        capability: 'messaging.cleaners',
        suggestedAction: {
          tool: 'send_message_to_cleaner',
          args: {
            cleanerId: task.assignedUserId,
            taskId: task.id,
            message: `Please clock in for ${task.title}. The scheduled start has passed.`,
          },
        },
      });
    }

    if (task.scheduledDate && !DONE.has(task.status) && task.status !== 'DRAFT') {
      const end =
        task.scheduledDate.getTime() + Math.max(30, task.estimatedDurationMinutes || 60) * 60 * 1000;
      if (snapshot.now.getTime() > end) {
        drafts.push({
          kind: 'overdue_job',
          severity: 'high',
          title: `${task.title} is past its end time`,
          body: `Job ${task.id} is still ${task.status} after the expected finish.`,
          entityType: 'task',
          entityId: task.id,
          dedupeKey: `overdue_job:task:${task.id}:${snapshot.dateKey}`,
        });
      }
    }

    if (PHOTO_STATUSES.has(task.status) && task.photoCount === 0) {
      drafts.push({
        kind: 'missing_photos',
        severity: 'medium',
        title: `${task.title} has no completion photos`,
        body: `Job ${task.id} is ${task.status} with no photos attached.`,
        entityType: 'task',
        entityId: task.id,
        dedupeKey: `missing_photos:task:${task.id}:${snapshot.dateKey}`,
        capability: 'messaging.cleaners',
        suggestedAction: task.assignedUserId
          ? {
              tool: 'send_message_to_cleaner',
              args: {
                cleanerId: task.assignedUserId,
                taskId: task.id,
                message: `Please upload completion photos for ${task.title}.`,
              },
            }
          : undefined,
      });
    }

    if (!task.assignedUserId && !DONE.has(task.status)) {
      drafts.push({
        kind: 'unassigned_soon',
        severity: 'medium',
        title: `${task.title} is unassigned`,
        body: `Job ${task.id} has no cleaner.`,
        entityType: 'task',
        entityId: task.id,
        dedupeKey: `unassigned_soon:task:${task.id}`,
        capability: 'scheduling.assign',
        suggestedAction: {
          tool: 'assign_cleaner',
          args: { taskId: task.id },
        },
      });
    }
  }

  for (const supply of snapshot.supplies) {
    drafts.push({
      kind: 'low_supply',
      severity: supply.currentStock <= 0 ? 'high' : 'medium',
      title: `${supply.name} is low`,
      body: `${supply.name} is at ${supply.currentStock} (min ${supply.minStock}).`,
      entityType: 'supply',
      entityId: supply.id,
      dedupeKey: `low_supply:supply:${supply.id}:${snapshot.dateKey}`,
    });
  }

  const recentCutoff = snapshot.now.getTime() - 48 * 60 * 60 * 1000;
  for (const complaint of snapshot.complaints) {
    if (complaint.createdAt.getTime() < recentCutoff) continue;
    drafts.push({
      kind: 'new_complaint',
      severity: 'high',
      title: 'Open complaint needs review',
      body: `Issue ${complaint.id} is still open.`,
      entityType: 'note',
      entityId: complaint.id,
      dedupeKey: `new_complaint:note:${complaint.id}`,
    });
  }

  for (const booking of snapshot.bookings || []) {
    if (booking.status !== 'pending') continue;
    drafts.push({
      kind: 'pending_booking',
      severity: 'medium',
      title: `New booking from ${booking.guestName}`,
      body: `Live booking ${booking.id} is waiting for review.`,
      entityType: 'booking',
      entityId: booking.id,
      dedupeKey: `pending_booking:booking:${booking.id}`,
      capability: 'bookings.read',
    });
  }

  return drafts;
}

async function loadSnapshot(companyId: number, guardrails: CoownerCompanyGuardrails, now: Date): Promise<AlertSnapshot> {
  const scoped = requireCompanyId(companyId);
  const clock = companyLocalClock(guardrails.timezone, now);
  const from = new Date(now.getTime() - 48 * 60 * 60 * 1000);
  const to = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const [tasks, supplies, complaints, bookings] = await Promise.all([
    prisma.task.findMany({
      where: {
        companyId: scoped,
        scheduledDate: { gte: from, lte: to },
      },
      select: {
        id: true,
        title: true,
        status: true,
        scheduledDate: true,
        assignedUserId: true,
        estimatedDurationMinutes: true,
        startedAt: true,
        photos: { select: { id: true } },
        taskAssignments: { select: { startedAt: true } },
      },
    }),
    getCompanySupplyForecast(scoped),
    prisma.note.findMany({
      where: {
        noteType: 'issue',
        status: { in: ['OPEN', 'IN_PROGRESS'] },
        OR: [{ task: { companyId: scoped } }, { property: { companyId: scoped } }],
      },
      select: { id: true, taskId: true, createdAt: true },
      take: 80,
    }),
    prisma.bookingRequest.findMany({
      where: { companyId: scoped, status: 'pending' },
      select: { id: true, guestName: true, requestedStart: true, status: true },
      take: 40,
    }),
  ]);

  return {
    now,
    dateKey: clock.dateKey,
    graceMinutes: guardrails.clockInGraceMinutes,
    tasks: tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      scheduledDate: task.scheduledDate,
      assignedUserId: task.assignedUserId,
      estimatedDurationMinutes: task.estimatedDurationMinutes,
      startedAt: task.startedAt,
      assignmentStartedAt: task.taskAssignments.find((row) => row.startedAt)?.startedAt || null,
      photoCount: task.photos.length,
    })),
    supplies: supplies.items
      .filter((item) => item.status !== 'ok')
      .map((item) => ({
        id: item.supplyItemId,
        name: item.name,
        currentStock: item.currentStock,
        minStock: item.minStock,
      })),
    complaints: complaints.map((row) => ({ id: row.id, taskId: row.taskId, createdAt: row.createdAt })),
    bookings,
  };
}

async function companyActor(companyId: number): Promise<CoownerActor | null> {
  const user = await prisma.user.findFirst({
    where: {
      companyId,
      isActive: true,
      role: { in: ['OWNER', 'COMPANY_ADMIN'] },
    },
    orderBy: { id: 'asc' },
    select: { id: true, role: true },
  });
  if (!user) return null;
  return { userId: user.id, role: String(user.role), companyId };
}

async function notifyOwners(
  companyId: number,
  item: { title: string; body: string },
  guardrails: CoownerCompanyGuardrails,
  quiet: boolean
) {
  if (quiet) return;
  const owners = await prisma.user.findMany({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    select: { id: true, email: true },
  });
  for (const owner of owners) {
    if (guardrails.notifyInApp || guardrails.notifyPush) {
      await createNotification({
        userId: owner.id,
        title: item.title,
        message: item.body,
        type: 'coowner_attention',
        skipPush: !guardrails.notifyPush,
      });
    }
    if (guardrails.notifyEmail && owner.email) {
      await sendEmail({
        to: owner.email,
        subject: item.title,
        html: `<p>${item.body}</p>`,
      }).catch(() => undefined);
    }
  }
}

async function maybeAutoHandle(input: {
  companyId: number;
  agentId: number;
  actor: CoownerActor;
  draft: AlertDraft;
  permissionMode: string | null;
  quiet: boolean;
  followupWaitMinutes: number;
}) {
  if (input.permissionMode !== 'auto' && input.permissionMode !== 'ask') return;
  const action = input.draft.suggestedAction;
  if (!action?.tool || !action.args) return;
  // Quiet hours keep humans asleep. Agents still assign work; they do not message staff overnight.
  if (input.quiet && String(action.tool).includes('message')) return;
  const runtime = createPrismaRuntime();
  let args = { ...(action.args as Record<string, unknown>) };
  if (input.draft.kind === 'unassigned_soon') {
    const recs = await executeTool({
      runtime,
      actor: input.actor,
      agentId: input.agentId,
      toolName: 'recommend_cleaners',
      args: { taskId: Number(args.taskId) },
      reason: 'Proactive alert: recommend cleaner',
    });
    const first = ((recs.result as any)?.data?.recommendations || [])[0];
    const cleanerId = Number(first?.userId);
    if (!cleanerId) {
      const { enqueueNotice } = await import('./notices');
      await enqueueNotice({
        companyId: input.companyId,
        kind: 'finding',
        priority: 'high',
        dedupeKey: `unassigned-alert:task:${Number(args.taskId)}`,
        title: 'No cleaner is free for this job',
        body: 'No suitable cleaner is free, so the job was left unassigned.',
        entityType: 'task',
        entityId: Number(args.taskId),
      });
      return;
    }
    args = { taskId: Number(args.taskId), cleanerId };
  }
  const outcome = await requestPermittedAction({
    companyId: input.companyId,
    agentId: input.agentId,
    actor: input.actor,
    toolName: String(action.tool),
    args,
    reason: `Proactive alert: ${input.draft.kind}`,
    permissionMode: input.permissionMode,
    quiet: input.quiet,
    entityId: input.draft.entityId,
  });
  if (outcome.status === 'executed' && input.draft.kind === 'missing_photos' && input.draft.entityType === 'task') {
    await prisma.coownerFollowup.create({
      data: {
        agentId: input.agentId,
        companyId: input.companyId,
        dueAt: new Date(Date.now() + input.followupWaitMinutes * 60 * 1000),
        condition: { kind: 'missing_photos', taskId: input.draft.entityId },
        nextStep: 'escalate_missing_photos',
        status: 'pending',
      },
    });
  }
}

async function processFollowups(companyId: number, agentId: number | null, now: Date, dateKey: string) {
  const due = await prisma.coownerFollowup.findMany({
    where: { companyId, status: 'pending', dueAt: { lte: now } },
    take: 40,
  });
  const drafts: AlertDraft[] = [];
  for (const followup of due) {
    const condition = (followup.condition || {}) as { kind?: string; taskId?: number };
    if (condition.kind === 'missing_photos' && condition.taskId) {
      const task = await prisma.task.findFirst({
        where: { id: condition.taskId, companyId },
        select: { id: true, title: true, photos: { select: { id: true } } },
      });
      if (task && task.photos.length === 0) {
        drafts.push({
          kind: 'followup_photos',
          severity: 'high',
          title: `${task.title} still has no photos`,
          body: `I asked for photos on job ${task.id} and they still have not arrived.`,
          entityType: 'task',
          entityId: task.id,
          dedupeKey: `followup_photos:task:${task.id}:${dateKey}`,
        });
      }
    }
    await prisma.coownerFollowup.update({
      where: { id: followup.id },
      data: { status: 'done' },
    });
  }
  return { drafts, agentId };
}

async function resolveClearedItems(companyId: number, snapshot: AlertSnapshot) {
  const open = await prisma.coownerAttentionItem.findMany({
    where: { companyId, status: { in: ['open', 'acked'] } },
    take: 200,
  });
  const taskById = new Map(snapshot.tasks.map((task) => [task.id, task]));
  const supplyIds = new Set(snapshot.supplies.map((row) => row.id));
  const complaintIds = new Set(snapshot.complaints.map((row) => row.id));
  const pendingBookingIds = new Set((snapshot.bookings || []).filter((row) => row.status === 'pending').map((row) => row.id));

  for (const item of open) {
    let clear = false;
    if (item.entityType === 'task' && item.entityId) {
      const task = taskById.get(item.entityId);
      if (!task) {
        clear = false;
      } else if (item.kind === 'late_clock_in') {
        clear = Boolean(task.startedAt || task.assignmentStartedAt) || DONE.has(task.status);
      } else if (item.kind === 'overdue_job') {
        clear = DONE.has(task.status);
      } else if (item.kind === 'missing_photos' || item.kind === 'followup_photos') {
        clear = task.photoCount > 0;
      } else if (item.kind === 'unassigned_soon') {
        clear = Boolean(task.assignedUserId);
      }
    }
    if (item.kind === 'low_supply' && item.entityId) clear = !supplyIds.has(item.entityId);
    if (item.kind === 'new_complaint' && item.entityId) clear = !complaintIds.has(item.entityId);
    if (item.kind === 'pending_booking' && item.entityId) clear = !pendingBookingIds.has(item.entityId);
    if (clear) {
      await prisma.coownerAttentionItem.update({
        where: { id: item.id },
        data: { status: 'resolved', resolvedAt: new Date() },
      });
    }
  }
}

export async function scanCompanyAlerts(
  companyId: number,
  now = new Date(),
  options: { deferActions?: boolean; skipNotify?: boolean } = {}
) {
  const scoped = requireCompanyId(companyId);
  const settings = await getCoownerPlatformSettings();
  const company = await prisma.company.findUnique({
    where: { id: scoped },
    select: { aiCoownerEnabled: true, planTier: true },
  });
  if (
    !isAiCoownerEnabled({
      companyEnabled: company?.aiCoownerEnabled,
      platformEnabled: settings.platformEnabled,
    }) ||
    !(await getAiWorkforcePlanAllowance(company?.planTier)).enabled ||
    !settings.alertsEnabled
  ) {
    return { created: 0, skipped: true };
  }

  const guardrails = await getOrCreateCompanyGuardrails(scoped);
  const clock = companyLocalClock(guardrails.timezone, now);
  const quiet = isInQuietHours(clock.hhmm, guardrails.quietHoursStart, guardrails.quietHoursEnd);
  const snapshot = await loadSnapshot(scoped, guardrails, now);
  await resolveClearedItems(scoped, snapshot);

  const agents = await prisma.coownerAgent.findMany({
    where: { companyId: scoped, status: 'active', name: { not: 'TidyFlow MCP' } },
    orderBy: { id: 'asc' },
    include: { permissions: true },
  });
  const pickAgent = (kind: string, capability?: string) => {
    const roleAgent = pickRoleAgent(agents, roleForAlertKind(kind));
    if (roleAgent && (!capability || roleAgent.permissions.find((perm) => perm.capability === capability)?.mode !== 'off')) {
      return roleAgent;
    }
    if (!capability) return roleAgent || agents[0] || null;
    return (
      agents.find((row) => row.permissions.find((perm) => perm.capability === capability)?.mode !== 'off') ||
      roleAgent ||
      agents[0] ||
      null
    );
  };
  const agent = agents[0] || null;
  const actor = await companyActor(scoped);
  const followups = agent
    ? await processFollowups(scoped, agent.id, now, clock.dateKey)
    : { drafts: [] as AlertDraft[], agentId: null };
  const roleWatch = await scanRoleWatch({
    companyId: scoped,
    agents,
    dateKey: clock.dateKey,
    now,
  });
  const drafts: AlertDraft[] = [
    ...evaluateAlertRules(snapshot),
    ...followups.drafts,
    ...roleWatch.map((row) => ({ ...row, kind: row.kind as AlertKind })),
  ];

  let created = 0;
  for (const draft of drafts) {
    const handler = pickAgent(draft.kind, draft.capability);
    const actionCapability =
      draft.suggestedAction?.tool === 'assign_cleaner'
        ? 'scheduling.assign'
        : draft.suggestedAction?.tool === 'send_message_to_cleaner'
          ? 'messaging.cleaners'
          : draft.capability;
    const actionMode =
      actionCapability && handler
        ? handler.permissions.find((row) => row.capability === actionCapability)?.mode || 'off'
        : null;
    const backgroundMode = handler?.permissions.find((row) => row.capability === 'background.execute')?.mode || 'off';
    const permissionMode = actionMode == null ? null : combinePermissionModes(backgroundMode, actionMode);
    const existing = await prisma.coownerAttentionItem.findUnique({
      where: { companyId_dedupeKey: { companyId: scoped, dedupeKey: draft.dedupeKey } },
    });
    if (existing) continue;

    let item;
    try {
      item = await prisma.coownerAttentionItem.create({
        data: {
          companyId: scoped,
          agentId: handler?.id ?? agent?.id ?? null,
          kind: draft.kind,
          severity: draft.severity,
          title: draft.title,
          body: draft.body,
          status: 'open',
          entityType: draft.entityType,
          entityId: draft.entityId,
          dedupeKey: draft.dedupeKey,
          suggestedAction: draft.suggestedAction as object | undefined,
          capability: draft.capability || null,
          permissionMode,
        },
      });
    } catch (error) {
      if (isPrismaUniqueConflict(error)) continue;
      throw error;
    }
    created += 1;

    if (!options.deferActions && handler && actor) {
      await maybeAutoHandle({
        companyId: scoped,
        agentId: handler.id,
        actor,
        draft,
        permissionMode,
        quiet,
        followupWaitMinutes: guardrails.followupWaitMinutes,
      });
    }

    if (!options.skipNotify) {
      await notifyOwners(scoped, item, guardrails, quiet);
      await prisma.coownerAttentionItem.update({
        where: { id: item.id },
        data: { notifiedAt: quiet ? null : new Date() },
      });
    }
  }

  if (!quiet && !options.skipNotify) {
    const pendingNotify = await prisma.coownerAttentionItem.findMany({
      where: { companyId: scoped, status: 'open', notifiedAt: null },
      take: 40,
    });
    for (const item of pendingNotify) {
      await notifyOwners(scoped, item, guardrails, false);
      await prisma.coownerAttentionItem.update({
        where: { id: item.id },
        data: { notifiedAt: new Date() },
      });
    }
    await flushApprovalNotices(scoped);
  }

  return { created, skipped: false, quiet };
}

export async function runAlertScans(now = new Date()) {
  const { runWorkforceWorker } = await import('./worker');
  return runWorkforceWorker(now);
}
