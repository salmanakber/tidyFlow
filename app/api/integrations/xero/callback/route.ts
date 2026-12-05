import { NextRequest, NextResponse } from "next/server"
import { connectCompanyIntegration } from "@/lib/company-integrations"
import {
  getOAuthAppOrigin,
  getXeroRedirectUri,
  isXeroOAuthConfigured,
  readOAuthState,
} from "@/lib/integration-oauth"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const appOrigin = getOAuthAppOrigin()
  const code = request.nextUrl.searchParams.get("code")
  const oauthError = request.nextUrl.searchParams.get("error")
  const stateRaw = request.nextUrl.searchParams.get("state") || ""
  const state = readOAuthState(stateRaw)
  const fallback = `${appOrigin}/admin/integrations`

  if (oauthError) {
    console.error("Xero OAuth provider error:", oauthError, request.nextUrl.searchParams.get("error_description"))
    return NextResponse.redirect(`${fallback}?xero=error`)
  }

  if (!code || !state?.companyId || !isXeroOAuthConfigured()) {
    return NextResponse.redirect(`${fallback}?xero=error`)
  }

  const companyId = Number(state.companyId)
  const redirect = String(state.redirect || "")
  const redirectUri = getXeroRedirectUri()

  try {
    const tokenRes = await fetch("https://identity.xero.com/connect/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${process.env.XERO_CLIENT_ID}:${process.env.XERO_CLIENT_SECRET}`
        ).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      }),
    })
    if (!tokenRes.ok) {
      const body = await tokenRes.text()
      throw new Error(`Xero token ${tokenRes.status}: ${body.slice(0, 200)}`)
    }
    const token = (await tokenRes.json()) as {
      access_token?: string
      refresh_token?: string
      expires_in?: number
    }

    const connRes = await fetch("https://api.xero.com/connections", {
      headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
    })
    const connections = connRes.ok ? ((await connRes.json()) as Array<{ tenantId?: string }>) : []
    const tenantId = connections[0]?.tenantId || ""

    await connectCompanyIntegration({
      companyId,
      provider: "xero",
      secrets: {
        clientId: process.env.XERO_CLIENT_ID || "",
        clientSecret: process.env.XERO_CLIENT_SECRET || "",
        tenantId,
        refreshToken: token.refresh_token || "",
        accessToken: token.access_token || "",
      },
      publicConfig: {
        oauth: true,
        tenantId,
        connectedVia: "oauth",
      },
      userId: Number(state.userId) || undefined,
    })

    const dest = redirect.startsWith("http") ? redirect : fallback
    const sep = dest.includes("?") ? "&" : "?"
    return NextResponse.redirect(`${dest}${sep}xero=connected`)
  } catch (e) {
    console.error("Xero OAuth callback failed:", e)
    return NextResponse.redirect(`${fallback}?xero=error`)
  }
}
