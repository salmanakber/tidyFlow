import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { mintGeminiLiveSession } from '@/lib/coowner/gemini-live';
import { vocabularyForAgents } from '@/lib/coowner/name-aliases';
import { listActiveMeetingAgents } from '@/lib/coowner/meetings';
import { getMeetingForHost } from '@/lib/coowner/meetings';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { assertLiveMinutesAvailable } from '@/lib/coowner/live-minutes';
import { companyPauseState } from '@/lib/coowner/pause';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { getCoownerPlatformSettings } from '@/lib/coowner/platform-settings';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const settings = await getCoownerPlatformSettings();
    const limit = checkCoownerRateLimit({
      userId: actor.userId,
      companyId: actor.companyId,
      limitPerHour: settings.rateLimitPerHour,
    });
    if (!limit.allowed) {
      return NextResponse.json({ success: false, message: 'Too many live session requests' }, { status: 429 });
    }
    const meeting = await getMeetingForHost(actor.companyId, Number(params.id), actor.userId);
    if (!meeting || meeting.status !== 'live') {
      return NextResponse.json({ success: false, message: 'Meeting not found' }, { status: 404 });
    }
    const pause = await companyPauseState(actor.companyId);
    if (pause.meetingVoicePaused) {
      return NextResponse.json({
        success: true,
        data: { available: false, reason: pause.pauseReason || 'Meeting voice is paused' },
      });
    }
    await assertLiveMinutesAvailable(actor.companyId);
    const agents = await listActiveMeetingAgents(actor.companyId);
    const vocabulary = vocabularyForAgents(agents.map((agent) => agent.name));
    const session = await mintGeminiLiveSession(vocabulary);
    return NextResponse.json({
      success: true,
      data: {
        available: session.available,
        model: session.model,
        wsUrl: session.wsUrl,
        reason: session.reason,
        vocabulary,
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
