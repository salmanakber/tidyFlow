import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth } from "@/lib/partners"
import { getPendingCommissionBalance } from "@/lib/partner-crm"

export const dynamic = "force-dynamic"

const MIN_PAYOUT = 25

export async function GET(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const [rows, balance] = await Promise.all([
    (prisma as any).partnerPayoutRequest.findMany({
      where: { partnerId: auth.partnerId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    getPendingCommissionBalance(auth.partnerId),
  ])
  return NextResponse.json({
    success: true,
    data: { requests: rows, availableBalance: balance, minPayout: MIN_PAYOUT },
  })
}

export async function POST(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const balance = await getPendingCommissionBalance(auth.partnerId)
    const amount = body.amount != null ? Number(body.amount) : balance

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ success: false, message: "Invalid amount" }, { status: 400 })
    }
    if (amount < MIN_PAYOUT) {
      return NextResponse.json(
        { success: false, message: `Minimum payout request is $${MIN_PAYOUT}` },
        { status: 400 }
      )
    }
    if (amount > balance + 0.001) {
      return NextResponse.json(
        {
          success: false,
          message: `Requested amount exceeds available pending commission ($${balance.toFixed(2)})`,
        },
        { status: 400 }
      )
    }

    const open = await (prisma as any).partnerPayoutRequest.findFirst({
      where: { partnerId: auth.partnerId, status: "PENDING" },
    })
    if (open) {
      return NextResponse.json(
        { success: false, message: "You already have a pending payout request" },
        { status: 409 }
      )
    }

    const row = await (prisma as any).partnerPayoutRequest.create({
      data: {
        partnerId: auth.partnerId,
        amount,
        note: body.note ? String(body.note) : null,
        status: "PENDING",
      },
    })

    return NextResponse.json({
      success: true,
      data: row,
      message: "Payout request submitted for admin review",
    })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Failed to request payout" },
      { status: 500 }
    )
  }
}
