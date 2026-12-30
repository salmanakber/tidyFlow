import type { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';

type Db = Prisma.TransactionClient | typeof prisma;

export const BREAK_TAGS = ['Short Rest', 'Lunch Break', 'Supply / Key Run'] as const;
export type BreakTag = (typeof BREAK_TAGS)[number];

export const taskBreakSelect = {
  id: true,
  tag: true,
  startedAt: true,
  endedAt: true,
} as const;

export function normalizeBreakTag(tag?: string | null): string | null {
  const value = typeof tag === 'string' ? tag.trim() : '';
  if (!value) return null;
  return (BREAK_TAGS as readonly string[]).includes(value) ? value : null;
}

export function serializeTaskBreaks(
  breaks: Array<{ id: number; tag: string | null; startedAt: Date; endedAt: Date | null }> | undefined
) {
  return (breaks || []).map((row) => ({
    id: row.id,
    tag: row.tag,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
  }));
}

export function currentSessionBreaks<T extends { startedAt: string | Date }>(
  breaks: T[],
  sessionStartedAt?: string | Date | null
): T[] {
  if (!sessionStartedAt) return [];
  const start = new Date(sessionStartedAt).getTime();
  return breaks.filter((row) => new Date(row.startedAt).getTime() >= start);
}

export async function closeOpenBreaks(
  db: Db,
  assignmentId: number,
  endedAt: Date
) {
  await db.taskBreak.updateMany({
    where: { assignmentId, endedAt: null },
    data: { endedAt },
  });
}

export async function findBreakByStartedAt(
  db: Db,
  assignmentId: number,
  startedAt: Date
) {
  return db.taskBreak.findUnique({
    where: { assignmentId_startedAt: { assignmentId, startedAt } },
  });
}
