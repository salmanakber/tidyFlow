import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { markAllChatReadForUser } from '@/lib/task-chat';

/** Mark every unread chat message as read for the signed-in user. */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const updated = await markAllChatReadForUser(auth.tokenUser.userId);
    return NextResponse.json({ success: true, data: { updated } });
  } catch (error) {
    console.error('Chat read-all POST error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}
