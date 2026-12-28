import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { validateAssignment } from "@/lib/rota-conflicts"
import { logAudit } from "@/lib/audit"
import { sendTaskAssignmentNotifications } from "@/lib/notifications"
import { assertRotaWeekWritable, weekStartFromDate } from "@/lib/rota-week"

function parseCleanerIds(body: {
  cleanerId?: number | null
  cleanerIds?: number[] | null
}): number[] | null {
  if (Array.isArray(body.cleanerIds)) {
    return body.cleanerIds.map(Number).filter((n) => Number.isFinite(n) && n > 0)
  }
  if (body.cleanerId === null) return []
  if (body.cleanerId === undefined) return null
  const n = Number(body.cleanerId)
  if (!Number.isFinite(n) || n <= 0) return []
  return [n]
}

// POST /api/admin/rota/assign — assign, multi-assign, unassign, reschedule
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole

  if (
    role !== UserRole.SUPER_ADMIN &&
    role !== UserRole.OWNER &&
    role !== UserRole.DEVELOPER &&
    role !== UserRole.COMPANY_ADMIN &&
    role !== UserRole.MANAGER
  ) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  try {
    const body = await request.json()
    const { taskId, scheduledDate, ignoreWarnings, force } = body
    const cleanerIds = parseCleanerIds(body)

    if (!taskId) {
      return NextResponse.json({ success: false, message: "taskId is required" }, { status: 400 })
    }
    if (cleanerIds === null) {
      return NextResponse.json(
        { success: false, message: "cleanerId or cleanerIds is required (use null / [] to unassign)" },
        { status: 400 }
      )
    }

    const task = await prisma.task.findUnique({
      where: { id: Number(taskId) },
      include: {
        property: {
          include: {
            requiredSkills: { include: { skill: true } },
          },
        },
      },
    })

    if (!task) {
      return NextResponse.json({ success: false, message: "Task not found" }, { status: 404 })
    }

    if (role !== UserRole.SUPER_ADMIN && role !== UserRole.OWNER && role !== UserRole.DEVELOPER) {
      if (task.companyId !== tokenUser.companyId) {
        return NextResponse.json({ success: false, message: "Not authorized to access this task" }, { status: 403 })
      }
    }

    const taskScheduledDate = scheduledDate
      ? new Date(scheduledDate)
      : task.scheduledDate || new Date()

    const lockCheck = await assertRotaWeekWritable({
      companyId: task.companyId,
      scheduledDate: taskScheduledDate,
      role,
      force: !!force,
    })
    if (!lockCheck.ok) {
      return NextResponse.json({ success: false, message: lockCheck.message }, { status: lockCheck.status })
    }

    const oldAssignedUserId = task.assignedUserId
    const oldAssignmentIds = (
      await prisma.taskAssignment.findMany({
        where: { taskId: task.id },
        select: { userId: true },
      })
    ).map((a) => a.userId)

    // Unassign
    if (cleanerIds.length === 0) {
      const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import("@/lib/task-assignments")
      const { updatedTask, reconciled } = await prisma.$transaction(async (tx) => {
        const updatedTask = await tx.task.update({
          where: { id: Number(taskId) },
          data: {
            assignedUserId: null,
            status: "PLANNED",
            ...(scheduledDate ? { scheduledDate: taskScheduledDate } : {}),
          },
          include: {
            property: true,
            taskAssignments: {
              include: {
                user: { select: { id: true, firstName: true, lastName: true, email: true } },
              },
            },
            assignedUser: {
              select: { id: true, firstName: true, lastName: true, email: true },
            },
          },
        })
        const reconciled = await reconcileTaskAssignments({
          taskId: task.id,
          companyId: task.companyId,
          cleanerIds: [],
          reason: "rota_unassign",
          tx,
        })
        return { updatedTask, reconciled }
      }, { timeout: 20000 })
      if (reconciled.retainedUserIds.length) {
        await notifyRetainedTaskAssignments({
          companyId: task.companyId,
          taskId: task.id,
          retainedUserIds: reconciled.retainedUserIds,
          reason: "rota_unassign",
        })
      }
      updatedTask.taskAssignments = await prisma.taskAssignment.findMany({
        where: { taskId: task.id },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      })

      await logAudit({
        companyId: task.companyId,
        userId: tokenUser.userId,
        action: "update",
        entityType: "task",
        entityId: task.id,
        oldValues: { assignedUserId: oldAssignedUserId, assignedUserIds: oldAssignmentIds },
        newValues: { assignedUserId: null, assignedUserIds: [] },
      })

      const { schedulePushTaskToCompanySheet, buildAssigneeEmailsForSheet } = await import(
        "@/lib/google-sheets"
      )
      schedulePushTaskToCompanySheet(task.companyId, task.id, {
        assigneeEmails: buildAssigneeEmailsForSheet(updatedTask),
      })

      return NextResponse.json({
        success: true,
        data: { task: updatedTask, warnings: [] },
      })
    }

    // Verify all cleaners belong to company
    const cleaners = await prisma.user.findMany({
      where: {
        id: { in: cleanerIds },
        role: UserRole.CLEANER,
        companyId: task.companyId,
      },
      select: { id: true },
    })
    if (cleaners.length !== cleanerIds.length) {
      return NextResponse.json(
        { success: false, message: "One or more cleaners not found or not in company" },
        { status: 404 }
      )
    }

    const weekStart = weekStartFromDate(taskScheduledDate)
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekEnd.getDate() + 6)
    weekEnd.setHours(23, 59, 59, 999)

    const allWarnings: Awaited<ReturnType<typeof validateAssignment>>["warnings"] = []
    for (const cid of cleanerIds) {
      const validation = await validateAssignment(
        cid,
        task.id,
        taskScheduledDate,
        task.propertyId,
        task.estimatedDurationMinutes,
        weekStart,
        weekEnd
      )
      allWarnings.push(...validation.warnings)
    }

    if (!ignoreWarnings && allWarnings.some((w) => w.severity === "error")) {
      // Still allow — conflicts are non-blocking per product design; warnings returned below
    }

    const primaryId = cleanerIds[0]
    const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import("@/lib/task-assignments")
    const { updatedTask, reconciled } = await prisma.$transaction(async (tx) => {
      const updatedTask = await tx.task.update({
        where: { id: Number(taskId) },
        data: {
          assignedUserId: primaryId,
          status: "ASSIGNED",
          scheduledDate: taskScheduledDate,
        },
        include: {
          property: true,
          taskAssignments: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
          assignedUser: {
            select: { id: true, firstName: true, lastName: true, email: true },
          },
        },
      })
      const reconciled = await reconcileTaskAssignments({
        taskId: task.id,
        companyId: task.companyId,
        cleanerIds,
        reason: "rota_assign",
        tx,
      })
      return { updatedTask, reconciled }
    }, { timeout: 20000 })
    if (reconciled.retainedUserIds.length) {
      await notifyRetainedTaskAssignments({
        companyId: task.companyId,
        taskId: task.id,
        retainedUserIds: reconciled.retainedUserIds,
        reason: "rota_assign",
      })
    }
    updatedTask.taskAssignments = await prisma.taskAssignment.findMany({
      where: { taskId: task.id },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
      },
    })

    const { snapshotPayForTaskAssignments } = await import("@/lib/assignment-pay")
    await snapshotPayForTaskAssignments(task.id)

    await logAudit({
      companyId: task.companyId,
      userId: tokenUser.userId,
      action: "update",
      entityType: "task",
      entityId: task.id,
      oldValues: { assignedUserId: oldAssignedUserId, assignedUserIds: oldAssignmentIds },
      newValues: { assignedUserId: primaryId, assignedUserIds: cleanerIds },
    })

    const newlyAssigned = cleanerIds.filter((id) => !oldAssignmentIds.includes(id))
    if (newlyAssigned.length) {
      await sendTaskAssignmentNotifications(task.id, newlyAssigned)
    }

    const { schedulePushTaskToCompanySheet, buildAssigneeEmailsForSheet } = await import(
      "@/lib/google-sheets"
    )
    schedulePushTaskToCompanySheet(task.companyId, task.id, {
      assigneeEmails: buildAssigneeEmailsForSheet(updatedTask),
    })

    return NextResponse.json({
      success: true,
      data: {
        task: updatedTask,
        warnings: allWarnings,
      },
    })
  } catch (error) {
    console.error("Admin Rota Assign POST error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}
