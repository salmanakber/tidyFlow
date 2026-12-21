import prisma from '@/lib/prisma';
import { isPrismaUniqueConflict } from './company-settings';
import { activeMemories, formatMemoryForPrompt, type MemoryRow } from './memory-rules';
import { requireCompanyId } from './scope';
import { looksLikePromptInjection } from './untrusted';

export async function upsertMemory(input: {
  companyId: number;
  agentId?: number | null;
  role?: string | null;
  kind: string;
  key: string;
  content: string;
  source?: string;
  expiresAt?: Date | null;
}) {
  const companyId = requireCompanyId(input.companyId);
  const content = String(input.content || '').trim().slice(0, 1000);
  if (!content || looksLikePromptInjection(content)) return null;
  if ((input.kind === 'policy' || input.kind === 'company_rule') && input.source && !['owner', 'meeting', 'system'].includes(input.source)) {
    return null;
  }
  try {
    return await prisma.coownerMemory.upsert({
      where: { companyId_kind_key: { companyId, kind: input.kind, key: input.key } },
      create: {
        companyId,
        agentId: input.agentId ?? null,
        role: input.role ?? null,
        kind: input.kind,
        key: input.key,
        content,
        source: input.source || 'system',
        status: 'active',
        expiresAt: input.expiresAt ?? null,
      },
      update: {
        content,
        agentId: input.agentId ?? null,
        role: input.role ?? null,
        source: input.source || 'system',
        status: 'active',
        expiresAt: input.expiresAt ?? null,
      },
    });
  } catch (error) {
    if (!isPrismaUniqueConflict(error)) throw error;
    return prisma.coownerMemory.findUnique({
      where: { companyId_kind_key: { companyId, kind: input.kind, key: input.key } },
    });
  }
}

export async function listActiveMemories(companyId: number, role?: string | null): Promise<MemoryRow[]> {
  const rows = await prisma.coownerMemory.findMany({
    where: { companyId: requireCompanyId(companyId), status: 'active' },
    orderBy: { updatedAt: 'desc' },
    take: 40,
  });
  return activeMemories(
    rows.map((row) => ({
      kind: row.kind,
      key: row.key,
      content: row.content,
      role: row.role,
      status: row.status,
      expiresAt: row.expiresAt,
    })),
    new Date(),
    role
  );
}

export async function memoryPrompt(companyId: number, role?: string | null): Promise<string> {
  return formatMemoryForPrompt(await listActiveMemories(companyId, role));
}

export async function correctMemory(companyId: number, id: number, content: string) {
  const row = await prisma.coownerMemory.findFirst({
    where: { id, companyId: requireCompanyId(companyId), status: { not: 'deleted' } },
  });
  if (!row) throw new Error('Memory not found in this company');
  if (looksLikePromptInjection(content)) throw new Error('That memory text cannot be stored');
  return prisma.coownerMemory.update({
    where: { id: row.id },
    data: { content: content.trim().slice(0, 1000), status: 'corrected', source: 'owner' },
  }).then(async (updated) => {
    return prisma.coownerMemory.update({
      where: { id: updated.id },
      data: { status: 'active' },
    });
  });
}

export async function deleteMemory(companyId: number, id: number) {
  const row = await prisma.coownerMemory.findFirst({
    where: { id, companyId: requireCompanyId(companyId) },
  });
  if (!row) throw new Error('Memory not found in this company');
  return prisma.coownerMemory.update({
    where: { id: row.id },
    data: { status: 'deleted' },
  });
}

export async function expireOldMemories(companyId: number, now = new Date()) {
  await prisma.coownerMemory.updateMany({
    where: {
      companyId: requireCompanyId(companyId),
      status: 'active',
      expiresAt: { lte: now },
    },
    data: { status: 'deleted' },
  });
}
