import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { listActivity } from '@/lib/coowner/owner';
import { pageParams } from '@/lib/coowner/needs-you';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const params = request.nextUrl.searchParams;
    const { page, pageSize, skip, wantsPage } = pageParams(params, 20);
    const rows = await listActivity({
      companyId: actor.companyId,
      agentId: Number(params.get('agentId') || 0) || undefined,
      status: params.get('status') || undefined,
      q: params.get('q') || undefined,
      from: params.get('from') || undefined,
      to: params.get('to') || undefined,
      take: wantsPage ? page * pageSize : undefined,
    });
    if (!wantsPage) return NextResponse.json({ success: true, data: rows });
    return NextResponse.json({
      success: true,
      data: { items: rows.slice(skip, skip + pageSize), total: rows.length, page, pageSize },
    });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
