import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/rbac';
import { assertTaskChatAccess, setChatThreadArchived } from '@/lib/task-chat';

/** Archive or restore a task chat for the signed-in user only. */
export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) {
    return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const taskId = Number(body?.taskId);
    const archived = body?.archived !== false;
    if (!Number.isFinite(taskId) || taskId <= 0) {
      return NextResponse.json({ success: false, message: 'taskId is required' }, { status: 400 });
    }

    const access = await assertTaskChatAccess(request, auth.tokenUser, taskId);
    if (!access.ok) {
      return NextResponse.json({ success: false, message: access.message }, { status: access.status });
    }

    await setChatThreadArchived(auth.tokenUser.userId, taskId, archived);
    return NextResponse.json({
      success: true,
      data: { taskId, archived },
    });
  } catch (error: any) {
    const status = Number(error?.status) || 500;
    console.error('Chat archive POST error:', error);
    return NextResponse.json(
      { success: false, message: status === 503 ? error.message : 'Internal server error' },
      { status }
    );
  }
}
