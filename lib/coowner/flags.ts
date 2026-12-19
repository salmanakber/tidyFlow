/**
 * AI Workforce is off unless ALL gates are true:
 * 1. Env kill switch is not explicitly off (`AI_COOWNER_ENABLED=false`)
 * 2. Platform admin setting `ai_coowner_platform_enabled` (defaults on)
 * 3. `companies.ai_coowner_enabled = true`
 *    Standard and Premium companies are enabled by default. Admins can still turn a company off.
 */

export function isAiCoownerGloballyEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const raw = String(env.AI_COOWNER_ENABLED || '')
    .trim()
    .toLowerCase();
  if (!raw) return true;
  return raw === 'true' || raw === '1' || raw === 'yes' || raw === 'on';
}

export function isAiCoownerEnabled(input: {
  companyEnabled?: boolean | null;
  platformEnabled?: boolean | null;
  env?: NodeJS.ProcessEnv;
}): boolean {
  return (
    isAiCoownerGloballyEnabled(input.env) &&
    input.platformEnabled === true &&
    input.companyEnabled === true
  );
}

export const COOWNER_ACCESS_ROLES = ['OWNER', 'COMPANY_ADMIN'] as const;

export function canAccessAiWorkforce(role: unknown): boolean {
  return COOWNER_ACCESS_ROLES.includes(
    String(role || '')
      .toUpperCase()
      .trim() as (typeof COOWNER_ACCESS_ROLES)[number]
  );
}

export function planAllowsAiWorkforce(tier: string | null | undefined): boolean {
  const plan = String(tier || '')
    .toUpperCase()
    .trim();
  return plan === 'STANDARD' || plan === 'PREMIUM';
}
