import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { createAgent } from '@/lib/coowner/agents';
import { listAgents } from '@/lib/coowner/conversations';
import { agentTodayStats, serializeAgent } from '@/lib/coowner/owner';
import { coownerErrorResponse } from '@/lib/coowner/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const { ensureMcpAgent } = await import('@/lib/mcp/agent');
    await ensureMcpAgent(actor.companyId).catch(() => undefined);
    const agents = await listAgents(actor.companyId);
    const data = await Promise.all(
      agents.map(async (agent) => ({
        ...serializeAgent(agent),
        stats: await agentTodayStats(actor.companyId, agent.id),
      }))
    );
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const agent = await createAgent({
      companyId: actor.companyId,
      name: String(body.name || 'Aria'),
      role: body.role,
      tone: body.tone,
      authorityPreset: body.authorityPreset,
      colorPalette: Array.isArray(body.colorPalette) ? body.colorPalette : undefined,
      monthlyCreditLimit: body.monthlyCreditLimit,
      monthlyBudgetCents: body.monthlyBudgetCents,
      rolePrompt: body.rolePrompt,
      gender: body.gender,
      language: body.language,
      avatarType: body.avatarType,
      avatarRef: body.avatarRef,
    });
    const { reservePhoneLine, applyGuardrailLimits, serializeAgent } = await import('@/lib/coowner/owner');
    if (body.reservePhone) {
      await reservePhoneLine(actor.companyId, agent.id, true);
    }
    if (body.guardrailLimits && typeof body.guardrailLimits === 'object') {
      await applyGuardrailLimits(actor.companyId, agent.id, body.guardrailLimits);
    }
    const { getAgentForCompany } = await import('@/lib/coowner/conversations');
    const saved = (await getAgentForCompany(actor.companyId, agent.id)) || agent;
    return NextResponse.json({ success: true, data: serializeAgent(saved) }, { status: 201 });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
