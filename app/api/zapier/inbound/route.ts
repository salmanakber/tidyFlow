import { NextRequest, NextResponse } from "next/server"
import { requireZapierCompany } from "../_auth"
import { createZapierClient, createZapierJob } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function POST(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const action = String(body.action || body.type || "create_job")
    if (action === "create_client") {
      const client = await createZapierClient(auth.companyId, body)
      return NextResponse.json({ success: true, data: client })
    }
    const job = await createZapierJob(auth.companyId, body)
    return NextResponse.json({ success: true, data: job })
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Could not apply Zapier action" }, { status: 400 })
  }
}
