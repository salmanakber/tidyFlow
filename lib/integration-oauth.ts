/**
 * Platform-app OAuth helpers for Xero + Google Calendar.
 * Uses env credentials shared across companies (same model as QuickBooks).
 */
import crypto from "crypto"
import { getPublicWebOrigin } from "@/lib/domains"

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

export function isXeroOAuthConfigured() {
  return !!(process.env.XERO_CLIENT_ID && process.env.XERO_CLIENT_SECRET)
}

export function isGoogleCalendarOAuthConfigured() {
  return !!(
    (process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID) &&
    (process.env.GOOGLE_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET)
  )
}

export function buildXeroAuthUrl(opts: { companyId: number; userId: number; redirect?: string }) {
  const clientId = process.env.XERO_CLIENT_ID!
  const origin = getPublicWebOrigin().replace(/\/+$/, "")
  const redirectUri = `${origin}/api/integrations/xero/callback`
  const state = signOAuthState({
    companyId: opts.companyId,
    userId: opts.userId,
    redirect: opts.redirect || "",
    t: Date.now(),
  })
  const url = new URL("https://login.xero.com/identity/connect/authorize")
  url.searchParams.set("response_type", "code")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("scope", "openid profile email accounting.transactions accounting.contacts offline_access")
  url.searchParams.set("state", state)
  return { url: url.toString(), redirectUri }
}

export function buildGoogleCalendarAuthUrl(opts: {
  companyId: number
  userId: number
  redirect?: string
}) {
  const clientId = process.env.GOOGLE_CLIENT_ID || process.env.GOOGLE_OAUTH_CLIENT_ID!
  const origin = getPublicWebOrigin().replace(/\/+$/, "")
  const redirectUri = `${origin}/api/integrations/google-calendar/callback`
  const state = signOAuthState({
    companyId: opts.companyId,
    userId: opts.userId,
    redirect: opts.redirect || "",
    t: Date.now(),
  })
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth")
  url.searchParams.set("client_id", clientId)
  url.searchParams.set("redirect_uri", redirectUri)
  url.searchParams.set("response_type", "code")
  url.searchParams.set("access_type", "offline")
  url.searchParams.set("prompt", "consent")
  url.searchParams.set("scope", "https://www.googleapis.com/auth/calendar.events")
  url.searchParams.set("state", state)
  return { url: url.toString(), redirectUri }
}
