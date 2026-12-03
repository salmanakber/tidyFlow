import { type NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { logAudit } from "@/lib/audit"
import { getRotaWeekPublication, mondayDateFromIso } from "@/lib/rota-week"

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

// GET /api/admin/rota/publish?weekStart&companyId
export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const { tokenUser } = auth
  const role = tokenUser.role as UserRole
  if (!canManage(role)) {
    return NextResponse.json({ success: false, message: "Not authorized" }, { status: 403 })
  }

  const { searchParams } = new URL(request.url)
  const weekStartParam = searchParams.get("weekStart")
  if (!weekStartParam) {
    return NextResponse.json({ success: false, message: "weekStart required" }, { status: 400 })
  }

  const companyId = resolveCompanyId(role, tokenUser.companyId, searchParams.get("companyId"))
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company ID required" }, { status: 400 })
  }

  const weekStart = mondayDateFromIso(weekStartParam)
  const weekEnd = new Date(weekStart)
  weekEnd.setDate(weekEnd.getDate() + 6)
  weekEnd.setHours(23, 59, 59, 999)

  const publication = await getRotaWeekPublication(companyId, weekStart)

  const tasks = await prisma.task.findMany({
    where: {
      companyId,
      scheduledDate: { gte: weekStart, lte: weekEnd },
    },
    select: {
      id: true,
      assignedUserId: true,
      taskAssignments: { select: { id: true } },
    },
  })

  const assigned = tasks.filter((t) => t.assignedUserId || t.taskAssignments.length > 0).length

  return NextResponse.json({
    success: true,
    data: {
      publication: {
        status: publication.status,
        weekStartDate: weekStart.toISOString().split("T")[0],
        publishedAt: publication.publishedAt,
        publishedByUserId: publication.publishedByUserId,
        note: publication.note,
        id: publication.id,
      },
      summary: {
        jobs: tasks.length,
        assigned,
        unassigned: tasks.length - assigned,
      },
    },
  })
}

// POST /api/admin/rota/publish { weekStart, action, note?, ignoreConflicts?, companyId? }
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
    const { weekStart: weekStartParam, action, note, ignoreConflicts, companyId: bodyCompanyId } =
      body

    if (!weekStartParam || !action) {
      return NextResponse.json(
        { success: false, message: "weekStart and action are required" },
        { status: 400 }
      )
    }

    const allowed = ["publish", "unpublish", "lock", "unlock"] as const
    if (!allowed.includes(action)) {
      return NextResponse.json({ success: false, message: "Invalid action" }, { status: 400 })
    }

    const companyId = resolveCompanyId(role, tokenUser.companyId, bodyCompanyId)
    if (!companyId) {
      return NextResponse.json({ success: false, message: "Company ID required" }, { status: 400 })
    }

    const weekStart = mondayDateFromIso(String(weekStartParam))
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekEnd.getDate() + 6)
    weekEnd.setHours(23, 59, 59, 999)

    if (action === "publish" && !ignoreConflicts) {
      // Soft check: same cleaner with overlapping same-day jobs (basic hard overlap)
      const tasks = await prisma.task.findMany({
        where: {
          companyId,
          scheduledDate: { gte: weekStart, lte: weekEnd },
          OR: [{ assignedUserId: { not: null } }, { taskAssignments: { some: {} } }],
        },
        select: {
          id: true,
          scheduledDate: true,
          estimatedDurationMinutes: true,
          assignedUserId: true,
          taskAssignments: { select: { userId: true } },
        },
      })

      const byCleanerDay = new Map<string, { id: number; start: number; end: number }[]>()
      for (const t of tasks) {
        if (!t.scheduledDate) continue
        const day = t.scheduledDate.toISOString().split("T")[0]
        const start = t.scheduledDate.getTime()
        const end = start + (t.estimatedDurationMinutes || 120) * 60_000
        const cleanerIds = t.taskAssignments.length
          ? t.taskAssignments.map((a) => a.userId)
          : t.assignedUserId
            ? [t.assignedUserId]
            : []
        for (const cid of cleanerIds) {
          const key = `${cid}|${day}`
          const list = byCleanerDay.get(key) || []
          list.push({ id: t.id, start, end })
          byCleanerDay.set(key, list)
        }
      }

      const overlaps: string[] = []
      for (const [key, list] of byCleanerDay) {
        if (list.length < 2) continue
        const sorted = [...list].sort((a, b) => a.start - b.start)
        for (let i = 0; i < sorted.length - 1; i++) {
          if (sorted[i].end > sorted[i + 1].start) {
            overlaps.push(`Overlap on ${key.split("|")[1]} (tasks #${sorted[i].id} & #${sorted[i + 1].id})`)
          }
        }
      }

      if (overlaps.length > 0) {
        return NextResponse.json(
          {
            success: false,
            message: "Unresolved scheduling overlaps — review conflicts or pass ignoreConflicts",
            data: { overlaps },
          },
          { status: 409 }
        )
      }
    }

    let nextStatus: string
    switch (action) {
      case "publish":
        nextStatus = "PUBLISHED"
        break
      case "unpublish":
        nextStatus = "DRAFT"
        break
      case "lock":
        nextStatus = "LOCKED"
        break
      case "unlock":
        nextStatus = "PUBLISHED"
        break
      default:
        nextStatus = "DRAFT"
    }

    const publication = await prisma.rotaWeekPublication.upsert({
      where: {
        companyId_weekStartDate: { companyId, weekStartDate: weekStart },
      },
      create: {
        companyId,
        weekStartDate: weekStart,
        status: nextStatus,
        note: note || null,
        publishedAt: action === "publish" ? new Date() : null,
        publishedByUserId: action === "publish" ? tokenUser.userId : null,
      },
      update: {
        status: nextStatus,
        ...(note !== undefined ? { note: note || null } : {}),
        ...(action === "publish"
          ? { publishedAt: new Date(), publishedByUserId: tokenUser.userId }
          : {}),
        ...(action === "unpublish" ? { publishedAt: null } : {}),
      },
    })

    await logAudit({
      companyId,
      userId: tokenUser.userId,
      action: "update",
      entityType: "rota_week",
      entityId: publication.id,
      newValues: { weekStart: weekStart.toISOString().split("T")[0], status: nextStatus, action },
    })

    return NextResponse.json({
      success: true,
      data: {
        publication: {
          id: publication.id,
          status: publication.status,
          weekStartDate: weekStart.toISOString().split("T")[0],
          publishedAt: publication.publishedAt,
          publishedByUserId: publication.publishedByUserId,
          note: publication.note,
        },
      },
    })
  } catch (error) {
    console.error("Admin Rota Publish error:", error)
    return NextResponse.json({ success: false, message: "Internal server error" }, { status: 500 })
  }
}
