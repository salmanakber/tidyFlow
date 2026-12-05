import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import {
  INTEGRATION_CATALOG,
  connectCompanyIntegration,
  listCompanyIntegrations,
  setCompanyIntegrationEnabled,
  type IntegrationProvider,
} from "@/lib/company-integrations"
import {
  requireActiveSubscription,
  getPlanLimits,
  requireWhatsAppFeature,
  requireTwilioSmsFeature,
} from "@/lib/subscription"
import { logAudit } from "@/lib/audit"
import prisma from "@/lib/prisma"
import { getAIConfig, hasAIProviderKeys, isAIEnabled } from "@/lib/ai"
import {
  isPlatformTwilioConfigured,
  isPlatformWhatsAppConfigured,
} from "@/lib/platform-messaging"
import { runIntegrationSync } from "@/lib/pms-sync"
import {
  buildGoogleCalendarAuthUrl,
  buildXeroAuthUrl,
  isGoogleCalendarOAuthConfigured,
  isXeroOAuthConfigured,
} from "@/lib/integration-oauth"

export const dynamic = "force-dynamic"

async function assertMessagingPlan(companyId: number, provider: IntegrationProvider) {
  if (provider === "whatsapp") return requireWhatsAppFeature(companyId)
  if (provider === "twilio_sms") return requireTwilioSmsFeature(companyId)
  return { allowed: true as const }
}

export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isManagerPlusRole(auth.tokenUser.role as UserRole)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { planTier: true },
  })
  const [connections, limits, aiConfig, twilioReady, whatsappReady] = await Promise.all([
    listCompanyIntegrations(companyId),
    getPlanLimits(company?.planTier),
    getAIConfig(companyId),
    isPlatformTwilioConfigured(),
    isPlatformWhatsAppConfigured(),
  ])

  const aiReady = isAIEnabled(aiConfig) && hasAIProviderKeys(aiConfig)

  // Company owners only see plan features that are fully ready — never "missing API key" copy.
  const catalog = INTEGRATION_CATALOG.filter((c) => {
    if (c.ownerVisible !== true) return false

    if (c.planGate === "whatsappEnabled" && !limits.whatsappEnabled) return false
    if (c.planGate === "twilioSmsEnabled" && !limits.twilioSmsEnabled) return false
    if (c.premiumOnly && !limits.aiInsights) return false

    if (c.provider === "whatsapp" && !whatsappReady) return false
    if (c.provider === "twilio_sms" && !twilioReady) return false
    if (c.requiresPlatformAi && !aiReady) return false
    if (c.provider === "support_ai" && !twilioReady && !whatsappReady) return false

    return true
  }).map((c) => ({
    provider: c.provider,
    category: c.category,
    name: c.name,
    description: c.description,
    fields: [], // owners never enter API keys
    premiumOnly: !!c.premiumOnly,
    setupSteps: c.setupSteps || [],
    docsUrl: null,
    webhookUrl: null,
    requiresPlatformAi: !!c.requiresPlatformAi,
    planGate: c.planGate || null,
    planAllowed: true,
    platformManaged: true,
    oauth: false,
    oauthAvailable: false,
  }))

  const visibleProviders = new Set(catalog.map((c) => c.provider))
  const visibleConnections = connections.filter((c) => visibleProviders.has(c.provider))

  return NextResponse.json({
    success: true,
    data: {
      catalog,
      connections: visibleConnections,
      prerequisites: {
        // Internal flags only — UI must not surface “admin missing keys” messaging
        aiReady,
        twilioReady,
        whatsappReady,
      },
      plan: {
        tier: limits.tier,
        whatsappEnabled: limits.whatsappEnabled,
        twilioSmsEnabled: limits.twilioSmsEnabled,
        aiInsights: limits.aiInsights,
        quickbooksEnabled: limits.quickbooksEnabled,
      },
      // Keep OAuth helpers available for future admin tooling (not shown to owners)
      oauth: {
        xero: isXeroOAuthConfigured(),
        googleCalendar: isGoogleCalendarOAuthConfigured(),
        xeroConnectAvailable: isXeroOAuthConfigured(),
      },
    },
  })
}

