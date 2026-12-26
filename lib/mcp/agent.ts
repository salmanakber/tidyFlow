import prisma from '@/lib/prisma';
import { capabilitiesForPreset, ALL_CAPABILITIES } from '@/lib/coowner/roles';
import { MCP_CONNECTOR_AGENT_NAME } from '@/lib/coowner/mcp-agent';
import { ensureMissingCapabilities } from '@/lib/coowner/permissions';
import { getMcpStore } from './store';

const MCP_BLOCKED_CAPABILITIES = new Set(['payroll.write', 'pricing.write', 'records.delete']);

export async function ensureMcpAgent(companyId: number): Promise<number> {
  const store = getMcpStore();
  const config = await store.getCompanyConfig(companyId);
  if (config.agentId) {
    const existing = await prisma.coownerAgent.findFirst({
      where: { id: config.agentId, companyId, status: { not: 'archived' } },
      select: { id: true },
    });
    if (existing) {
      await ensureMissingCapabilities(companyId, existing.id);
      return existing.id;
    }
  }

  const named = await prisma.coownerAgent.findFirst({
    where: { companyId, name: MCP_CONNECTOR_AGENT_NAME, status: { not: 'archived' } },
    select: { id: true },
  });
  if (named) {
    config.agentId = named.id;
    await store.saveCompanyConfig(companyId, config);
    await ensureMissingCapabilities(companyId, named.id);
    return named.id;
  }

  const agent = await prisma.coownerAgent.create({
    data: {
      companyId,
      name: MCP_CONNECTOR_AGENT_NAME,
      role: 'custom',
      tone: 'professional',
      authorityPreset: 'cautious',
      colorPalette: ['#D97757', '#10A37F', '#0F172A'],
      monthlyCreditLimit: 25000,
      monthlyBudgetCents: 500,
      status: 'active',
    },
  });
  const caps = capabilitiesForPreset('custom', 'cautious');
  await prisma.coownerPermission.createMany({
    data: ALL_CAPABILITIES.map((capability) => ({
      agentId: agent.id,
      companyId,
      capability,
      mode: MCP_BLOCKED_CAPABILITIES.has(capability) ? 'off' : caps[capability] || (capability.endsWith('.read') ? 'auto' : 'ask'),
    })),
    skipDuplicates: true,
  });
  config.agentId = agent.id;
  await store.saveCompanyConfig(companyId, config);
  return agent.id;
}
