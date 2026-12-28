import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, requireCompanyScope } from '@/lib/rbac';
import { requireActiveSubscription } from '@/lib/subscription';
import { TaskStatus, UserRole } from '@prisma/client';
import { compareJobsForList } from '@/lib/job-priority';

// GET /api/tasks
// List tasks. Cleaners only see their assigned tasks; managers/admins see company tasks; owner/developer see all.
export async function GET(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;
  
  if (!(role === UserRole.OWNER || role === UserRole.MANAGER || role === UserRole.SUPER_ADMIN || role === UserRole.CLEANER)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }
  // Check if user has active subscription/trial (except for super admins and owners)
  const subscriptionCheck = await requireActiveSubscription(tokenUser);
  if (!subscriptionCheck.allowed) {
    return NextResponse.json({ 
      success: false, 
      message: subscriptionCheck.message || 'Subscription required' 
    }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status') as TaskStatus | null;
  const myOnly = searchParams.get('my') === 'true';
  const from = searchParams.get('from');
  const to = searchParams.get('to');
  const companyIdParam = searchParams.get('companyId');

  const where: any = {};
  if (status && Object.values(TaskStatus).includes(status)) {
    where.status = status;
  } else {
    // Default behavior: do not return archived tasks unless explicitly requested via ?status=ARCHIVED
    where.status = { not: TaskStatus.ARCHIVED };
  }
  if (from || to) {
    where.scheduledDate = {};
    if (from) where.scheduledDate.gte = new Date(from);
    if (to) where.scheduledDate.lte = new Date(to);
  }
  

  try {
    if (role === UserRole.OWNER || role === UserRole.MANAGER || role === UserRole.SUPER_ADMIN || role === UserRole.CLEANER) {
      // Allow companyId from query param for SUPER_ADMIN to view different companies
      if (companyIdParam) {
        where.companyId = parseInt(companyIdParam);
      }
      else {
        where.companyId = tokenUser.companyId;
      }
      
      if(role === UserRole.CLEANER) {
        where.OR = [
          { assignedUserId: tokenUser.userId },
          { taskAssignments: { some: { userId: tokenUser.userId } } },
        ];
      }
      
      // global view
      if (myOnly) {
        // For cleaners, check both assignedUserId (backward compatibility) and taskAssignments
        where.OR = [
          { assignedUserId: tokenUser.userId },
          { taskAssignments: { some: { userId: tokenUser.userId } } },
        ];
      }
    } else {
      const companyId = requireCompanyScope(tokenUser);
      if (!companyId) return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
      where.companyId = companyId;
      if (role === UserRole.CLEANER || myOnly) {
        // For cleaners, check both assignedUserId (backward compatibility) and taskAssignments
        where.OR = [
          { assignedUserId: tokenUser.userId },
          { taskAssignments: { some: { userId: tokenUser.userId } } },
        ];
      }
    }

    

    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));
    const skip = (page - 1) * limit;

    const ranked = await prisma.task.findMany({
      where,
      select: {
        id: true,
        status: true,
        scheduledDate: true,
        assignedUserId: true,
        createdAt: true,
      },
    })
    ranked.sort(compareJobsForList)
    const total = ranked.length
    const pageIds = ranked.slice(skip, skip + limit).map((row) => row.id)

    const unordered = pageIds.length
      ? await prisma.task.findMany({
        where: { id: { in: pageIds } },
        include: {
        property: {
          select: {
            id: true,
            address: true,
            postcode: true,
            latitude: true,
            longitude: true,
            propertyType: true,
            isActive: true,
          },
        },
        assignedUser: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            profileImage: true,
          },
        },
        // @ts-ignore - taskAssignments relation exists in schema but Prisma client may need regeneration
        taskAssignments: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                profileImage: true,
              },
            },
          },
        },
        checklists: {
          select: {
            id: true,
            title: true,
            isCompleted: true,
            order: true,
          },
          orderBy: { order: 'asc' },
        },
      },
    })
      : []
    const taskOrder = new Map(pageIds.map((id, index) => [id, index]))
    const tasks = unordered.sort((a, b) => (taskOrder.get(a.id) || 0) - (taskOrder.get(b.id) || 0))
    console.log('[Tasks API] Found', tasks.length, 'tasks');
    if (tasks.length > 0) {
      console.log('[Tasks API] Sample task:', {
        id: tasks[0].id,
        title: tasks[0].title,
        scheduledDate: tasks[0].scheduledDate,
        status: tasks[0].status,
        companyId: tasks[0].companyId,
      });
    }

    const { attachJobSources } = await import('@/lib/job-sources')
    const grouped = new Map<number, typeof tasks>()
    for (const task of tasks) {
      const list = grouped.get(task.companyId) || []
      list.push(task)
      grouped.set(task.companyId, list)
    }
    const sourcedUnordered = (
      await Promise.all(
        [...grouped.entries()].map(([companyId, rows]) => attachJobSources(companyId, rows))
      )
    ).flat()
    const sourced = sourcedUnordered.sort((a, b) => (taskOrder.get(a.id) || 0) - (taskOrder.get(b.id) || 0))

    return NextResponse.json({
      success: true,
      data: { tasks: sourced },
      pagination: { page, limit, total, hasMore: skip + tasks.length < total },
      downloadUrl: `${process.env.NEXT_PUBLIC_API_URL}/api/pdf/download`,
    });
  } catch (error) {
    console.error('Tasks GET error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/tasks
// Create a task. Managers/Company Admin can create tasks in their company. Owner/Developer can create anywhere.
export async function POST(request: NextRequest) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;

  const subscriptionCheck = await requireActiveSubscription(tokenUser);
  if (!subscriptionCheck.allowed) {
    return NextResponse.json(
      { success: false, message: subscriptionCheck.message || 'Subscription required' },
      { status: 403 }
    );
  }

  // Check permission for creating tasks
  const { requirePermission, PERMISSIONS } = await import('@/lib/permissions');
  const permissionCheck = await requirePermission(request, PERMISSIONS.TASKS_CREATE);
  if (!permissionCheck.allowed) {
    // Allow OWNER, DEVELOPER, and SUPER_ADMIN to bypass permission check (they have implicit access)
    if (role !== UserRole.OWNER && role !== UserRole.DEVELOPER && role !== UserRole.SUPER_ADMIN) {
      return NextResponse.json(
        { success: false, message: permissionCheck.message },
        { status: 403 }
      );
    }
  }

  try {
    const body = await request.json();
    const { title, description, companyId: bodyCompanyId, propertyId, assignedUserId, assignedUserIds, scheduledDate, status, budget } = body;

    if (!title || !propertyId) {
      return NextResponse.json({ success: false, message: 'Title and propertyId are required' }, { status: 400 });
    }

    // Support both single assignedUserId and array of assignedUserIds for multiple cleaner assignments
    // For now, we use assignedUserId for the first cleaner (schema limitation)
    // Full multiple cleaner support requires TaskAssignment junction table
    const cleanerIds: number[] = assignedUserIds && Array.isArray(assignedUserIds) 
      ? assignedUserIds 
      : assignedUserId 
        ? [assignedUserId] 
        : [];

    // Require at least one cleaner assignment for managers/owners
    if ((role === UserRole.MANAGER || role === UserRole.COMPANY_ADMIN) && cleanerIds.length === 0) {
      return NextResponse.json({ success: false, message: 'At least one cleaner must be assigned to the task' }, { status: 400 });
    }

    let companyId: number | null = null;
    if (role === UserRole.OWNER || role === UserRole.DEVELOPER) {
      companyId = bodyCompanyId ?? null;
      if (!companyId) {
        // derive from property
        const prop = await prisma.property.findUnique({ where: { id: Number(propertyId) }, select: { companyId: true } });
        if (!prop) return NextResponse.json({ success: false, message: 'Property not found' }, { status: 404 });
        companyId = prop.companyId;
      }
    } else {
      companyId = requireCompanyScope(tokenUser);
      if (!companyId) return NextResponse.json({ success: false, message: 'No company scope' }, { status: 403 });
    }

    // validate property belongs to company
    const property = await prisma.property.findFirst({ where: { id: Number(propertyId), companyId: companyId! }, select: { id: true } });
    if (!property) return NextResponse.json({ success: false, message: 'Property not found in your company' }, { status: 404 });

    // Validate all assigned cleaners belong to same company and are cleaners
    if (cleanerIds.length > 0) {
      const users = await prisma.user.findMany({
        where: {
          id: { in: cleanerIds.map(id => Number(id)) },
          OR: [
            { companyId: companyId! },
            { role: { in: [UserRole.OWNER, UserRole.DEVELOPER] } },
          ],
        },
        select: { id: true, role: true },
      });

      // Verify all cleaners exist and are actually cleaners
      if (users.length !== cleanerIds.length) {
        return NextResponse.json({ success: false, message: 'One or more assigned cleaners not found or not in company' }, { status: 400 });
      }

      // Ensure all assigned users are cleaners (or have appropriate roles)
      const invalidRoles = users.filter(u => u.role !== UserRole.CLEANER && u.role !== UserRole.OWNER && u.role !== UserRole.DEVELOPER);
      console.log('invalidRoles', invalidRoles);
      if (invalidRoles.length > 0) {
        return NextResponse.json({ success: false, message: 'Only cleaners can be assigned to tasks' }, { status: 400 });
      }
    }

    // Use first cleaner ID for assignedUserId (for backward compatibility)
    const primaryAssignedUserId = cleanerIds.length > 0 ? Number(cleanerIds[0]) : undefined;

    const taskData: any = {
      title,
      description,
      companyId: companyId!,
      propertyId: Number(propertyId),
      assignedUserId: primaryAssignedUserId,
      scheduledDate: scheduledDate ? new Date(scheduledDate) : undefined,
      status: status && Object.values(TaskStatus).includes(status) ? status : TaskStatus.DRAFT,
    };

    // Add budget if provided
    if (budget !== undefined) {
      taskData.budget = Number(budget);
    }

    // Create TaskAssignment records for all assigned cleaners
    if (cleanerIds.length > 0) {
      taskData.taskAssignments = {
        create: cleanerIds.map(id => ({
          userId: Number(id),
        })),
      };
    }

    const task = await prisma.task.create({
      data: taskData,
    });
    if (cleanerIds.length > 0) {
      const { snapshotPayForTaskAssignments } = await import('@/lib/assignment-pay');
      await snapshotPayForTaskAssignments(task.id);
    }
    const { fireZapierEvent, serializeJob } = await import('@/lib/zapier');
    void fireZapierEvent(companyId!, 'job.created', serializeJob({
      ...task,
      property: null,
    }));

    // Send notifications to all assigned cleaners
    if (cleanerIds.length > 0) {
      const { sendTaskAssignmentNotifications } = await import('@/lib/notifications');
      await sendTaskAssignmentNotifications(task.id, cleanerIds.map(id => Number(id)));
    }

    const { emitTaskEvent } = await import('@/lib/realtime');
    await emitTaskEvent('task:created', companyId!, task.id, {
      title: task.title,
      status: task.status,
      propertyId: task.propertyId,
      scheduledDate: task.scheduledDate,
    });

    const { syncTaskToGoogleCalendar } = await import('@/lib/google-calendar-sync');
    await syncTaskToGoogleCalendar(task.id);

    if (!task.assignedUserId && task.companyId) {
      const { reactToTaskChange } = await import('@/lib/coowner/react-to-task');
      void reactToTaskChange(task.companyId, task.id);
    }

    const syncedTask = await prisma.task.findUnique({ where: { id: task.id } });
    return NextResponse.json(
      { success: true, data: { task: syncedTask || task } },
      { status: 201 }
    );
  } catch (error) {
    console.error('Tasks POST error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}
