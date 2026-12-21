import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { getLiveMinuteSnapshot } from '@/lib/coowner/live-minutes';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const data = await getLiveMinuteSnapshot(actor.companyId);
    return NextResponse.json({ success: true, data });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
