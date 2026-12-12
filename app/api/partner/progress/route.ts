import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth } from "@/lib/partners"
import { endOfWeek, startOfWeek } from "@/lib/partner-crm"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const rows = await (prisma as any).partnerProgressReport.findMany({
    where: { partnerId: auth.partnerId },
    orderBy: { weekStart: "desc" },
    take: 20,
  })
  return NextResponse.json({ success: true, data: rows })
}

export async function POST(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const weekStart = body.weekStart ? startOfWeek(new Date(body.weekStart)) : startOfWeek()
    const weekEnd = endOfWeek(weekStart)

    const data = {
      partnerId: auth.partnerId,
      weekStart,
      weekEnd,
      targetLeads: Number(body.targetLeads || 0),
      targetDemos: Number(body.targetDemos || 0),
      targetWins: Number(body.targetWins || 0),
      actualLeads: Number(body.actualLeads || 0),
      actualDemos: Number(body.actualDemos || 0),
      actualWins: Number(body.actualWins || 0),
      notes: body.notes ? String(body.notes) : null,
      blockers: body.blockers ? String(body.blockers) : null,
      status: "SUBMITTED" as const,
    }

    const row = await (prisma as any).partnerProgressReport.upsert({
      where: {
        partnerId_weekStart: { partnerId: auth.partnerId, weekStart },
      },
      create: data,
      update: {
        ...data,
        reviewedAt: null,
        adminFeedback: null,
        reviewedByUserId: null,
      },
    })

    return NextResponse.json({ success: true, data: row, message: "Progress report submitted" })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Failed to submit report" },
      { status: 500 }
    )
  }
}
