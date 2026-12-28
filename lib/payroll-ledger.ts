import prisma from './prisma';

export class PayrollLedgerLockedError extends Error {
  code = 'PAYROLL_LEDGER_LOCKED' as const;
  constructor(message = 'Hours are locked because payroll has been approved or paid.') {
    super(message);
    this.name = 'PayrollLedgerLockedError';
  }
}

/** Lock all approved/paid source hours for a payroll period when payroll is approved or paid. */
export async function lockHoursForPayrollRecord(
  payrollRecordId: number,
  userId: number,
  periodStart: Date,
  periodEnd: Date,
  lockedBy: number,
) {
  const now = new Date();
  const start = new Date(periodStart);
  start.setHours(0, 0, 0, 0);
  const end = new Date(periodEnd);
  end.setHours(23, 59, 59, 999);

  await prisma.workingHoursSubmission.updateMany({
    where: {
      userId,
      date: { gte: start, lte: end },
      status: { in: ['approved', 'paid'] },
      lockedAt: null,
    },
    data: {
      lockedAt: now,
      lockedBy,
      payrollRecordId,
      status: 'locked',
    },
  });

  await prisma.payrollRecord.update({
    where: { id: payrollRecordId },
    data: { lockedAt: now, lockedBy },
  });
}

export function isSubmissionLocked(row: { lockedAt?: Date | null; status?: string | null }) {
  return Boolean(row.lockedAt) || row.status === 'locked' || row.status === 'paid';
}

export async function isHoursDateLocked(userId: number, date: Date): Promise<boolean> {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);

  const locked = await prisma.workingHoursSubmission.findFirst({
    where: {
      userId,
      date: { gte: dayStart, lte: dayEnd },
      lockedAt: { not: null },
    },
    select: { id: true },
  });
  return Boolean(locked);
}

/**
 * Date-level lock no longer blocks later work on the same day.
 * Locked submissions stay frozen; new hours go onto a fresh pending log.
 */
export async function assertHoursEditable(_userId: number, _date: Date) {
  return;
}

export async function findOpenHoursSubmission(userId: number, date: Date) {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);

  return prisma.workingHoursSubmission.findFirst({
    where: {
      userId,
      date: { gte: dayStart, lte: dayEnd },
      lockedAt: null,
      status: { notIn: ['locked', 'paid'] },
    },
    include: { tasks: true },
    orderBy: { id: 'desc' },
  });
}

export async function findLockedSubmissionForTask(userId: number, taskId: number) {
  return prisma.workingHoursSubmissionTask.findFirst({
    where: {
      taskId,
      workingHoursSubmission: {
        userId,
        OR: [{ lockedAt: { not: null } }, { status: { in: ['locked', 'paid'] } }],
      },
    },
    include: {
      workingHoursSubmission: { select: { id: true, status: true, lockedAt: true } },
    },
  });
}

export async function assertSubmissionEditable(submissionId: number) {
  const row = await prisma.workingHoursSubmission.findUnique({
    where: { id: submissionId },
    select: { lockedAt: true, status: true },
  });
  if (!row) return;
  if (row.lockedAt || row.status === 'locked') {
    throw new PayrollLedgerLockedError();
  }
}

export async function assertUserHasNoLockedPayrollInPeriod(
  userId: number,
  periodStart: Date,
  periodEnd: Date,
) {
  const lockedPayroll = await prisma.payrollRecord.findFirst({
    where: {
      userId,
      periodStart: { lte: periodEnd },
      periodEnd: { gte: periodStart },
      status: { in: ['approved', 'paid'] },
      lockedAt: { not: null },
    },
    select: { id: true },
  });
  if (lockedPayroll) {
    throw new PayrollLedgerLockedError(
      'Cannot modify hours for a period with approved or paid payroll.',
    );
  }
}
