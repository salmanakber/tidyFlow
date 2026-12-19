export const COOWNER_ROLES = [
  'dispatcher',
  'operations',
  'insights',
  'finance',
  'customer_care',
  'hr',
  'custom',
] as const;
export type CoownerRole = (typeof COOWNER_ROLES)[number];

export const COOWNER_PRESETS = ['cautious', 'balanced', 'trusted', 'custom'] as const;
export type CoownerPreset = (typeof COOWNER_PRESETS)[number];

export const PERMISSION_MODES = ['off', 'ask', 'auto'] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];

export const RISK_TIERS = ['read', 'low', 'medium', 'high'] as const;
export type RiskTier = (typeof RISK_TIERS)[number];

export type AuthorizeDecision = 'allow' | 'needs_approval' | 'deny';

export type CoownerActor = {
  userId: number;
  role: string;
  companyId: number;
};

export type CoownerAgentRecord = {
  id: number;
  companyId: number;
  name: string;
  role: CoownerRole | string;
  status: string;
  monthlyBudgetCents: number;
  monthlyCreditLimit: number;
  authorityPreset: string;
};

export type CoownerPermissionRecord = {
  capability: string;
  mode: PermissionMode | string;
  limits?: Record<string, unknown> | null;
};

export type BudgetSnapshot = {
  creditsUsed: number;
  creditLimit: number;
  costCentsUsed: number;
  budgetCents: number;
  percent: number;
  warning: boolean;
  exceeded: boolean;
  platformAiRequestsAllowed: boolean;
};

export type ToolResult = {
  summary: string;
  data: unknown;
  dataUsed: Array<{ type: string; id?: number | string; query?: string }>;
  undoPayload?: Record<string, unknown> | null;
};

export type CoownerEvent = {
  type: 'tool_started' | 'tool_finished' | 'approval_required' | 'error';
  companyId: number;
  agentId: number;
  actionId?: number;
  payload?: Record<string, unknown>;
};
