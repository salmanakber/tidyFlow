import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { undoAction } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const row = await undoAction(actor.companyId, Number(params.id));
    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
