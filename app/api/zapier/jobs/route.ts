import { NextRequest, NextResponse } from "next/server"
import { requireZapierCompany } from "../_auth"
import { createZapierJob, listZapierJobs } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  const completed = request.nextUrl.searchParams.get("completed") === "1"
  const jobs = await listZapierJobs(auth.companyId, completed)
  return NextResponse.json(jobs)
}

export async function POST(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const job = await createZapierJob(auth.companyId, body)
    return NextResponse.json(job)
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Could not create job" }, { status: 400 })
  }
}
