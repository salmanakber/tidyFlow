import prisma from '@/lib/prisma';
import { computeVisitEarning, normalizeSalaryType } from '@/lib/compensation';

const COMPLETED_VISIT_STATUSES = new Set(['SUBMITTED', 'APPROVED', 'COMPLETED', 'QA_REVIEW']);

export async function snapshotAssignmentPay(assignmentId: number): Promise<void> {
  const assignment = await prisma.taskAssignment.findUnique({
    where: { id: assignmentId },
    include: {
      user: {
        select: {
          salaryType: true,
          defaultPerVisitRate: true,
        },
      },
    },
  });
  if (!assignment) return;
  if (assignment.payRateOverridden && assignment.payRate != null) return;
  if (assignment.visitEarningLoggedAt) return;

  const payType = normalizeSalaryType(assignment.user.salaryType) ?? assignment.payType;
  const data: { payType?: string | null; payRate?: number | null } = {};

  if (payType && assignment.payType !== payType) {
    data.payType = payType;
  }

  // Freeze the per-visit rate at assignment time so later profile changes
  // do not rewrite historical earnings. Hourly/monthly keep existing payroll paths.
  if (payType === 'per_visit' && assignment.payRate == null) {
    const rate = assignment.user.defaultPerVisitRate != null
      ? Number(assignment.user.defaultPerVisitRate)
      : null;
    if (rate != null && Number.isFinite(rate)) {
      data.payRate = rate;
    }
  }

  if (Object.keys(data).length > 0) {
    await prisma.taskAssignment.update({
      where: { id: assignment.id },
      data,
    });
  }
}

export async function snapshotPayForTaskAssignments(taskId: number): Promise<void> {
  const assignments = await prisma.taskAssignment.findMany({
    where: { taskId },
    select: { id: true },
  });
  for (const assignment of assignments) {
    await snapshotAssignmentPay(assignment.id);
  }
}

export async function overrideAssignmentPayRate(input: {
  assignmentId: number;
  companyId: number;
  payRate: number;
  actorId: number;
  reason?: string | null;
}): Promise<void> {
  if (!Number.isFinite(input.payRate) || input.payRate < 0) {
    throw new Error('Pay rate must be zero or greater');
  }

  const assignment = await prisma.taskAssignment.findFirst({
    where: { id: input.assignmentId, task: { companyId: input.companyId } },
    include: { task: { select: { id: true, companyId: true } } },
  });
  if (!assignment) throw new Error('Assignment not found');
  if (assignment.visitEarningLoggedAt) {
    throw new Error('This visit earning is already logged and cannot be changed from the default rate');
  }

  await prisma.taskAssignment.update({
    where: { id: assignment.id },
    data: {
      payType: 'per_visit',
      payRate: input.payRate,
      payRateOverridden: true,
    },
  });

  await prisma.timeAuditEvent.create({
    data: {
      companyId: input.companyId,
      assignmentId: assignment.id,
      actorId: input.actorId,
      eventType: 'pay_rate_override',
      reason: input.reason || 'Assignment-level per-visit rate override',
      metadata: {
        previousPayRate: assignment.payRate != null ? Number(assignment.payRate) : null,
        newPayRate: input.payRate,
      },
    },
  });
}

export async function logPerVisitEarningIfNeeded(input: {
  taskId: number;
  userId: number;
  companyId: number;
}): Promise<void> {
  const assignment = await prisma.taskAssignment.findUnique({
    where: { taskId_userId: { taskId: input.taskId, userId: input.userId } },
    include: {
      user: { select: { salaryType: true, defaultPerVisitRate: true } },
      task: { select: { status: true, companyId: true } },
    },
  });
  if (!assignment || assignment.task.companyId !== input.companyId) return;
  if (assignment.visitEarningLoggedAt) return;

  await snapshotAssignmentPay(assignment.id);

  const refreshed = await prisma.taskAssignment.findUnique({
    where: { id: assignment.id },
  });
  if (!refreshed || refreshed.visitEarningLoggedAt) return;

  const payType = normalizeSalaryType(refreshed.payType) ?? normalizeSalaryType(assignment.user.salaryType);
  if (payType !== 'per_visit') return;

  const completed =
    !!refreshed.endedAt || COMPLETED_VISIT_STATUSES.has(String(assignment.task.status));
  if (!completed) return;

  const rate =
    refreshed.payRate != null
      ? Number(refreshed.payRate)
      : assignment.user.defaultPerVisitRate != null
        ? Number(assignment.user.defaultPerVisitRate)
        : null;
  const earning = computeVisitEarning(rate);
  if (earning == null) return;

  await prisma.taskAssignment.updateMany({
    where: { id: refreshed.id, visitEarningLoggedAt: null },
    data: {
      payType: 'per_visit',
      payRate: rate,
      visitEarning: earning,
      visitEarningLoggedAt: new Date(),
    },
  });
}

export async function sumPerVisitEarningsForPeriod(
  userId: number,
  companyId: number,
  periodStart: Date,
  periodEnd: Date
): Promise<{ total: number; visitCount: number }> {
  const assignments = await prisma.taskAssignment.findMany({
    where: {
      userId,
      task: { companyId },
      visitEarningLoggedAt: { gte: periodStart, lte: periodEnd },
      visitEarning: { not: null },
    },
    select: { visitEarning: true },
  });

  const total = assignments.reduce((sum, row) => sum + Number(row.visitEarning || 0), 0);
  return { total: Math.round(total * 100) / 100, visitCount: assignments.length };
}
