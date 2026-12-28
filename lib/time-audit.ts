import prisma from '@/lib/prisma';
import { Prisma } from '@prisma/client';

export async function recordTimeAuditEvent(input: {
  companyId: number;
  assignmentId: number;
  actorId: number;
  eventType: string;
  originalStartedAt?: Date | null;
  originalEndedAt?: Date | null;
  originalDurationMinutes?: number | null;
  newStartedAt?: Date | null;
  newEndedAt?: Date | null;
  newDurationMinutes?: number | null;
  reason?: string | null;
  reviewNote?: string | null;
  metadata?: Record<string, unknown> | null;
}) {
  await prisma.timeAuditEvent.create({
    data: {
      companyId: input.companyId,
      assignmentId: input.assignmentId,
      actorId: input.actorId,
      eventType: input.eventType,
      originalStartedAt: input.originalStartedAt ?? null,
      originalEndedAt: input.originalEndedAt ?? null,
      originalDurationMinutes: input.originalDurationMinutes ?? null,
      newStartedAt: input.newStartedAt ?? null,
      newEndedAt: input.newEndedAt ?? null,
      newDurationMinutes: input.newDurationMinutes ?? null,
      reason: input.reason ?? null,
      reviewNote: input.reviewNote ?? null,
      metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
