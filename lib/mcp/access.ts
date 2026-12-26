import prisma from '@/lib/prisma';
import { canUseMcp, isMcpEnabled, planAllowsMcp } from './flags';
import { resolveAccessToken } from './oauth';

export type McpActor = {
  userId: number;
  companyId: number;
  role: string;
  scopes: string[];
  clientId: string;
};

export async function authorizeMcpBearer(header: string | null): Promise<
  | { ok: true; actor: McpActor }
  | { ok: false; status: number; message: string }
> {
  if (!isMcpEnabled()) return { ok: false, status: 503, message: 'MCP is turned off' };
  const token = String(header || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, status: 401, message: 'Authorization required' };
  const record = await resolveAccessToken(token);
  if (!record) return { ok: false, status: 401, message: 'Invalid or expired token' };

  const user = await prisma.user.findUnique({
    where: { id: record.userId },
    select: { id: true, role: true, companyId: true, isActive: true },
  });
  if (!user || !user.isActive) return { ok: false, status: 401, message: 'User is no longer active' };
  if (user.companyId !== record.companyId) {
    return { ok: false, status: 403, message: 'Token is not valid for this company' };
  }
  if (!canUseMcp(user.role)) {
    return { ok: false, status: 403, message: 'MCP is available to owners and managers only' };
  }

  const company = await prisma.company.findUnique({
    where: { id: record.companyId },
    select: { planTier: true, aiCoownerEnabled: true },
  });
  if (!company || !planAllowsMcp(company.planTier)) {
    return { ok: false, status: 403, message: 'MCP is available on Standard and Premium plans' };
  }

  return {
    ok: true,
    actor: {
      userId: user.id,
      companyId: record.companyId,
      role: String(user.role),
      scopes: record.scopes,
      clientId: record.clientId,
    },
  };
}

/** Test helper: role/plan/token binding without a live database. */
export function evaluateMcpAccess(input: {
  role: string;
  planTier: string;
  userCompanyId: number;
  tokenCompanyId: number;
  userActive?: boolean;
}): { ok: boolean; message?: string } {
  if (input.userActive === false) return { ok: false, message: 'User is no longer active' };
  if (input.userCompanyId !== input.tokenCompanyId) {
    return { ok: false, message: 'Token is not valid for this company' };
  }
  if (!canUseMcp(input.role)) return { ok: false, message: 'MCP is available to owners and managers only' };
  if (!planAllowsMcp(input.planTier)) {
    return { ok: false, message: 'MCP is available on Standard and Premium plans' };
  }
  return { ok: true };
}
