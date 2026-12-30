import { notifyPendingApproval } from './approval-notify';
import { approvalExpiresAt, isApprovalExpired } from './approval-expiry';
import { authorize } from './authorize';
import { isReadRisk } from './budget';
import { isSensitiveCommunication, missingCommunicationInfo, normalizeOutboundMessage } from './communication-safety';
import { isAiCoownerEnabled, isAiCoownerGloballyEnabled } from './flags';
import { actionIdempotencyKey, isInterruptedFailure } from './idempotency';
import { isBackgroundReason } from './assignment-plan';
import { invalidateMeetingDigests } from './meeting-digest';
import { companyPauseState } from './pause';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getTool } from './registry';
import { toolAllowedForRole } from './roles';
import { CoownerScopeError, requireCompanyId, stripTenantArgs } from './scope';
import { ownerSafeToolError } from './task-status';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor, CoownerPermissionRecord } from './types';

export type ExecuteToolInput = {
  runtime: CoownerRuntime;
  actor: CoownerActor;
  agentId: number;
  toolName: string;
  args?: Record<string, unknown>;
  conversationId?: number | null;
  reason?: string;
  approvalGranted?: boolean;
  approvedBy?: number | null;
  existingActionId?: number;
  permissionsOverride?: CoownerPermissionRecord[];
  /** When false, Claude and ChatGPT write tools are denied even if Team permissions would allow them. */
  mcpWritesEnabled?: boolean;
};

export type ExecuteToolResult = {
  ok: boolean;
  status: string;
  decision?: string;
  reason?: string;
  actionId?: number;
  approvalId?: number;
  result?: unknown;
};

