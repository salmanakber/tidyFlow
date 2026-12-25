import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { isCompanyWorkspaceRole, isPlatformAdminRole } from "@/lib/company-slug"
import { hasPermission, PERMISSIONS } from "@/lib/permissions"
import prisma from "@/lib/prisma"
import { requireAuth } from "@/lib/rbac"
import { normalizeFeedbackTopic, PRODUCT_FEEDBACK_TOPICS } from "@/lib/product-feedback"

export const dynamic = "force-dynamic"

const single = z.object({
  topic: z.string(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).trim().optional(),
}).strict()

const batch = z.object({
  responses: z.array(single).min(1).max(PRODUCT_FEEDBACK_TOPICS.length),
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

function parseResponses(body: unknown) {
  const many = batch.safeParse(body)
  const rows = many.success ? many.data.responses : single.safeParse(body).success ? [single.parse(body)] : null
  if (!rows) return null
  const seen = new Set<string>()
  const parsed = []
  for (const row of rows) {
    const topic = normalizeFeedbackTopic(row.topic)
    if (!topic || seen.has(topic)) return null
    seen.add(topic)
    parsed.push({ topic, rating: row.rating, comment: row.comment || null })
  }
  return parsed
}

export async function POST(request: NextRequest) {
  try {
    const user = await verifiedActor(request)
    if (!user) return failure(401)
    if (!user.companyId || !isCompanyWorkspaceRole(user.role)) return failure(403)

    const responses = parseResponses(await request.json().catch(() => null))
    if (!responses) return failure(400)

    await prisma.$transaction(
      responses.map((row) =>
        prisma.productFeedback.create({
          data: {
            userId: user.id,
            companyId: user.companyId!,
            topic: row.topic,
            rating: row.rating,
            comment: row.comment,
          },
          select: { id: true },
        })
      )
    )
    return NextResponse.json({ success: true }, { status: 201 })
  } catch (error: any) {
    if (error?.code === "P2002") return failure(429)
    console.error("[product-feedback POST]", error)
    return failure(500)
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await verifiedActor(request)
    if (!user) return failure(401)
    if (!isPlatformAdminRole(user.role) || !(await hasPermission(user.id, PERMISSIONS.SUPPORT_TICKETS_VIEW))) {
      return failure(403)
    }

    const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") || 1) || 1)
    const pageSize = Math.min(50, Math.max(5, Number(request.nextUrl.searchParams.get("pageSize") || 10) || 10))
    const topic = normalizeFeedbackTopic(request.nextUrl.searchParams.get("topic"))
    const where = topic ? { topic: topic === "agents" ? { in: ["agents", "agent"] } : topic } : {}

    const [total, rows, grouped] = await Promise.all([
      prisma.productFeedback.count({ where }),
      prisma.productFeedback.findMany({
        where,
        select: { id: true, topic: true, rating: true, comment: true, createdAt: true },
        orderBy: { id: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.productFeedback.groupBy({
        by: ["topic"],
        _count: { _all: true },
        _avg: { rating: true },
      }),
    ])

    const summary = PRODUCT_FEEDBACK_TOPICS.map((item) => {
      const matches = grouped.filter((row) => normalizeFeedbackTopic(row.topic) === item.id)
      const count = matches.reduce((sum, row) => sum + row._count._all, 0)
      const weighted = matches.reduce((sum, row) => sum + (row._avg.rating || 0) * row._count._all, 0)
      return {
        topic: item.id,
        label: item.label,
        count,
        average: count ? Math.round((weighted / count) * 10) / 10 : 0,
      }
    })

    const overallCount = summary.reduce((sum, row) => sum + row.count, 0)
    const overallAverage = overallCount
      ? Math.round((summary.reduce((sum, row) => sum + row.average * row.count, 0) / overallCount) * 10) / 10
      : 0

    return NextResponse.json(
      {
        items: rows,
        page,
        pageSize,
        total,
        summary: { overallCount, overallAverage, features: summary },
      },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  } catch (error) {
    console.error("[product-feedback GET]", error)
    return failure(500)
  }
}
