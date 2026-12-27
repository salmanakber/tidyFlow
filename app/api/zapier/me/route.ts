import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireZapierCompany } from "../_auth"
import { zapierApiBase, zapierInboundUrl } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  const company = await prisma.company.findUnique({
    where: { id: auth.companyId },
    select: { name: true },
  })
  return NextResponse.json({
    id: auth.companyId,
    name: company?.name || "TidyFlow",
    apiBase: zapierApiBase(),
    inboundUrl: zapierInboundUrl(),
  })
}
