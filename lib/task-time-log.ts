import prisma from '@/lib/prisma';
import { performLocationCheck } from '@/lib/location-check';
import {
  assertSubmissionEditable,
  findLockedSubmissionForTask,
  findOpenHoursSubmission,
  PayrollLedgerLockedError,
} from '@/lib/payroll-ledger';
import { verificationStatusFromGeofence } from '@/lib/compensation';
import { snapshotAssignmentPay, logPerVisitEarningIfNeeded } from '@/lib/assignment-pay';
import { recordTimeAuditEvent } from '@/lib/time-audit';

export type WorkSessionRecord = {
  sessionNumber: number;
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  totalBreakMinutes: number;
};

type AssignmentTimeFields = {
  startedAt: Date | null;
  endedAt: Date | null;
  durationMinutes: number | null;
  editedDurationMinutes: number | null;
  totalBreakMinutes?: number;
  onBreak?: boolean;
  breakStartedAt?: Date | null;
  workSessions?: unknown;
};

export function parseWorkSessions(raw: unknown): WorkSessionRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item, idx) => {
      if (!item || typeof item !== 'object') return null;
      const o = item as Record<string, unknown>;
      const startedAt = typeof o.startedAt === 'string' ? o.startedAt : null;
      const endedAt = typeof o.endedAt === 'string' ? o.endedAt : null;
      const durationMinutes = Number(o.durationMinutes);
      if (!startedAt || !endedAt || !Number.isFinite(durationMinutes) || durationMinutes < 1) {
        return null;
      }
      return {
        sessionNumber: Number(o.sessionNumber) || idx + 1,
        startedAt,
        endedAt,
        durationMinutes: Math.round(durationMinutes),
        totalBreakMinutes: Math.max(0, Number(o.totalBreakMinutes) || 0),
      };
    })
    .filter((s): s is WorkSessionRecord => s != null)
    .sort((a, b) => a.sessionNumber - b.sessionNumber);
}

export function sumWorkSessionMinutes(sessions: WorkSessionRecord[]): number {
  return sessions.reduce((sum, s) => sum + s.durationMinutes, 0);
}

export function computeSessionMinutes(
  startedAt: Date,
  endedAt: Date,
  totalBreakMinutes: number
): number {
  const gross = Math.max(1, Math.round((endedAt.getTime() - startedAt.getTime()) / 60000));
  return Math.max(1, gross - (totalBreakMinutes || 0));
}

function liveSessionMinutes(assignment: AssignmentTimeFields): number {
  if (!assignment.startedAt || assignment.endedAt) return 0;
  const breakMins = assignment.totalBreakMinutes ?? 0;
  let extraBreak = 0;
  if (assignment.onBreak && assignment.breakStartedAt) {
    extraBreak = Math.round((Date.now() - assignment.breakStartedAt.getTime()) / 60000);
  }
  return computeSessionMinutes(
    assignment.startedAt,
    new Date(),
    breakMins + extraBreak
  );
}

export function ensureWorkSessionsFromAssignment(
  assignment: AssignmentTimeFields
): WorkSessionRecord[] {
  const existing = parseWorkSessions(assignment.workSessions);
  if (existing.length > 0) return existing;
  if (!assignment.startedAt || !assignment.endedAt) return [];
  const mins =
    assignment.durationMinutes ??
    computeSessionMinutes(
      assignment.startedAt,
      assignment.endedAt,
      assignment.totalBreakMinutes ?? 0
    );
  if (mins < 1) return [];
  return [
    {
      sessionNumber: 1,
      startedAt: assignment.startedAt.toISOString(),
      endedAt: assignment.endedAt.toISOString(),
      durationMinutes: mins,
      totalBreakMinutes: assignment.totalBreakMinutes ?? 0,
    },
  ];
}

export function getCompletedSessionMinutes(assignment: AssignmentTimeFields): number {
  const sessions = ensureWorkSessionsFromAssignment(assignment);
  return sumWorkSessionMinutes(sessions);
}

