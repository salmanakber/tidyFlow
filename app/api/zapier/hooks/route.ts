import { NextRequest, NextResponse } from "next/server"
import { requireZapierCompany } from "../_auth"
import { listZapierHooks, subscribeZapierHook, unsubscribeZapierHook } from "@/lib/zapier"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  return NextResponse.json(await listZapierHooks(auth.companyId))
}

export async function POST(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  try {
    const body = await request.json().catch(() => ({}))
    const hook = await subscribeZapierHook(
      auth.companyId,
      String(body.event || ""),
      String(body.targetUrl || body.hookUrl || body.url || "")
    )
    return NextResponse.json(hook)
  } catch (e: any) {
    return NextResponse.json({ success: false, message: e?.message || "Could not subscribe" }, { status: 400 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireZapierCompany(request)
  if ("error" in auth) return auth.error
  const id = request.nextUrl.searchParams.get("id") || ""
  if (!id) return NextResponse.json({ success: false, message: "id required" }, { status: 400 })
  await unsubscribeZapierHook(auth.companyId, id)
  return NextResponse.json({ success: true })
}
