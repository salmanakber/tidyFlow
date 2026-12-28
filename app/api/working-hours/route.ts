import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, requireCompanyScope } from '@/lib/rbac';
import { UserRole } from '@prisma/client';

// GET /api/working-hours?startDate=&endDate=
export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const companyId = requireCompanyScope(auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
  }

  const role = auth.tokenUser.role as UserRole;
  const { searchParams } = new URL(request.url);
  const startDate = searchParams.get('startDate');
  const endDate = searchParams.get('endDate');

  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (startDate) dateFilter.gte = new Date(startDate);
  if (endDate) dateFilter.lte = new Date(endDate);

  try {
    const where: {
      companyId: number;
      userId?: number;
      date?: { gte?: Date; lte?: Date };
    } = { companyId };

    if (role === UserRole.CLEANER) {
      where.userId = auth.tokenUser.userId;
    }

    if (dateFilter.gte || dateFilter.lte) {
      where.date = dateFilter;
    }

    const submissions = await prisma.workingHoursSubmission.findMany({
      where,
      include: {
        user: {
          select: { id: true, firstName: true, lastName: true, email: true },
        },
        tasks: {
          include: {
            task: {
              select: {
                id: true,
                title: true,
                status: true,
                property: { select: { address: true } },
                taskAssignments: {
                  select: {
                    userId: true,
                    workSessions: true,
                    durationMinutes: true,
                    user: { select: { id: true, firstName: true, lastName: true } },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });

    const data = submissions.map((s) => ({
      id: s.id,
      userId: s.userId,
      user: s.user,
      date: s.date.toISOString(),
      hours: Number(s.hours),
      description: s.description,
      status: s.status,
      lockedAt: s.lockedAt?.toISOString() ?? null,
      approvedAt: s.approvedAt?.toISOString() ?? null,
      tasks: s.tasks.map((link) => {
        const assignment = link.task?.taskAssignments?.find((ta) => ta.userId === s.userId);
        const workSessions = assignment?.workSessions ?? null;
        const sessionCount = Array.isArray(workSessions) ? workSessions.length : 0;
        return {
        taskId: link.taskId,
        hours: link.hours != null ? Number(link.hours) : null,
        workSessions,
        sessionCount,
        task: link.task
          ? {
              id: link.task.id,
              title: link.task.title,
              status: link.task.status,
              address: link.task.property?.address ?? null,
              assignedCleaners: link.task.taskAssignments.map((ta) => ({
                id: ta.userId,
                name: `${ta.user.firstName || ''} ${ta.user.lastName || ''}`.trim(),
              })),
            }
          : null,
      };
      }),
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[working-hours GET]', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/working-hours — cleaner submits hours for completed tasks
export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const companyId = requireCompanyScope(auth.tokenUser);
  if (!companyId) {
    return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const dateRaw = body.date;
    const hours = Number(body.hours);
    const description = typeof body.description === 'string' ? body.description : null;
    const taskIds = Array.isArray(body.taskIds)
      ? body.taskIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id) && id > 0)
      : [];

    if (!dateRaw) {
      return NextResponse.json({ success: false, message: 'date is required' }, { status: 400 });
    }

    const { submitManualWorkingHours } = await import('@/lib/task-time-log');
    const created = await submitManualWorkingHours({
      userId: auth.tokenUser.userId,
      companyId,
      date: new Date(dateRaw),
      hours,
      description,
      taskIds,
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Hours submitted',
        data: {
          id: created.id,
          date: created.date.toISOString(),
          hours: Number(created.hours),
          status: created.status,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    const locked = error?.code === 'PAYROLL_LEDGER_LOCKED';
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to submit hours' },
      { status: locked ? 409 : 400 }
    );
  }
}
