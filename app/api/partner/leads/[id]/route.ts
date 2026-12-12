import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth } from "@/lib/partners"
import { LEAD_SOURCES, LEAD_STAGES } from "@/lib/partner-crm"

export const dynamic = "force-dynamic"

async function ownedLead(partnerId: number, id: number) {
  return (prisma as any).partnerLead.findFirst({
    where: { id, partnerId },
    include: {
      activities: { orderBy: { occurredAt: "desc" }, take: 50 },
    },
  })
}

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const lead = await ownedLead(auth.partnerId, Number(params.id))
  if (!lead) return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })
  return NextResponse.json({ success: true, data: lead })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const id = Number(params.id)
  const existing = await ownedLead(auth.partnerId, id)
  if (!existing) return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })

  try {
    const body = await request.json()
    const data: any = {}
    if (body.name != null) data.name = String(body.name).trim()
    if (body.email != null) data.email = String(body.email).trim().toLowerCase() || null
    if (body.phone != null) data.phone = String(body.phone).trim() || null
    if (body.companyName != null) data.companyName = String(body.companyName).trim() || null
    if (body.notes != null) data.notes = String(body.notes)
    if (body.lostReason != null) data.lostReason = String(body.lostReason)
    if (body.nextFollowUpAt !== undefined) {
      data.nextFollowUpAt = body.nextFollowUpAt ? new Date(body.nextFollowUpAt) : null
    }
    if (body.estimatedValue !== undefined) {
      data.estimatedValue =
        body.estimatedValue === "" || body.estimatedValue == null
          ? null
          : Number(body.estimatedValue)
    }
    if (body.stage && LEAD_STAGES.includes(body.stage)) data.stage = body.stage
    if (body.source && LEAD_SOURCES.includes(body.source)) data.source = body.source

    const lead = await (prisma as any).partnerLead.update({ where: { id }, data })

    if (data.stage && data.stage !== existing.stage) {
      await (prisma as any).partnerLeadActivity.create({
        data: {
          leadId: id,
          type: "NOTE",
          summary: `Stage → ${data.stage}`,
          detail: `Moved from ${existing.stage} to ${data.stage}`,
        },
      })
    }

    return NextResponse.json({ success: true, data: lead })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Update failed" },
      { status: 500 }
    )
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: { id: string } }
) {
  const auth = requirePartnerAuth(_request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const id = Number(params.id)
  const existing = await (prisma as any).partnerLead.findFirst({
    where: { id, partnerId: auth.partnerId },
  })
  if (!existing) return NextResponse.json({ success: false, message: "Not found" }, { status: 404 })
  await (prisma as any).partnerLead.delete({ where: { id } })
  return NextResponse.json({ success: true })
}
