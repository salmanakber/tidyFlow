import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { allowMeetingPermission } from '@/lib/coowner/meeting-permission';
import { stripTenantArgs } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const args =
      body.args && typeof body.args === 'object' && !Array.isArray(body.args)
        ? stripTenantArgs(body.args as Record<string, unknown>)
        : {};
    const data = await allowMeetingPermission({
      actor,
      meetingId: Number(params.id),
      agentId: Number(body.agentId),
      capability: String(body.capability || ''),
      toolName: String(body.tool || ''),
      args,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
