import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { logAudit } from "@/lib/audit"
import { assertRotaWeekWritable, mondayDateFromIso } from "@/lib/rota-week"

function resolveCompanyId(
  role: UserRole,
  tokenCompanyId: number | null | undefined,
  companyIdParam: string | number | null | undefined
): number | null {
  if (role === UserRole.SUPER_ADMIN || role === UserRole.OWNER || role === UserRole.DEVELOPER) {
    if (companyIdParam != null && companyIdParam !== "") return Number(companyIdParam)
    return tokenCompanyId || null
  }
  return tokenCompanyId || null
}

function canManage(role: UserRole) {
  return (
    role === UserRole.SUPER_ADMIN ||
    role === UserRole.OWNER ||
    role === UserRole.DEVELOPER ||
    role === UserRole.COMPANY_ADMIN ||
    role === UserRole.MANAGER
  )
}

type PatternSlot = {
  dayOfWeek: number // 1=Mon … 7=Sun
  cleanerId: number
  propertyId?: number | null
  title?: string | null
}

// GET /api/admin/rota/templates
export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole
  if (!canManage(role)) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const companyId = resolveCompanyId(role, tokenUser.companyId, searchParams.get("companyId"))
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company ID required" }, { status: 400 })
  }

  const templates = await prisma.rotaTemplate.findMany({
    where: { companyId },
    orderBy: { updatedAt: "desc" },
  })

  return NextResponse.json({ success: true, data: { templates } })
}

