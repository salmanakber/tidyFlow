import { NextRequest } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getCoownerPlatformSettings } from '@/lib/coowner/platform-settings';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import { runMeetingTurn } from '@/lib/coowner/run-meeting-turn';
import {
  acquireTurnLock,
  beginIdempotentTurn,
  finishIdempotentTurn,
  recordTurnEvent,
  releaseTurnLock,
} from '@/lib/coowner/turn-guard';
import { coownerErrorResponse, sseEncode } from '@/lib/coowner/http';
import { assertLiveMinutesAvailable } from '@/lib/coowner/live-minutes';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const settings = await getCoownerPlatformSettings();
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
    await assertLiveMinutesAvailable(actor.companyId);
    const kickoff = Boolean(body.kickoff);
    const text = String(body.message || body.text || '').trim();
    if (!text && !kickoff) {
      return new Response(JSON.stringify({ success: false, message: 'Message required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const meetingId = Number(params.id);
    const clientMessageId = String(body.clientMessageId || body.client_message_id || '').trim();
    const scope = `meeting:${meetingId}`;
    const replay = beginIdempotentTurn(actor.companyId, clientMessageId, scope);
    const lockKey = `meeting:${actor.companyId}:${meetingId}`;
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(sseEncode(event, data)));
        };
        let locked = false;
        try {
          if (replay.duplicate && replay.replay) {
            for (const event of replay.replay) send(String(event.type), event);
            return;
          }
          locked = acquireTurnLock(lockKey);
          if (!locked) {
            send('error', { type: 'error', message: 'This meeting is already answering. Wait for that reply.' });
            return;
          }
          await runMeetingTurn({
            runtime: createPrismaRuntime(),
            actor,
            meetingId,
            userText: text,
            kickoff,
            settings,
            inputMode: body.inputMode === 'voice' ? 'voice' : 'text',
            signal: request.signal,
            onEvent: (evt) => {
              if (request.signal.aborted) return;
              const payload = {
                ...evt,
                speaker_agent_id: (evt as { agentId?: number }).agentId,
              };
              recordTurnEvent(actor.companyId, clientMessageId, payload as { type: string }, scope);
              send(evt.type, payload);
            },
          });
          finishIdempotentTurn(actor.companyId, clientMessageId, undefined, scope);
        } catch (error: any) {
          if (request.signal.aborted || error?.name === 'AbortError') return;
          send('error', { type: 'error', message: error?.message || 'Meeting turn failed' });
        } finally {
          if (locked) releaseTurnLock(lockKey);
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
