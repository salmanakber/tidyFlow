import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { listPermissions, updatePermissions } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const rows = await listPermissions(actor.companyId, Number(params.id));
    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const items = Array.isArray(body.items) ? body.items : Array.isArray(body) ? body : [];
    const rows = await updatePermissions(actor.companyId, Number(params.id), items);
    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
