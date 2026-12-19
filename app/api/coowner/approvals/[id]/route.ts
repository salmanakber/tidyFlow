import { NextRequest } from 'next/server';
import { approveAction, declineAction } from '@/lib/coowner/approvals';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import { getCoownerPlatformSettings } from '@/lib/coowner/platform-settings';
import { runAgentTurn } from '@/lib/coowner/run-agent-turn';
import { coownerErrorResponse, sseEncode } from '@/lib/coowner/http';
import { stripTenantArgs } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const decision = String(body.decision || body.action || 'approve');
    const runtime = createPrismaRuntime();
    const approvalId = Number(params.id);

    if (decision === 'decline') {
      const result = await declineAction({ runtime, actor, approvalId });
      return Response.json({ success: result.ok, data: result });
    }

    const editedArgs =
      body.editedArgs && typeof body.editedArgs === 'object'
        ? stripTenantArgs(body.editedArgs)
        : undefined;
    const result = await approveAction({
      runtime,
      actor,
      approvalId,
      editedArgs,
    });

    const action = result.actionId
      ? await runtime.getAction(actor.companyId, result.actionId)
      : null;
    if (!action?.conversationId) {
      return Response.json({ success: result.ok, data: result });
    }

    const settings = await getCoownerPlatformSettings();
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (event: string, data: unknown) => {
          controller.enqueue(encoder.encode(sseEncode(event, data)));
        };
        send('tool_finished', {
          type: 'tool_finished',
          tool: action.toolName,
          actionId: action.id,
          summary: action.resultSummary,
        });
        try {
          await runAgentTurn({
            runtime,
            actor,
            conversationId: action.conversationId!,
            userText: `The owner approved ${action.toolName}. Continue from the tool result.`,
            settings,
            onEvent: (evt) => send(evt.type, evt),
          });
        } catch (error: any) {
          send('error', { type: 'error', message: error?.message || 'Continue failed' });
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
