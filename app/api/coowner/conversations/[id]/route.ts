import { NextRequest, NextResponse } from 'next/server';
import { requireCoownerActor } from '@/lib/coowner/actor';
import { getConversation, listMessages } from '@/lib/coowner/conversations';
import { coownerErrorResponse } from '@/lib/coowner/http';

export const dynamic = 'force-dynamic';

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const { actor } = await requireCoownerActor(request);
    const conversation = await getConversation(actor.companyId, Number(params.id), actor.userId);
    if (!conversation) {
      return NextResponse.json({ success: false, message: 'Conversation not found' }, { status: 404 });
    }
    const messages = await listMessages(actor.companyId, conversation.id);
    return NextResponse.json({ success: true, data: { conversation, messages } });
  } catch (error) {
    return coownerErrorResponse(error);
  }
}
