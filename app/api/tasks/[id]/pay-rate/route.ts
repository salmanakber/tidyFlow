import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, requireCompanyScope, isManagerPlusRole } from '@/lib/rbac';
import { overrideAssignmentPayRate } from '@/lib/assignment-pay';

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  if (!isManagerPlusRole(auth.tokenUser.role)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  const companyId = requireCompanyScope(auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
  }

  const taskId = Number(params.id);
  const task = await prisma.task.findFirst({
    where: { id: taskId, companyId },
    select: { id: true },
  });
  if (!task) {
    return NextResponse.json({ success: false, message: 'Task not found' }, { status: 404 });
  }

  try {
    const body = await request.json();
    const assignmentId = Number(body.assignmentId);
    const payRate = Number(body.payRate);
    if (!assignmentId) {
      return NextResponse.json({ success: false, message: 'assignmentId is required' }, { status: 400 });
    }

    const assignment = await prisma.taskAssignment.findFirst({
      where: { id: assignmentId, taskId },
      select: { id: true },
    });
    if (!assignment) {
      return NextResponse.json({ success: false, message: 'Assignment not found' }, { status: 404 });
    }

    await overrideAssignmentPayRate({
      assignmentId,
      companyId,
      payRate,
      actorId: auth.tokenUser.userId,
      reason: body.reason ? String(body.reason) : null,
    });

    const updated = await prisma.taskAssignment.findUnique({
      where: { id: assignmentId },
      select: {
        id: true,
        userId: true,
        payType: true,
        payRate: true,
        payRateOverridden: true,
        visitEarning: true,
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Could not update assignment pay rate' },
      { status: 400 }
    );
  }
}
