import prisma from '@/lib/prisma';

export async function acquireLease(key: string, owner: string, ttlMs: number, now = new Date()): Promise<boolean> {
  const expiresAt = new Date(now.getTime() + ttlMs);
  let existing = await prisma.coownerLease.findUnique({ where: { key } });
  if (!existing) {
    try {
      await prisma.coownerLease.create({ data: { key, owner, expiresAt } });
      return true;
    } catch {
      existing = await prisma.coownerLease.findUnique({ where: { key } });
      if (!existing) return false;
    }
  }
  if (existing.owner === owner || existing.expiresAt.getTime() <= now.getTime()) {
    const updated = await prisma.coownerLease.updateMany({
      where: {
        key,
        OR: [{ owner }, { expiresAt: { lte: now } }],
      },
      data: { owner, expiresAt },
    });
    return updated.count === 1;
  }
  return false;
}

export async function renewLease(key: string, owner: string, ttlMs: number, now = new Date()): Promise<boolean> {
  const updated = await prisma.coownerLease.updateMany({
    where: { key, owner, expiresAt: { gt: now } },
    data: { expiresAt: new Date(now.getTime() + ttlMs) },
  });
  return updated.count === 1;
}

export async function releaseLease(key: string, owner: string): Promise<void> {
  await prisma.coownerLease.deleteMany({ where: { key, owner } });
}
