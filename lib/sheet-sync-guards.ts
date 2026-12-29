import prisma from '@/lib/prisma';
import { notifyManagersSheetOpenShiftBlocked } from '@/lib/notifications';

const STATUS_RANK: Record<string, number> = {
  DRAFT: 0,
  PLANNED: 1,
  RESERVED: 1,
  AWAITING: 1,
  ASSIGNED: 2,
  IN_PROGRESS: 3,
  SUBMITTED: 4,
  QA_REVIEW: 5,
  REJECTED: 5,
  APPROVED: 6,
  COMPLETED: 6,
  ARCHIVED: 7,
};

export function isPostSubmitStatus(status: string): boolean {
  return (STATUS_RANK[status] ?? -1) >= STATUS_RANK.SUBMITTED;
}

export function sheetWouldMoveStatusBackwards(currentStatus: string, inboundStatus: string): boolean {
  if (!isPostSubmitStatus(currentStatus)) return false;
  const currentRank = STATUS_RANK[currentStatus];
  const inboundRank = STATUS_RANK[inboundStatus];
  if (currentRank == null || inboundRank == null) return false;
  return inboundRank < currentRank;
}

export async function markPendingSheetStatusWrite(companyId: number, taskId: number, status: string) {
  await prisma.sheetStatusWrite.upsert({
    where: { taskId },
    create: { taskId, companyId, status },
    update: { companyId, status },
  });
}

export async function clearPendingSheetStatusWrite(taskId: number, status?: string) {
  await prisma.sheetStatusWrite.deleteMany({
    where: status ? { taskId, status } : { taskId },
  });
}

export async function getPendingSheetStatusWrite(taskId: number) {
  return prisma.sheetStatusWrite.findUnique({
    where: { taskId },
    select: { companyId: true, status: true },
  });
}

export async function listPendingSheetStatusWrites(companyId: number) {
  return prisma.sheetStatusWrite.findMany({
    where: { companyId },
    select: { taskId: true, status: true },
  });
}

export async function taskHasOpenShift(taskId: number): Promise<boolean> {
  const open = await prisma.taskAssignment.findFirst({
    where: {
      taskId,
      startedAt: { not: null },
      endedAt: null,
    },
    select: { id: true },
  });
  return !!open;
}

export type InboundSheetTaskGuardResult = {
  status: string;
  propertyId: number;
  frozeOpenShift: boolean;
  keptPendingStatus: boolean;
  blockedBackwardStatus: boolean;
};

export async function guardInboundSheetTaskFields(input: {
  companyId: number;
  taskId: number;
  taskTitle: string;
  currentStatus: string;
  currentPropertyId: number;
  inboundStatus: string;
  inboundPropertyId: number;
}): Promise<InboundSheetTaskGuardResult> {
  const openShift = await taskHasOpenShift(input.taskId);
  const pending = await getPendingSheetStatusWrite(input.taskId);
  if (pending && pending.status === input.inboundStatus) {
    await clearPendingSheetStatusWrite(input.taskId, pending.status);
  }
  const pendingMismatch = !!pending && pending.status !== input.inboundStatus;
  const backward = sheetWouldMoveStatusBackwards(input.currentStatus, input.inboundStatus);

  let status = input.inboundStatus;
  let propertyId = input.inboundPropertyId;
  let frozeOpenShift = false;
  let keptPendingStatus = false;
  let blockedBackwardStatus = false;

  if (openShift) {
    if (status !== input.currentStatus || propertyId !== input.currentPropertyId) {
      frozeOpenShift = true;
    }
    status = input.currentStatus;
    propertyId = input.currentPropertyId;
  } else {
    if (pendingMismatch) {
      status = input.currentStatus;
      keptPendingStatus = true;
    }
    if (backward) {
      status = input.currentStatus;
      blockedBackwardStatus = true;
    }
  }

  if (frozeOpenShift) {
    await notifyManagersSheetOpenShiftBlocked({
      companyId: input.companyId,
      taskId: input.taskId,
      taskTitle: input.taskTitle,
      requestedStatus: input.inboundStatus,
    });
  }

  return {
    status,
    propertyId,
    frozeOpenShift,
    keptPendingStatus,
    blockedBackwardStatus,
  };
}
