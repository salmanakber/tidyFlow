import { NextRequest, NextResponse } from "next/server"
import { getOAuthAppOrigin, isGustoOAuthConfigured, readOAuthState } from "@/lib/integration-oauth"
import { exchangeGustoCode, readGustoCompanyUuid, storeGustoOAuthTokens } from "@/lib/gusto"

export const dynamic = "force-dynamic"

export async function GET(request: NextRequest) {
  const appOrigin = getOAuthAppOrigin()
  const code = request.nextUrl.searchParams.get("code")
  const oauthError = request.nextUrl.searchParams.get("error")
  const stateRaw = request.nextUrl.searchParams.get("state") || ""
  const state = readOAuthState(stateRaw)
  const fallback = `${appOrigin}/admin/integrations`

  if (oauthError) {
    return NextResponse.redirect(`${fallback}?gusto=error`)
  }

  const companyId = Number(state?.c ?? state?.companyId)
  const userId = Number(state?.u ?? state?.userId)
  const redirect = String(state?.r ?? state?.redirect ?? "")

  if (!code || !companyId || !isGustoOAuthConfigured()) {
    return NextResponse.redirect(`${fallback}?gusto=error`)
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
    const dest = redirect.startsWith("http") ? redirect : fallback
    const sep = dest.includes("?") ? "&" : "?"
    return NextResponse.redirect(`${dest}${sep}gusto=connected`)
  } catch (e) {
    console.error("Gusto OAuth callback failed:", e)
    return NextResponse.redirect(`${fallback}?gusto=error`)
  }
}
