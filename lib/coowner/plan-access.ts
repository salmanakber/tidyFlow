import prisma from '@/lib/prisma';
import { getPlanLimits } from '@/lib/subscription';
import { planAllowsAiWorkforce } from './flags';
import { creditsForPlan, maxAgentsForPlan } from './roles';

export type AiWorkforcePlanAllowance = {
  enabled: boolean;
  maxAgents: number;
  creditsPerAgent: number;
  planTier: string;
};

function fallbackAllowance(tier: string | null | undefined): AiWorkforcePlanAllowance {
  const planTier = String(tier || '').toUpperCase() || 'STARTUP';
  const enabled = planAllowsAiWorkforce(planTier);
  return {
    enabled,
    maxAgents: enabled ? maxAgentsForPlan(planTier) : 0,
    creditsPerAgent: enabled ? creditsForPlan(planTier) : 0,
    planTier,
  };
}

export async function getAiWorkforcePlanAllowance(
  tier: string | null | undefined
): Promise<AiWorkforcePlanAllowance> {
  const fallback = fallbackAllowance(tier);
  try {
    const limits = await getPlanLimits(fallback.planTier);
    const uninitializedIncludedPlan =
      fallback.enabled &&
      limits.aiWorkforceEnabled !== true &&
      Number(limits.maxAiAgents || 0) <= 0 &&
      Number(limits.aiWorkforceCredits || 0) <= 0;
    if (uninitializedIncludedPlan) return fallback;
    const enabled = limits.aiWorkforceEnabled === true && limits.maxAiAgents > 0;
    return {
      enabled,
      maxAgents: enabled ? Math.max(0, limits.maxAiAgents) : 0,
      creditsPerAgent: enabled ? Math.max(0, limits.aiWorkforceCredits) : 0,
      planTier: fallback.planTier,
    };
  } catch {
    return fallback;
  }
}

export async function companyHasAiWorkforcePlan(companyId: number): Promise<AiWorkforcePlanAllowance> {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { planTier: true },
  });
  return getAiWorkforcePlanAllowance(company?.planTier);
}

/** Plan credits are the monthly allowance. Agent records keep a matching cap for older screens. */
export function effectiveCreditLimit(agentLimit: number, planCredits: number): number {
  if (planCredits > 0) return planCredits;
  return Math.max(0, Math.floor(agentLimit || 0));
}

export function clampCreditLimit(requested: number | undefined, planCredits: number, fallback: number): number {
  const cap = planCredits > 0 ? planCredits : Math.max(0, Math.floor(fallback || 0));
  if (requested && requested > 0) return Math.min(Math.floor(requested), cap || Math.floor(requested));
  return cap;
}

/** When a company moves onto Standard or Premium, turn AI Workforce on by default. */
export async function enableAiWorkforceForPlan(
  companyId: number,
  planTier: string | null | undefined
): Promise<void> {
  const allowance = await getAiWorkforcePlanAllowance(planTier);
  if (!allowance.enabled) return;
  await prisma.company.update({
    where: { id: companyId },
    data: { aiCoownerEnabled: true },
  });
}
