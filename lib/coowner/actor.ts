import { NextRequest } from 'next/server';
import { requireAuth, resolveAuthenticatedUser } from '@/lib/rbac';
import {
  canAccessAiWorkforce,
  isAiCoownerEnabled,
  isAiCoownerGloballyEnabled,
} from './flags';
import { getCoownerPlatformSettings, type CoownerPlatformSettings } from './platform-settings';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { CoownerScopeError, resolveCoownerWorkspaceCompany } from './scope';
import type { CoownerActor } from './types';
import prisma from '@/lib/prisma';

export const PLATFORM_AI_ADMIN_ROLES = ['SUPER_ADMIN', 'DEVELOPER', 'ADMIN_UNIQUE'];

export function isPlatformAiAdmin(role: unknown): boolean {
  return PLATFORM_AI_ADMIN_ROLES.includes(String(role || '').toUpperCase());
}

export async function resolveCoownerSession(request: NextRequest): Promise<{
  actor: CoownerActor;
  settings?: CoownerPlatformSettings;
  user: { id: number; role: string; companyId: number | null; firstName?: string | null };
  enabled: boolean;
  allowed: boolean;
  planAllowed: boolean;
  planTier: string | null;
  flagsEnabled: boolean;
}> {
  const auth = requireAuth(request);
  if (!auth) throw new CoownerScopeError('Unauthorized', 401);
  const user = await resolveAuthenticatedUser(auth.tokenUser);
  if (!user) throw new CoownerScopeError('Unauthorized', 401);

  const headerCompany = request.headers.get('x-company-id');
  const queryCompany = request.nextUrl.searchParams.get('companyId');
  const requested = headerCompany || queryCompany;
  const workspaceCompanyId = requested ? Number(requested) : Number(user.companyId);

  const role = String(user.role || '');
  const allowed = canAccessAiWorkforce(role);
  if (!allowed) {
    return {
      actor: { userId: user.id, role, companyId: Number(user.companyId || 0) },
      user: {
        id: user.id,
        role,
        companyId: user.companyId,
        firstName: null,
      },
      enabled: false,
      allowed: false,
      planAllowed: false,
      planTier: null,
      flagsEnabled: false,
    };
  }

  const companyId = resolveCoownerWorkspaceCompany({
    user: {
      id: user.id,
      role,
      companyId: user.companyId,
      isActive: user.isActive,
    },
    workspaceCompanyId,
  });

  const [company, settings] = await Promise.all([
    prisma.company.findUnique({
      where: { id: companyId },
      select: { aiCoownerEnabled: true, planTier: true },
    }),
    getCoownerPlatformSettings(),
  ]);

  const flagsEnabled = isAiCoownerEnabled({
    companyEnabled: company?.aiCoownerEnabled,
    platformEnabled: settings.platformEnabled,
  });
  const allowance = await getAiWorkforcePlanAllowance(company?.planTier);
  const planAllowed = allowance.enabled;
  const enabled = flagsEnabled && planAllowed;

  return {
    actor: { userId: user.id, role, companyId },
    settings,
    user: {
      id: user.id,
      role,
      companyId: user.companyId,
      firstName: null,
    },
    enabled,
    allowed: true,
    planAllowed,
    planTier: company?.planTier || null,
    flagsEnabled,
  };
}

export async function requireCoownerActor(request: NextRequest): Promise<{
  actor: CoownerActor;
  settings: CoownerPlatformSettings;
  user: { id: number; role: string; companyId: number | null; firstName?: string | null };
}> {
  const session = await resolveCoownerSession(request);
  if (!session.allowed) {
    throw new CoownerScopeError('AI Workforce is limited to owners and company admins');
  }
  if (!session.flagsEnabled || !session.settings) {
    throw new CoownerScopeError('AI Workforce is turned off', 403);
  }
  if (!session.planAllowed) {
    throw new CoownerScopeError('AI Workforce is available on Standard and Premium plans', 403);
  }
  return { actor: session.actor, user: session.user, settings: session.settings };
}

export function envKillSwitchOn(): boolean {
  return isAiCoownerGloballyEnabled();
}
