import prisma from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';

const LONG_RUNNING_MINUTES = 12 * 60;
const REPEAT_CORRECTION_WINDOW_DAYS = 14;
const REPEAT_CORRECTION_THRESHOLD = 3;

async function notifyManagers(
  companyId: number,
  title: string,
  message: string,
  metadata: Record<string, unknown>
) {
  const managers = await prisma.user.findMany({
    where: {
      companyId,
      role: { in: ['MANAGER', 'COMPANY_ADMIN', 'OWNER'] },
      isActive: true,
    },
    select: { id: true },
  });

  for (const manager of managers) {
    await createNotification({
      userId: manager.id,
      title,
      message,
      type: 'high_severity_issue',
      metadata,
    });
  }
}

export async function warnOverlappingActiveTasks(input: {
  userId: number;
  companyId: number;
  taskId: number;
  cleanerName?: string;
}) {
  const overlapping = await prisma.taskAssignment.findMany({
    where: {
      userId: input.userId,
      trackerActive: true,
      endedAt: null,
      taskId: { not: input.taskId },
      task: { companyId: input.companyId },
    },
    select: {
      taskId: true,
      task: { select: { title: true } },
    },
    take: 5,
  });

  if (overlapping.length === 0) return overlapping;

  const titles = overlapping.map((row) => row.task.title).join(', ');
  await notifyManagers(
    input.companyId,
    'Overlapping active jobs',
    `${input.cleanerName || 'A cleaner'} started another job while still clocked in on: ${titles}. Hours were kept; please review.`,
    {
      kind: 'overlapping_active_tasks',
      userId: input.userId,
      taskId: input.taskId,
      overlappingTaskIds: overlapping.map((row) => row.taskId),
    }
  );
  return overlapping;
}

export async function warnLongRunningTimers(input: {
  userId: number;
  companyId: number;
  taskId: number;
  startedAt?: Date | null;
  cleanerName?: string;
  assignmentId?: number;
}) {
  if (!input.startedAt) return false;
  const minutes = Math.round((Date.now() - input.startedAt.getTime()) / 60000);
  if (minutes < LONG_RUNNING_MINUTES) return false;

  if (input.assignmentId) {
    const since = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const recent = await prisma.timeAuditEvent.findFirst({
      where: {
        companyId: input.companyId,
        assignmentId: input.assignmentId,
        eventType: 'long_running_timer_warning',
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (recent) return false;
  }

  await notifyManagers(
    input.companyId,
    'Unusually long job timer',
    `${input.cleanerName || 'A cleaner'} has had a job timer running for ${Math.round(minutes / 60)} hours. Hours were not rejected; please review.`,
    {
      kind: 'long_running_timer',
      userId: input.userId,
      taskId: input.taskId,
      minutes,
    }
  );

  if (input.assignmentId) {
    await prisma.timeAuditEvent.create({
      data: {
        companyId: input.companyId,
        assignmentId: input.assignmentId,
        actorId: input.userId,
        eventType: 'long_running_timer_warning',
        reason: 'Timer exceeded 12 hours',
        metadata: { minutes, taskId: input.taskId },
      },
    }).catch(() => {});
  }
  return true;
}

export async function warnRepeatedManualCorrections(input: {
  userId: number;
  companyId: number;
  assignmentId: number;
}) {
  const since = new Date();
  since.setDate(since.getDate() - REPEAT_CORRECTION_WINDOW_DAYS);

  const [manualCount, editCount] = await Promise.all([
    prisma.manualTimeEntry.count({
      where: {
        companyId: input.companyId,
        requesterId: input.userId,
        createdAt: { gte: since },
      },
    }),
    prisma.hoursEditRequest.count({
      where: {
        companyId: input.companyId,
        requesterId: input.userId,
        createdAt: { gte: since },
      },
    }),
  ]);

  const total = manualCount + editCount;
  if (total < REPEAT_CORRECTION_THRESHOLD) return false;

  await notifyManagers(
    input.companyId,
    'Repeated manual time corrections',
    `A cleaner submitted ${total} manual time or hours correction requests in the last ${REPEAT_CORRECTION_WINDOW_DAYS} days. Please review the audit history.`,
    {
      kind: 'repeated_manual_corrections',
      userId: input.userId,
      assignmentId: input.assignmentId,
      count: total,
    }
  );
  return true;
}
