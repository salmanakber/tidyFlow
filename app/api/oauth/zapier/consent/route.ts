import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { getUserFromRequest } from "@/lib/auth"
import { isManagerPlusRole } from "@/lib/rbac"
import { UserRole } from "@prisma/client"
import { issueZapierAuthCode, validateZapierAuthorize } from "@/lib/zapier-oauth"

export const dynamic = "force-dynamic"

function readAuthInput(source: URLSearchParams | Record<string, unknown>) {
  const get = (key: string) =>
    source instanceof URLSearchParams ? String(source.get(key) || "") : String(source[key] || "")
  return {
    clientId: get("client_id"),
    redirectUri: get("redirect_uri"),
    responseType: get("response_type") || "code",
    state: get("state"),
    codeChallenge: get("code_challenge"),
  }
}

export async function GET(request: NextRequest) {
  const user = getUserFromRequest(request)
  if (!user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isManagerPlusRole(user.role as UserRole) || !user.companyId) {
    return NextResponse.json({ success: false, message: "Only owners and managers can connect Zapier" }, { status: 403 })
  }
  const input = readAuthInput(request.nextUrl.searchParams)
  const error = validateZapierAuthorize(input)
  if (error) return NextResponse.json({ success: false, message: error }, { status: 400 })
  const company = await prisma.company.findUnique({
    where: { id: user.companyId },
    select: { name: true },
  })
  return NextResponse.json({
    success: true,
    data: { companyName: company?.name || "your company" },
  })
}

export async function POST(request: NextRequest) {
  const user = getUserFromRequest(request)
  if (!user) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isManagerPlusRole(user.role as UserRole) || !user.companyId) {
    return NextResponse.json({ success: false, message: "Only owners and managers can connect Zapier" }, { status: 403 })
  }
  const body = await request.json().catch(() => ({}))
  const input = readAuthInput(body)
  const error = validateZapierAuthorize(input)
  if (error) return NextResponse.json({ success: false, message: error }, { status: 400 })

  const redirect = new URL(input.redirectUri)
  if (body.approve !== true) {
    redirect.searchParams.set("error", "access_denied")
    if (input.state) redirect.searchParams.set("state", input.state)
    return NextResponse.json({ success: true, data: { redirectTo: redirect.toString() } })
  }

  const code = await issueZapierAuthCode({
    clientId: input.clientId,
    redirectUri: input.redirectUri,
    companyId: user.companyId,
    userId: user.userId,
    codeChallenge: input.codeChallenge || undefined,
  })
  redirect.searchParams.set("code", code)
  if (input.state) redirect.searchParams.set("state", input.state)
  return NextResponse.json({ success: true, data: { redirectTo: redirect.toString() } })
}
