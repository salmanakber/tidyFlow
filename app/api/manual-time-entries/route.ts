import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from '@/lib/rbac';
import { UserRole } from '@prisma/client';
import { createManualTimeEntry } from '@/lib/manual-time';

export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'Company required' }, { status: 400 });
  }

  const role = auth.tokenUser.role as UserRole;
  const status = request.nextUrl.searchParams.get('status') || 'pending';
  const isManager = isManagerPlusRole(role);

  const entries = await prisma.manualTimeEntry.findMany({
    where: {
      companyId,
      ...(status !== 'all' ? { status } : {}),
      ...(!isManager ? { requesterId: auth.tokenUser.userId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      requester: { select: { id: true, firstName: true, lastName: true } },
      reviewer: { select: { id: true, firstName: true, lastName: true } },
      assignment: {
        select: {
          id: true,
          startedAt: true,
          endedAt: true,
          durationMinutes: true,
          editedDurationMinutes: true,
          startVerificationStatus: true,
          endVerificationStatus: true,
          task: {
            select: {
              id: true,
              title: true,
              property: { select: { address: true } },
            },
          },
        },
      },
    },
  });

  return NextResponse.json({
    success: true,
    data: entries.map((entry) => ({
      id: entry.id,
      status: entry.status,
      proposedStartedAt: entry.proposedStartedAt,
      proposedEndedAt: entry.proposedEndedAt,
      originalStartedAt: entry.originalStartedAt,
      originalEndedAt: entry.originalEndedAt,
      originalDurationMinutes: entry.originalDurationMinutes,
      reason: entry.reason,
      reviewNote: entry.reviewNote,
      createdAt: entry.createdAt,
      requester: entry.requester,
      reviewer: entry.reviewer,
      assignmentId: entry.assignmentId,
      taskId: entry.assignment.task.id,
      taskTitle: entry.assignment.task.title,
      propertyAddress: entry.assignment.task.property?.address,
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'Company required' }, { status: 400 });
  }

  try {
    const body = await request.json();
    const created = await createManualTimeEntry({
      companyId,
      requesterId: auth.tokenUser.userId,
      assignmentId: body.assignmentId ? Number(body.assignmentId) : undefined,
      taskId: body.taskId ? Number(body.taskId) : undefined,
      proposedStartedAt: new Date(body.proposedStartedAt),
      proposedEndedAt: new Date(body.proposedEndedAt),
      reason: String(body.reason || ''),
    });
    return NextResponse.json({ success: true, data: created }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, message: error.message || 'Could not submit manual time' },
      { status: 400 }
    );
  }
}
