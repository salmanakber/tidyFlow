import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requirePartnerAuth } from "@/lib/partners"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = requirePartnerAuth(request)
  if (!auth || auth.type !== "MARKETER") {
    return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  }
  const assets = await (prisma as any).partnerMarketingAsset.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
  })
  return NextResponse.json({ success: true, data: assets })
}
