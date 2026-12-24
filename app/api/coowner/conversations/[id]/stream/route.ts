import { NextRequest } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import { runAgentTurn } from '@/lib/coowner/run-agent-turn';
import {
  acquireTurnLock,
  beginIdempotentTurn,
  finishIdempotentTurn,
  recordTurnEvent,
  releaseTurnLock,
} from '@/lib/coowner/turn-guard';
import { coownerErrorResponse, sseEncode } from '@/lib/coowner/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor, settings } = await requireCoownerActor(request);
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
    const text = String(body.message || body.text || '').trim();
    if (!text) {
      return new Response(JSON.stringify({ success: false, message: 'Message required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const conversationId = Number(params.id);
    const clientMessageId = String(body.clientMessageId || body.client_message_id || '').trim();
    const scope = `conversation:${actor.userId}:${conversationId}`;
    const replay = beginIdempotentTurn(actor.companyId, clientMessageId, scope);
    const lockKey = `conversation:${actor.companyId}:${conversationId}`;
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
            send('error', { type: 'error', message: 'This chat is already answering. Wait for that reply.' });
            return;
          }
          await runAgentTurn({
            runtime: createPrismaRuntime(),
            actor,
            conversationId,
            userText: text,
            settings,
            surface: body.surface === 'call' ? 'call' : 'chat',
            targetAgentId: body.targetAgentId == null ? undefined : Number(body.targetAgentId),
            inputMode: body.inputMode === 'voice' ? 'voice' : 'text',
            signal: request.signal,
            onEvent: (evt) => {
              if (request.signal.aborted) return;
              const payload = { ...evt, speaker_agent_id: (evt as { speaker_agent_id?: number }).speaker_agent_id };
              recordTurnEvent(actor.companyId, clientMessageId, payload as { type: string }, scope);
              send(evt.type, payload);
            },
          });
          finishIdempotentTurn(actor.companyId, clientMessageId, undefined, scope);
        } catch (error: any) {
          if (request.signal.aborted || error?.name === 'AbortError') return;
          send('error', { type: 'error', message: error?.message || 'Turn failed' });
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
        'X-Accel-Buffering': 'no',
        Connection: 'keep-alive',
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
