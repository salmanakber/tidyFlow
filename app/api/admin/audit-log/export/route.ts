import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { type NextRequest, NextResponse } from "next/server"

function csvEscape(v: unknown) {
  const s = v == null ? "" : String(v)
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const role = auth.tokenUser.role as UserRole
  if (
    role !== UserRole.SUPER_ADMIN &&
    role !== UserRole.OWNER &&
    role !== UserRole.DEVELOPER
  ) {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 403 })
  }

  const searchParams = request.nextUrl.searchParams
  const companyIdParam = searchParams.get("companyId")
  const search = searchParams.get("search")
  const dateFrom = searchParams.get("dateFrom")
  const dateTo = searchParams.get("dateTo")

  const where: any = {}
  if (companyIdParam) where.companyId = parseInt(companyIdParam, 10)
  if (dateFrom || dateTo) {
    where.createdAt = {}
    if (dateFrom) where.createdAt.gte = new Date(dateFrom)
    if (dateTo) {
      const end = new Date(dateTo)
      end.setHours(23, 59, 59, 999)
      where.createdAt.lte = end
    }
  }
  if (search?.trim()) {
    where.OR = [
      { action: { contains: search.trim(), mode: "insensitive" } },
      { entityType: { contains: search.trim(), mode: "insensitive" } },
      { entityId: { contains: search.trim(), mode: "insensitive" } },
    ]
  }

  const logs = await prisma.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 2000,
    include: {
      user: { select: { email: true, firstName: true, lastName: true } },
    },
  })

  const header = [
    "id",
    "createdAt",
    "companyId",
    "userEmail",
    "action",
    "entityType",
    "entityId",
    "ipAddress",
  ]
  const rows = logs.map((l) =>
    [
      l.id,
      l.createdAt.toISOString(),
      l.companyId,
      l.user?.email || "",
      l.action,
      l.entityType,
      l.entityId || "",
      l.ipAddress || "",
    ]
      .map(csvEscape)
      .join(",")
  )

  const csv = [header.join(","), ...rows].join("\n")
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="audit_logs_${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  })
}
