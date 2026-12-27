import { NextRequest, NextResponse } from "next/server"
import { requireZapierCompany } from "../_auth"
import { createZapierClient, listZapierClients } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  return NextResponse.json(await listZapierClients(auth.companyId))
}

export async function POST(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
    const client = await createZapierClient(auth.companyId, body)
    return NextResponse.json({
      id: client.id,
      name: client.name,
      email: client.email,
      phone: client.phone,
      createdAt: client.createdAt.toISOString(),
    })
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Could not create client" }, { status: 400 })
  }
}
