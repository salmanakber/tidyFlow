import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { isCompanyWorkspaceRole, isPlatformAdminRole } from "@/lib/company-slug"
import { hasPermission, PERMISSIONS } from "@/lib/permissions"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"

export const dynamic = "force-dynamic"

const feedback = z.object({
  topic: z.enum(["tidyflow", "agent"]),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).trim().optional(),
}).strict()

function failure(status: number) {
  return NextResponse.json({ success: false }, { status })
}

async function verifiedActor(request: NextRequest) {
  const token = requireAuth(request)?.tokenUser
  if (!token?.userId || token.impersonation) return null
  const user = await prisma.user.findUnique({
    where: { id: token.userId },
    select: { id: true, role: true, companyId: true, isActive: true },
  })
  if (!user?.isActive || user.role !== token.role) return null
  if (token.companyId != null && token.companyId !== user.companyId) return null
  return user
}

export async function POST(request: NextRequest) {
  try {
    const user = await verifiedActor(request)
    if (!user) return failure(401)
    if (!user.companyId || !isCompanyWorkspaceRole(user.role)) return failure(403)

    const input = feedback.safeParse(await request.json().catch(() => null))
    if (!input.success) return failure(400)
    const { topic, rating, comment } = input.data
    await prisma.productFeedback.create({
      data: { userId: user.id, companyId: user.companyId, topic, rating, comment: comment || null },
      select: { id: true },
    })
    return NextResponse.json({ success: true }, { status: 201 })
  } catch (error) {
    // The database also limits duplicate submissions across tabs and devices.
    if (error?.code === "P2002") return failure(429)
    return failure(500)
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await verifiedActor(request)
    if (!user) return failure(401)
    // Permission alone isn't enough: owners also have support permissions.
    if (!isPlatformAdminRole(user.role) || !(await hasPermission(user.id, PERMISSIONS.SUPPORT_TICKETS_VIEW))) {
      return failure(403)
    }

    const before = request.nextUrl.searchParams.get("before")
    const cursor = before === null ? undefined : Number(before)
    if (cursor !== undefined && (!Number.isInteger(cursor) || cursor < 1 || cursor > 2147483647)) return failure(400)
    const rows = await prisma.productFeedback.findMany({
      where: cursor ? { id: { lt: cursor } } : {},
      select: { id: true, topic: true, rating: true, comment: true, createdAt: true },
      orderBy: { id: "desc" },
      take: 26,
    })
    return NextResponse.json(
      { items: rows.slice(0, 25), hasMore: rows.length > 25 },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch {
    return failure(500)
  }
}
