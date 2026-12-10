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

export function getXeroScopes() {
  // accounting.transactions is required to create invoices. The Xero app in
  // developer.xero.com must have this scope enabled or authorize fails.
  // XERO_SCOPES overrides this default. Existing connections must reconnect
  // once so the new scope is granted on the token.
  return (
    envVal("XERO_SCOPES") ||
    "openid profile email offline_access accounting.contacts accounting.transactions"
  )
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
