import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { reservePhoneLine } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const reserved = body.reserved !== false && body.phoneStatus !== 'none';
    const agent = await reservePhoneLine(actor.companyId, Number(params.id), reserved);
    return NextResponse.json({ success: true, data: agent });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
