import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import prisma from "@/lib/prisma"
import { requireAuth, requireCompanyScope } from "@/lib/rbac"
import { getOrIssueTaskAccessCode } from "@/lib/lock-access"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

type Ctx = { params: { id: string } }

async function assertTaskAccess(
  tokenUser: { userId: number; role: string; companyId?: number | null },
  taskId: number
) {
  const role = tokenUser.role as UserRole
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    select: {
      id: true,
      companyId: true,
      assignedUserId: true,
      taskAssignments: { select: { userId: true } },
    },
  })
  if (!task) return { error: NextResponse.json({ success: false, message: "Not found" }, { status: 404 }) }

  if (!(role === UserRole.OWNER || role === UserRole.DEVELOPER || role === UserRole.SUPER_ADMIN)) {
    const companyId = requireCompanyScope(tokenUser as any)
    if (!companyId || task.companyId !== companyId) {
      return { error: NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 }) }
    }
    if (role === UserRole.CLEANER) {
      const assigned =
        task.assignedUserId === tokenUser.userId ||
        task.taskAssignments.some((a) => a.userId === tokenUser.userId)
      if (!assigned) {
        return { error: NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 }) }
      }
    }
  }

  return { task }
}

/**
 * GET — return current access code (issue if missing).
 * POST — force re-issue (managers+).
 */
export async function GET(request: NextRequest, { params }: Ctx) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const id = Number(params.id)
  if (!id) return NextResponse.json({ success: false, message: "Invalid id" }, { status: 400 })

  const access = await assertTaskAccess(auth.tokenUser, id)
  if ("error" in access && access.error) return access.error
  const task = access.task!

  const result = await getOrIssueTaskAccessCode({
    companyId: task.companyId,
    taskId: task.id,
    userId: auth.tokenUser.userId,
  })

  if (result.ok === false) {
    return NextResponse.json(
      { success: false, message: result.message, code: result.code },
      { status: result.code === "LOCK_OFF" ? 404 : 400 }
    )
  }

  return NextResponse.json({ success: true, data: result.data })
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const role = auth.tokenUser.role as UserRole
  if (
    !(
      role === UserRole.OWNER ||
      role === UserRole.DEVELOPER ||
      role === UserRole.SUPER_ADMIN ||
      role === UserRole.MANAGER ||
      role === UserRole.COMPANY_ADMIN
    )
  ) {
    return NextResponse.json({ success: false, message: "Managers only can re-issue codes" }, { status: 403 })
  }

  const id = Number(params.id)
  if (!id) return NextResponse.json({ success: false, message: "Invalid id" }, { status: 400 })

  const access = await assertTaskAccess(auth.tokenUser, id)
  if ("error" in access && access.error) return access.error
  const task = access.task!

  const result = await getOrIssueTaskAccessCode({
    companyId: task.companyId,
    taskId: task.id,
    userId: auth.tokenUser.userId,
    forceNew: true,
  })

  if (result.ok === false) {
    return NextResponse.json(
      { success: false, message: result.message, code: result.code },
      { status: 400 }
    )
  }

  await logAudit({
    companyId: task.companyId,
    userId: auth.tokenUser.userId,
    action: "access_code_reissue",
    entityType: "task",
    entityId: task.id,
    newValues: { provider: result.data.provider },
  })

  return NextResponse.json({ success: true, data: result.data, message: "New access code issued" })
}
