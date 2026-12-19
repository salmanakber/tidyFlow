import prisma from '@/lib/prisma';
import { capabilitiesForPreset } from './roles';
import { requireCompanyId } from './scope';

export async function ensureMissingCapabilities(companyId: number, agentId: number) {
  const scoped = requireCompanyId(companyId);
  const agent = await prisma.coownerAgent.findFirst({
    where: { id: agentId, companyId: scoped },
    select: { id: true, role: true, authorityPreset: true },
  });
  if (!agent) return;
  const defaults = capabilitiesForPreset(agent.role, agent.authorityPreset);
  const existing = await prisma.coownerPermission.findMany({
    where: { companyId: scoped, agentId: agent.id },
    select: { capability: true },
  });
  const have = new Set(existing.map((row) => row.capability));
  const missing = Object.entries(defaults).filter(([capability]) => !have.has(capability));
  if (!missing.length) return;
  await prisma.coownerPermission.createMany({
    data: missing.map(([capability, mode]) => ({
      agentId: agent.id,
      companyId: scoped,
      capability,
      mode,
    })),
    skipDuplicates: true,
  });
}
