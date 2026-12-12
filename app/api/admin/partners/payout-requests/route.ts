import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnersAdmin } from "@/lib/partners"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  const status = request.nextUrl.searchParams.get("status") || "PENDING"
  const where: any = {}
  if (status !== "all") where.status = status
  const rows = await (prisma as any).partnerPayoutRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      partner: {
        select: { id: true, email: true, firstName: true, lastName: true, companyName: true },
      },
    },
  })
  return NextResponse.json({ success: true, data: rows })
}

export async function POST(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  try {
    const body = await request.json()
    const id = Number(body.id)
    const approve = Boolean(body.approve)
    if (!id) return NextResponse.json({ success: false, message: "id required" }, { status: 400 })

    const reqRow = await (prisma as any).partnerPayoutRequest.findUnique({ where: { id } })
    if (!reqRow || reqRow.status !== "PENDING") {
      return NextResponse.json({ success: false, message: "Request not pending" }, { status: 400 })
    }

    if (!approve) {
      const rejected = await (prisma as any).partnerPayoutRequest.update({
        where: { id },
        data: {
          status: "REJECTED",
          adminNote: body.adminNote ? String(body.adminNote) : null,
          reviewedAt: new Date(),
          reviewedByUserId: auth.tokenUser.userId,
        },
      })
      return NextResponse.json({ success: true, data: rejected, message: "Request rejected" })
    }

    // Create payout + mark request approved
    const payout = await (prisma as any).partnerPayout.create({
      data: {
        partnerId: reqRow.partnerId,
        amount: reqRow.amount,
        status: "PENDING",
        notes: `From payout request #${reqRow.id}${body.adminNote ? `: ${body.adminNote}` : ""}`,
      },
    })

    const updated = await (prisma as any).partnerPayoutRequest.update({
      where: { id },
      data: {
        status: "APPROVED",
        payoutId: payout.id,
        adminNote: body.adminNote ? String(body.adminNote) : null,
        reviewedAt: new Date(),
        reviewedByUserId: auth.tokenUser.userId,
      },
    })

    return NextResponse.json({
      success: true,
      data: { request: updated, payout },
      message: "Payout request approved — pending payout created",
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Failed" }, { status: 500 })
  }
}
