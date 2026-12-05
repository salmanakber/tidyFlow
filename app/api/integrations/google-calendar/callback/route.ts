import { NextRequest, NextResponse } from "next/server"
import { connectCompanyIntegration } from "@/lib/company-integrations"
import {
  getGoogleCalendarClientId,
  getGoogleCalendarClientSecret,
  getGoogleCalendarRedirectUri,
  getOAuthAppOrigin,
  isGoogleCalendarOAuthConfigured,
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
    console.error(
      "Google Calendar OAuth provider error:",
      oauthError,
      request.nextUrl.searchParams.get("error_description")
    )
    return NextResponse.redirect(`${fallback}?gcal=error`)
  }

  if (!code || !state?.companyId || !isGoogleCalendarOAuthConfigured()) {
    return NextResponse.redirect(`${fallback}?gcal=error`)
  }

  const companyId = Number(state.companyId)
  const redirect = String(state.redirect || "")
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
    const token = (await tokenRes.json()) as { refresh_token?: string; access_token?: string }

    await connectCompanyIntegration({
      companyId,
      provider: "google_calendar",
      secrets: {
        calendarId: "primary",
        refreshToken: token.refresh_token || "",
        accessToken: token.access_token || "",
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

    const dest = redirect.startsWith("http") ? redirect : fallback
    const sep = dest.includes("?") ? "&" : "?"
    return NextResponse.redirect(`${dest}${sep}gcal=connected`)
  } catch (e) {
    console.error("Google Calendar OAuth callback failed:", e)
    return NextResponse.redirect(`${fallback}?gcal=error`)
  }
}