export function getEffectiveDurationMinutes(assignment: AssignmentTimeFields): number | null {
  if (assignment.editedDurationMinutes != null) return assignment.editedDurationMinutes;

  const sessions = ensureWorkSessionsFromAssignment(assignment);
  const completedTotal = sumWorkSessionMinutes(sessions);

  if (!assignment.endedAt && assignment.startedAt) {
    const live = liveSessionMinutes(assignment);
    const prior = getCompletedSessionMinutes(assignment);
    const total = prior + live;
    return total > 0 ? total : null;
  }

  if (completedTotal > 0) return completedTotal;
  if (assignment.durationMinutes != null) return assignment.durationMinutes;
  return null;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

async function ensureAssignment(taskId: number, userId: number) {
  let assignment = await prisma.taskAssignment.findUnique({
    where: { taskId_userId: { taskId, userId } },
  });

  if (!assignment) {
    assignment = await prisma.taskAssignment.create({
      data: { taskId, userId },
    });
  }

  await snapshotAssignmentPay(assignment.id);
  return assignment;
}

export async function recordJobStart(input: {
  taskId: number;
  userId: number;
  companyId: number;
  latitude?: number;
  longitude?: number;
  at?: Date;
}) {
  const now = input.at ?? new Date();

  let geo: {
    isWithinGeofence: boolean | null;
    distance: number | null;
    verificationStatus?: string;
  } | null = null;

  if (input.latitude != null && input.longitude != null) {
    geo = await performLocationCheck({
      taskId: input.taskId,
      userId: input.userId,
      companyId: input.companyId,
      latitude: input.latitude,
      longitude: input.longitude,
      checkType: 'start',
    });
  }

  const { lockTaskAssignments } = await import('@/lib/task-assignments');
  const updated = await prisma.$transaction(async (tx) => {
    await lockTaskAssignments(tx, input.taskId);
    let assignment = await tx.taskAssignment.findUnique({
      where: { taskId_userId: { taskId: input.taskId, userId: input.userId } },
    });
    if (!assignment) {
      assignment = await tx.taskAssignment.create({
        data: { taskId: input.taskId, userId: input.userId },
      });
    }

    const restarting = !!assignment.endedAt;
    if (restarting) {
      const { closeOpenBreaks } = await import('@/lib/task-breaks');
      await closeOpenBreaks(tx, assignment.id, assignment.endedAt ?? now);
    }
    const sessions = ensureWorkSessionsFromAssignment(assignment);
    const priorCompletedMinutes = sumWorkSessionMinutes(sessions);
    const startVerificationStatus =
      geo?.verificationStatus ??
      verificationStatusFromGeofence(
        input.latitude != null && input.longitude != null,
        geo?.isWithinGeofence ?? assignment.startWithinGeofence
      );

    return tx.taskAssignment.update({
      where: { id: assignment.id },
      data: {
        workSessions: sessions,
        startedAt: restarting ? now : (assignment.startedAt ?? now),
        endedAt: null,
        durationMinutes: restarting ? priorCompletedMinutes : assignment.durationMinutes,
        trackerActive: true,
        onBreak: false,
        breakStartedAt: null,
        totalBreakMinutes: restarting ? 0 : assignment.totalBreakMinutes,
        startLatitude: input.latitude ?? assignment.startLatitude,
        startLongitude: input.longitude ?? assignment.startLongitude,
        startWithinGeofence: geo?.isWithinGeofence ?? assignment.startWithinGeofence,
        startDistanceMeters: geo?.distance ?? assignment.startDistanceMeters,
        startVerificationStatus,
        ...(restarting
          ? {
              endLatitude: null,
              endLongitude: null,
              endWithinGeofence: null,
              endDistanceMeters: null,
            }
          : {}),
      },
    });
  }, { timeout: 20000 });

  await snapshotAssignmentPay(updated.id);
  return updated;
}

export async function recordJobEnd(input: {
  taskId: number;
  userId: number;
  companyId: number;
  latitude?: number;
  longitude?: number;
  totalBreakMinutes?: number;
  at?: Date;
}) {
  const now = input.at ?? new Date();
  const assignment = await ensureAssignment(input.taskId, input.userId);

  // Idempotent — status + tracker submit must not double-log the same shift.
  if (assignment.endedAt && assignment.durationMinutes != null && assignment.durationMinutes > 0) {
    const { closeOpenBreaks } = await import('@/lib/task-breaks');
    await closeOpenBreaks(prisma, assignment.id, assignment.endedAt);
    await logPerVisitEarningIfNeeded({
      taskId: input.taskId,
      userId: input.userId,
      companyId: input.companyId,
    });
    return assignment;
  }

  const startedAt = assignment.startedAt ?? now;
  const breakMins = input.totalBreakMinutes ?? assignment.totalBreakMinutes ?? 0;

  let geo: {
    isWithinGeofence: boolean | null;
    distance: number | null;
    verificationStatus?: string;
  } | null = null;

  if (input.latitude != null && input.longitude != null) {
    geo = await performLocationCheck({
      taskId: input.taskId,
      userId: input.userId,
      companyId: input.companyId,
      latitude: input.latitude,
      longitude: input.longitude,
      checkType: 'complete',
    });
  }

  const endVerificationStatus =
    geo?.verificationStatus ??
    verificationStatusFromGeofence(
      input.latitude != null && input.longitude != null,
      geo?.isWithinGeofence ?? assignment.endWithinGeofence
    );

  const grossMinutes = Math.max(1, Math.round((now.getTime() - startedAt.getTime()) / 60000));
  const sessionMinutes = Math.max(1, grossMinutes - breakMins);

  const existingSessions = ensureWorkSessionsFromAssignment(assignment);
  const sessionRecord: WorkSessionRecord = {
    sessionNumber: existingSessions.length + 1,
    startedAt: startedAt.toISOString(),
    endedAt: now.toISOString(),
    durationMinutes: sessionMinutes,
    totalBreakMinutes: breakMins,
  };
  const workSessions = [...existingSessions, sessionRecord];
  const totalDurationMinutes = sumWorkSessionMinutes(workSessions);

  const { closeOpenBreaks } = await import('@/lib/task-breaks');
  const updated = await prisma.$transaction(async (tx) => {
    await closeOpenBreaks(tx, assignment.id, now);
    return tx.taskAssignment.update({
      where: { id: assignment.id },
      data: {
        workSessions,
        startedAt,
        endedAt: now,
        trackerActive: false,
        onBreak: false,
        breakStartedAt: null,
        endLatitude: input.latitude ?? assignment.endLatitude,
        endLongitude: input.longitude ?? assignment.endLongitude,
        endWithinGeofence: geo?.isWithinGeofence ?? assignment.endWithinGeofence,
        endDistanceMeters: geo?.distance ?? assignment.endDistanceMeters,
        endVerificationStatus,
        durationMinutes: totalDurationMinutes,
        totalBreakMinutes: breakMins,
      },
    });
  }, { timeout: 20000 });

  await logPerVisitEarningIfNeeded({
    taskId: input.taskId,
    userId: input.userId,
    companyId: input.companyId,
  });

  await syncTaskHoursToWorkingHours({
    userId: input.userId,
    companyId: input.companyId,
    taskId: input.taskId,
    hours: totalDurationMinutes / 60,
    workDate: startedAt,
  });

  await prisma.taskAssignment.update({
    where: { id: updated.id },
    data: { payrollLoggedAt: new Date() },
  });

  return updated;
}

export async function syncTaskHoursToWorkingHours(params: {
  userId: number;
  companyId: number;
  taskId: number;
  hours: number;
  workDate: Date;
}) {
  const date = new Date(params.workDate);
  date.setHours(0, 0, 0, 0);

  const hoursValue = Math.max(Number(params.hours) || 0, 1 / 60);

  const lockedForTask = await findLockedSubmissionForTask(params.userId, params.taskId);
  if (lockedForTask) {
    // This job's hours already sit in approved/paid payroll — leave them frozen.
    return;
  }

  const existing = await findOpenHoursSubmission(params.userId, date);

  if (existing) {
    const taskLink = existing.tasks.find((t) => t.taskId === params.taskId);
    if (taskLink) {
      await prisma.workingHoursSubmissionTask.update({
        where: { id: taskLink.id },
        data: { hours: hoursValue },
      });
    } else {
      await prisma.workingHoursSubmissionTask.create({
        data: {
          workingHoursSubmissionId: existing.id,
          taskId: params.taskId,
          hours: hoursValue,
        },
      });
    }

    const allTasks = await prisma.workingHoursSubmissionTask.findMany({
      where: { workingHoursSubmissionId: existing.id },
    });
    const totalHours = allTasks.reduce((sum, t) => sum + Number(t.hours || 0), 0);

    const wasApproved = existing.status === 'approved';

    await prisma.workingHoursSubmission.update({
      where: { id: existing.id },
      data: {
        hours: totalHours,
        status: 'pending',
        approvedBy: null,
        approvedAt: null,
        description:
          existing.description ||
          (wasApproved
            ? 'Hours updated — awaiting manager re-approval'
            : 'Auto-logged from GPS task completion'),
      },
    });
    return;
  }

  await prisma.workingHoursSubmission.create({
    data: {
      userId: params.userId,
      companyId: params.companyId,
      date,
      hours: hoursValue,
      description: 'Auto-logged from GPS task completion',
      status: 'pending',
      tasks: {
        create: [{ taskId: params.taskId, hours: hoursValue }],
      },
    },
  });
}

export async function editTaskDuration(input: {
  taskId: number;
  userId: number;
  companyId: number;
  durationMinutes: number;
  editedBy: number;
  reason?: string | null;
  startedAt?: Date | null;
  endedAt?: Date | null;
}) {
  if (input.durationMinutes < 1 || input.durationMinutes > 24 * 60) {
    throw new Error('Duration must be between 1 minute and 24 hours');
  }

  const assignment = await prisma.taskAssignment.findUnique({
    where: { taskId_userId: { taskId: input.taskId, userId: input.userId } },
  });

  if (!assignment?.startedAt && !input.startedAt) {
    throw new Error('No time log found for this cleaner on this task');
  }

  const originalDuration =
    assignment?.editedDurationMinutes ?? assignment?.durationMinutes ?? null;

  const updated = await prisma.taskAssignment.update({
    where: { id: assignment!.id },
    data: {
      editedDurationMinutes: input.durationMinutes,
      editedBy: input.editedBy,
      editedAt: new Date(),
      ...(input.startedAt ? { startedAt: input.startedAt } : {}),
      ...(input.endedAt ? { endedAt: input.endedAt } : {}),
    },
  });

  await recordTimeAuditEvent({
    companyId: input.companyId,
    assignmentId: assignment!.id,
    actorId: input.editedBy,
    eventType: 'manager_correction',
    originalStartedAt: assignment?.startedAt ?? null,
    originalEndedAt: assignment?.endedAt ?? null,
    originalDurationMinutes: originalDuration,
    newStartedAt: input.startedAt ?? assignment?.startedAt ?? null,
    newEndedAt: input.endedAt ?? assignment?.endedAt ?? null,
    newDurationMinutes: input.durationMinutes,
    reason: input.reason || 'Manager corrected logged time',
  });

  const lockedForTask = await findLockedSubmissionForTask(input.userId, input.taskId);
  if (lockedForTask) {
    throw new PayrollLedgerLockedError(
      'These hours are locked because payroll has been approved or paid.'
    );
  }

  await syncTaskHoursToWorkingHours({
    userId: input.userId,
    companyId: input.companyId,
    taskId: input.taskId,
    hours: input.durationMinutes / 60,
    workDate: input.startedAt ?? assignment!.startedAt!,
  });

  return updated;
}

export async function getTaskTimeLogs(taskId: number) {
  const assignments = await prisma.taskAssignment.findMany({
    where: {
      taskId,
      startedAt: { not: null },
    },
    include: {
      user: {
        select: { id: true, firstName: true, lastName: true, email: true },
      },
    },
    orderBy: { startedAt: 'asc' },
  });

  const results = [];
  for (const a of assignments) {
    let submission: { id: number; status: string } | null = null;
    if (a.startedAt) {
      const date = new Date(a.startedAt);
      date.setHours(0, 0, 0, 0);
      const linked = await prisma.workingHoursSubmissionTask.findFirst({
        where: {
          taskId,
          workingHoursSubmission: { userId: a.userId },
        },
        orderBy: { id: 'desc' },
        select: {
          workingHoursSubmission: { select: { id: true, status: true } },
        },
      });
      submission = linked?.workingHoursSubmission ?? null;
    }

    results.push({
      id: a.id,
      userId: a.userId,
      user: a.user,
      startedAt: a.startedAt?.toISOString() ?? null,
      endedAt: a.endedAt?.toISOString() ?? null,
      startWithinGeofence: a.startWithinGeofence,
      endWithinGeofence: a.endWithinGeofence,
      startVerificationStatus:
        a.startVerificationStatus ??
        verificationStatusFromGeofence(a.startLatitude != null, a.startWithinGeofence),
      endVerificationStatus:
        a.endVerificationStatus ??
        verificationStatusFromGeofence(a.endLatitude != null, a.endWithinGeofence),
      payType: a.payType,
      payRate: a.payRate != null ? Number(a.payRate) : null,
      payRateOverridden: a.payRateOverridden,
      visitEarning: a.visitEarning != null ? Number(a.visitEarning) : null,
      startDistanceMeters: a.startDistanceMeters != null ? Number(a.startDistanceMeters) : null,
      endDistanceMeters: a.endDistanceMeters != null ? Number(a.endDistanceMeters) : null,
      startLatitude: a.startLatitude != null ? Number(a.startLatitude) : null,
      startLongitude: a.startLongitude != null ? Number(a.startLongitude) : null,
      endLatitude: a.endLatitude != null ? Number(a.endLatitude) : null,
      endLongitude: a.endLongitude != null ? Number(a.endLongitude) : null,
      durationMinutes: a.durationMinutes,
      editedDurationMinutes: a.editedDurationMinutes,
      effectiveDurationMinutes: getEffectiveDurationMinutes(a),
      workSessions: ensureWorkSessionsFromAssignment(a),
      sessionCount: ensureWorkSessionsFromAssignment(a).length,
      editedBy: a.editedBy,
      editedAt: a.editedAt?.toISOString() ?? null,
      payrollLoggedAt: a.payrollLoggedAt?.toISOString() ?? null,
      hoursStatus: a.endedAt ? (submission?.status ?? 'pending') : 'in_progress',
      submissionId: submission?.id ?? null,
    });
  }

  return results;
}

export async function sumTaskHoursForPeriod(
  userId: number,
  periodStart: Date,
  periodEnd: Date
): Promise<number> {
  const assignments = await prisma.taskAssignment.findMany({
    where: {
      userId,
      endedAt: { gte: periodStart, lte: periodEnd },
      OR: [{ durationMinutes: { not: null } }, { editedDurationMinutes: { not: null } }],
    },
    select: {
      durationMinutes: true,
      editedDurationMinutes: true,
      startedAt: true,
      endedAt: true,
      workSessions: true,
      totalBreakMinutes: true,
      onBreak: true,
      breakStartedAt: true,
    },
  });

  const totalMinutes = assignments.reduce(
    (sum, a) => sum + (getEffectiveDurationMinutes(a) ?? 0),
    0
  );

  return totalMinutes / 60;
}

export async function approveWorkingHoursSubmission(input: {
  submissionId: number;
  companyId: number;
  approvedBy: number;
  action: 'approve' | 'reject';
}) {
  const submission = await prisma.workingHoursSubmission.findFirst({
    where: { id: input.submissionId, companyId: input.companyId },
  });

  if (!submission) {
    throw new Error('Working hours submission not found');
  }

  await assertSubmissionEditable(input.submissionId);

  if (submission.status !== 'pending') {
    throw new Error('Only pending submissions can be approved or rejected');
  }

  return prisma.workingHoursSubmission.update({
    where: { id: input.submissionId },
    data: {
      status: input.action === 'approve' ? 'approved' : 'rejected',
      approvedBy: input.approvedBy,
      approvedAt: new Date(),
    },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, email: true } },
      tasks: {
        include: {
          task: {
            select: {
              id: true,
              title: true,
              property: { select: { address: true } },
            },
          },
        },
      },
    },
  });
}

