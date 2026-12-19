import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { uploadCoownerAvatarToCloudinary } from '@/lib/cloudinary';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getAgentForCompany } from '@/lib/coowner/conversations';
import { coownerErrorResponse } from '@/lib/coowner/http';
import { serializeAgent } from '@/lib/coowner/owner';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 5 * 1024 * 1024;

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
    const file = formData.get('image') as File | null;
    if (!file) {
      return NextResponse.json({ success: false, message: 'Image file is required' }, { status: 400 });
    }
    const looksLikeImage =
      file.type?.startsWith('image/') ||
      /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file.name || '');
    if (!looksLikeImage) {
      return NextResponse.json({ success: false, message: 'File must be an image' }, { status: 400 });
    }
    if (file.size > MAX_BYTES) {
      return NextResponse.json({ success: false, message: 'Image must be 5MB or smaller' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadCoownerAvatarToCloudinary(
      buffer,
      actor.companyId,
      agent.id,
      new Date()
    );
    if (!uploaded.success || !uploaded.url) {
      return NextResponse.json(
        { success: false, message: uploaded.error || 'Failed to upload image' },
        { status: 500 }
      );
    }

    const saved = await prisma.coownerAgent.update({
      where: { id: agent.id },
      data: { avatarUrl: uploaded.secureUrl || uploaded.url },
    });
    return NextResponse.json({ success: true, data: serializeAgent(saved) });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
