import { NextRequest, NextResponse } from "next/server"
import { requireZapierCompany } from "../../_auth"
import { listZapierJobs } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  const jobs = await listZapierJobs(auth.companyId, true)
  return NextResponse.json(jobs)
}
