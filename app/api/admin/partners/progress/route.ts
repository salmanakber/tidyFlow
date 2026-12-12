import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnersAdmin } from "@/lib/partners"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requirePartnersAdmin(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  const status = request.nextUrl.searchParams.get("status")
  const where: any = {}
  if (status) where.status = status
  const rows = await (prisma as any).partnerProgressReport.findMany({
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
    if (!id) return NextResponse.json({ success: false, message: "id required" }, { status: 400 })
    const row = await (prisma as any).partnerProgressReport.update({
      where: { id },
      data: {
        status: "REVIEWED",
        adminFeedback: body.adminFeedback ? String(body.adminFeedback) : null,
        reviewedAt: new Date(),
        reviewedByUserId: auth.tokenUser.userId,
      },
    })
    return NextResponse.json({ success: true, data: row, message: "Report marked reviewed" })
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Failed" }, { status: 500 })
  }
}
