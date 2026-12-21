import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { correctMemory, deleteMemory, upsertMemory } from '@/lib/coowner/memory-store';
import { requireCompanyId } from '@/lib/coowner/scope';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const rows = await prisma.coownerMemory.findMany({
      where: { companyId: requireCompanyId(actor.companyId), status: 'active' },
      orderBy: { updatedAt: 'desc' },
      take: 40,
    });
    return NextResponse.json({ success: true, data: rows });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const content = String(body.content || '').trim();
    if (!content) {
      return NextResponse.json({ success: false, message: 'Memory text is required' }, { status: 400 });
    }
    const row = await upsertMemory({
      companyId: actor.companyId,
      kind: String(body.kind || 'owner_instruction'),
      key: String(body.key || `owner:${Date.now()}`),
      content,
      role: body.role ? String(body.role) : null,
      source: 'owner',
    });
    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { actor } = await requireCoownerActor(request);
    const body = await request.json().catch(() => ({}));
    const id = Number(body.id);
    if (body.delete) {
      const row = await deleteMemory(actor.companyId, id);
      return NextResponse.json({ success: true, data: row });
    }
    const row = await correctMemory(actor.companyId, id, String(body.content || ''));
    return NextResponse.json({ success: true, data: row });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
