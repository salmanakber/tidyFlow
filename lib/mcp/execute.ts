import { executeTool } from '@/lib/coowner/execute-tool';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import type { CoownerRuntime } from '@/lib/coowner/runtime';
import { getTool } from '@/lib/coowner/registry';
import { BLOCKED_MCP_TOOLS, getMcpTool } from './catalog';
import { ensureMcpAgent } from './agent';
import { mcpRateLimitPerHour, mcpSmsLimitPerHour, mcpWritesEnabled } from './flags';
import { checkMcpRateLimit, checkMcpSmsLimit } from './rate-limit';
import { appendMcpActivity } from './store';
import { humanizeMcpReason, presentMcpResult, presentPendingAction } from './present';
import { MCP_UNTRUSTED_INSTRUCTIONS, protectMcpResult } from './untrusted';
import type { McpActor } from './access';

async function assertArgsBelongToCompany(
  runtime: CoownerRuntime,
  companyId: number,
  args: Record<string, unknown>
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (args.taskId != null) {
    const task = await runtime.domain.getTask(companyId, Number(args.taskId));
    if (!task) return { ok: false, reason: 'Job not found in this company' };
  }
  if (args.cleanerId != null) {
    const cleaner = await runtime.domain.getCleaner(companyId, Number(args.cleanerId));
    if (!cleaner) return { ok: false, reason: 'Cleaner not found in this company' };
  }
  if (args.propertyId != null) {
    const property = await runtime.domain.getProperty(companyId, Number(args.propertyId));
    if (!property) return { ok: false, reason: 'Property not found in this company' };
  }
  if (args.clientId != null) {
    const client = await runtime.domain.getClient(companyId, Number(args.clientId));
    if (!client) return { ok: false, reason: 'Customer not found in this company' };
  }
  if (args.bookingId != null) {
    const booking = await runtime.domain.getBooking(companyId, Number(args.bookingId));
    if (!booking) return { ok: false, reason: 'Booking not found in this company' };
  }
  if (args.invoiceId != null) {
    const invoices = await runtime.domain.listInvoices(companyId);
    if (!invoices.some((row) => row.id === Number(args.invoiceId))) {
      return { ok: false, reason: 'Invoice not found in this company' };
    }
  }
  if (args.supplyId != null) {
    const supplies = await runtime.domain.listSupplies(companyId);
    if (!supplies.some((row) => row.id === Number(args.supplyId))) {
      return { ok: false, reason: 'Supply not found in this company' };
    }
  }
  return { ok: true };
}

export type McpCallResult = {
  ok: boolean;
  status: string;
  reason?: string;
  actionId?: number;
  approvalId?: number;
  result?: unknown;
};

export async function callMcpTool(input: {
  actor: McpActor;
  name: string;
  args?: Record<string, unknown>;
  runtime?: CoownerRuntime;
  agentId?: number;
}): Promise<McpCallResult> {
  const tool = getMcpTool(input.name);
  if (!tool) return { ok: false, status: 'failed', reason: 'That action is not available.' };
  if (BLOCKED_MCP_TOOLS.includes(input.name) || BLOCKED_MCP_TOOLS.includes(tool.coownerTool)) {
    return { ok: false, status: 'denied', reason: 'This action is not available from Claude or ChatGPT.' };
  }
  if (!input.actor.scopes.includes(tool.scope)) {
    return { ok: false, status: 'denied', reason: 'This connection is not allowed to do that.' };
  }

  const rate = checkMcpRateLimit({
    userId: input.actor.userId,
    companyId: input.actor.companyId,
    limitPerHour: mcpRateLimitPerHour(),
  });
  if (!rate.allowed) {
    return { ok: false, status: 'denied', reason: 'Too many requests just now. Please try again shortly.' };
  }

  if (tool.name === 'message_cleaner') {
    const sms = checkMcpSmsLimit({
      userId: input.actor.userId,
      companyId: input.actor.companyId,
      limitPerHour: mcpSmsLimitPerHour(),
    });
    if (!sms.allowed) {
      return { ok: false, status: 'denied', reason: 'Too many messages just now. Please try again shortly.' };
    }
  }

  const writesOn = mcpWritesEnabled();
  if (tool.kind !== 'read' && !writesOn) {
    return { ok: false, status: 'denied', reason: 'This action is not available from Claude or ChatGPT right now.' };
  }

  const runtime = input.runtime || createPrismaRuntime();
  const scoped = await assertArgsBelongToCompany(runtime, input.actor.companyId, input.args || {});
  if ('reason' in scoped) return { ok: false, status: 'failed', reason: scoped.reason };
  const agentId = input.agentId || (await ensureMcpAgent(input.actor.companyId));
  const inner = getTool(tool.coownerTool);
  if (!inner) return { ok: false, status: 'failed', reason: 'That action is not available.' };

  const executed = await executeTool({
    runtime,
    actor: { userId: input.actor.userId, role: input.actor.role, companyId: input.actor.companyId },
    agentId,
    toolName: tool.coownerTool,
    args: input.args || {},
    reason: `MCP:${tool.name}`,
    mcpWritesEnabled: writesOn,
  });

  const presented =
    executed.status === 'awaiting_approval'
      ? await presentPendingAction(
          runtime,
          input.actor.companyId,
          tool.name,
          input.args || {},
          executed.reason
        )
      : await presentMcpResult(runtime, input.actor.companyId, executed.result);
  const summary = humanizeMcpReason(
    (presented && typeof presented === 'object' && presented && 'summary' in presented
      ? String((presented as { summary?: string }).summary || '')
      : '') ||
      executed.reason ||
      executed.status
  );

  await appendMcpActivity(input.actor.companyId, {
    at: new Date().toISOString(),
    userId: input.actor.userId,
    tool: tool.name,
    status: executed.status,
    summary,
  }).catch(() => undefined);

  return {
    ok: executed.ok,
    status: executed.status,
    reason: humanizeMcpReason(executed.reason),
    actionId: executed.actionId,
    approvalId: executed.approvalId,
    result: protectMcpResult({
      notice: MCP_UNTRUSTED_INSTRUCTIONS,
      status: executed.status === 'awaiting_approval' ? 'Waiting for the owner' : executed.status === 'executed' ? 'Done' : executed.status,
      reason: humanizeMcpReason(executed.reason),
      ...(presented && typeof presented === 'object' ? (presented as Record<string, unknown>) : { data: presented }),
    }),
  };
}
