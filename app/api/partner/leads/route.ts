import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth } from "@/lib/partners"
import { LEAD_SOURCES, LEAD_STAGES } from "@/lib/partner-crm"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Marketers only" }, { status: 403 })
  }

  const stage = request.nextUrl.searchParams.get("stage")
  const where: any = { partnerId: auth.partnerId }
  if (stage && LEAD_STAGES.includes(stage as any)) where.stage = stage

  const leads = await (prisma as any).partnerLead.findMany({
    where,
    orderBy: [{ nextFollowUpAt: "asc" }, { updatedAt: "desc" }],
    include: {
      activities: { orderBy: { occurredAt: "desc" }, take: 8 },
      _count: { select: { activities: true } },
    },
  })
  return NextResponse.json({ success: true, data: leads })
}

export async function POST(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Marketers only" }, { status: 403 })
  }

  try {
    const body = await request.json()
    const name = String(body.name || "").trim()
    if (!name) {
      return NextResponse.json({ success: false, message: "Name is required" }, { status: 400 })
    }
    const stage = LEAD_STAGES.includes(body.stage) ? body.stage : "NEW"
    const source = LEAD_SOURCES.includes(body.source) ? body.source : "OTHER"

    const lead = await (prisma as any).partnerLead.create({
      data: {
        partnerId: auth.partnerId,
        name,
        email: body.email ? String(body.email).trim().toLowerCase() : null,
        phone: body.phone ? String(body.phone).trim() : null,
        companyName: body.companyName ? String(body.companyName).trim() : null,
        stage,
        source,
        notes: body.notes ? String(body.notes) : null,
        nextFollowUpAt: body.nextFollowUpAt ? new Date(body.nextFollowUpAt) : null,
        estimatedValue:
          body.estimatedValue != null && body.estimatedValue !== ""
            ? Number(body.estimatedValue)
            : null,
      },
    })

    if (body.initialNote) {
      await (prisma as any).partnerLeadActivity.create({
        data: {
          leadId: lead.id,
          type: "NOTE",
          summary: String(body.initialNote).slice(0, 200),
          detail: String(body.initialNote),
        },
      })
    }

    return NextResponse.json({ success: true, data: lead }, { status: 201 })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Failed to create lead" },
      { status: 500 }
    )
  }
}
