import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { mintGeminiLiveSession } from '@/lib/coowner/gemini-live';
import { getMeetingForHost } from '@/lib/coowner/meetings';
import { coownerErrorResponse } from '@/lib/coowner/http';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const meeting = await getMeetingForHost(actor.companyId, Number(params.id), actor.userId);
    if (!meeting || meeting.status !== 'live') {
      return NextResponse.json({ success: false, message: 'Meeting not found' }, { status: 404 });
    }
    const session = await mintGeminiLiveSession();
    return NextResponse.json({ success: true, data: session });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
