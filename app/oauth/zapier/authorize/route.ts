import { NextRequest, NextResponse } from "next/server"
import { isLocalhostHost, resolveRequestHost } from "@/lib/domains"
import { validateZapierAuthorize, zapierConsentUrl } from "@/lib/zapier-oauth"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const error = validateZapierAuthorize({
    clientId: String(params.get("client_id") || ""),
    redirectUri: String(params.get("redirect_uri") || ""),
    responseType: String(params.get("response_type") || ""),
  })
  if (error) {
    return NextResponse.json({ error }, { status: 400 })
  }

  const host = resolveRequestHost(request)
  if (isLocalhostHost(host)) {
    const consent = new URL(`/oauth/zapier/consent?${params.toString()}`, request.url)
    if (consent.hostname === "0.0.0.0") consent.hostname = "127.0.0.1"
    return NextResponse.redirect(consent)
  }
  return NextResponse.redirect(zapierConsentUrl(params.toString()))
}
