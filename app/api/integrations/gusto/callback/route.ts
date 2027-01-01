import { NextRequest, NextResponse } from "next/server"
import { getOAuthAppOrigin, isGustoOAuthConfigured, oauthUiRedirect, readOAuthState } from "@/lib/integration-oauth"
import { exchangeGustoCode, readGustoCompanyUuid, storeGustoOAuthTokens } from "@/lib/gusto"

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
    NextResponse.redirect(oauthUiRedirect(redirect, fallback, { gusto: "error", provider: "gusto", status: "error", error: message }))

  if (oauthError) {
    return fail(oauthError)
  }

  const companyId = Number(state?.c ?? state?.companyId)
  const userId = Number(state?.u ?? state?.userId)

  if (!code || !companyId || !isGustoOAuthConfigured()) {
    return fail("missing_params")
  }

  try {
    const { token, base } = await exchangeGustoCode(code)
    if (!token.access_token) throw new Error("Gusto did not return an access token")
    const info = await readGustoCompanyUuid(token.access_token)
    await storeGustoOAuthTokens({
      companyId,
      userId: userId || undefined,
      accessToken: token.access_token,
      refreshToken: token.refresh_token,
      expiresIn: token.expires_in,
      companyUuid: info.companyUuid || undefined,
      demo: info.demo || base.includes("demo"),
    })
    return NextResponse.redirect(oauthUiRedirect(redirect, fallback, { gusto: "connected", provider: "gusto", status: "connected" }))
  } catch (e) {
    console.error("Gusto OAuth callback failed:", e)
    return fail("connection_failed")
  }
}
