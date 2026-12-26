import { isApprovalExpired } from './approval-expiry';
import { executeTool } from './execute-tool';
import { getTool } from './registry';
import { companyPauseState } from './pause';
import { CoownerScopeError, requireCompanyId, stripTenantArgs } from './scope';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor, CoownerPermissionRecord } from './types';

export async function approveAction(input: {
  runtime: CoownerRuntime;
  actor: CoownerActor;
  approvalId: number;
  editedArgs?: Record<string, unknown>;
  permissionsOverride?: CoownerPermissionRecord[];
  mcpWritesEnabled?: boolean;
}) {
  const companyId = requireCompanyId(input.actor.companyId);
  const approval = await input.runtime.getApproval(companyId, input.approvalId);
  if (!approval) throw new CoownerScopeError('Approval not found in this company');
  if (approval.status !== 'pending') {
    return { ok: false, status: approval.status, reason: 'Approval is no longer pending' };
  }
  if (isApprovalExpired(approval)) {
    await input.runtime.updateApproval(companyId, approval.id, { status: 'expired', decidedAt: new Date() });
    await input.runtime.updateAction(companyId, approval.actionId, {
      status: 'failed',
      resultSummary: 'The approval expired before it was used',
    });
    return { ok: false, status: 'expired', reason: 'This approval expired' };
  }
  const pause = await companyPauseState(companyId);
  if (pause.emergencyPaused) {
    return { ok: false, status: 'paused', reason: pause.pauseReason || 'AI Workforce is paused' };
  }

  const action = await input.runtime.getAction(companyId, approval.actionId);
  if (!action) throw new CoownerScopeError('Action not found in this company');
  if (action.status === 'executed' || action.status === 'declined' || action.status === 'executing') {
    return { ok: false, status: action.status, reason: 'This action is no longer waiting' };
  }

  const tool = getTool(action.toolName);
  if (!tool) return { ok: false, status: 'failed', reason: 'The original action is no longer available' };
  const nextArgs = stripTenantArgs((input.editedArgs || action.args || {}) as Record<string, unknown>);
  const parsed = tool.schema.safeParse(nextArgs);
  if (!parsed.success) {
    return { ok: false, status: 'failed', reason: 'The approved arguments are no longer valid' };
  }
  const agent = await input.runtime.getAgent(companyId, action.agentId);
  if (!agent || agent.status !== 'active') {
    return { ok: false, status: 'denied', reason: 'The original agent can no longer run this action' };
  }

  await input.runtime.updateApproval(companyId, approval.id, {
    status: 'approved',
    editedArgs: input.editedArgs || null,
    decidedBy: input.actor.userId,
    decidedAt: new Date(),
  });
  await input.runtime.updateAction(companyId, action.id, {
    status: 'approved',
    approvedBy: input.actor.userId,
    args: parsed.data as Record<string, unknown>,
  });

  const mcpOverrides =
    input.permissionsOverride || input.mcpWritesEnabled !== undefined
      ? {
          permissionsOverride: input.permissionsOverride,
          mcpWritesEnabled: input.mcpWritesEnabled,
        }
      : await loadMcpApprovalOverrides(input.runtime, companyId, action.agentId);

  return executeTool({
    runtime: input.runtime,
    actor: input.actor,
    agentId: action.agentId,
    toolName: action.toolName,
    args: parsed.data as Record<string, unknown>,
    conversationId: action.conversationId,
    reason: action.reason || 'Approved by owner',
    approvalGranted: true,
    approvedBy: input.actor.userId,
    existingActionId: action.id,
    permissionsOverride: mcpOverrides?.permissionsOverride,
    mcpWritesEnabled: mcpOverrides?.mcpWritesEnabled,
  });
}

async function loadMcpApprovalOverrides(
  runtime: CoownerRuntime,
  companyId: number,
  agentId: number
): Promise<{ permissionsOverride?: CoownerPermissionRecord[]; mcpWritesEnabled?: boolean } | null> {
  const agent = await runtime.getAgent(companyId, agentId);
  if (!agent || agent.name !== 'TidyFlow MCP') return null;
  const { getMcpCompanyConfig } = await import('@/lib/mcp/store');
  const { mcpWritesEnabled } = await import('@/lib/mcp/flags');
  const { permissionsForMcpAgent } = await import('@/lib/mcp/permissions');
  const config = await getMcpCompanyConfig(companyId);
  return {
    permissionsOverride: permissionsForMcpAgent(config.permissions),
    mcpWritesEnabled: mcpWritesEnabled(),
  };
}

export async function declineAction(input: {
  runtime: CoownerRuntime;
  actor: CoownerActor;
  approvalId: number;
}) {
  const companyId = requireCompanyId(input.actor.companyId);
  const approval = await input.runtime.getApproval(companyId, input.approvalId);
  if (!approval) throw new CoownerScopeError('Approval not found in this company');
  if (approval.status !== 'pending') {
    return { ok: false, status: approval.status, reason: 'Approval is no longer pending' };
  }
  if (isApprovalExpired(approval)) {
    await input.runtime.updateApproval(companyId, approval.id, { status: 'expired', decidedAt: new Date() });
    return { ok: false, status: 'expired', reason: 'This approval expired' };
  }

  await input.runtime.updateApproval(companyId, approval.id, {
    status: 'declined',
    decidedBy: input.actor.userId,
    decidedAt: new Date(),
  });
  await input.runtime.updateAction(companyId, approval.actionId, {
    status: 'declined',
    resultSummary: 'Declined by owner',
  });
  return { ok: true, status: 'declined' };
}
