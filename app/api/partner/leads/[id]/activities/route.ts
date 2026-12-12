import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth } from "@/lib/partners"
import { ACTIVITY_TYPES } from "@/lib/partner-crm"

export const dynamic = "force-dynamic"

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }

  const leadId = Number(params.id)
  const lead = await (prisma as any).partnerLead.findFirst({
    where: { id: leadId, partnerId: auth.partnerId },
  })
  if (!lead) return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })

  try {
    const body = await request.json()
    const summary = String(body.summary || "").trim()
    if (!summary) {
      return NextResponse.json({ success: false, message: "Summary is required" }, { status: 400 })
    }
    const type = ACTIVITY_TYPES.includes(body.type) ? body.type : "NOTE"
    const activity = await (prisma as any).partnerLeadActivity.create({
      data: {
        leadId,
        type,
        summary: summary.slice(0, 240),
        detail: body.detail ? String(body.detail) : null,
        occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date(),
      },
    })

    if (body.nextFollowUpAt) {
      await (prisma as any).partnerLead.update({
        where: { id: leadId },
        data: { nextFollowUpAt: new Date(body.nextFollowUpAt) },
      })
    }

    return NextResponse.json({ success: true, data: activity }, { status: 201 })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Failed to log activity" },
      { status: 500 }
    )
  }
}