export async function getCleanerHoursSummary(
  userId: number,
  companyId: number,
  options?: { from?: Date; to?: Date }
) {
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const weekStart = new Date(todayStart);
  weekStart.setDate(weekStart.getDate() - weekStart.getDay());
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekEnd.getDate() + 6);
  weekEnd.setHours(23, 59, 59, 999);

  const mondayOffsetForRange = (todayStart.getDay() + 6) % 7;
  const chartWeekStartForRange = new Date(todayStart);
  chartWeekStartForRange.setDate(todayStart.getDate() - mondayOffsetForRange);
  const chartWeekEndForRange = new Date(chartWeekStartForRange);
  chartWeekEndForRange.setDate(chartWeekStartForRange.getDate() + 6);
  chartWeekEndForRange.setHours(23, 59, 59, 999);
  const rangeStart = options?.from ?? (chartWeekStartForRange < weekStart ? chartWeekStartForRange : weekStart);
  const rangeEnd = options?.to ?? (chartWeekEndForRange > weekEnd ? chartWeekEndForRange : weekEnd);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { defaultHourlyRate: true },
  });
  const hourlyRate = user?.defaultHourlyRate ? Number(user.defaultHourlyRate) : null;

  const assignments = await prisma.taskAssignment.findMany({
    where: {
      userId,
      task: { companyId },
      startedAt: { not: null },
      OR: [
        { endedAt: { gte: rangeStart, lte: rangeEnd } },
        { startedAt: { gte: rangeStart, lte: rangeEnd }, endedAt: null },
      ],
    },
    include: {
      task: {
        select: {
          id: true,
          title: true,
          status: true,
          property: { select: { address: true } },
        },
      },
    },
    orderBy: { startedAt: 'desc' },
  });

  const submissions = await prisma.workingHoursSubmission.findMany({
    where: {
      userId,
      companyId,
      date: { gte: rangeStart, lte: rangeEnd },
      status: { in: ['pending', 'approved', 'locked', 'paid'] },
    },
    select: {
      id: true,
      date: true,
      hours: true,
      status: true,
      tasks: { select: { taskId: true } },
    },
  });

  const submissionByTaskId = new Map<number, { id: number; status: string }>();
  for (const s of submissions) {
    for (const link of s.tasks) {
      submissionByTaskId.set(link.taskId, { id: s.id, status: s.status });
    }
  }

  const mapAssignment = (a: (typeof assignments)[0]) => {
    const sessions = ensureWorkSessionsFromAssignment(a);
    const mins = getEffectiveDurationMinutes(a) ?? 0;
    const submission = submissionByTaskId.get(a.task.id);
    return {
      taskId: a.task.id,
      taskTitle: a.task.title,
      propertyAddress: a.task.property?.address ?? null,
      taskStatus: a.task.status,
      startedAt: a.startedAt?.toISOString() ?? null,
      endedAt: a.endedAt?.toISOString() ?? null,
      durationMinutes: mins,
      workSessions: sessions,
      sessionCount: sessions.length,
      hoursStatus: submission?.status ?? (a.endedAt ? 'pending' : 'in_progress'),
      submissionId: submission?.id ?? null,
    };
  };

  const allMapped = assignments.map(mapAssignment);
  const weekMapped = allMapped.filter((a) => {
    if (!a.startedAt) return false;
    const d = new Date(a.startedAt);
    return d >= weekStart && d <= weekEnd;
  });
  const todayMapped = allMapped.filter((a) => {
    if (!a.startedAt) return false;
    const d = new Date(a.startedAt);
    return d >= todayStart && d <= todayEnd;
  });

  const sumMinutes = (items: typeof allMapped, statusFilter?: string) =>
    items.reduce((sum, item) => {
      if (statusFilter === 'approved') {
        if (!['approved', 'locked', 'paid'].includes(item.hoursStatus)) return sum;
      } else if (statusFilter && item.hoursStatus !== statusFilter) {
        return sum;
      }
      return sum + item.durationMinutes;
    }, 0);

  const weekApprovedMinutes = sumMinutes(weekMapped, 'approved');
  const weekPendingMinutes = sumMinutes(weekMapped, 'pending');
  const weekInProgressMinutes = sumMinutes(weekMapped, 'in_progress');
  const weekTotalMinutes = weekApprovedMinutes + weekPendingMinutes + weekInProgressMinutes;

  const mondayOffset = (todayStart.getDay() + 6) % 7;
  const chartWeekStart = new Date(todayStart);
  chartWeekStart.setDate(todayStart.getDate() - mondayOffset);
  const weekDays = Array.from({ length: 7 }, (_, index) => {
    const dayStart = new Date(chartWeekStart);
    dayStart.setDate(chartWeekStart.getDate() + index);
    const dayEnd = new Date(dayStart);
    dayEnd.setHours(23, 59, 59, 999);
    const minutes = allMapped.reduce((sum, item) => {
      if (!item.startedAt) return sum;
      const started = new Date(item.startedAt);
      if (started >= dayStart && started <= dayEnd) return sum + item.durationMinutes;
      return sum;
    }, 0);
    return {
      date: dayStart.toISOString(),
      label: dayStart.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 1),
      minutes,
      isToday: dayStart.getTime() === todayStart.getTime(),
    };
  });

  const todayApprovedMinutes = sumMinutes(todayMapped, 'approved');
  const todayPendingMinutes = sumMinutes(todayMapped, 'pending');
  const todayInProgressMinutes = sumMinutes(todayMapped, 'in_progress');
  const todayTotalMinutes = todayApprovedMinutes + todayPendingMinutes + todayInProgressMinutes;

  return {
    hourlyRate,
    today: {
      totalMinutes: todayTotalMinutes,
      approvedMinutes: todayApprovedMinutes,
      pendingMinutes: todayPendingMinutes,
      inProgressMinutes: todayInProgressMinutes,
      estimatedPay: hourlyRate ? (todayApprovedMinutes / 60) * hourlyRate : null,
      tasks: todayMapped,
    },
    week: {
      totalMinutes: weekTotalMinutes,
      approvedMinutes: weekApprovedMinutes,
      pendingMinutes: weekPendingMinutes,
      inProgressMinutes: weekInProgressMinutes,
      estimatedPay: hourlyRate ? (weekApprovedMinutes / 60) * hourlyRate : null,
      days: weekDays,
    },
  };
}

