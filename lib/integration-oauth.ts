/**
 * Platform-app OAuth helpers for Xero + Google Calendar.
 * Callbacks hit the API host; after-connect UI redirects to the app host.
 */
import crypto from "crypto"
import { getApiOrigin, getAppOrigin } from "@/lib/domains"

function b64url(input: Buffer | string) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

/** Strip wrapping quotes — secrets that start with "-" are often quoted in .env */
function envVal(key: string): string {
  let v = process.env[key]
  if (v == null) return ""
  v = String(v).trim()
  if (
    (v.startsWith('"') && v.endsWith('"')) ||
    (v.startsWith("'") && v.endsWith("'"))
  ) {
    v = v.slice(1, -1).trim()
  }
  return v
}

export function signOAuthState(payload: Record<string, unknown>) {
  const secret = envVal("NEXTAUTH_SECRET") || envVal("JWT_SECRET") || "tidyflow-oauth"
  const body = b64url(JSON.stringify(payload))
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url")
  return `${body}.${sig}`
}

export function readOAuthState(state: string): Record<string, unknown> | null {
  const secret = envVal("NEXTAUTH_SECRET") || envVal("JWT_SECRET") || "tidyflow-oauth"
  const [body, sig] = String(state || "").split(".")
  if (!body || !sig) return null
  const expect = crypto.createHmac("sha256", secret).update(body).digest("base64url")
  if (expect !== sig) return null
  try {
    const json = Buffer.from(body.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    return JSON.parse(json)
  } catch {
    return null
  }
}

// API host — OAuth callback routes live under /api/integrations/.../callback
export function getOAuthCallbackOrigin() {
  return getApiOrigin().replace(/\/+$/, "")
}

// App host — admin UI after OAuth completes
export function getOAuthAppOrigin() {
  return getAppOrigin().replace(/\/+$/, "")
}

/** Mobile app scheme or same-origin / localhost http(s) return URLs only. */
export function isAllowedOAuthReturnUrl(redirect: string, appOrigin = getOAuthAppOrigin()): boolean {
  const value = String(redirect || "").trim()
  if (!value) return false
  if (/^tidyflow:\/\//i.test(value)) return true
  try {
    const url = new URL(value)
    if (url.protocol !== "http:" && url.protocol !== "https:") return false
    const allowed = new URL(appOrigin)
    if (url.origin === allowed.origin) return true
    return url.hostname === "localhost" || url.hostname === "127.0.0.1"
  } catch {
    return false
  }
}

export function resolveOAuthUiRedirect(redirect: string, fallback: string): string {
  return isAllowedOAuthReturnUrl(redirect) ? String(redirect).trim() : fallback
}

export function appendOAuthQuery(dest: string, params: Record<string, string | undefined>): string {
  const cleaned: Record<string, string> = {}
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== "") cleaned[key] = value
  }
  const query = new URLSearchParams(cleaned).toString()
  if (!query) return dest
  return `${dest}${dest.includes("?") ? "&" : "?"}${query}`
}

export function oauthUiRedirect(
  redirect: string,
  fallback: string,
  params: Record<string, string | undefined>
): string {
  return appendOAuthQuery(resolveOAuthUiRedirect(redirect, fallback), params)
}

export function getXeroClientId() {
  return envVal("XERO_CLIENT_ID")
}

export function getXeroClientSecret() {
  return envVal("XERO_CLIENT_SECRET")
}

export function getXeroRedirectUri() {
  const override = envVal("XERO_REDIRECT_URI")
  if (override) return override.replace(/\/+$/, "")
  return `${getOAuthCallbackOrigin()}/api/integrations/xero/callback`
}

export const XERO_GRANULAR_SCOPES =
  "openid profile email offline_access accounting.contacts accounting.invoices"

/** Apps created on/after 2 Mar 2026 reject the deprecated accounting.transactions scope. */
export function getXeroScopes() {
  const override = envVal("XERO_SCOPES")
  if (!override) return XERO_GRANULAR_SCOPES
  if (/\baccounting\.transactions\b/.test(override) && !/\baccounting\.invoices\b/.test(override)) {
    return override.replace(/\baccounting\.transactions\.read\b/g, "accounting.invoices.read").replace(
      /\baccounting\.transactions\b/g,
      "accounting.invoices"
    )
  }
  return override
}

export function xeroScopeAllowsInvoices(scope?: string) {
  if (!scope) return true
  return /\baccounting\.invoices(\.read)?\b/.test(scope) || /\baccounting\.transactions(\.read)?\b/.test(scope)
}

export function getGoogleCalendarRedirectUri() {
  const override = envVal("GOOGLE_CALENDAR_REDIRECT_URI")
  if (override) return override.replace(/\/+$/, "")
  return `${getOAuthCallbackOrigin()}/api/integrations/google-calendar/callback`
}

export function getGoogleCalendarClientId() {
  // Prefer a dedicated Calendar OAuth client. Fall back to the main Google OAuth
  // app (login) so Calendar works when only GOOGLE_OAUTH_* is configured —
  // add the Calendar callback URI to that client in Google Cloud Console.
  return (
    envVal("GOOGLE_CALENDAR_CLIENT_ID") ||
    envVal("GOOGLE_CALENDAR_OAUTH_CLIENT_ID") ||
    envVal("GOOGLE_OAUTH_CLIENT_ID") ||
    envVal("GOOGLE_CLIENT_ID")
  )
}

