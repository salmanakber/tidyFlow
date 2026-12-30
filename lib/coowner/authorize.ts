import { isReadRisk } from './budget';
import { HIGH_RISK_CAPABILITIES, toolAllowedForRole } from './roles';
import type {
  AuthorizeDecision,
  BudgetSnapshot,
  CoownerAgentRecord,
  CoownerPermissionRecord,
  PermissionMode,
  RiskTier,
} from './types';

export type AuthorizeResult = {
  decision: AuthorizeDecision;
  reason: string;
};

export type AuthorizeTool = {
  name: string;
  capability: string;
  risk: RiskTier;
};

function modeOf(
  permissions: CoownerPermissionRecord[],
  capability: string
): PermissionMode {
  const row = permissions.find((p) => p.capability === capability);
  const mode = String(row?.mode || 'off');
  if (mode === 'ask' || mode === 'auto' || mode === 'off') return mode;
  return 'off';
}

function withinLimits(
  limits: Record<string, unknown> | null | undefined,
  args: Record<string, unknown>
): { ok: boolean; reason?: string } {
  if (!limits) return { ok: true };

  if (typeof limits.maxInvoiceAmount === 'number' && args.amount != null) {
    const amount = Number(args.amount);
    if (Number.isFinite(amount) && amount > limits.maxInvoiceAmount) {
      return {
        ok: false,
        reason: `Amount ${amount} is above the auto limit of ${limits.maxInvoiceAmount}`,
      };
    }
  }

  if (Array.isArray(limits.allowedHours) && limits.allowedHours.length === 2) {
    const hour =
      typeof args.hour === 'number'
        ? args.hour
        : new Date().getHours();
    const [start, end] = limits.allowedHours.map(Number);
    if (hour < start || hour >= end) {
      return { ok: false, reason: 'Outside allowed hours for auto actions' };
    }
  }

  if (limits.contactCleaners === false && args.cleanerId != null) {
    return { ok: false, reason: 'This agent may not contact cleaners automatically' };
  }
  if (limits.contactClients === false && args.clientId != null) {
    return { ok: false, reason: 'This agent may not contact clients automatically' };
  }

  return { ok: true };
}

export function authorize(input: {
  agent: CoownerAgentRecord;
  tool: AuthorizeTool;
  args?: Record<string, unknown>;
  permissions: CoownerPermissionRecord[];
  budget: BudgetSnapshot;
  featureEnabled: boolean;
}): AuthorizeResult {
  if (!input.featureEnabled) {
    return { decision: 'deny', reason: 'AI Workforce is turned off for this company' };
  }
  if (input.agent.status === 'paused' || input.agent.status === 'archived') {
    return { decision: 'deny', reason: `${input.agent.name} is ${input.agent.status}` };
  }
  if (!toolAllowedForRole(String(input.agent.role || ''), input.tool.name)) {
    return { decision: 'deny', reason: `${input.tool.name} is outside ${input.agent.name}'s role` };
  }

  if (input.budget.exceeded && !isReadRisk(input.tool.risk)) {
    return {
      decision: 'deny',
      reason: 'AI credit allowance is used up. Read-only mode until the allowance resets.',
    };
  }

  const mode = modeOf(input.permissions, input.tool.capability);
  if (mode === 'off') {
    return {
      decision: 'deny',
      reason: `${input.tool.capability} is turned off for ${input.agent.name}`,
    };
  }

  const highRisk =
    input.tool.risk === 'high' ||
    HIGH_RISK_CAPABILITIES.includes(input.tool.capability as (typeof HIGH_RISK_CAPABILITIES)[number]);

  if (highRisk) {
    return {
      decision: 'needs_approval',
      reason: 'High-risk actions always need your approval',
    };
  }

  if (mode === 'ask') {
    return { decision: 'needs_approval', reason: 'This capability is set to ask first' };
  }

  const permission = input.permissions.find((p) => p.capability === input.tool.capability);
  const limitsCheck = withinLimits(
    (permission?.limits as Record<string, unknown> | null) || null,
    input.args || {}
  );
  if (!limitsCheck.ok) {
    return {
      decision: 'needs_approval',
      reason: limitsCheck.reason || 'Outside auto limits',
    };
  }

  return { decision: 'allow', reason: 'Within authority' };
}
