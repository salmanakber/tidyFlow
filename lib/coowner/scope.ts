import { canAccessAiWorkforce } from './flags';

export class CoownerScopeError extends Error {
  status: number;
  constructor(message: string, status = 403) {
    super(message);
    this.name = 'CoownerScopeError';
    this.status = status;
  }
}

export type WorkspaceUser = {
  id: number;
  role: string;
  companyId: number | null;
  isActive?: boolean | null;
};

/**
 * Company id ALWAYS comes from the signed-in user's DB company, verified
 * against the workspace company. Never from model args. Never via
 * canAccessCompany() — OWNER is not treated as a global tenant here.
 */
export function resolveCoownerWorkspaceCompany(input: {
  user: WorkspaceUser | null | undefined;
  workspaceCompanyId: number;
}): number {
  const workspaceCompanyId = requireCompanyId(input.workspaceCompanyId);
  const user = input.user;
  if (!user || user.isActive === false) {
    throw new CoownerScopeError('Unauthorized', 401);
  }
  if (!canAccessAiWorkforce(user.role)) {
    throw new CoownerScopeError('AI Workforce is limited to owners and company admins');
  }
  if (!user.companyId || user.companyId !== workspaceCompanyId) {
    throw new CoownerScopeError('Workspace company does not match this account');
  }
  return user.companyId;
}

export function requireCompanyId(companyId: unknown): number {
  const n = typeof companyId === 'number' ? companyId : Number(companyId);
  if (!Number.isInteger(n) || n <= 0) {
    throw new CoownerScopeError('companyId is required', 400);
  }
  return n;
}

/** Every Co-Owner Prisma filter must start from this helper. */
export function scopedCompanyWhere(companyId: unknown): { companyId: number } {
  return { companyId: requireCompanyId(companyId) };
}

export function scopedIdWhere(
  companyId: unknown,
  id: unknown
): { id: number; companyId: number } {
  const recordId = typeof id === 'number' ? id : Number(id);
  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new CoownerScopeError('Record id is required', 400);
  }
  return { id: recordId, companyId: requireCompanyId(companyId) };
}

/** Drop any model-supplied tenant keys so they cannot override session scope. */
export function stripTenantArgs<T extends Record<string, unknown>>(args: T): T {
  const next = { ...args };
  delete next.companyId;
  delete next.company_id;
  delete next.tenantId;
  return next;
}

export function assertSameCompany(
  companyId: unknown,
  recordCompanyId: number | null | undefined,
  label = 'Record'
): void {
  const scoped = requireCompanyId(companyId);
  if (!recordCompanyId || recordCompanyId !== scoped) {
    throw new CoownerScopeError(`${label} is not in this company`);
  }
}
