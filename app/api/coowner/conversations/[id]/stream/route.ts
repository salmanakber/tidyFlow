import { NextRequest } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getCoownerPlatformSettings } from '@/lib/coowner/platform-settings';
import { checkCoownerRateLimit } from '@/lib/coowner/rate-limit';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import { runAgentTurn } from '@/lib/coowner/run-agent-turn';
import { coownerErrorResponse, sseEncode } from '@/lib/coowner/http';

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
    const text = String(body.message || body.text || '').trim();
    if (!text) {
      return new Response(JSON.stringify({ success: false, message: 'Message required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const conversationId = Number(params.id);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(sseEncode(event, data)));
        };
        try {
          await runAgentTurn({
            runtime: createPrismaRuntime(),
            actor,
            conversationId,
            userText: text,
            settings,
            inputMode: body.inputMode === 'voice' ? 'voice' : 'text',
            onEvent: (evt) => send(evt.type, evt),
          });
        } catch (error: any) {
          send('error', { type: 'error', message: error?.message || 'Turn failed' });
        } finally {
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
