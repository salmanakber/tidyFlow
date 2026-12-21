import { notifyPendingApproval } from './approval-notify';
import { authorize } from './authorize';
import { isReadRisk } from './budget';
import { isAiCoownerEnabled, isAiCoownerGloballyEnabled } from './flags';
import { companyPauseState } from './pause';
import { getAiWorkforcePlanAllowance } from './plan-access';
import { getTool } from './registry';
import { CoownerScopeError, requireCompanyId, stripTenantArgs } from './scope';
import type { CoownerRuntime } from './runtime';
import type { CoownerActor } from './types';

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

  if (!tool) {
    return { ok: false, status: 'failed', reason: `Unknown tool ${input.toolName}` };
  }

  const agent = await input.runtime.getAgent(companyId, input.agentId);
  if (!agent) {
    throw new CoownerScopeError('Agent not found in this company');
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

  const [permissions, budget] = await Promise.all([
    input.runtime.getPermissions(companyId, agent.id),
    input.runtime.getBudget(companyId, agent),
  ]);

  const authz = authorize({
    agent,
    tool,
    args,
    permissions,
    budget,
    featureEnabled,
  });

  const action = input.existingActionId
    ? await input.runtime.getAction(companyId, input.existingActionId)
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
      });
  if (!action) {
    throw new CoownerScopeError('Action not found in this company');
  }
  if (action.status === 'declined') {
    return { ok: false, status: 'denied', decision: 'deny', reason: 'The owner declined this action', actionId: action.id };
  }
  if (action.status === 'executed' && input.existingActionId) {
    return { ok: true, status: 'executed', decision: 'allow', actionId: action.id, reason: 'This action already ran' };
  }
  if (input.approvalGranted) {
    const approval = await input.runtime.getApprovalForAction(companyId, action.id);
    if (!approval || approval.status !== 'approved') {
      return {
        ok: false,
        status: 'denied',
        decision: 'deny',
        reason: 'This action is not approved',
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
    (authz.decision === 'needs_approval' || tool.proposeOnly || tool.risk === 'high');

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
      }));
    await input.runtime.emit({
      type: 'approval_required',
      companyId,
      agentId: agent.id,
      actionId: action.id,
      payload: { approvalId: approval.id, tool: tool.name, reason: authz.reason },
    });
    if (process.env.NODE_ENV !== 'test') {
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
    const result = await tool.execute({ runtime: input.runtime, actor: input.actor }, args);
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
    await input.runtime.updateAction(companyId, action.id, {
      status: 'failed',
      resultSummary: error?.message || 'Tool failed',
    });
    await input.runtime.emit({
      type: 'error',
      companyId,
      agentId: agent.id,
      actionId: action.id,
      payload: { message: error?.message || 'Tool failed' },
    });
    return {
      ok: false,
      status: 'failed',
      reason: error?.message || 'Tool failed',
      actionId: action.id,
    };
  }
}
