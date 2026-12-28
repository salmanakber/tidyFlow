import prisma from '@/lib/prisma';
import { durationMinutesBetween, normalizeSalaryType } from '@/lib/compensation';
import { recordTimeAuditEvent } from '@/lib/time-audit';
import { syncTaskHoursToWorkingHours } from '@/lib/task-time-log';
import { warnRepeatedManualCorrections } from '@/lib/time-anomalies';

export async function createManualTimeEntry(input: {
  companyId: number;
  requesterId: number;
  assignmentId?: number;
  taskId?: number;
  proposedStartedAt: Date;
  proposedEndedAt: Date;
  reason: string;
}) {
  if (
    Number.isNaN(input.proposedStartedAt.getTime()) ||
    Number.isNaN(input.proposedEndedAt.getTime())
  ) {
    throw new Error('Enter a valid start and end time');
  }
  if (!(input.proposedEndedAt.getTime() > input.proposedStartedAt.getTime())) {
    throw new Error('End time must be after start time');
  }
  const duration = durationMinutesBetween(input.proposedStartedAt, input.proposedEndedAt);
  if (duration > 24 * 60) {
    throw new Error('Manual time cannot exceed 24 hours');
  }
  if (!input.reason.trim()) {
    throw new Error('An explanation is required');
  }

  let assignment = input.assignmentId
    ? await prisma.taskAssignment.findFirst({
        where: { id: input.assignmentId, task: { companyId: input.companyId } },
        include: { user: { select: { salaryType: true } }, task: { select: { id: true } } },
      })
    : null;

  if (!assignment && input.taskId) {
    const task = await prisma.task.findFirst({
      where: { id: input.taskId, companyId: input.companyId },
      select: { id: true, assignedUserId: true },
    });
    if (!task) throw new Error('Assignment not found');

    assignment = await prisma.taskAssignment.findFirst({
      where: {
        taskId: input.taskId,
        userId: input.requesterId,
        task: { companyId: input.companyId },
      },
      include: { user: { select: { salaryType: true } }, task: { select: { id: true } } },
    });

    if (!assignment && task.assignedUserId === input.requesterId) {
      assignment = await prisma.taskAssignment.create({
        data: { taskId: input.taskId, userId: input.requesterId },
        include: { user: { select: { salaryType: true } }, task: { select: { id: true } } },
      });
    }
  }

  if (!assignment) throw new Error('Assignment not found');
  if (assignment.userId !== input.requesterId) {
    throw new Error('You can only submit manual time for your own assignment');
  }

  const salaryType = normalizeSalaryType(assignment.user.salaryType);
  if (salaryType && salaryType !== 'hourly') {
    throw new Error('Manual time entry is only available for hourly cleaners');
  }

  const pending = await prisma.manualTimeEntry.findFirst({
    where: { assignmentId: assignment.id, status: 'pending' },
  });
  if (pending) {
    throw new Error('A pending manual time entry already exists for this job');
  }

  const created = await prisma.manualTimeEntry.create({
    data: {
      companyId: input.companyId,
      assignmentId: assignment.id,
      requesterId: input.requesterId,
      proposedStartedAt: input.proposedStartedAt,
      proposedEndedAt: input.proposedEndedAt,
      reason: input.reason.trim(),
      originalStartedAt: assignment.startedAt,
      originalEndedAt: assignment.endedAt,
      originalDurationMinutes: assignment.editedDurationMinutes ?? assignment.durationMinutes,
      status: 'pending',
    },
  });

  await recordTimeAuditEvent({
    companyId: input.companyId,
    assignmentId: assignment.id,
    actorId: input.requesterId,
    eventType: 'manual_time_submitted',
    originalStartedAt: assignment.startedAt,
    originalEndedAt: assignment.endedAt,
    originalDurationMinutes: assignment.editedDurationMinutes ?? assignment.durationMinutes,
    newStartedAt: input.proposedStartedAt,
    newEndedAt: input.proposedEndedAt,
    newDurationMinutes: duration,
    reason: input.reason.trim(),
  });

  await warnRepeatedManualCorrections({
    userId: input.requesterId,
    companyId: input.companyId,
    assignmentId: assignment.id,
  }).catch(() => {});

  return created;
}

export async function reviewManualTimeEntry(input: {
  id: number;
  companyId: number;
  reviewerId: number;
  action: 'approve' | 'reject';
  reviewNote?: string | null;
}) {
  const existing = await prisma.manualTimeEntry.findFirst({
    where: { id: input.id, companyId: input.companyId },
    include: { assignment: true },
  });
  if (!existing) throw new Error('Manual time entry not found');
  if (existing.status !== 'pending') throw new Error('Entry already reviewed');

  if (input.action === 'reject') {
    const updated = await prisma.manualTimeEntry.update({
      where: { id: existing.id },
      data: {
        status: 'rejected',
        reviewedById: input.reviewerId,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote ?? null,
      },
    });
    await recordTimeAuditEvent({
      companyId: input.companyId,
      assignmentId: existing.assignmentId,
      actorId: input.reviewerId,
      eventType: 'manual_time_rejected',
      originalStartedAt: existing.originalStartedAt,
      originalEndedAt: existing.originalEndedAt,
      originalDurationMinutes: existing.originalDurationMinutes,
      newStartedAt: existing.proposedStartedAt,
      newEndedAt: existing.proposedEndedAt,
      reason: existing.reason,
      reviewNote: input.reviewNote,
    });
    return updated;
  }

  const duration = durationMinutesBetween(existing.proposedStartedAt, existing.proposedEndedAt);

  await prisma.$transaction([
    prisma.taskAssignment.update({
      where: { id: existing.assignmentId },
      data: {
        startedAt: existing.proposedStartedAt,
        endedAt: existing.proposedEndedAt,
        durationMinutes: existing.assignment.durationMinutes ?? duration,
        editedDurationMinutes: duration,
        editedBy: input.reviewerId,
        editedAt: new Date(),
        trackerActive: false,
        onBreak: false,
        breakStartedAt: null,
      },
    }),
    prisma.manualTimeEntry.update({
      where: { id: existing.id },
      data: {
        status: 'approved',
        reviewedById: input.reviewerId,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote ?? null,
      },
    }),
  ]);

  // Approved manual hours still go through working-hours as pending unless already approved
  // by this manager action — keep them pending so payroll never includes unreviewed hours
  // from other sources. Manager approval of the manual entry is the authorization gate;
  // we mark the day's hours pending for the existing payroll approval step unless the
  // company already auto-approves during payroll generate.
  await syncTaskHoursToWorkingHours({
    userId: existing.assignment.userId,
    companyId: input.companyId,
    taskId: existing.assignment.taskId,
    hours: duration / 60,
    workDate: existing.proposedStartedAt,
  });

  await recordTimeAuditEvent({
    companyId: input.companyId,
    assignmentId: existing.assignmentId,
    actorId: input.reviewerId,
    eventType: 'manual_time_approved',
    originalStartedAt: existing.originalStartedAt,
    originalEndedAt: existing.originalEndedAt,
    originalDurationMinutes: existing.originalDurationMinutes,
    newStartedAt: existing.proposedStartedAt,
    newEndedAt: existing.proposedEndedAt,
    newDurationMinutes: duration,
    reason: existing.reason,
    reviewNote: input.reviewNote,
  });

  return prisma.manualTimeEntry.findUnique({ where: { id: existing.id } });
}
