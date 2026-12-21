import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { startLiveSession } from '@/lib/coowner/live-minutes';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const kind = body.kind === 'meeting' ? 'meeting' : 'call';
    const data = await startLiveSession({
      companyId: actor.companyId,
      userId: actor.userId,
      kind,
      refId: Number(body.refId) || null,
    });
    return NextResponse.json({ success: true, data }, { status: 201 });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
