import prisma from '@/lib/prisma';
import { MCP_AGENT_NAME } from './flags';
import { getMcpStore } from './store';
import { permissionsForMcpAgent, type McpPermissionMap } from './permissions';

export async function ensureMcpAgent(companyId: number): Promise<number> {
  const store = getMcpStore();
  const config = await store.getCompanyConfig(companyId);
  if (config.agentId) {
    const existing = await prisma.coownerAgent.findFirst({
      where: { id: config.agentId, companyId, status: { not: 'archived' } },
      select: { id: true },
    });
    if (existing) return existing.id;
  }

  const named = await prisma.coownerAgent.findFirst({
    where: { companyId, name: MCP_AGENT_NAME, status: { not: 'archived' } },
    select: { id: true },
  });
  if (named) {
    config.agentId = named.id;
    await store.saveCompanyConfig(companyId, config);
    await syncMcpAgentPermissions(companyId, named.id, config.permissions);
    return named.id;
  }

  const agent = await prisma.coownerAgent.create({
    data: {
      companyId,
      name: MCP_AGENT_NAME,
      role: 'custom',
      tone: 'professional',
      authorityPreset: 'cautious',
      colorPalette: ['#0EA880', '#34D399', '#38BDF8'],
      monthlyCreditLimit: 25000,
      monthlyBudgetCents: 500,
      status: 'active',
    },
  });
  config.agentId = agent.id;
  await store.saveCompanyConfig(companyId, config);
  await syncMcpAgentPermissions(companyId, agent.id, config.permissions);
  return agent.id;
}

export async function syncMcpAgentPermissions(
  companyId: number,
  agentId: number,
  permissions?: ReturnType<typeof permissionsForMcpAgent> | McpPermissionMap
) {
  const source =
    permissions || permissionsForMcpAgent((await getMcpStore().getCompanyConfig(companyId)).permissions);
  const rows = Array.isArray(source) ? source : permissionsForMcpAgent(source);
  for (const row of rows) {
    await prisma.coownerPermission.upsert({
      where: { agentId_capability: { agentId, capability: row.capability } },
      create: { agentId, companyId, capability: row.capability, mode: String(row.mode) },
      update: { mode: String(row.mode) },
    });
  }
}