export async function submitManualWorkingHours(input: {
  userId: number;
  companyId: number;
  date: Date;
  hours: number;
  description?: string | null;
  taskIds: number[];
}) {
  const date = new Date(input.date);
  date.setHours(0, 0, 0, 0);

  const hoursValue = Number(input.hours);
  if (!Number.isFinite(hoursValue) || hoursValue <= 0 || hoursValue > 24) {
    throw new Error('Hours must be between 0 and 24');
  }
  if (!input.taskIds.length) {
    throw new Error('Select at least one task');
  }

  const lockedTaskIds: number[] = [];
  const openTaskIds: number[] = [];
  for (const taskId of input.taskIds) {
    const locked = await findLockedSubmissionForTask(input.userId, taskId);
    if (locked) lockedTaskIds.push(taskId);
    else openTaskIds.push(taskId);
  }

  if (openTaskIds.length === 0) {
    throw new PayrollLedgerLockedError(
      'Those job hours are already locked in approved or paid payroll. Log hours for the new job instead.'
    );
  }

  const perTaskHours = hoursValue / openTaskIds.length;
  const existing = await findOpenHoursSubmission(input.userId, date);

  if (existing) {
    for (const taskId of openTaskIds) {
      const taskLink = existing.tasks.find((t) => t.taskId === taskId);
      if (taskLink) {
        await prisma.workingHoursSubmissionTask.update({
          where: { id: taskLink.id },
          data: { hours: perTaskHours },
        });
      } else {
        await prisma.workingHoursSubmissionTask.create({
          data: {
            workingHoursSubmissionId: existing.id,
            taskId,
            hours: perTaskHours,
          },
        });
      }
    }

    const allTasks = await prisma.workingHoursSubmissionTask.findMany({
      where: { workingHoursSubmissionId: existing.id },
    });
    const totalHours = allTasks.reduce((sum, t) => sum + Number(t.hours || 0), 0);

    return prisma.workingHoursSubmission.update({
      where: { id: existing.id },
      data: {
        hours: totalHours,
        description: input.description ?? existing.description,
        status: 'pending',
        approvedBy: null,
        approvedAt: null,
      },
      include: {
        tasks: { include: { task: { select: { id: true, title: true } } } },
      },
    });
  }

  return prisma.workingHoursSubmission.create({
    data: {
      userId: input.userId,
      companyId: input.companyId,
      date,
      hours: hoursValue,
      description: input.description || 'Manual hours submission',
      status: 'pending',
      tasks: {
        create: openTaskIds.map((taskId) => ({ taskId, hours: perTaskHours })),
      },
    },
    include: {
      tasks: { include: { task: { select: { id: true, title: true } } } },
    },
  });
}
