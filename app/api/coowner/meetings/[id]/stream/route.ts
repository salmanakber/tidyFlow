import { NextRequest } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import { runMeetingTurn } from '@/lib/coowner/run-meeting-turn';
import { meetingFloor } from '@/lib/coowner/meeting-floor';
import { meetingRead } from '@/lib/coowner/meeting-limits';
import { getMeetingTurnContext } from '@/lib/coowner/meetings';
import { coownerErrorResponse, sseEncode } from '@/lib/coowner/http';
import { assertLiveMinutesAvailable } from '@/lib/coowner/live-minutes';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor, settings } = await meetingRead(requireCoownerActor(request), 5000);
    const rate = checkCoownerRateLimit({
      userId: actor.userId,
      companyId: actor.companyId,
      limitPerHour: settings.rateLimitPerHour,
    });
    if (!rate.allowed) {
      return new Response(JSON.stringify({ success: false, message: 'Rate limit reached' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': String(rate.retryAfterSec) },
      });
    }

    const body = await request.json().catch(() => ({}));
    if ((body.source && body.source !== 'owner') || body.agentId != null) {
      return Response.json({ success: false, message: 'Owner input required' }, { status: 400 });
    }
    if (body.kickoff) return new Response(null, { status: 204 });
    const text = String(body.message || body.text || '').trim();
    if (!text) {
      return new Response(JSON.stringify({ success: false, message: 'Message required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const meetingId = Number(params.id);
    const [meeting] = await meetingRead(Promise.all([
      getMeetingTurnContext(actor.companyId, meetingId, actor.userId),
      assertLiveMinutesAvailable(actor.companyId),
    ]));
    if (!meeting) return Response.json({ message: 'Meeting not found' }, { status: 404 });
    if (request.signal.aborted) return new Response(null, { status: 204 });
    const roomState = meetingFloor(actor, meetingId);
    const turn = roomState.begin(String(body.clientMessageId || body.client_message_id || '').slice(0, 128), body.interrupted === true);
    if (!turn) return new Response(null, { status: 204 });
    const { turnId, signal } = turn;
    const cancel = () => roomState.interrupt(turnId);
    request.signal.addEventListener('abort', cancel, { once: true });
    const encoder = new TextEncoder();
    let cancelled = false;
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: { type: string; agentId?: number; text?: string; message?: string }) => {
          if (!roomState.current(turnId, event.agentId)) return;
          const source = event.agentId ? 'agent' : event.type === 'owner_message' ? 'owner' : 'system';
          const payload = { ...event, source, agentId: event.agentId ?? null, speaker_agent_id: event.agentId, turnId };
          controller.enqueue(encoder.encode(sseEncode(event.type, payload)));
        };
        let awaitingPlayback = false;
        try {
          send({ type: 'turn_started' });
          await runMeetingTurn({
            runtime: createPrismaRuntime(),
            actor,
            meeting, roomState, turnId, cutOff: turn.cutOff,
            userText: text,
            settings,
            inputMode: body.inputMode === 'voice' ? 'voice' : 'text',
            signal,
            onEvent: (evt) => {
              if (evt.type === 'agent_done' && body.livePlayback === true && body.inputMode === 'voice' && roomState.current(turnId, evt.agentId)) {
                roomState.authorizeSpeech(turnId, evt.agentId, evt.text);
                awaitingPlayback = true;
              }
              send(evt);
            },
          });
        } catch (error: any) {
          if (!signal.aborted) send({ type: 'error', message: error?.message || 'Meeting turn failed' });
        } finally {
          request.signal.removeEventListener('abort', cancel);
          if (!awaitingPlayback) roomState.finish(turnId);
          if (!cancelled) controller.close();
        }
      },
      cancel() {
        cancelled = true;
        cancel();
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
