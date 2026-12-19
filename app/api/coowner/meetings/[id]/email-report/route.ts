import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { emailMeetingReport } from '@/lib/coowner/meetings';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = (await request.json().catch(() => ({}))) as { confirm?: boolean };
    const data = await emailMeetingReport(actor.companyId, Number(params.id), actor.userId, {
      confirm: body.confirm === true,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
