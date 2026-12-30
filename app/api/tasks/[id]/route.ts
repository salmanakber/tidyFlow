import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireAuth, requireCompanyScope } from '@/lib/rbac';
import { TaskStatus, UserRole } from '@prisma/client';
import { finalizePhotoReviewsOnTaskApproval } from '@/lib/ai/photo-review';
import { notifyTaskApproved } from '@/lib/notifications';
import { invalidateAIActivityCache } from '@/lib/ai/activity-queue';

// GET /api/tasks/[id]
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;

  const id = Number(params.id);
  if (Number.isNaN(id)) return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });

  try {
    const task = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        companyId: true,
        propertyId: true,
        assignedUserId: true,
        scheduledDate: true,
        moveInDate: true,
        startedAt: true,
        completedAt: true,
        createdAt: true,
        updatedAt: true,
        budget: true,
        googleCalendarEventId: true,
        uniqueIdentifier: true,
        taskAssignments: {
          select: {
            id: true,
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                profileImage: true,
                salaryType: true,
              },
            },
            startedAt: true,
            endedAt: true,
            durationMinutes: true,
            editedDurationMinutes: true,
            startWithinGeofence: true,
            endWithinGeofence: true,
            trackerActive: true,
            onBreak: true,
            breakStartedAt: true,
            totalBreakMinutes: true,
            workSessions: true,
            payType: true,
            payRate: true,
            payRateOverridden: true,
            visitEarning: true,
            startVerificationStatus: true,
            endVerificationStatus: true,
            breaks: {
              select: { id: true, tag: true, startedAt: true, endedAt: true },
              orderBy: { startedAt: 'asc' },
            },
          },
        },
        photos: {
          select: {
            id: true,
            url: true,
            photoType: true,
            caption: true,
            takenAt: true,
            createdAt: true,
            aiPhotoScore: {
              select: {
                score: true,
                summary: true,
                flags: true,
                analyzedAt: true,
                reviewStatus: true,
                reviewedAt: true,
              },
            },
          },
          orderBy: { takenAt: 'asc' },
        },
        property: {
          select: {
            id: true,
            address: true,
            postcode: true,
            latitude: true,
            longitude: true,
            propertyType: true,
            isActive: true,
            clientName: true,
            clientEmail: true,
            clientPhone: true,
            defaultServiceRate: true,
          },
        },
        assignedUser: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            profileImage: true,
            salaryType: true,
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
        pdfRecords: {
          select: {
            id: true,
            url: true,
            generatedAt: true,
            fileSize: true,
            pdfType: true,
          },
          orderBy: { generatedAt: 'desc' },
        },
        clientFeedback: {
          select: {
            id: true,
            rating: true,
            comment: true,
            clientName: true,
            cleanerUserId: true,
            createdAt: true,
            cleaner: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        bookingRequests: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            guestName: true,
            guestEmail: true,
            guestPhone: true,
            serviceType: true,
            address: true,
            notes: true,
            fieldAnswers: true,
            source: true,
            status: true,
            requestedStart: true,
          },
        },
      },
    });
    if (!task) return NextResponse.json({ success: false, message: 'Task not found' }, { status: 404 });

    // Ensure assignedUserId has a matching taskAssignment row (legacy assignments)
    if (task.assignedUserId) {
      const hasPrimaryAssignment = task.taskAssignments.some(
        (ta) => ta.user.id === task.assignedUserId
      );
      if (!hasPrimaryAssignment && task.assignedUser) {
        const ensured = await prisma.taskAssignment.upsert({
          where: {
            taskId_userId: { taskId: task.id, userId: task.assignedUserId },
          },
          create: { taskId: task.id, userId: task.assignedUserId },
          update: {},
          select: {
            id: true,
            startedAt: true,
            endedAt: true,
            durationMinutes: true,
            editedDurationMinutes: true,
            startWithinGeofence: true,
            endWithinGeofence: true,
            trackerActive: true,
            onBreak: true,
            breakStartedAt: true,
            totalBreakMinutes: true,
            workSessions: true,
            payType: true,
            payRate: true,
            payRateOverridden: true,
            visitEarning: true,
            startVerificationStatus: true,
            endVerificationStatus: true,
            breaks: {
              select: { id: true, tag: true, startedAt: true, endedAt: true },
              orderBy: { startedAt: 'asc' },
            },
          },
        });
        const { snapshotAssignmentPay } = await import('@/lib/assignment-pay');
        await snapshotAssignmentPay(ensured.id);
        task.taskAssignments.push({
          user: task.assignedUser,
          ...ensured,
        });
      }
    }

    if (!(role === UserRole.OWNER || role === UserRole.DEVELOPER)) {
      const companyId = requireCompanyScope(tokenUser);
      if (!companyId || task.companyId !== companyId) {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }
      if (role === UserRole.CLEANER) {
        // Check if cleaner is assigned via assignedUserId (backward compatibility) or taskAssignments
        const isAssigned = task.assignedUserId === tokenUser.userId || 
          task.taskAssignments?.some(ta => ta.user.id === tokenUser.userId);
        if (!isAssigned) {
          return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
        }
      }
    }

    // Include download URL for PDF downloads
    const downloadUrl = `${process.env.NEXT_PUBLIC_API_URL}/api/pdf/download/${task.id}`;
    const [sourced] = await (await import('@/lib/job-sources')).attachJobSources(task.companyId, [task]);
    
    return NextResponse.json({ 
      success: true, 
      data: { 
        task: sourced,
        downloadUrl, // Include download URL in response
      } 
    });
  } catch (error) {
    console.error('Task GET error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/tasks/[id]
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;

  // Check permission for editing tasks
  const { requirePermission, PERMISSIONS } = await import('@/lib/permissions');
  const permissionCheck = await requirePermission(request, PERMISSIONS.TASKS_EDIT);
  if (!permissionCheck.allowed) {
    // Allow OWNER, DEVELOPER, and SUPER_ADMIN to bypass permission check
    if (role !== UserRole.OWNER && role !== UserRole.DEVELOPER && role !== UserRole.SUPER_ADMIN && role !== UserRole.MANAGER) {
      return NextResponse.json(
        { success: false, message: permissionCheck.message },
        { status: 403 }
      );
    }
  }

  const id = Number(params.id);
  if (Number.isNaN(id)) return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });

  try {
    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) return NextResponse.json({ success: false, message: 'Task not found' }, { status: 404 });

    // Owners/devs/platform admins bypass company-id mismatch; managers/admins must match company
    const unrestrictedEditors = [
      UserRole.OWNER,
      UserRole.DEVELOPER,
      UserRole.SUPER_ADMIN,
      UserRole.ADMIN_UNIQUE,
    ];
    if (!unrestrictedEditors.includes(role)) {
      const companyId = requireCompanyScope(tokenUser);
      if (!companyId || task.companyId !== companyId) {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }
      if (role === UserRole.CLEANER) {
        return NextResponse.json({ success: false, message: 'Insufficient permissions' }, { status: 403 });
      }
      // MANAGER / COMPANY_ADMIN with matching companyId may fully edit
    }

    const body = await request.json();
    const data: any = {};
    const { title, description, assignedUserId, assignedUserIds, scheduledDate, moveInDate, status, propertyId, budget } = body;
    if (title !== undefined) data.title = title;
    if (description !== undefined) data.description = description;
    if (propertyId !== undefined) {
      const pid = Number(propertyId);
      const property = await prisma.property.findFirst({
        where: { id: pid, companyId: task.companyId },
      });
      if (!property) {
        return NextResponse.json({ success: false, message: 'Property not found' }, { status: 400 });
      }
      data.propertyId = pid;
    }
    if (budget !== undefined) {
      data.budget = budget === null || budget === '' ? null : Number(budget);
    }
    if (moveInDate !== undefined) {
      data.moveInDate = moveInDate ? new Date(moveInDate) : null;
    }

    // Snapshot existing assignees before we replace taskAssignments
    const previousAssigneeIds = new Set<number>();
    if (assignedUserId !== undefined || assignedUserIds !== undefined) {
      const existing = await prisma.taskAssignment.findMany({
        where: { taskId: id },
        select: { userId: true },
      });
      existing.forEach((a) => previousAssigneeIds.add(a.userId));
      if (task.assignedUserId) previousAssigneeIds.add(task.assignedUserId);
    }

    // Handle cleaner assignment (support both single and multiple)
    let cleanerIdsToNotify: number[] = [];
    if (assignedUserIds !== undefined && Array.isArray(assignedUserIds)) {
      // Multiple cleaner assignments
      cleanerIdsToNotify = assignedUserIds.map(id => Number(id));
      // Use first cleaner as primary assignedUserId (for backward compatibility)
      data.assignedUserId = cleanerIdsToNotify.length > 0 ? cleanerIdsToNotify[0] : null;

      // Validate assigned cleaners if provided
      const companyId = task.companyId;
      const users = await prisma.user.findMany({
        where: {
          id: { in: cleanerIdsToNotify },
          OR: [
            { companyId },
            { role: { in: [UserRole.OWNER, UserRole.DEVELOPER] } },
          ],
        },
        select: { id: true, role: true },
      });

      if (users.length !== cleanerIdsToNotify.length) {
        return NextResponse.json({ success: false, message: 'One or more assigned cleaners not found or not in company' }, { status: 400 });
      }

      // Assignment rows are reconciled after the task update so work history is kept.
    } else if (assignedUserId !== undefined) {
      // Single cleaner assignment (backward compatibility)
      data.assignedUserId = assignedUserId ? Number(assignedUserId) : null;
      cleanerIdsToNotify = assignedUserId ? [Number(assignedUserId)] : [];
    }

    if (scheduledDate !== undefined) data.scheduledDate = scheduledDate ? new Date(scheduledDate) : null;
    if (status !== undefined && Object.values(TaskStatus).includes(status)) data.status = status;

    const shouldReconcileAssignments = assignedUserId !== undefined || assignedUserIds !== undefined;
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.task.update({
        where: { id },
        data,
        select: { id: true },
      });
      if (shouldReconcileAssignments) {
        const { reconcileTaskAssignments } = await import('@/lib/task-assignments');
        await reconcileTaskAssignments({
          taskId: id,
          companyId: task.companyId,
          cleanerIds: cleanerIdsToNotify,
          reason: 'task_reassign',
          tx,
        });
      }
      return row;
    }, { timeout: 20000 }).then(async (row) => {
      if (shouldReconcileAssignments) {
        const kept = await prisma.taskAssignment.findMany({
          where: { taskId: id },
          select: {
            userId: true,
            startedAt: true,
            endedAt: true,
            onBreak: true,
            breakStartedAt: true,
            totalBreakMinutes: true,
            durationMinutes: true,
            editedDurationMinutes: true,
            workSessions: true,
          },
        });
        const wanted = new Set(cleanerIdsToNotify);
        const retainedUserIds = kept
          .filter((assignment) => !wanted.has(assignment.userId))
          .map((assignment) => assignment.userId);
        if (retainedUserIds.length) {
          const { notifyRetainedTaskAssignments } = await import('@/lib/task-assignments');
          await notifyRetainedTaskAssignments({
            companyId: task.companyId,
            taskId: id,
            retainedUserIds,
            reason: 'task_reassign',
          });
        }
      }
      return prisma.task.findUniqueOrThrow({
        where: { id: row.id },
        select: {
        id: true,
        title: true,
        description: true,
        status: true,
        companyId: true,
        propertyId: true,
        assignedUserId: true,
        scheduledDate: true,
        moveInDate: true,
        budget: true,
        googleCalendarEventId: true,
        uniqueIdentifier: true,
        createdAt: true,
        updatedAt: true,
        taskAssignments: {
          select: {
            id: true,
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
                profileImage: true,
                salaryType: true,
              },
            },
          },
        },
        photos: {
          select: {
            id: true,
            url: true,
            photoType: true,
            caption: true,
            takenAt: true,
            createdAt: true,
            aiPhotoScore: {
              select: {
                score: true,
                summary: true,
                flags: true,
                analyzedAt: true,
                reviewStatus: true,
                reviewedAt: true,
              },
            },
          },
          orderBy: { takenAt: 'asc' },
        },
        property: {
          select: {
            id: true,
            address: true,
            postcode: true,
            latitude: true,
            longitude: true,
            propertyType: true,
            isActive: true,
            clientName: true,
            clientEmail: true,
            clientPhone: true,
            defaultServiceRate: true,
          },
        },
        assignedUser: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true,
            profileImage: true,
            salaryType: true,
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
        pdfRecords: {
          select: {
            id: true,
            url: true,
            generatedAt: true,
            fileSize: true,
            pdfType: true,
          },
          orderBy: { generatedAt: 'desc' },
        },
        },
      });
    });

    if (assignedUserId !== undefined || assignedUserIds !== undefined) {
      const { snapshotPayForTaskAssignments } = await import('@/lib/assignment-pay');
      await snapshotPayForTaskAssignments(updated.id);
    }

    // Notify only newly assigned cleaners (not everyone on every save)
    if (assignedUserId !== undefined || assignedUserIds !== undefined) {
      const newAssigneeIds = Array.from(new Set(cleanerIdsToNotify.map((uid) => Number(uid)))).filter(
        (uid) => uid > 0 && !previousAssigneeIds.has(uid)
      );
      if (newAssigneeIds.length > 0) {
        const { sendTaskAssignmentNotifications } = await import('@/lib/notifications');
        await sendTaskAssignmentNotifications(updated.id, newAssigneeIds);
      }
    }

    if (status === TaskStatus.APPROVED || status === TaskStatus.COMPLETED) {
      finalizePhotoReviewsOnTaskApproval(id, tokenUser.userId).catch(() => {});
      if (status === TaskStatus.APPROVED) {
        notifyTaskApproved({
          taskId: id,
          companyId: task.companyId,
          approvedByUserId: tokenUser.userId,
        }).catch(() => {});
      }
      const { ensureAndSendClientFeedbackEmail } = await import('@/lib/review-emails');
      ensureAndSendClientFeedbackEmail(id).catch((err) =>
        console.warn('[Feedback] email failed:', err)
      );
      const { sendGoogleReviewAfterVerifiedJob } = await import('@/lib/google-review-auto');
      sendGoogleReviewAfterVerifiedJob(id).catch((err) =>
        console.warn('[Google review] send failed:', err)
      );
      invalidateAIActivityCache(task.companyId).catch(() => {});
    }

    const { emitTaskEvent } = await import('@/lib/realtime');
    const updatePayload: Record<string, unknown> = {
      status: updated.status,
      title: updated.title,
      description: updated.description,
      scheduledDate: updated.scheduledDate,
      propertyId: updated.propertyId,
    };
    if (status !== undefined && status !== task.status) {
      await emitTaskEvent('task:status', task.companyId, id, updatePayload);
    }
    await emitTaskEvent('task:updated', task.companyId, id, updatePayload);

    const { schedulePushTaskToCompanySheet, buildAssigneeEmailsForSheet } = await import('@/lib/google-sheets');
    schedulePushTaskToCompanySheet(task.companyId, id, {
      assigneeEmails: buildAssigneeEmailsForSheet(updated),
    });

    const { syncTaskToGoogleCalendar } = await import('@/lib/google-calendar-sync');
    await syncTaskToGoogleCalendar(id);

    if (!updated.assignedUserId && task.companyId) {
      const { reactToTaskChange } = await import('@/lib/coowner/react-to-task');
      void reactToTaskChange(task.companyId, id);
    }

    return NextResponse.json({ success: true, data: { task: updated } });
  } catch (error) {
    console.error('Task PATCH error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/tasks/[id]
// Instead of deleting, reject or archive the task
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(request);
  if (!auth) return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
  const { tokenUser } = auth;
  const role = tokenUser.role as UserRole;

  const id = Number(params.id);
  if (Number.isNaN(id)) return NextResponse.json({ success: false, message: 'Invalid id' }, { status: 400 });

  try {
    // Check if task exists and user has permission
    const task = await prisma.task.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        companyId: true,
        assignedUserId: true,
        taskAssignments: {
          select: { userId: true },
        },
      },
    });

    if (!task) {
      return NextResponse.json({ success: false, message: 'Task not found' }, { status: 404 });
    }

    // Check permissions
    if (role !== UserRole.OWNER && role !== UserRole.DEVELOPER && role !== UserRole.SUPER_ADMIN) {
      const companyId = requireCompanyScope(tokenUser);
      if (!companyId || task.companyId !== companyId) {
        return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
      }
    }

    // Determine appropriate status based on current status
    let newStatus: TaskStatus;
    if (task.status === TaskStatus.ASSIGNED || task.status === TaskStatus.IN_PROGRESS) {
      // If task is active, reject it
      newStatus = TaskStatus.REJECTED;
    } else {
      // Otherwise, archive it
      newStatus = TaskStatus.ARCHIVED;
    }

    // Update task status instead of deleting
    const updateData: any = {
      status: newStatus,
    };

    // Set completedAt if archiving and not already completed
    if (newStatus === TaskStatus.ARCHIVED && task.status !== TaskStatus.COMPLETED && task.status !== TaskStatus.APPROVED) {
      updateData.completedAt = new Date();
    }

    const updated = await prisma.task.update({
      where: { id },
      data: updateData,
    });

    const { syncTaskToGoogleCalendar } = await import('@/lib/google-calendar-sync');
    await syncTaskToGoogleCalendar(id);

    return NextResponse.json({ 
      success: true, 
      message: `Task ${newStatus.toLowerCase()} successfully`,
      data: { task: updated },
    });
  } catch (error) {
    console.error('Task DELETE error:', error);
    return NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 });
  }
}