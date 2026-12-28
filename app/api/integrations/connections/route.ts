import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import {
  INTEGRATION_CATALOG,
  connectCompanyIntegration,
  disconnectCompanyIntegration,
  listCompanyIntegrations,
  markIntegrationPending,
  setCompanyIntegrationEnabled,
  type IntegrationProvider,
} from "@/lib/company-integrations"
import {
  requireActiveSubscription,
  getPlanLimits,
  isPlanAtLeast,
  requireStandardPlusFeature,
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
  buildGustoAuthUrl,
  buildXeroAuthUrl,
  getGoogleCalendarRedirectUri,
  getGustoRedirectUri,
  getXeroRedirectUri,
  isGoogleCalendarOAuthConfigured,
  isGustoOAuthConfigured,
  isXeroOAuthConfigured,
} from "@/lib/integration-oauth"
import { disconnectZapier } from "@/lib/zapier"
import { getZapierInviteUrl, zapierAuthorizeUrl, zapierTokenUrl } from "@/lib/zapier-oauth"
import { isZapierEnabled } from "@/lib/zapier-feature"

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
  const xeroReady = isXeroOAuthConfigured()
  const gcalReady = isGoogleCalendarOAuthConfigured()
  const gustoReady = isGustoOAuthConfigured()
  const zapierEnabled = await isZapierEnabled()
  const [connections, limits, aiConfig, twilioReady, whatsappReady] = await Promise.all([
    listCompanyIntegrations(companyId),
    getPlanLimits(company?.planTier),
    getAIConfig(companyId),
    isPlatformTwilioConfigured(),
    isPlatformWhatsAppConfigured(),
  ])

  const aiReady = isAIEnabled(aiConfig) && hasAIProviderKeys(aiConfig)
  const tier = company?.planTier

  // Owners see ready features. Plan-locked tools (Xero, Booking AI, …) stay visible with planAllowed=false.
  const catalog = INTEGRATION_CATALOG.filter((c) => {
    if (c.ownerVisible !== true) return false

    if (c.planGate === "whatsappEnabled" && !limits.whatsappEnabled) return false
    if (c.planGate === "twilioSmsEnabled" && !limits.twilioSmsEnabled) return false
    // Premium-only AI that isn't minPlan-gated: hide below Premium insights
    if (c.premiumOnly && !c.minPlanTier && !limits.aiInsights) return false

    if (c.provider === "whatsapp" && !whatsappReady) return false
    if (c.provider === "twilio_sms" && !twilioReady) return false
    if (c.provider === "xero" && !xeroReady) return false
    if (c.provider === "google_calendar" && !gcalReady) return false
    if (c.provider === "zapier" && !zapierEnabled) return false
    if (c.requiresPlatformAi && !aiReady) return false
    if (c.provider === "support_ai" && !twilioReady && !whatsappReady) return false

    return true
  }).map((c) => {
    const isOauth = !!c.oauth || (c.provider === "gusto" && gustoReady)
    const oauthAvailable =
      (c.provider === "xero" && xeroReady) ||
      (c.provider === "google_calendar" && gcalReady) ||
      (c.provider === "gusto" && gustoReady)
    const minTier = c.minPlanTier || (c.premiumOnly ? "PREMIUM" : null)
    const planAllowed = minTier ? isPlanAtLeast(tier, minTier) : true
    return {
      provider: c.provider,
      category: c.category,
      name: c.name,
      description: c.description,
      fields:
        c.platformManaged || (c.provider === "gusto" && gustoReady)
          ? []
          : (c.fields || []).map((field) => ({
              key: field.key,
              label: field.label,
              secret: !!field.secret,
              placeholder: field.placeholder,
              help: field.help,
            })),
      premiumOnly: !!c.premiumOnly,
      minPlanTier: minTier,
      setupSteps:
        c.provider === "gusto" && gustoReady
          ? [
              "Click Connect Gusto and sign in with a Gusto company admin account.",
              "Approve TidyFlow in Gusto. You do not need to paste an API token.",
            ]
          : c.setupSteps || [],
      docsUrl: c.docsUrl || null,
      webhookUrl: null,
      requiresPlatformAi: !!c.requiresPlatformAi,
      planGate: c.planGate || null,
      planAllowed,
      platformManaged: !!c.platformManaged,
      oauth: isOauth,
      oauthAvailable: isOauth ? oauthAvailable && planAllowed : false,
    }
  })

  const visibleProviders = new Set(catalog.map((c) => c.provider))
  const visibleConnections = connections.filter((c) => visibleProviders.has(c.provider))

  return NextResponse.json({
    success: true,
    data: {
      catalog,
      connections: visibleConnections,
      prerequisites: {
        aiReady,
        twilioReady,
        whatsappReady,
        xeroReady,
        googleCalendarReady: gcalReady,
        gustoReady,
      },
      plan: {
        tier: limits.tier,
        whatsappEnabled: limits.whatsappEnabled,
        twilioSmsEnabled: limits.twilioSmsEnabled,
        aiInsights: limits.aiInsights,
        quickbooksEnabled: limits.quickbooksEnabled,
        googleSheetsEnabled: limits.googleSheetsEnabled,
      },
      oauth: {
        xero: xeroReady,
        googleCalendar: gcalReady,
        gusto: gustoReady,
        xeroConnectAvailable: xeroReady,
        zapierInviteUrl: zapierEnabled ? getZapierInviteUrl() : "",
        zapierEnabled,
        redirectUris: {
          xero: getXeroRedirectUri(),
          googleCalendar: getGoogleCalendarRedirectUri(),
          gusto: getGustoRedirectUri(),
          zapierAuthorize: zapierEnabled ? zapierAuthorizeUrl() : "",
          zapierToken: zapierEnabled ? zapierTokenUrl() : "",
        },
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

  if (catalog.ownerVisible !== true) {
    return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
  }

  if (provider === "zapier" && !(await isZapierEnabled())) {
    return NextResponse.json({ success: false, message: "Zapier is disabled" }, { status: 404 })
  }

  try {
    if (action === "oauth_start") {
      const redirect = String(body.redirect || "")
      if (provider === "xero" && isXeroOAuthConfigured()) {
        const gate = await requireStandardPlusFeature(companyId, "Xero")
        if (!gate.allowed) {
          return NextResponse.json({ success: false, message: gate.message }, { status: 403 })
        }
        const { url, redirectUri } = buildXeroAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url, redirectUri } })
      }
      if (provider === "google_calendar" && isGoogleCalendarOAuthConfigured()) {
        const { url, redirectUri } = buildGoogleCalendarAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url, redirectUri } })
      }
      if (provider === "gusto" && isGustoOAuthConfigured()) {
        const { url, redirectUri } = await buildGustoAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url, redirectUri } })
      }
      return NextResponse.json({ success: false, message: "Not available" }, { status: 404 })
    }

    if (provider === "zapier" && (action === "connect" || action === "oauth_start")) {
      const url = getZapierInviteUrl()
      if (!url) {
        return NextResponse.json(
          {
            success: false,
            message: "Zapier invite link is missing. Add the Sharing invite URL, then try Connect again.",
          },
          { status: 400 }
        )
      }
      await markIntegrationPending({
        companyId,
        provider: "zapier",
        userId: auth.tokenUser.userId,
      })
      return NextResponse.json({
        success: true,
        message: "Continue in Zapier to finish connecting.",
        data: { url },
      })
    }

    if ((action === "enable" || action === "connect") && catalog.platformManaged) {
      // OAuth providers must connect via oauth_start
      if (catalog.oauth) {
        return NextResponse.json(
          { success: false, message: "Use Connect to authorize this account" },
          { status: 400 }
        )
      }

      const plan = await assertMessagingPlan(companyId, provider)
      if (!plan.allowed) {
        return NextResponse.json({ success: false, message: "Not available on your plan" }, { status: 403 })
      }

      if (catalog.minPlanTier) {
        const company = await prisma.company.findUnique({
          where: { id: companyId },
          select: { planTier: true },
        })
        if (!isPlanAtLeast(company?.planTier, catalog.minPlanTier)) {
          return NextResponse.json(
            {
              success: false,
              message: `${catalog.name} needs Standard or Premium. Upgrade to unlock.`,
            },
            { status: 403 }
          )
        }
      } else if (catalog.premiumOnly) {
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

    if (action === "disable") {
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

    if (action === "disconnect") {
      if (provider === "zapier") {
        await disconnectZapier(companyId, auth.tokenUser.userId)
      } else {
        await disconnectCompanyIntegration(companyId, provider, auth.tokenUser.userId)
      }
      await logAudit({
        companyId,
        userId: auth.tokenUser.userId,
        action: "integration_disconnect",
        entityType: "company",
        entityId: companyId,
        newValues: { provider },
      })
      return NextResponse.json({ success: true, message: `${catalog.name} disconnected` })
    }

    if (action === "test_sync" || action === "sync") {
      const result = await runIntegrationSync(companyId, provider)
      return NextResponse.json(
        { success: result.ok, message: result.message, data: result },
        { status: result.ok ? 200 : 400 }
      )
    }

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

    const sync = await runIntegrationSync(companyId, provider)
    if (!sync.ok) {
      return NextResponse.json(
        {
          success: false,
          message: `${catalog.name} saved, but sync failed: ${sync.message}`,
          data: sync,
        },
        { status: 400 }
      )
    }

    return NextResponse.json({
      success: true,
      message: `${catalog.name} connected. ${sync.message}`,
      data: sync,
    })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Could not update" },
      { status: 400 }
    )
  }
}
