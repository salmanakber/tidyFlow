import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { vocabularyForAgents } from '@/lib/coowner/name-aliases';
import { listActiveMeetingAgents } from '@/lib/coowner/meetings';
import { getMeetingForHost } from '@/lib/coowner/meetings';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { assertLiveMinutesAvailable } from '@/lib/coowner/live-minutes';
import { companyPauseState } from '@/lib/coowner/pause';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { getCoownerPlatformSettings } from '@/lib/coowner/platform-settings';
import {
  closeMeetingVoiceSession,
  closeMeetingVoiceSessions,
  countOpenMeetingVoiceSessions,
  heartbeatMeetingVoiceSession,
  openMeetingVoiceSession,
} from '@/lib/coowner/meeting-voice';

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
    const openCount = await countOpenMeetingVoiceSessions(meeting.id);
    return NextResponse.json({ success: true, data: { openCount } });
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
    const body = await request.json().catch(() => ({}));
    if (body.action === 'close') {
      if (body.sessionId) {
        const closed = await closeMeetingVoiceSession({
          companyId: actor.companyId,
          meetingId: meeting.id,
          sessionId: Number(body.sessionId),
          reason: String(body.reason || 'client_closed'),
          inputTokens: Number(body.inputTokens || 0),
          outputTokens: Number(body.outputTokens || 0),
        });
        return NextResponse.json({ success: true, data: closed || { openCount: await countOpenMeetingVoiceSessions(meeting.id) } });
      }
      const closed = await closeMeetingVoiceSessions({
        companyId: actor.companyId,
        meetingId: meeting.id,
        reason: String(body.reason || 'client_closed'),
      });
      return NextResponse.json({ success: true, data: { closed, openCount: await countOpenMeetingVoiceSessions(meeting.id) } });
    }
    if (body.action === 'heartbeat') {
      const beat = await heartbeatMeetingVoiceSession({
        companyId: actor.companyId,
        meetingId: meeting.id,
        sessionId: Number(body.sessionId),
        inputTokens: Number(body.inputTokens || 0),
        outputTokens: Number(body.outputTokens || 0),
      });
      return NextResponse.json({ success: true, data: beat || { openCount: 0 } });
    }

    const pause = await companyPauseState(actor.companyId);
    if (pause.meetingVoicePaused) {
      return NextResponse.json({
        success: true,
        data: { available: false, reason: pause.pauseReason || 'Meeting voice is paused', openCount: 0 },
      });
    }
    await assertLiveMinutesAvailable(actor.companyId);
    const agents = await listActiveMeetingAgents(actor.companyId);
    const agent = agents.find((row) => row.id === Number(body.agentId)) || null;
    const gender = agent?.voiceId === 'male' ? 'male' : agent ? 'female' : body.gender || null;
    const vocabulary = vocabularyForAgents(agents.map((row) => row.name));
    const session = await openMeetingVoiceSession({
      companyId: actor.companyId,
      meetingId: meeting.id,
      agentId: agent?.id ?? null,
      clientKey: body.clientKey ? String(body.clientKey) : null,
      vocabulary,
      contextSummary: body.contextSummary ? String(body.contextSummary) : null,
      gender,
      agentName: agent?.name || null,
    });
    return NextResponse.json({
      success: true,
      data: {
        available: session.available,
        model: session.model,
        wsUrl: session.wsUrl,
        reason: session.reason,
        vocabulary,
        sessionId: session.sessionId,
        openCount: session.openCount,
        voiceHint: session.voiceHint,
        reused: session.reused,
        voiceStartTimeoutMs: Number(process.env.COOWNER_VOICE_START_TIMEOUT_MS || 6000),
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