export async function executeTool(input: ExecuteToolInput): Promise<ExecuteToolResult> {
  const companyId = requireCompanyId(input.actor.companyId);
  const companyEnabled = await input.runtime.getCompanyFlag(companyId);
  const platformEnabled = await input.runtime.getPlatformEnabled();
  const companyPlan = await input.runtime.getCompanyPlan(companyId);
  const allowance = await getAiWorkforcePlanAllowance(companyPlan);
  const featureEnabled =
    isAiCoownerEnabled({
      companyEnabled,
      platformEnabled,
      env: process.env,
    }) && allowance.enabled;

  if (!isAiCoownerGloballyEnabled() || !platformEnabled || !companyEnabled) {
    return { ok: false, status: 'denied', decision: 'deny', reason: 'AI Workforce is turned off' };
  }
  if (!allowance.enabled) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: 'AI Workforce is available on Standard and Premium plans',
    };
  }

  const pause = await companyPauseState(companyId);
  const tool = getTool(input.toolName);
  if (pause.emergencyPaused && tool && !isReadRisk(tool.risk) && !input.approvalGranted) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: pause.pauseReason || 'AI Workforce is paused',
    };
  }
  if (pause.emergencyPaused && input.approvalGranted) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: 'AI Workforce is paused. Approvals cannot run until the owner resumes it.',
    };
  }
  if (
    pause.emergencyPaused &&
    isBackgroundReason(input.reason) &&
    tool &&
    !isReadRisk(tool.risk)
  ) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: pause.pauseReason || 'AI Workforce is paused',
    };
  }
  if (
    !pause.autonomousEnabled &&
    isBackgroundReason(input.reason) &&
    tool &&
    !isReadRisk(tool.risk) &&
    !input.approvalGranted
  ) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: pause.pauseReason || 'Work while you are away is off. No background action was taken.',
    };
  }

  if (!tool) {
    return { ok: false, status: 'failed', reason: `Unknown tool ${input.toolName}` };
  }

  const agent = await input.runtime.getAgent(companyId, input.agentId);
  if (!agent) {
    throw new CoownerScopeError('Agent not found in this company');
  }
  if (agent.companyId !== companyId) {
    return { ok: false, status: 'denied', decision: 'deny', reason: 'Agent is not in this company' };
  }
  if (!toolAllowedForRole(String(agent.role || ''), tool.name)) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: `${tool.name} is outside ${agent.name}'s role`,
    };
  }

  const parsed = tool.schema.safeParse(stripTenantArgs(input.args || {}));
  if (!parsed.success) {
    return {
      ok: false,
      status: 'failed',
      reason: parsed.error.issues.map((i) => i.message).join('; ') || 'Invalid arguments',
    };
  }
  const args = parsed.data as Record<string, unknown>;
  if (tool.name === 'send_message_to_cleaner') {
    const missing = missingCommunicationInfo({
      recipientId: Number(args.cleanerId),
      message: String(args.message || ''),
    });
    if (missing) return { ok: false, status: 'failed', reason: missing };
    args.message = normalizeOutboundMessage(args.message);
  }
  const idempotencyKey = actionIdempotencyKey({
    companyId,
    toolName: tool.name,
    args,
    risk: tool.risk,
  });

  const [permissions, budget] = await Promise.all([
    input.permissionsOverride
      ? Promise.resolve(input.permissionsOverride)
      : input.runtime.getPermissions(companyId, agent.id),
    input.runtime.getBudget(companyId, agent),
  ]);

  if (input.mcpWritesEnabled === false && !isReadRisk(tool.risk) && !input.approvalGranted) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: 'MCP writes are turned off',
    };
  }
  if (input.mcpWritesEnabled === false && !isReadRisk(tool.risk) && input.approvalGranted) {
    return {
      ok: false,
      status: 'denied',
      decision: 'deny',
      reason: 'MCP writes are turned off',
    };
  }

  const authz = authorize({
    agent,
    tool,
    args,
    permissions,
    budget,
    featureEnabled,
  });

  let existingActionId = input.existingActionId;
  if (!existingActionId && idempotencyKey) {
    const prior = await input.runtime.findActionByIdempotencyKey(companyId, idempotencyKey);
    if (prior?.status === 'executed' || prior?.status === 'approved') {
      return {
        ok: true,
        status: prior.status,
        decision: 'allow',
        actionId: prior.id,
        reason: 'This action already ran',
        result: { summary: prior.resultSummary, dataUsed: prior.dataUsed },
      };
    }
    if (prior?.status === 'executing') {
      return {
        ok: false,
        status: 'executing',
        actionId: prior.id,
        reason: 'This action is already running',
      };
    }
    if (prior && isInterruptedFailure(prior.resultSummary)) {
      return {
        ok: false,
        status: 'failed',
        actionId: prior.id,
        reason: prior.resultSummary || 'Review the interrupted action before retrying',
      };
    }
    if (prior?.status === 'failed' && / is turned off for /.test(String(prior.resultSummary || ''))) {
      existingActionId = prior.id;
    } else if (prior?.status === 'awaiting_approval') {
      const existingApproval = await input.runtime.getApprovalForAction(companyId, prior.id);
      return {
        ok: true,
        status: 'awaiting_approval',
        decision: 'needs_approval',
        actionId: prior.id,
        approvalId: existingApproval?.id,
        reason: prior.resultSummary || 'This action is waiting for your confirmation',
      };
    } else if (prior?.status === 'declined' && !input.approvalGranted && !isBackgroundReason(input.reason)) {
      existingActionId = prior.id;
    } else if (prior?.status === 'failed' || prior?.status === 'declined') {
      return {
        ok: false,
        status: prior.status,
        actionId: prior.id,
        reason: prior.resultSummary || 'This action was already recorded',
      };
    }
  }

  const action = existingActionId
    ? await input.runtime.getAction(companyId, existingActionId)
    : await input.runtime.createAction({
        agentId: agent.id,
        companyId,
        conversationId: input.conversationId ?? null,
        toolName: tool.name,
        args,
        status: 'proposed',
        riskTier: tool.risk,
        reversible: tool.reversible,
        tokens: 0,
        costCents: 0,
        reason: input.reason || null,
        idempotencyKey,
      });
  if (!action) {
    throw new CoownerScopeError('Action not found in this company');
  }
  if (action.status === 'declined') {
    if (input.approvalGranted || isBackgroundReason(input.reason)) {
      return { ok: false, status: 'denied', decision: 'deny', reason: 'The owner declined this action', actionId: action.id };
    }
    const declinedApproval = await input.runtime.getApprovalForAction(companyId, action.id);
    if (declinedApproval) {
      await input.runtime.updateApproval(companyId, declinedApproval.id, {
        status: 'pending',
        decidedBy: null,
        decidedAt: null,
        expiresAt: approvalExpiresAt(),
      });
    }
    await input.runtime.updateAction(companyId, action.id, {
      status: 'proposed',
      resultSummary: 'Asked again after the owner cancelled',
    });
    action.status = 'proposed';
  }
  if (action.status === 'executed' && input.existingActionId) {
    return { ok: true, status: 'executed', decision: 'allow', actionId: action.id, reason: 'This action already ran' };
  }
  if (action.status === 'executing') {
    return { ok: false, status: 'executing', actionId: action.id, reason: 'This action is already running' };
  }
  if (input.approvalGranted) {
    const approval = await input.runtime.getApprovalForAction(companyId, action.id);
    if (!approval || approval.status !== 'approved') {
      return {
        ok: false,
        status: 'denied',
        decision: 'deny',
        reason: approval?.status === 'expired' ? 'This approval expired' : 'This action is not approved',
        actionId: action.id,
      };
    }
    if (isApprovalExpired(approval)) {
      await input.runtime.updateApproval(companyId, approval.id, { status: 'expired', decidedAt: new Date() });
      return {
        ok: false,
        status: 'denied',
        decision: 'deny',
        reason: 'This approval expired',
        actionId: action.id,
      };
    }
    const reparsed = tool.schema.safeParse(stripTenantArgs((approval.editedArgs || approval.requestedArgs || args) as Record<string, unknown>));
    if (!reparsed.success) {
      return {
        ok: false,
        status: 'failed',
        reason: 'The approved arguments are no longer valid',
        actionId: action.id,
      };
    }
  }

  await input.runtime.emit({
    type: 'tool_started',
    companyId,
    agentId: agent.id,
    actionId: action.id,
    payload: { tool: tool.name },
  });

  if (authz.decision === 'deny') {
    await input.runtime.updateAction(companyId, action.id, {
      status: 'failed',
      resultSummary: authz.reason,
    });
    return { ok: false, status: 'denied', decision: 'deny', reason: authz.reason, actionId: action.id };
  }

  const mustAsk =
    !input.approvalGranted &&
    (authz.decision === 'needs_approval' ||
      tool.proposeOnly ||
      tool.risk === 'high' ||
      (tool.name === 'send_message_to_cleaner' && isSensitiveCommunication(String(args.message || ''))));

  if (mustAsk) {
    await input.runtime.updateAction(companyId, action.id, {
      status: 'awaiting_approval',
      resultSummary: authz.reason,
    });
    const approval =
      (await input.runtime.getApprovalForAction(companyId, action.id)) ||
      (await input.runtime.createApproval({
        actionId: action.id,
        agentId: agent.id,
        companyId,
        status: 'pending',
        requestedArgs: args,
        expiresAt: approvalExpiresAt(),
      }));
    await input.runtime.emit({
      type: 'approval_required',
      companyId,
      agentId: agent.id,
      actionId: action.id,
      payload: { approvalId: approval.id, tool: tool.name, reason: authz.reason },
    });
    if (process.env.NODE_ENV !== 'test' && !process.env.JEST_WORKER_ID) {
      void notifyPendingApproval(companyId, approval.id).catch((error) => {
        console.error('[AI Workforce] Approval notice failed', approval.id, error);
      });
    }
    return {
      ok: true,
      status: 'awaiting_approval',
      decision: 'needs_approval',
      reason: authz.reason,
      actionId: action.id,
      approvalId: approval.id,
    };
  }

  if (tool.proposeOnly || tool.risk === 'high') {
    const proposal = await tool.execute({ runtime: input.runtime, actor: input.actor }, args);
    await input.runtime.updateAction(companyId, action.id, {
      status: 'approved',
      approvedBy: input.approvedBy ?? input.actor.userId,
      resultSummary: proposal.summary,
      dataUsed: proposal.dataUsed,
    });
    return {
      ok: true,
      status: 'approved',
      decision: 'allow',
      actionId: action.id,
      result: proposal,
    };
  }

  try {
    await input.runtime.updateAction(companyId, action.id, {
      status: 'executing',
      idempotencyKey,
    });
    const result = await tool.execute({ runtime: input.runtime, actor: input.actor }, args);
    if (!isReadRisk(tool.risk)) invalidateMeetingDigests(companyId);
    if (tool.name === 'send_message_to_cleaner' && (result.data as { delivered?: boolean } | undefined)?.delivered === false) {
      throw new Error(result.summary || 'Message could not be delivered');
    }
    await input.runtime.updateAction(companyId, action.id, {
      status: 'executed',
      approvedBy: input.approvalGranted ? input.approvedBy ?? input.actor.userId : null,
      resultSummary: result.summary,
      dataUsed: result.dataUsed,
      undoPayload: result.undoPayload || null,
    });
    await input.runtime.emit({
      type: 'tool_finished',
      companyId,
      agentId: agent.id,
      actionId: action.id,
      payload: { tool: tool.name, summary: result.summary },
    });
    return {
      ok: true,
      status: 'executed',
      decision: 'allow',
      actionId: action.id,
      result,
    };
  } catch (error: any) {
    const raw = error?.message || 'Tool failed';
    console.error('[AI Workforce] Tool failed', input.toolName, raw);
    const reason = ownerSafeToolError(raw);
    await input.runtime.updateAction(companyId, action.id, {
      status: 'failed',
      resultSummary: reason,
    });
    await input.runtime.emit({
      type: 'error',
      companyId,
      agentId: agent.id,
      actionId: action.id,
      payload: { message: reason },
    });
    return {
      ok: false,
      status: 'failed',
      reason,
      actionId: action.id,
    };
  }
}