export async function POST(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })
  if (!isManagerPlusRole(auth.tokenUser.role as UserRole)) {
    return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 })
  }

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const sub = await requireActiveSubscription(auth.tokenUser)
  if (!sub.allowed) {
    return NextResponse.json({ success: false, message: sub.message }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  const provider = String(body.provider || "") as IntegrationProvider
  const action = String(body.action || "connect")
  const catalog = INTEGRATION_CATALOG.find((c) => c.provider === provider)
  if (!catalog) {
    return NextResponse.json({ success: false, message: "Unknown provider" }, { status: 400 })
  }

  // Owners may only toggle owner-visible, platform-managed features
  if (catalog.ownerVisible !== true) {
    return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
  }

  try {
    if (action === "enable" || action === "connect") {
      const plan = await assertMessagingPlan(companyId, provider)
      if (!plan.allowed) {
        return NextResponse.json({ success: false, message: "Not available on your plan" }, { status: 403 })
      }

      if (catalog.premiumOnly) {
        const company = await prisma.company.findUnique({
          where: { id: companyId },
          select: { planTier: true },
        })
        const limits = await getPlanLimits(company?.planTier)
        if (!limits.aiInsights) {
          return NextResponse.json({ success: false, message: "Not available on your plan" }, { status: 403 })
        }
      }

      if (provider === "whatsapp" && !(await isPlatformWhatsAppConfigured())) {
        return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
      }
      if (provider === "twilio_sms" && !(await isPlatformTwilioConfigured())) {
        return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
      }
      if (catalog.requiresPlatformAi) {
        const aiConfig = await getAIConfig(companyId)
        if (!isAIEnabled(aiConfig) || !hasAIProviderKeys(aiConfig)) {
          return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
        }
      }

      await setCompanyIntegrationEnabled({
        companyId,
        provider,
        enabled: true,
        userId: auth.tokenUser.userId,
      })
      await logAudit({
        companyId,
        userId: auth.tokenUser.userId,
        action: "integration_enable",
        entityType: "company",
        entityId: companyId,
        newValues: { provider },
      })
      return NextResponse.json({ success: true, message: `${catalog.name} turned on` })
    }

    if (action === "disable" || action === "disconnect") {
      await setCompanyIntegrationEnabled({
        companyId,
        provider,
        enabled: false,
        userId: auth.tokenUser.userId,
      })
      await logAudit({
        companyId,
        userId: auth.tokenUser.userId,
        action: "integration_disable",
        entityType: "company",
        entityId: companyId,
        newValues: { provider },
      })
      return NextResponse.json({ success: true, message: `${catalog.name} turned off` })
    }

    // Legacy admin tooling paths (sync / oauth) — not used by owner UI
    if (action === "oauth_start") {
      const redirect = String(body.redirect || "")
      if (provider === "xero" && isXeroOAuthConfigured()) {
        const { url } = buildXeroAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url } })
      }
      if (provider === "google_calendar" && isGoogleCalendarOAuthConfigured()) {
        const { url } = buildGoogleCalendarAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url } })
      }
      return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
    }

    if (action === "test_sync" || action === "sync") {
      const result = await runIntegrationSync(companyId, provider)
      return NextResponse.json(
        { success: result.ok, message: result.message, data: result },
        { status: result.ok ? 200 : 400 }
      )
    }

    // Manual connect with secrets blocked for owner-visible platform features
    if (catalog.platformManaged) {
      return NextResponse.json({ success: false, message: "Not available" }, { status: 400 })
    }

    await connectCompanyIntegration({
      companyId,
      provider,
      secrets: body.secrets || {},
      publicConfig: body.publicConfig || {},
      userId: auth.tokenUser.userId,
    })

    return NextResponse.json({ success: true, message: `${catalog.name} connected` })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Could not update" },
      { status: 400 }
    )
  }
}
