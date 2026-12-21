import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { endLiveSession, heartbeatLiveSession } from '@/lib/coowner/live-minutes';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const sessionId = Number(params.id);
    const data =
      body.action === 'end'
        ? await endLiveSession(actor.companyId, sessionId)
        : await heartbeatLiveSession(actor.companyId, sessionId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
