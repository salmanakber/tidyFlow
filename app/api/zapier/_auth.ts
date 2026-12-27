import { NextRequest, NextResponse } from "next/server"
import { companyIdFromZapierRequest } from "@/lib/zapier"

export async function requireZapierCompany(request: NextRequest) {
  const companyId = await companyIdFromZapierRequest(request)
  if (!companyId) {
    return { error: NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 }) }
  }
  return { companyId }
}
