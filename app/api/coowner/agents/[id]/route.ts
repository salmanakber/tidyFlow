import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getAgentForCompany } from '@/lib/coowner/conversations';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { agentTodayStats, deleteAgent, serializeAgent, updateAgent } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const agent = await getAgentForCompany(actor.companyId, Number(params.id));
    if (!agent || agent.status === 'archived') {
      return NextResponse.json({ success: false, message: 'Agent not found' }, { status: 404 });
    }
    const stats = await agentTodayStats(actor.companyId, agent.id);
    return NextResponse.json({ success: true, data: { ...serializeAgent(agent), stats } });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const agent = await updateAgent(actor.companyId, Number(params.id), body);
    return NextResponse.json({ success: true, data: agent });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const deleted = await deleteAgent(actor.companyId, Number(params.id));
    return NextResponse.json({ success: true, data: deleted });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
