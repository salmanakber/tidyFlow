import { connectCompanyIntegration, getIntegrationSecrets, mergeIntegrationSecrets } from "@/lib/company-integrations"
import {
  getGustoClientId,
  getGustoClientSecret,
  getGustoRedirectUri,
  isGustoOAuthConfigured,
  resolveGustoApiBase,
} from "@/lib/integration-oauth"

type GustoToken = {
  access_token?: string
  refresh_token?: string
  expires_in?: number
}

async function gustoTokenRequest(body: Record<string, string>) {
  const bases = [await resolveGustoApiBase(), "https://api.gusto.com", "https://api.gusto-demo.com"]
  const seen = new Set<string>()
  let last = ""
  for (const base of bases) {
    if (seen.has(base)) continue
    seen.add(base)
    const res = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })
    const text = await res.text()
    if (res.ok) {
      return { token: JSON.parse(text) as GustoToken, base }
    }
    last = `Gusto token ${res.status}`
    if (res.status !== 401 && res.status !== 404) break
  }
  throw new Error(last || "Gusto token exchange failed")
}

export async function exchangeGustoCode(code: string) {
  if (!isGustoOAuthConfigured()) throw new Error("Gusto OAuth is not configured")
  return gustoTokenRequest({
    client_id: getGustoClientId(),
    client_secret: getGustoClientSecret(),
    redirect_uri: getGustoRedirectUri(),
    code,
    grant_type: "authorization_code",
  })
}

export async function refreshGustoToken(refreshToken: string) {
  if (!isGustoOAuthConfigured()) throw new Error("Gusto OAuth is not configured")
  return gustoTokenRequest({
    client_id: getGustoClientId(),
    client_secret: getGustoClientSecret(),
    redirect_uri: getGustoRedirectUri(),
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  })
}

export async function storeGustoOAuthTokens(opts: {
  companyId: number
  userId?: number
  accessToken: string
  refreshToken?: string
  expiresIn?: number
  companyUuid?: string
  demo?: boolean
}) {
  await connectCompanyIntegration({
    companyId: opts.companyId,
    provider: "gusto",
    secrets: {
      apiToken: opts.accessToken,
      refreshToken: opts.refreshToken || "",
      accessTokenExp: new Date(Date.now() + Number(opts.expiresIn || 7200) * 1000).toISOString(),
      ...(opts.companyUuid ? { companyUuid: opts.companyUuid } : {}),
    },
    publicConfig: {
      oauth: true,
      connectedVia: "oauth",
      companyUuid: opts.companyUuid || null,
      demo: !!opts.demo,
    },
    userId: opts.userId,
  })
}

export async function ensureGustoAccessToken(companyId: number): Promise<string | null> {
  const secrets = await getIntegrationSecrets(companyId, "gusto")
  if (!secrets?.apiToken) return null
  const exp = secrets.accessTokenExp ? Date.parse(secrets.accessTokenExp) : NaN
  const stillValid = Number.isFinite(exp) ? exp - Date.now() > 2 * 60 * 1000 : true
  if (stillValid || !secrets.refreshToken || !isGustoOAuthConfigured()) return secrets.apiToken

  const { token, base } = await refreshGustoToken(secrets.refreshToken)
  if (!token.access_token) throw new Error("Gusto did not return an access token. Reconnect Gusto from Integrations.")
  await mergeIntegrationSecrets({
    companyId,
    provider: "gusto",
    secrets: {
      apiToken: token.access_token,
      refreshToken: token.refresh_token || secrets.refreshToken,
      accessTokenExp: new Date(Date.now() + Number(token.expires_in || 7200) * 1000).toISOString(),
    },
    publicConfig: { demo: base.includes("demo") },
  })
  return token.access_token
}

export async function readGustoCompanyUuid(accessToken: string) {
  const bases = [await resolveGustoApiBase(), "https://api.gusto.com", "https://api.gusto-demo.com"]
  for (const base of bases) {
    const res = await fetch(`${base}/v1/token_info`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        "X-Gusto-API-Version": "2026-12-01",
      },
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) continue
    const info = (await res.json()) as { resource?: { type?: string; uuid?: string } }
    return {
      companyUuid: info.resource?.type === "Company" ? String(info.resource.uuid || "") : "",
      demo: base.includes("demo"),
    }
  }
  return { companyUuid: "", demo: false }
}
