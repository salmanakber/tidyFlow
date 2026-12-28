import crypto from "crypto"
import prisma from "@/lib/prisma"
import { getApiOrigin, getAppOrigin } from "@/lib/domains"
import {
  getIntegrationSecrets,
  isIntegrationConnected,
  mergeIntegrationSecrets,
} from "@/lib/company-integrations"
import { connectZapier } from "@/lib/zapier"

const CODE_TTL_MS = 5 * 60 * 1000
const ACCESS_TTL_SEC = 60 * 60
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000

function envVal(key: string) {
  let value = process.env[key]
  if (value == null) return ""
  value = String(value).trim()
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim()
  }
  return value
}

function hmacSecret() {
  return envVal("JWT_SECRET") || envVal("NEXTAUTH_SECRET") || "tidyflow-zapier-oauth"
}

function derivedSecret(label: string, bytes = 24) {
  return crypto.createHmac("sha256", hmacSecret()).update(label).digest("hex").slice(0, bytes * 2)
}

function hashValue(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex")
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  if (left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

function pkceS256(verifier: string) {
  return crypto.createHash("sha256").update(verifier).digest("base64url")
}

export function getZapierClientId() {
  return envVal("ZAPIER_CLIENT_ID") || `tidyflow_zapier_${derivedSecret("zapier-client-id", 12)}`
}

export function getZapierClientSecret() {
  return envVal("ZAPIER_CLIENT_SECRET") || derivedSecret("zapier-client-secret", 24)
}

export function getZapierInviteUrl() {
  const configured = envVal("ZAPIER_INVITE_URL")
  if (!configured) return ""
  try {
    const url = new URL(configured)
    if (url.protocol !== "https:") return ""
    const host = url.hostname.toLowerCase()
    if (host !== "zapier.com" && !host.endsWith(".zapier.com")) return ""
    const path = url.pathname.replace(/\/+$/, "") || "/"
    if (path === "/" || path === "/app" || path === "/app/home") return ""
    return url.toString()
  } catch {
    return ""
  }
}

export function zapierAuthorizeUrl() {
  return `${getApiOrigin().replace(/\/+$/, "")}/oauth/zapier/authorize`
}

export function zapierTokenUrl() {
  return `${getApiOrigin().replace(/\/+$/, "")}/oauth/zapier/token`
}

export function zapierConsentUrl(query: string) {
  return `${getAppOrigin().replace(/\/+$/, "")}/oauth/zapier/consent${query ? `?${query}` : ""}`
}

export function isAllowedZapierRedirect(uri: string) {
  const configured = envVal("ZAPIER_REDIRECT_URI")
  if (configured) {
    return configured
      .split(",")
      .map((item) => item.trim().replace(/\/+$/, ""))
      .filter(Boolean)
      .includes(uri.replace(/\/+$/, ""))
  }
  try {
    const url = new URL(uri)
    if (url.protocol !== "https:") return false
    const host = url.hostname.toLowerCase()
    if (host !== "zapier.com" && !host.endsWith(".zapier.com")) return false
    return url.pathname.startsWith("/dashboard/auth/oauth/return")
  } catch {
    return false
  }
}

export function validateZapierAuthorize(input: {
  clientId: string
  redirectUri: string
  responseType: string
}) {
  if (input.responseType !== "code") return "unsupported_response_type"
  if (!safeEqual(input.clientId, getZapierClientId())) return "invalid_client"
  if (!isAllowedZapierRedirect(input.redirectUri)) return "invalid_redirect_uri"
  return null
}

export async function issueZapierAuthCode(input: {
  clientId: string
  redirectUri: string
  companyId: number
  userId: number
  codeChallenge?: string
}) {
  const code = `zpc_${crypto.randomBytes(24).toString("hex")}`
  await prisma.systemSetting.upsert({
    where: { key: `zapier_oauth_code_${hashValue(code)}` },
    create: {
      key: `zapier_oauth_code_${hashValue(code)}`,
      value: JSON.stringify({
        clientId: input.clientId,
        redirectUri: input.redirectUri,
        companyId: input.companyId,
        userId: input.userId,
        codeChallenge: input.codeChallenge || "",
        expiresAt: Date.now() + CODE_TTL_MS,
      }),
      category: "integrations",
      description: "Zapier OAuth authorization code",
    },
    update: {
      value: JSON.stringify({
        clientId: input.clientId,
        redirectUri: input.redirectUri,
        companyId: input.companyId,
        userId: input.userId,
        codeChallenge: input.codeChallenge || "",
        expiresAt: Date.now() + CODE_TTL_MS,
      }),
    },
  })
  return code
}

async function takeSetting(key: string) {
  const row = await prisma.systemSetting.findUnique({ where: { key } })
  if (!row) return null
  await prisma.systemSetting.delete({ where: { key } }).catch(() => null)
  try {
    return JSON.parse(row.value) as Record<string, unknown>
  } catch {
    return null
  }
}

async function ensureCompanyAccessToken(companyId: number, userId?: number) {
  const secrets = await getIntegrationSecrets(companyId, "zapier")
  if (secrets?.apiToken && (await isIntegrationConnected(companyId, "zapier"))) {
    return secrets.apiToken
  }
  return connectZapier(companyId, userId)
}

async function saveRefreshToken(companyId: number, userId: number, refreshToken: string) {
  const hash = hashValue(refreshToken)
  const secrets = await getIntegrationSecrets(companyId, "zapier")
  if (secrets?.refreshHash) {
    await prisma.systemSetting.delete({ where: { key: `zapier_oauth_refresh_${secrets.refreshHash}` } }).catch(() => null)
  }
  await prisma.systemSetting.upsert({
    where: { key: `zapier_oauth_refresh_${hash}` },
    create: {
      key: `zapier_oauth_refresh_${hash}`,
      value: JSON.stringify({ companyId, userId, expiresAt: Date.now() + REFRESH_TTL_MS }),
      category: "integrations",
      description: `Zapier OAuth refresh for company ${companyId}`,
    },
    update: {
      value: JSON.stringify({ companyId, userId, expiresAt: Date.now() + REFRESH_TTL_MS }),
    },
  })
  await mergeIntegrationSecrets({
    companyId,
    provider: "zapier",
    secrets: { refreshToken, refreshHash: hash },
  })
}

export async function clearZapierOAuth(companyId: number) {
  const secrets = await getIntegrationSecrets(companyId, "zapier")
  if (secrets?.refreshHash) {
    await prisma.systemSetting.delete({ where: { key: `zapier_oauth_refresh_${secrets.refreshHash}` } }).catch(() => null)
  }
}

function readClientAuth(body: Record<string, string>, authorization: string | null) {
  let clientId = body.client_id || ""
  let clientSecret = body.client_secret || ""
  if ((!clientId || !clientSecret) && authorization?.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(authorization.slice(6).trim(), "base64").toString("utf8")
      const idx = decoded.indexOf(":")
      if (idx >= 0) {
        clientId = clientId || decoded.slice(0, idx)
        clientSecret = clientSecret || decoded.slice(idx + 1)
      }
    } catch {
      /* ignore malformed basic auth */
    }
  }
  return { clientId, clientSecret }
}

export async function exchangeZapierToken(opts: {
  body: Record<string, string>
  authorization: string | null
}) {
  const { clientId, clientSecret } = readClientAuth(opts.body, opts.authorization)
  if (!safeEqual(clientId, getZapierClientId()) || !safeEqual(clientSecret, getZapierClientSecret())) {
    throw new Error("invalid_client")
  }

  if (opts.body.grant_type === "authorization_code") {
    const code = String(opts.body.code || "")
    const redirectUri = String(opts.body.redirect_uri || "")
    const record = await takeSetting(`zapier_oauth_code_${hashValue(code)}`)
    if (!record || Number(record.expiresAt) < Date.now()) throw new Error("invalid_grant")
    if (String(record.clientId) !== clientId || String(record.redirectUri) !== redirectUri) {
      throw new Error("invalid_grant")
    }
    const challenge = String(record.codeChallenge || "")
    if (challenge) {
      const verifier = String(opts.body.code_verifier || "")
      if (!verifier || pkceS256(verifier) !== challenge) throw new Error("invalid_grant")
    }
    const companyId = Number(record.companyId)
    const userId = Number(record.userId)
    const accessToken = await ensureCompanyAccessToken(companyId, userId)
    const refreshToken = `zpr_${crypto.randomBytes(24).toString("hex")}`
    await saveRefreshToken(companyId, userId, refreshToken)
    return {
      access_token: accessToken,
      refresh_token: refreshToken,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SEC,
    }
  }

  if (opts.body.grant_type === "refresh_token") {
    const refreshToken = String(opts.body.refresh_token || "")
    const row = await prisma.systemSetting.findUnique({
      where: { key: `zapier_oauth_refresh_${hashValue(refreshToken)}` },
    })
    if (!row) throw new Error("invalid_grant")
    let payload: { companyId?: number; userId?: number; expiresAt?: number } = {}
    try {
      payload = JSON.parse(row.value)
    } catch {
      throw new Error("invalid_grant")
    }
    const companyId = Number(payload.companyId)
    if (!companyId || Number(payload.expiresAt) < Date.now() || !(await isIntegrationConnected(companyId, "zapier"))) {
      throw new Error("invalid_grant")
    }
    const accessToken = await connectZapier(companyId, Number(payload.userId) || undefined)
    const nextRefresh = `zpr_${crypto.randomBytes(24).toString("hex")}`
    await saveRefreshToken(companyId, Number(payload.userId) || 0, nextRefresh)
    return {
      access_token: accessToken,
      refresh_token: nextRefresh,
      token_type: "Bearer",
      expires_in: ACCESS_TTL_SEC,
    }
  }

  throw new Error("unsupported_grant_type")
}
