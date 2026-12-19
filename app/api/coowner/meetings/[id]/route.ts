import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { endMeeting, getMeetingForHost } from '@/lib/coowner/meetings';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const meeting = await getMeetingForHost(actor.companyId, Number(params.id), actor.userId);
    if (!meeting) {
      return NextResponse.json({ success: false, message: 'Meeting not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: meeting });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    if (body.action !== 'end') {
      return NextResponse.json({ success: false, message: 'Unknown action' }, { status: 400 });
    }
    const meeting = await endMeeting(actor.companyId, Number(params.id), actor.userId);
    return NextResponse.json({ success: true, data: meeting });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