export function getGoogleCalendarClientSecret() {
  return (
    envVal("GOOGLE_CALENDAR_CLIENT_SECRET") ||
    envVal("GOOGLE_CALENDAR_OAUTH_CLIENT_SECRET") ||
    envVal("GOOGLE_OAUTH_CLIENT_SECRET") ||
    envVal("GOOGLE_CLIENT_SECRET")
  )
}

export function isXeroOAuthConfigured() {
  return !!(getXeroClientId() && getXeroClientSecret())
}

export function isGoogleCalendarOAuthConfigured() {
  return !!(getGoogleCalendarClientId() && getGoogleCalendarClientSecret())
}

const GUSTO_PROD_API = "https://api.gusto.com"
const GUSTO_DEMO_API = "https://api.gusto-demo.com"
let detectedGustoApiBase = ""

export function getGustoApiBase() {
  const override = envVal("GUSTO_API_BASE")
  if (override) return override.replace(/\/+$/, "")
  const env = envVal("GUSTO_ENV").toLowerCase()
  if (env === "demo") return GUSTO_DEMO_API
  if (env === "production" || env === "prod") return GUSTO_PROD_API
  if (detectedGustoApiBase) return detectedGustoApiBase
  return GUSTO_PROD_API
}

async function gustoClientAccepted(base: string) {
  const clientId = getGustoClientId()
  const clientSecret = getGustoClientSecret()
  if (!clientId || !clientSecret) return false
  try {
    const res = await fetch(`${base}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: getGustoRedirectUri(),
        code: "tidyflow-env-probe",
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(12000),
    })
    const text = (await res.text()).toLowerCase()
    if (text.includes("invalid_client")) return false
    if (res.status === 400 || text.includes("invalid_grant")) return true
    return res.ok
  } catch {
    return false
  }
}

/** Demo Gusto apps reject production OAuth. Detect the matching host when GUSTO_ENV is unset. */
export async function resolveGustoApiBase() {
  if (envVal("GUSTO_API_BASE") || envVal("GUSTO_ENV") || detectedGustoApiBase) {
    return getGustoApiBase()
  }
  if (!isGustoOAuthConfigured()) return getGustoApiBase()
  if (await gustoClientAccepted(GUSTO_PROD_API)) {
    detectedGustoApiBase = GUSTO_PROD_API
    return detectedGustoApiBase
  }
  if (await gustoClientAccepted(GUSTO_DEMO_API)) {
    detectedGustoApiBase = GUSTO_DEMO_API
    return detectedGustoApiBase
  }
  return getGustoApiBase()
}

export function getGustoClientId() {
  return envVal("GUSTO_CLIENT_ID")
}

export function getGustoClientSecret() {
  return envVal("GUSTO_CLIENT_SECRET")
}

export function getGustoRedirectUri() {
  const override = envVal("GUSTO_REDIRECT_URI")
  if (override) return override.replace(/\/+$/, "")
  return `${getOAuthCallbackOrigin()}/api/integrations/gusto/callback`
}

export function isGustoOAuthConfigured() {
  return !!(getGustoClientId() && getGustoClientSecret())
}

export async function buildGustoAuthUrl(opts: { companyId: number; userId: number; redirect?: string }) {
  const clientId = getGustoClientId()
  const redirectUri = getGustoRedirectUri()
  const state = signOAuthState({
    c: opts.companyId,
    u: opts.userId,
    r: opts.redirect || `${getOAuthAppOrigin()}/admin/integrations`,
    t: Date.now(),
  })
  const url = new URL(`${await resolveGustoApiBase()}/oauth/authorize`)
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("state", state)
  return { url: url.toString(), redirectUri }
}

function pkcePair() {
  const verifier = crypto.randomBytes(32).toString("base64url")
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url")
  return { verifier, challenge }
}

export function buildXeroAuthUrl(opts: { companyId: number; userId: number; redirect?: string }) {
  const clientId = getXeroClientId()
  const redirectUri = getXeroRedirectUri()
  // Keep state compact — store only a short PKCE key; verifier passed via signed state is fine for confidential apps
  const { verifier, challenge } = pkcePair()
  const state = signOAuthState({
    c: opts.companyId,
    u: opts.userId,
    r: opts.redirect || `${getOAuthAppOrigin()}/admin/integrations`,
    v: verifier,
    t: Date.now(),
  })
  const url = new URL("https://login.xero.com/identity/connect/authorize")
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", getXeroScopes())
  url.searchParams.set("state", state)
  // PKCE — required by many newer Xero app configurations
  url.searchParams.set("code_challenge", challenge)
  url.searchParams.set("code_challenge_method", "S256")
  return { url: url.toString(), redirectUri }
}

export function buildGoogleCalendarAuthUrl(opts: {
  companyId: number
  userId: number
  redirect?: string
}) {
  const clientId = getGoogleCalendarClientId()
  const redirectUri = getGoogleCalendarRedirectUri()
  const state = signOAuthState({
    companyId: opts.companyId,
    userId: opts.userId,
    redirect: opts.redirect || `${getOAuthAppOrigin()}/admin/integrations`,
    t: Date.now(),
  })
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("access_type", "offline")
  url.searchParams.set("prompt", "consent")
  url.searchParams.set("include_granted_scopes", "true")
  url.searchParams.set("scope", "https://www.googleapis.com/auth/calendar.events")
  url.searchParams.set("state", state)
  return { url: url.toString(), redirectUri }
}
