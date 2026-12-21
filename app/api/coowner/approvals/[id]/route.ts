import { NextRequest } from 'next/server';
import { approveAction, declineAction } from '@/lib/coowner/approvals';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { createPrismaRuntime } from '@/lib/coowner/prisma-runtime';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { stripTenantArgs } from '@/lib/coowner/scope';
import { resumeApprovedWork } from '@/lib/coowner/followup-engine';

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
      await resumeApprovedWork(actor.companyId).catch(() => 0);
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
    await resumeApprovedWork(actor.companyId).catch(() => 0);

    const action = result.actionId
      ? await runtime.getAction(actor.companyId, result.actionId)
      : null;
    return Response.json({
      success: result.ok,
      data: {
        ...result,
        text: action?.resultSummary || 'Approved. The action is recorded.',
      },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
