import prisma from '@/lib/prisma';
import { requireCompanyId } from './scope';

export async function companyOwnsEntity(
  companyId: number,
  entityType: string | null | undefined,
  entityId: number | null | undefined
): Promise<boolean> {
  const scoped = requireCompanyId(companyId);
  const id = Number(entityId);
  if (!entityType || !Number.isInteger(id) || id <= 0) return !entityId;
  if (entityType === 'company') return id === scoped;
  if (entityType === 'task') {
    return Boolean(await prisma.task.findFirst({ where: { id, companyId: scoped }, select: { id: true } }));
  }
  if (entityType === 'invoice') {
    return Boolean(await prisma.clientInvoice.findFirst({ where: { id, companyId: scoped }, select: { id: true } }));
  }
  if (entityType === 'note') {
    return Boolean(
      await prisma.note.findFirst({
        where: {
          id,
          OR: [{ task: { companyId: scoped } }, { property: { companyId: scoped } }],
        },
        select: { id: true },
      })
    );
  }
  if (entityType === 'booking') {
    return Boolean(await prisma.bookingRequest.findFirst({ where: { id, companyId: scoped }, select: { id: true } }));
  }
  if (entityType === 'client') {
    return Boolean(await prisma.client.findFirst({ where: { id, companyId: scoped }, select: { id: true } }));
  }
  if (entityType === 'property') {
    return Boolean(await prisma.property.findFirst({ where: { id, companyId: scoped }, select: { id: true } }));
  }
  if (entityType === 'approval') {
    return Boolean(await prisma.coownerApproval.findFirst({ where: { id, companyId: scoped }, select: { id: true } }));
  }
  return false;
}

export async function scopedEntityOrNull(
  companyId: number,
  entityType: string | null | undefined,
  entityId: number | null | undefined
): Promise<{ entityType: string | null; entityId: number | null }> {
  if (!entityType || !entityId) return { entityType: entityType || null, entityId: entityId || null };
  const owned = await companyOwnsEntity(companyId, entityType, entityId);
  return owned ? { entityType, entityId } : { entityType: null, entityId: null };
}
