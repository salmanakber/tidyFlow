import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, requireCompanyScope } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { sendTaskAssignmentNotifications } from "@/lib/notifications"
import { logAudit } from "@/lib/audit"
import { validateAssignment } from "@/lib/rota-conflicts"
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

export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole

  if (
    role !== UserRole.OWNER &&
    role !== UserRole.DEVELOPER &&
    role !== UserRole.MANAGER &&
    role !== UserRole.COMPANY_ADMIN &&
    role !== UserRole.SUPER_ADMIN
  ) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  try {
    const body = await request.json()
    const { taskId, scheduledDate, force } = body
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

    if (role !== UserRole.OWNER && role !== UserRole.DEVELOPER && role !== UserRole.SUPER_ADMIN) {
      const companyId = requireCompanyScope(tokenUser)
      if (task.companyId !== companyId) {
        return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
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

    if (cleanerIds.length === 0) {
      const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import("@/lib/task-assignments")
      const { updatedTask, reconciled } = await prisma.$transaction(async (tx) => {
        const updatedTask = await tx.task.update({
          where: { id: task.id },
          data: {
            assignedUserId: null,
            status: "PLANNED",
            ...(scheduledDate ? { scheduledDate: taskScheduledDate } : {}),
          },
          include: {
            property: true,
            taskAssignments: { select: { user: { select: { email: true } } } },
            assignedUser: {
              select: {
                firstName: true,
                lastName: true,
                email: true,
                cleanerSkills: { include: { skill: true } },
              },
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
        select: { user: { select: { email: true } } },
      })

      await logAudit({
        companyId: task.companyId,
        userId: tokenUser.userId,
        action: "update",
        entityType: "task",
        entityId: task.id,
        oldValues: { assignedUserId: oldAssignedUserId },
        newValues: { assignedUserId: null },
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

    const cleaners = await prisma.user.findMany({
      where: {
        id: { in: cleanerIds },
        role: UserRole.CLEANER,
      },
      select: { id: true, companyId: true },
    })
    if (cleaners.length !== cleanerIds.length || cleaners.some((c) => c.companyId !== task.companyId)) {
      return NextResponse.json({ success: false, message: "Invalid cleaner" }, { status: 400 })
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

    const primaryId = cleanerIds[0]
    const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import("@/lib/task-assignments")
    const { updatedTask, reconciled } = await prisma.$transaction(async (tx) => {
      const updatedTask = await tx.task.update({
        where: { id: task.id },
        data: {
          assignedUserId: primaryId,
          status: task.status === "PLANNED" || task.status === "DRAFT" ? "ASSIGNED" : task.status,
          scheduledDate: taskScheduledDate,
        },
        include: {
          property: true,
          taskAssignments: { select: { user: { select: { email: true } } } },
          assignedUser: {
            select: {
              firstName: true,
              lastName: true,
              email: true,
              cleanerSkills: { include: { skill: true } },
            },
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
      select: { user: { select: { email: true } } },
    })

    const { snapshotPayForTaskAssignments } = await import("@/lib/assignment-pay")
    await snapshotPayForTaskAssignments(task.id)

    await logAudit({
      companyId: task.companyId,
      userId: tokenUser.userId,
      action: "update",
      entityType: "task",
      entityId: task.id,
      oldValues: { assignedUserId: oldAssignedUserId },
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
    console.error("Rota assign error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}
