import prisma from '@/lib/prisma';
import { isPrismaUniqueConflict } from './company-settings';
import { requireCompanyId } from './scope';
import { scopedEntityOrNull } from './entity-scope';
import { hasCircularDepends, normalizeDependsOn } from './work-deps';
import { canTransition } from './work-status';

export async function upsertWorkItem(input: {
  companyId: number;
  agentId?: number | null;
  kind: string;
  priority?: string;
  title: string;
  description: string;
  reason: string;
  entityType?: string | null;
  entityId?: number | null;
  dedupeKey: string;
  source?: string;
  dueAt?: Date | null;
  relatedRecords?: unknown;
  parentId?: number | null;
  dependsOn?: number[] | null;
}) {
  const companyId = requireCompanyId(input.companyId);
  const owned = await scopedEntityOrNull(companyId, input.entityType, input.entityId);
  const dependsOn = normalizeDependsOn(input.dependsOn);
  if (input.parentId) {
    const parent = await prisma.coownerWorkItem.findFirst({
      where: { id: input.parentId, companyId },
      select: { id: true },
    });
    if (!parent) throw new Error('Parent work item is not in this company');
  }
  if (dependsOn.length) {
    const related = await prisma.coownerWorkItem.findMany({
      where: { companyId },
      select: { id: true, dependsOn: true },
      take: 200,
    });
    const ids = new Set(related.map((row) => row.id));
    if (dependsOn.some((id) => !ids.has(id))) throw new Error('A dependency is not in this company');
    const graph = new Map(related.map((row) => [row.id, normalizeDependsOn(row.dependsOn)]));
    if (dependsOn.some((id) => hasCircularDepends(id, graph.get(id) || [], graph))) {
      throw new Error('Circular work dependency is not allowed');
    }
  }
  const existing = await prisma.coownerWorkItem.findUnique({
    where: { companyId_dedupeKey: { companyId, dedupeKey: input.dedupeKey } },
  });
  if (existing) return { item: existing, created: false };
  try {
    const item = await prisma.coownerWorkItem.create({
      data: {
        companyId,
        agentId: input.agentId ?? null,
        kind: input.kind,
        priority: input.priority || 'medium',
        status: 'pending',
        title: input.title.slice(0, 180),
        description: input.description.slice(0, 2000),
        reason: input.reason.slice(0, 2000),
        entityType: owned.entityType,
        entityId: owned.entityId,
        dedupeKey: input.dedupeKey,
        source: input.source || 'rule',
        dueAt: input.dueAt ?? null,
        parentId: input.parentId ?? null,
        dependsOn: dependsOn.length ? dependsOn : undefined,
        relatedRecords: input.relatedRecords as object | undefined,
        history: [{ at: new Date().toISOString(), status: 'pending', note: 'Created' }],
      },
    });
    return { item, created: true };
  } catch (error) {
    if (!isPrismaUniqueConflict(error)) throw error;
    const raced = await prisma.coownerWorkItem.findUnique({
      where: { companyId_dedupeKey: { companyId, dedupeKey: input.dedupeKey } },
    });
    if (!raced) throw error;
    return { item: raced, created: false };
  }
}

export async function transitionWorkItem(
  companyId: number,
  id: number,
  status: string,
  patch: {
    outcome?: string | null;
    decisionNote?: string | null;
    evidence?: unknown;
    plan?: unknown;
    lastError?: string | null;
    approvalRequired?: boolean;
    verifyKind?: string | null;
    verifyAfter?: Date | null;
    attempts?: number;
  } = {}
) {
  const item = await prisma.coownerWorkItem.findFirst({
    where: { id, companyId: requireCompanyId(companyId) },
  });
  if (!item) throw new Error('Work item not found in this company');
  if (!canTransition(item.status, status)) {
    throw new Error(`Cannot move work from ${item.status} to ${status}`);
  }
  const history = Array.isArray(item.history) ? [...(item.history as object[])] : [];
  history.push({ at: new Date().toISOString(), status, note: patch.decisionNote || patch.outcome || status });
  return prisma.coownerWorkItem.update({
    where: { id: item.id },
    data: {
      status,
      outcome: patch.outcome === undefined ? item.outcome : patch.outcome,
      decisionNote: patch.decisionNote === undefined ? item.decisionNote : patch.decisionNote,
      evidence: patch.evidence === undefined ? undefined : (patch.evidence as object),
      plan: patch.plan === undefined ? undefined : (patch.plan as object),
      lastError: patch.lastError === undefined ? item.lastError : patch.lastError,
      approvalRequired: patch.approvalRequired ?? item.approvalRequired,
      verifyKind: patch.verifyKind === undefined ? item.verifyKind : patch.verifyKind,
      verifyAfter: patch.verifyAfter === undefined ? item.verifyAfter : patch.verifyAfter,
      attempts: patch.attempts ?? item.attempts,
      completedAt: status === 'completed' ? new Date() : item.completedAt,
      history: history.slice(-20),
    },
  });
}
