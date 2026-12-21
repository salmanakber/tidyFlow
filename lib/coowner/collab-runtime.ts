import prisma from '@/lib/prisma';
import { canOpenCollab, collabTargetRole } from './collab-policy';
import { getCoownerPlatformSettings } from './platform-settings';
import { companyPauseState } from './pause';
import { executeTool } from './execute-tool';
import { createPrismaRuntime } from './prisma-runtime';
import { pickRoleAgent } from './shift';
import { requireCompanyId } from './scope';
import { transitionWorkItem } from './work-items';
import type { CoownerActor } from './types';

const TOOLS_FOR_KIND: Record<string, Array<{ toolName: string; args?: Record<string, unknown> }>> = {
  staffing: [{ toolName: 'list_cleaners_and_status' }, { toolName: 'get_todays_overview' }],
  assignment_advice: [{ toolName: 'list_cleaners_and_status' }],
  complaint_ops: [{ toolName: 'list_open_issues' }, { toolName: 'list_jobs' }],
  invoice_dispute: [{ toolName: 'list_open_issues' }],
  insight_rollup: [{ toolName: 'get_business_summary' }],
};

async function companyActor(companyId: number): Promise<CoownerActor | null> {
  const user = await prisma.user.findFirst({
    where: { companyId, isActive: true, role: { in: ['OWNER', 'COMPANY_ADMIN'] } },
    orderBy: { id: 'asc' },
    select: { id: true, role: true },
  });
  if (!user) return null;
  return { userId: user.id, role: String(user.role), companyId };
}

export async function requestCollaboration(input: {
  companyId: number;
  fromAgentId: number;
  fromRole: string;
  kind: string;
  question: string;
  workItemId?: number | null;
  correlationId: string;
  hop?: number;
  agents: Array<{ id: number; role: string; status: string; permissions: Array<{ capability: string; mode: string }> }>;
}) {
  const companyId = requireCompanyId(input.companyId);
  const pause = await companyPauseState(companyId);
  const platform = await getCoownerPlatformSettings();
  if (pause.emergencyPaused || pause.collaborationPaused || !platform.collaborationEnabled) return null;

  const targetRole = collabTargetRole(input.kind, input.fromRole);
  const target = pickRoleAgent(input.agents, targetRole);
  if (!target || target.id === input.fromAgentId) return null;

  const fromPerms = input.agents.find((agent) => agent.id === input.fromAgentId)?.permissions || [];
  const requestMode = fromPerms.find((row) => row.capability === 'agents.request')?.mode || 'off';
  const delegateMode = fromPerms.find((row) => row.capability === 'agents.delegate')?.mode || 'off';
  if (requestMode === 'off' && delegateMode === 'off') return null;

  const recent = await prisma.coownerCollab.findFirst({
    where: {
      companyId,
      correlationId: input.correlationId,
      kind: input.kind,
      status: { in: ['pending', 'answered'] },
    },
    orderBy: { id: 'desc' },
  });
  if (recent) return recent;

  const open = await prisma.coownerCollab.findMany({
    where: { companyId, status: 'pending' },
    select: { fromAgentId: true, toAgentId: true, correlationId: true, status: true },
    take: 30,
  });
  const allowed = canOpenCollab({
    fromAgentId: input.fromAgentId,
    toAgentId: target.id,
    hop: input.hop || 1,
    open,
    correlationId: input.correlationId,
  });
  if (!allowed.ok) return null;

  const targetRequest = target.permissions.find((row) => row.capability === 'agents.request')?.mode || 'off';
  if (targetRequest === 'off') return null;

  return prisma.coownerCollab.create({
    data: {
      companyId,
      fromAgentId: input.fromAgentId,
      toAgentId: target.id,
      workItemId: input.workItemId ?? null,
      kind: input.kind,
      question: input.question.slice(0, 500),
      status: 'pending',
      hop: input.hop || 1,
      correlationId: input.correlationId,
    },
  });
}

export async function answerOpenCollaborations(companyId: number) {
  const scoped = requireCompanyId(companyId);
  const pause = await companyPauseState(scoped);
  const platform = await getCoownerPlatformSettings();
  if (pause.emergencyPaused || pause.collaborationPaused || !platform.collaborationEnabled) return 0;
  const actor = await companyActor(scoped);
  if (!actor) return 0;
  const pending = await prisma.coownerCollab.findMany({
    where: { companyId: scoped, status: 'pending' },
    take: 12,
    orderBy: { id: 'asc' },
  });
  let answered = 0;
  for (const row of pending) {
    const response = await answerFromReceivingAgent(scoped, actor, row.toAgentId, row.kind, row.question);
    await prisma.coownerCollab.update({
      where: { id: row.id },
      data: { status: 'answered', response, answeredAt: new Date() },
    });
    if (row.workItemId) {
      const work = await prisma.coownerWorkItem.findFirst({
        where: { id: row.workItemId, companyId: scoped, status: 'waiting_collab' },
      });
      if (work) {
        await transitionWorkItem(scoped, work.id, 'pending', {
          decisionNote: 'The other department answered. The original agent will continue.',
          evidence: { collabId: row.id, response },
        });
      }
    }
    answered += 1;
  }
  return answered;
}

async function answerFromReceivingAgent(
  companyId: number,
  actor: CoownerActor,
  agentId: number,
  kind: string,
  question: string
): Promise<string> {
  const agent = await prisma.coownerAgent.findFirst({
    where: { id: agentId, companyId, status: 'active' },
    select: { id: true, name: true, role: true },
  });
  if (!agent) return 'The receiving agent is not available.';

  const runtime = createPrismaRuntime();
  const tools = TOOLS_FOR_KIND[kind] || [{ toolName: 'get_todays_overview' }];
  const parts: string[] = [`${agent.name} (${agent.role}) reviewed: ${question.slice(0, 180)}`];
  for (const tool of tools) {
    const result = await executeTool({
      runtime,
      actor,
      agentId: agent.id,
      toolName: tool.toolName,
      args: tool.args || {},
      reason: `Collaboration request: ${kind}`,
    });
    if (result.status === 'denied') {
      parts.push(`${agent.name} cannot share that information: ${result.reason || 'permission is off'}.`);
      continue;
    }
    if (!result.ok) {
      parts.push(`${agent.name} could not complete ${tool.toolName}.`);
      continue;
    }
    const summary = String((result.result as { summary?: string } | undefined)?.summary || result.reason || '').trim();
    if (summary) parts.push(summary);
  }
  return parts.join(' ').slice(0, 1200);
}

export async function listCompanyCollaborations(companyId: number) {
  return prisma.coownerCollab.findMany({
    where: { companyId: requireCompanyId(companyId) },
    orderBy: { id: 'desc' },
    take: 40,
    include: {
      fromAgent: { select: { id: true, name: true, role: true } },
      toAgent: { select: { id: true, name: true, role: true } },
    },
  });
}