// POST /api/admin/rota/templates — create from week snapshot OR apply
// { action: 'create', name, description?, weekStart, companyId? }
// { action: 'apply', templateId, weekStart, companyId? }
export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole
  if (!canManage(role)) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  try {
    const body = await request.json()
    const companyId = resolveCompanyId(role, tokenUser.companyId, body.companyId)
    if (!companyId) {
      return NextResponse.json({ success: false, message: "Company ID required" }, { status: 400 })
    }

    const action = body.action || "create"

    if (action === "create") {
      const { name, description, weekStart: weekStartParam } = body
      if (!name || !weekStartParam) {
        return NextResponse.json(
          { success: false, message: "name and weekStart are required" },
          { status: 400 }
        )
      }

      const weekStart = mondayDateFromIso(String(weekStartParam))
      const weekEnd = new Date(weekStart)
      weekEnd.setDate(weekEnd.getDate() + 6)
      weekEnd.setHours(23, 59, 59, 999)

      const tasks = await prisma.task.findMany({
        where: {
          companyId,
          scheduledDate: { gte: weekStart, lte: weekEnd },
          OR: [{ assignedUserId: { not: null } }, { taskAssignments: { some: {} } }],
        },
        select: {
          title: true,
          propertyId: true,
          scheduledDate: true,
          assignedUserId: true,
          taskAssignments: { select: { userId: true } },
        },
      })

      const pattern: PatternSlot[] = []
      for (const t of tasks) {
        if (!t.scheduledDate) continue
        const jsDay = t.scheduledDate.getDay() // 0=Sun
        const dayOfWeek = jsDay === 0 ? 7 : jsDay
        const cleanerIds = t.taskAssignments.length
          ? t.taskAssignments.map((a) => a.userId)
          : t.assignedUserId
            ? [t.assignedUserId]
            : []
        for (const cleanerId of cleanerIds) {
          pattern.push({
            dayOfWeek,
            cleanerId,
            propertyId: t.propertyId,
            title: t.title,
          })
        }
      }

      const template = await prisma.rotaTemplate.create({
        data: {
          companyId,
          name: String(name).trim(),
          description: description ? String(description) : null,
          pattern,
        },
      })

      await logAudit({
        companyId,
        userId: tokenUser.userId,
        action: "create",
        entityType: "rota_template",
        entityId: template.id,
        newValues: { name: template.name, slots: pattern.length },
      })

      return NextResponse.json({ success: true, data: { template } })
    }

    if (action === "apply") {
      const { templateId, weekStart: weekStartParam } = body
      if (!templateId || !weekStartParam) {
        return NextResponse.json(
          { success: false, message: "templateId and weekStart are required" },
          { status: 400 }
        )
      }

      const weekStart = mondayDateFromIso(String(weekStartParam))
      const lockCheck = await assertRotaWeekWritable({
        companyId,
        scheduledDate: weekStart,
        role,
        force: !!body.force,
      })
      if (!lockCheck.ok) {
        return NextResponse.json(
          { success: false, message: lockCheck.message },
          { status: lockCheck.status }
        )
      }

      const template = await prisma.rotaTemplate.findFirst({
        where: { id: Number(templateId), companyId },
      })
      if (!template) {
        return NextResponse.json({ success: false, message: "Template not found" }, { status: 404 })
      }

      const pattern = (template.pattern as PatternSlot[]) || []
      const weekEnd = new Date(weekStart)
      weekEnd.setDate(weekEnd.getDate() + 6)
      weekEnd.setHours(23, 59, 59, 999)

      const weekTasks = await prisma.task.findMany({
        where: {
          companyId,
          scheduledDate: { gte: weekStart, lte: weekEnd },
          assignedUserId: null,
          taskAssignments: { none: {} },
        },
        select: {
          id: true,
          propertyId: true,
          title: true,
          scheduledDate: true,
        },
      })

      let applied = 0
      const usedTaskIds = new Set<number>()

      for (const slot of pattern) {
        if (!slot.cleanerId || !slot.dayOfWeek) continue

        // Prefer same day + property; then same day + title; then any same-day unassigned
        let task =
          weekTasks.find((t) => {
            if (usedTaskIds.has(t.id) || !t.scheduledDate) return false
            const jsDay = t.scheduledDate.getDay()
            const dow = jsDay === 0 ? 7 : jsDay
            if (dow !== slot.dayOfWeek) return false
            return !!slot.propertyId && t.propertyId === slot.propertyId
          }) ||
          weekTasks.find((t) => {
            if (usedTaskIds.has(t.id) || !t.scheduledDate) return false
            const jsDay = t.scheduledDate.getDay()
            const dow = jsDay === 0 ? 7 : jsDay
            if (dow !== slot.dayOfWeek) return false
            return !!slot.title && t.title === slot.title
          }) ||
          weekTasks.find((t) => {
            if (usedTaskIds.has(t.id) || !t.scheduledDate) return false
            const jsDay = t.scheduledDate.getDay()
            const dow = jsDay === 0 ? 7 : jsDay
            return dow === slot.dayOfWeek
          })

        if (!task) continue

        usedTaskIds.add(task.id)
        const { reconcileTaskAssignments, notifyRetainedTaskAssignments } = await import("@/lib/task-assignments")
        const reconciled = await prisma.$transaction(async (tx) => {
          await tx.task.update({
            where: { id: task.id },
            data: {
              assignedUserId: slot.cleanerId,
              status: "ASSIGNED",
            },
          })
          return reconcileTaskAssignments({
            taskId: task.id,
            companyId,
            cleanerIds: [slot.cleanerId],
            reason: "rota_template",
            tx,
          })
        }, { timeout: 20000 })
        if (reconciled.retainedUserIds.length) {
          await notifyRetainedTaskAssignments({
            companyId,
            taskId: task.id,
            retainedUserIds: reconciled.retainedUserIds,
            reason: "rota_template",
          })
        }
        applied += 1
      }

      await logAudit({
        companyId,
        userId: tokenUser.userId,
        action: "update",
        entityType: "rota_template",
        entityId: template.id,
        newValues: {
          applied,
          weekStart: weekStart.toISOString().split("T")[0],
        },
      })

      return NextResponse.json({
        success: true,
        data: { applied, templateId: template.id },
      })
    }

    return NextResponse.json({ success: false, message: "Invalid action" }, { status: 400 })
  } catch (error) {
    console.error("Admin Rota Templates error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}

// DELETE via query ?id=
export async function DELETE(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole
  if (!canManage(role)) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const id = Number(searchParams.get("id"))
  const companyId = resolveCompanyId(role, tokenUser.companyId, searchParams.get("companyId"))
  if (!id || !companyId) {
    return NextResponse.json({ success: false, message: "id and companyId required" }, { status: 400 })
  }

  const existing = await prisma.rotaTemplate.findFirst({ where: { id, companyId } })
  if (!existing) {
    return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })
  }

  await prisma.rotaTemplate.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
