import { CAPABILITY_CATALOG } from './capabilities';
import { executeTool } from './execute-tool';
import { getMeetingForHost } from './meetings';
import { getAgentForCompany } from './conversations';
import { listPermissions, updatePermissions } from './owner';
import { createPrismaRuntime } from './prisma-runtime';
import { getTool } from './registry';
import { ALL_CAPABILITIES } from './roles';
import { CoownerScopeError, requireCompanyId, stripTenantArgs } from './scope';
import type { CoownerActor } from './types';

export function capabilityLabel(capability: string): string {
  return CAPABILITY_CATALOG.find((row) => row.key === capability)?.label || capability;
}

export async function allowMeetingPermission(input: {
  actor: CoownerActor;
  meetingId: number;
  agentId: number;
  capability: string;
  toolName: string;
  args?: Record<string, unknown>;
}) {
  const companyId = requireCompanyId(input.actor.companyId);
  const meeting = await getMeetingForHost(companyId, input.meetingId, input.actor.userId);
  if (!meeting) throw new CoownerScopeError('Meeting not found', 404);
  if (meeting.status !== 'live') throw new CoownerScopeError('This meeting has ended', 409);

  const agent = await getAgentForCompany(companyId, input.agentId);
  if (!agent || agent.status === 'archived') throw new CoownerScopeError('Agent not found in this company', 404);

  const capability = String(input.capability || '');
  if (!ALL_CAPABILITIES.includes(capability as (typeof ALL_CAPABILITIES)[number])) {
    throw new CoownerScopeError('Unknown permission', 400);
  }
  const tool = getTool(String(input.toolName || ''));
  if (!tool) throw new CoownerScopeError('Unknown action', 400);
  if (tool.capability !== capability) {
    throw new CoownerScopeError('That action does not match this permission', 400);
  }

  await updatePermissions(companyId, agent.id, [{ capability, mode: 'ask' }]);
  const runtime = createPrismaRuntime();
  const result = await executeTool({
    runtime,
    actor: input.actor,
    agentId: agent.id,
    toolName: tool.name,
    args: stripTenantArgs(input.args || {}),
    reason: `Standup allow: ${tool.name}`,
  });

  return {
    capability,
    label: capabilityLabel(capability),
    mode: 'ask' as const,
    result,
    permissions: await listPermissions(companyId, agent.id),
  };
}
