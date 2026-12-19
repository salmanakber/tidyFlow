import prisma from '@/lib/prisma';
import { capabilitiesForPreset, getRoleTemplate } from './roles';
import { getCoownerPlatformSettings } from './platform-settings';
import { clampCreditLimit, getAiWorkforcePlanAllowance } from './plan-access';
import { requireCompanyId } from './scope';
import { normalizeAgentLanguage } from './languages';
import { storkFaceFor } from './avatar';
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
  gender?: string;
  language?: string;
  avatarType?: string;
  avatarRef?: string | null;
}) {
  const companyId = requireCompanyId(input.companyId);
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { planTier: true },
  });
  const existing = await prisma.coownerAgent.count({
    where: { companyId, status: { not: 'archived' } },
  });
  const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
  if (!allowance.enabled) {
    throw new Error('AI Workforce is available on Standard and Premium plans');
  }
  if (existing >= allowance.maxAgents) {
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
      monthlyCreditLimit: clampCreditLimit(
        input.monthlyCreditLimit,
        allowance.creditsPerAgent,
        settings.defaultCreditLimit
      ),
      monthlyBudgetCents:
        input.monthlyBudgetCents && input.monthlyBudgetCents > 0
          ? Math.floor(input.monthlyBudgetCents)
          : settings.defaultBudgetCents,
      rolePrompt: input.rolePrompt || null,
      voiceId: String(input.gender || '').toLowerCase() === 'male' ? 'male' : 'female',
      voiceLanguage: normalizeAgentLanguage(input.language),
      avatarType: input.avatarType === 'photo' ? 'photo' : 'stork',
      avatarRef: input.avatarType === 'photo' ? null : storkFaceFor({ avatarRef: input.avatarRef, gender: input.gender }),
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
