import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { createNotification } from '@/lib/notifications';

type Db = Prisma.TransactionClient | typeof prisma;

export type AssignmentWorkFields = {
  id: number;
  userId: number;
  startedAt: Date | null;
  endedAt: Date | null;
  onBreak: boolean;
  breakStartedAt: Date | null;
  totalBreakMinutes: number;
  durationMinutes: number | null;
  editedDurationMinutes: number | null;
  workSessions: Prisma.JsonValue | null;
  trackerActive: boolean;
  breaks?: Array<{ id: number }>;
  _count?: { breaks: number };
};

export function assignmentHasWorkData(row: AssignmentWorkFields): boolean {
  if (row.startedAt || row.endedAt) return true;
  if (row.trackerActive) return true;
  if (row.onBreak || row.breakStartedAt) return true;
  if ((row.totalBreakMinutes || 0) > 0) return true;
  if (row.durationMinutes != null || row.editedDurationMinutes != null) return true;
  if (Array.isArray(row.workSessions) && row.workSessions.length > 0) return true;
  if ((row._count?.breaks || 0) > 0) return true;
  if (Array.isArray(row.breaks) && row.breaks.length > 0) return true;
  return false;
}

const assignmentSelect = {
  id: true,
  userId: true,
  startedAt: true,
  endedAt: true,
  onBreak: true,
  breakStartedAt: true,
  totalBreakMinutes: true,
  durationMinutes: true,
  editedDurationMinutes: true,
  workSessions: true,
  trackerActive: true,
  breaks: { select: { id: true } },
} as const;

export async function lockTaskAssignments(tx: Prisma.TransactionClient, taskId: number) {
  await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${taskId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM task_assignments WHERE task_id = ${taskId} FOR UPDATE`;
}

async function notifyRetainedAssignments(input: {
  companyId: number;
  taskId: number;
  retainedUserIds: number[];
  reason: string;
}) {
  if (!input.retainedUserIds.length) return;

  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    select: { title: true },
  });
  const managers = await prisma.user.findMany({
    where: {
      companyId: input.companyId,
      role: { in: ['MANAGER', 'COMPANY_ADMIN', 'OWNER'] },
      isActive: true,
    },
    select: { id: true },
  });

  const title = 'Assignment kept because work time exists';
  for (const userId of input.retainedUserIds) {
    const marker = `"assignmentRetained":true,"taskId":${input.taskId},"userId":${userId}`;
    for (const manager of managers) {
      const already = await prisma.notification.findFirst({
        where: {
          userId: manager.id,
          type: 'assignment_retained',
          metadata: { contains: marker },
        },
        select: { id: true },
      });
      if (already) continue;
      await createNotification({
        userId: manager.id,
        title,
        message: `"${task?.title || 'Job'}" still has recorded work for a cleaner who was removed from the assignment. The work record was kept so hours and payroll stay intact. Review the job before changing access.`,
        type: 'assignment_retained',
        metadata: {
          assignmentRetained: true,
          taskId: input.taskId,
          userId,
          reason: input.reason,
        },
      });
    }
  }
}

/**
 * Make a task's assignees match cleanerIds without wiping work history.
 * Unchanged rows stay untouched. New cleaners are added. Dropped cleaners are
 * removed only when the assignment has no start, end, break, duration or sessions.
 */
export async function reconcileTaskAssignments(input: {
  taskId: number;
  companyId: number;
  cleanerIds: number[];
  reason: string;
  tx?: Prisma.TransactionClient;
}): Promise<{ keptUserIds: number[]; addedUserIds: number[]; removedUserIds: number[]; retainedUserIds: number[] }> {
  const wanted = Array.from(new Set(input.cleanerIds.filter((id) => Number.isFinite(id) && id > 0)));

  const run = async (tx: Prisma.TransactionClient) => {
    await lockTaskAssignments(tx, input.taskId);
    const existing = await tx.taskAssignment.findMany({
      where: { taskId: input.taskId },
      select: assignmentSelect,
    });
    const wantedSet = new Set(wanted);
    const existingByUser = new Map(existing.map((row) => [row.userId, row]));

    const addedUserIds: number[] = [];
    const removedUserIds: number[] = [];
    const retainedUserIds: number[] = [];
    const keptUserIds: number[] = [];

    for (const row of existing) {
      if (wantedSet.has(row.userId)) {
        keptUserIds.push(row.userId);
        continue;
      }
      if (assignmentHasWorkData(row)) {
        retainedUserIds.push(row.userId);
        keptUserIds.push(row.userId);
        continue;
      }
      await tx.taskAssignment.delete({ where: { id: row.id } });
      removedUserIds.push(row.userId);
    }

    for (const userId of wanted) {
      if (existingByUser.has(userId)) continue;
      await tx.taskAssignment.create({
        data: { taskId: input.taskId, userId },
      });
      addedUserIds.push(userId);
      keptUserIds.push(userId);
    }

    return { keptUserIds, addedUserIds, removedUserIds, retainedUserIds };
  };

  const result = input.tx
    ? await run(input.tx)
    : await prisma.$transaction((tx) => run(tx), { timeout: 20000 });

  if (!input.tx) {
    await notifyRetainedAssignments({
      companyId: input.companyId,
      taskId: input.taskId,
      retainedUserIds: result.retainedUserIds,
      reason: input.reason,
    });
  }

  return result;
}

export async function notifyRetainedTaskAssignments(input: {
  companyId: number;
  taskId: number;
  retainedUserIds: number[];
  reason: string;
}) {
  await notifyRetainedAssignments(input);
}

export type { Db };
