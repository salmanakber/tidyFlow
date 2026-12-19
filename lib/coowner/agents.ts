import prisma from '@/lib/prisma';
import { capabilitiesForPreset, getRoleTemplate, maxAgentsForPlan, planAllowsAiWorkforce } from './roles';
import { getCoownerPlatformSettings } from './platform-settings';
import { requireCompanyId } from './scope';
import type { CoownerPreset, CoownerRole } from './types';

const DEFAULT_PALETTE = ['#0EA880', '#34D399', '#38BDF8'];

export async function createAgent(input: {
  companyId: number;
  name: string;
  role?: string;
  tone?: string;
  authorityPreset?: string;
  colorPalette?: string[];
  monthlyCreditLimit?: number;
  monthlyBudgetCents?: number;
  rolePrompt?: string;
}) {
  const companyId = requireCompanyId(input.companyId);
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { planTier: true },
  });
  const existing = await prisma.coownerAgent.count({
    where: { companyId, status: { not: 'archived' } },
  });
  if (!planAllowsAiWorkforce(company?.planTier)) {
    throw new Error('AI Workforce is available on Standard and Premium plans');
  }
  if (existing >= maxAgentsForPlan(company?.planTier)) {
    throw new Error('This plan has reached its AI Workforce agent limit');
  }

  const settings = await getCoownerPlatformSettings();
  const role = (input.role || 'operations') as CoownerRole;
  const preset = (input.authorityPreset || 'balanced') as CoownerPreset;
  const template = getRoleTemplate(role);
  const agent = await prisma.coownerAgent.create({
    data: {
      companyId,
      name: input.name.trim() || template.label,
      role: template.role,
      tone: input.tone || 'professional',
      authorityPreset: preset,
      colorPalette: input.colorPalette?.length === 3 ? input.colorPalette : DEFAULT_PALETTE,
      monthlyCreditLimit:
        input.monthlyCreditLimit && input.monthlyCreditLimit > 0
          ? Math.floor(input.monthlyCreditLimit)
          : settings.defaultCreditLimit,
      monthlyBudgetCents:
        input.monthlyBudgetCents && input.monthlyBudgetCents > 0
          ? Math.floor(input.monthlyBudgetCents)
          : settings.defaultBudgetCents,
      rolePrompt: input.rolePrompt || null,
      status: 'active',
    },
  });

  const caps = capabilitiesForPreset(template.role, preset);
  await prisma.coownerPermission.createMany({
    data: Object.entries(caps).map(([capability, mode]) => ({
      agentId: agent.id,
      companyId,
      capability,
      mode,
    })),
  });

  return agent;
}
