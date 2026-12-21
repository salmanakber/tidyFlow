import type { CoownerAgentRecord, CoownerPermissionRecord, BudgetSnapshot } from './types';

export type CoownerActionRecord = {
  id: number;
  agentId: number;
  companyId: number;
  conversationId?: number | null;
  toolName: string;
  args: Record<string, unknown>;
  resultSummary?: string | null;
  reason?: string | null;
  dataUsed?: unknown;
  status: string;
  riskTier: string;
  approvedBy?: number | null;
  reversible: boolean;
  undoPayload?: Record<string, unknown> | null;
  idempotencyKey?: string | null;
  tokens: number;
  costCents: number;
  createdAt?: Date;
  updatedAt?: Date;
};

export type CoownerApprovalRecord = {
  id: number;
  actionId: number;
  agentId: number;
  companyId: number;
  status: string;
  requestedArgs: Record<string, unknown>;
  editedArgs?: Record<string, unknown> | null;
  decidedBy?: number | null;
  decidedAt?: Date | null;
  expiresAt?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
};

export type { CoownerAgentRecord, CoownerPermissionRecord, BudgetSnapshot };
