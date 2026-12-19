import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { validateAvatarUpload } from '@/lib/coowner/avatar';
import { getAgentForCompany } from '@/lib/coowner/conversations';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { serializeAgent } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const agent = await getAgentForCompany(actor.companyId, Number(params.id));
    if (!agent || agent.status === 'archived') {
      return NextResponse.json({ success: false, message: 'Agent not found' }, { status: 404 });
    }
    const formData = await request.formData();
    const file = formData.get('model') as File | null;
    const rights = String(formData.get('rights') || '') === 'true';
    if (!file) return NextResponse.json({ success: false, message: 'A .glb file is required' }, { status: 400 });
    const buffer = Buffer.from(await file.arrayBuffer());
    let morphMap: Record<string, string> | null = null;
    const rawMap = String(formData.get('morphMap') || '').trim();
    if (rawMap) {
      try {
        morphMap = JSON.parse(rawMap);
      } catch {
        return NextResponse.json({ success: false, message: 'The morph mapping must be JSON' }, { status: 400 });
      }
    }
    const checked = validateAvatarUpload({
      filename: file.name,
      size: file.size,
      buffer,
      rightsAccepted: rights,
      morphMap,
    });
    if (checked.ok === false) return NextResponse.json({ success: false, message: checked.message }, { status: 400 });

    const { uploadCoownerModelToCloudinary } = await import('@/lib/cloudinary');
    const uploaded = await uploadCoownerModelToCloudinary(buffer, actor.companyId, agent.id);
    if (!uploaded.success || !uploaded.url) {
      return NextResponse.json({ success: false, message: uploaded.error || 'Could not store that model' }, { status: 500 });
    }
    const saved = await prisma.coownerAgent.update({
      where: { id: agent.id },
      data: {
        avatarType: '3d_custom',
        avatarRef: uploaded.secureUrl || uploaded.url,
        avatarOptions: morphMap ? { morphTargets: morphMap } : undefined,
      },
    });
    return NextResponse.json({ success: true, data: serializeAgent(saved) });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
