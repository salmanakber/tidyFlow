import { NextRequest, NextResponse } from "next/server"
import { connectCompanyIntegration } from "@/lib/company-integrations"
import {
  getOAuthAppOrigin,
  getXeroClientId,
  getXeroClientSecret,
  getXeroRedirectUri,
  isXeroOAuthConfigured,
  oauthUiRedirect,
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
  const redirect = String(state?.r ?? state?.redirect ?? "")

  const fail = (message?: string) =>
    NextResponse.redirect(oauthUiRedirect(redirect, fallback, { xero: "error", provider: "xero", status: "error", error: message }))

  if (oauthError) {
    console.error("Xero OAuth provider error:", oauthError, request.nextUrl.searchParams.get("error_description"))
    return fail(oauthError)
  }

  const companyId = Number(state?.c ?? state?.companyId)
  const userId = Number(state?.u ?? state?.userId)
  const codeVerifier =
    typeof state?.v === "string"
      ? state.v
      : typeof state?.codeVerifier === "string"
        ? state.codeVerifier
        : ""

  if (!code || !companyId || !isXeroOAuthConfigured()) {
    return fail("missing_params")
  }

  const redirectUri = getXeroRedirectUri()
  const clientId = getXeroClientId()
  const clientSecret = getXeroClientSecret()

  try {
    const tokenRes = await fetch("https://identity.xero.com/connect/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        ...(codeVerifier ? { code_verifier: codeVerifier } : {}),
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
      scope?: string
    }

    const connRes = await fetch("https://api.xero.com/connections", {
      headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
    })
    const connections = connRes.ok
      ? ((await connRes.json()) as Array<{ tenantId?: string; tenantName?: string }>)
      : []
    const tenant = connections[0]
    const tenantId = tenant?.tenantId || ""
    const expiresIn = Number(token.expires_in || 1800)

    await connectCompanyIntegration({
      companyId,
      provider: "xero",
      secrets: {
        clientId,
        clientSecret,
        tenantId,
        refreshToken: token.refresh_token || "",
        accessToken: token.access_token || "",
        accessTokenExp: new Date(Date.now() + expiresIn * 1000).toISOString(),
        ...(token.scope ? { scope: token.scope } : {}),
      },
      publicConfig: {
        oauth: true,
        tenantId,
        tenantName: tenant?.tenantName || "",
        connectedVia: "oauth",
        ...(token.scope ? { scope: token.scope } : {}),
      },
      userId: userId || undefined,
    })

    return NextResponse.redirect(oauthUiRedirect(redirect, fallback, { xero: "connected", provider: "xero", status: "connected" }))
  } catch (e) {
    console.error("Xero OAuth callback failed:", e)
    return fail("connection_failed")
  }
}
