import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireCompanyScope } from '@/lib/rbac';
import { UserRole } from '@prisma/client';
import { approveWorkingHoursSubmission } from '@/lib/task-time-log';
import { createNotification } from '@/lib/notifications';

const MAX_BULK = 200;

// POST /api/working-hours/bulk-approve
export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;

  if (
    role !== UserRole.OWNER &&
    role !== UserRole.DEVELOPER &&
    role !== UserRole.COMPANY_ADMIN &&
    role !== UserRole.MANAGER
  ) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  try {
    const companyId = requireCompanyScope(tokenUser);
    if (!companyId) {
      return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
    }

    const body = await request.json();
    const action = (body.action as 'approve' | 'reject') || 'approve';
    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ success: false, message: 'Invalid action' }, { status: 400 });
    }

    const ids: number[] = Array.isArray(body.ids)
      ? Array.from(
          new Set<number>(
            body.ids
              .map((id: unknown) => Number(id))
              .filter((id: number) => Number.isFinite(id) && id > 0)
          )
        )
      : [];

    if (!ids.length) {
      return NextResponse.json({ success: false, message: 'Select at least one pending hours log' }, { status: 400 });
    }
    if (ids.length > MAX_BULK) {
      return NextResponse.json(
        { success: false, message: `You can review up to ${MAX_BULK} hours logs at once` },
        { status: 400 }
      );
    }

    const approved: number[] = [];
    const failed: Array<{ id: number; message: string }> = [];

    for (const submissionId of ids) {
      try {
        const updated = await approveWorkingHoursSubmission({
          submissionId,
          companyId,
          approvedBy: tokenUser.userId,
          action,
        });
        approved.push(updated.id);
        if (action === 'approve') {
          await createNotification({
            userId: updated.userId,
            title: 'Hours Approved',
            message: `Your logged hours (${Number(updated.hours).toFixed(2)}h) have been approved and are ready for payroll.`,
            type: 'task_update',
            metadata: { submissionId: updated.id },
          }).catch(() => {});
        }
      } catch (error: any) {
        failed.push({ id: submissionId, message: error.message || 'Failed' });
      }
    }

    const ok = approved.length;
    return NextResponse.json({
      success: ok > 0,
      message:
        action === 'approve'
          ? `${ok} hour log${ok === 1 ? '' : 's'} approved`
          : `${ok} hour log${ok === 1 ? '' : 's'} rejected`,
      data: { approved, failed, action },
    });
  } catch (error: any) {
    console.error('[working-hours/bulk-approve]', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal server error' },
      { status: 400 }
    );
  }
}
