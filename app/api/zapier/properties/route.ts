import { NextRequest, NextResponse } from "next/server"
import { requireZapierCompany } from "../_auth"
import { listZapierProperties } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  return NextResponse.json(await listZapierProperties(auth.companyId))
}
