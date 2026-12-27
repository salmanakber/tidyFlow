import { NextRequest, NextResponse } from "next/server"
import { exchangeZapierToken } from "@/lib/zapier-oauth"

export const dynamic = "force-dynamic"

async function readBody(request: NextRequest): Promise<Record<string, string>> {
  const contentType = request.headers.get("content-type") || ""
  if (contentType.includes("application/json")) {
    const json = await request.json().catch(() => ({}))
    return Object.fromEntries(Object.entries(json).map(([key, value]) => [key, String(value ?? "")]))
  }
  const text = await request.text()
  return Object.fromEntries(new URLSearchParams(text).entries())
}

export async function POST(request: NextRequest) {
  try {
    const tokens = await exchangeZapierToken({
      body: await readBody(request),
      authorization: request.headers.get("authorization"),
    })
    return NextResponse.json(tokens)
  } catch (error: any) {
    const message = String(error?.message || "invalid_grant")
    const status = message === "invalid_client" ? 401 : 400
    return NextResponse.json({ error: message }, { status })
  }
}
