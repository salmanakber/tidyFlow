import { NextRequest, NextResponse } from "next/server"
import { connectCompanyIntegration, getIntegrationSecrets } from "@/lib/company-integrations"
import {
  getGoogleCalendarClientId,
  getGoogleCalendarClientSecret,
  getGoogleCalendarRedirectUri,
  getOAuthAppOrigin,
  isGoogleCalendarOAuthConfigured,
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
  const redirect = String(state?.redirect || state?.r || "")

  const fail = (message?: string) =>
    NextResponse.redirect(
      oauthUiRedirect(redirect, fallback, { gcal: "error", provider: "google_calendar", status: "error", error: message })
    )

  if (oauthError) {
    console.error(
      "Google Calendar OAuth provider error:",
      oauthError,
      request.nextUrl.searchParams.get("error_description")
    )
    return fail(oauthError)
  }

  if (!code || !state?.companyId || !isGoogleCalendarOAuthConfigured()) {
    return fail("missing_params")
  }

  const companyId = Number(state.companyId)
  const redirectUri = getGoogleCalendarRedirectUri()
  const clientId = getGoogleCalendarClientId()
  const clientSecret = getGoogleCalendarClientSecret()

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    })
    if (!tokenRes.ok) {
      const body = await tokenRes.text()
      throw new Error(`Google token ${tokenRes.status}: ${body.slice(0, 200)}`)
    }
    const token = (await tokenRes.json()) as {
      refresh_token?: string
      access_token?: string
      expires_in?: number
    }
    const existing = await getIntegrationSecrets(companyId, "google_calendar").catch(() => null)
    const refreshToken = token.refresh_token || existing?.refreshToken || ""
    const expiresIn = Number(token.expires_in || 3600)
    const accessTokenExpiresAt = new Date(Date.now() + expiresIn * 1000).toISOString()

    await connectCompanyIntegration({
      companyId,
      provider: "google_calendar",
      secrets: {
        calendarId: existing?.calendarId || "primary",
        refreshToken,
        accessToken: token.access_token || "",
        accessTokenExpiresAt,
        clientId,
        clientSecret,
      },
      publicConfig: {
        oauth: true,
        calendarId: "primary",
        connectedVia: "oauth",
      },
      userId: Number(state.userId) || undefined,
    })

    return NextResponse.redirect(
      oauthUiRedirect(redirect, fallback, { gcal: "connected", provider: "google_calendar", status: "connected" })
    )
  } catch (e) {
    console.error("Google Calendar OAuth callback failed:", e)
    return fail("connection_failed")
  }
}
