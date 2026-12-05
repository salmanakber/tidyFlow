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

export function signOAuthState(payload: Record<string, unknown>) {
  const secret = process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET || "tidyflow-oauth"
  const body = b64url(JSON.stringify(payload))
  const sig = crypto.createHmac("sha256", secret).update(body).digest("base64url")
  return `${body}.${sig}`
}

export function readOAuthState(state: string): Record<string, unknown> | null {
  const secret = process.env.NEXTAUTH_SECRET || process.env.JWT_SECRET || "tidyflow-oauth"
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

export function getXeroRedirectUri() {
  return `${getOAuthCallbackOrigin()}/api/integrations/xero/callback`
}

export function getGoogleCalendarRedirectUri() {
  return `${getOAuthCallbackOrigin()}/api/integrations/google-calendar/callback`
}

export function getGoogleCalendarClientId() {
  // Dedicated Calendar OAuth app — do NOT reuse Google login keys
  return (
    process.env.GOOGLE_CALENDAR_CLIENT_ID?.trim() ||
    process.env.GOOGLE_CALENDAR_OAUTH_CLIENT_ID?.trim() ||
    ""
  )
}

export function getGoogleCalendarClientSecret() {
  return (
    process.env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim() ||
    process.env.GOOGLE_CALENDAR_OAUTH_CLIENT_SECRET?.trim() ||
    ""
  )
}

export function isXeroOAuthConfigured() {
  return !!(process.env.XERO_CLIENT_ID?.trim() && process.env.XERO_CLIENT_SECRET?.trim())
}

export function isGoogleCalendarOAuthConfigured() {
  return !!(getGoogleCalendarClientId() && getGoogleCalendarClientSecret())
}

export function buildXeroAuthUrl(opts: { companyId: number; userId: number; redirect?: string }) {
  const clientId = process.env.XERO_CLIENT_ID!.trim()
  const redirectUri = getXeroRedirectUri()
  const state = signOAuthState({
    companyId: opts.companyId,
    userId: opts.userId,
    redirect: opts.redirect || `${getOAuthAppOrigin()}/admin/integrations`,
    t: Date.now(),
  })
  const url = new URL("https://login.xero.com/identity/connect/authorize")
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set(
    "scope",
    "openid profile email offline_access accounting.transactions accounting.contacts"
  )
  url.searchParams.set("state", state)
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
