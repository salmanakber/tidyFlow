import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import {
  INTEGRATION_CATALOG,
  connectCompanyIntegration,
  disconnectCompanyIntegration,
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
import { getPublicWebOrigin } from "@/lib/domains"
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
  const [connections, limits, aiConfig] = await Promise.all([
    listCompanyIntegrations(companyId),
    getPlanLimits(company?.planTier),
    getAIConfig(companyId),
  ])

  const origin = getPublicWebOrigin().replace(/\/+$/, "")
  const aiReady = isAIEnabled(aiConfig) && hasAIProviderKeys(aiConfig)

  return NextResponse.json({
    success: true,
    data: {
      catalog: INTEGRATION_CATALOG.map((c) => {
        const planAllowed =
          c.planGate === "whatsappEnabled"
            ? !!limits.whatsappEnabled
            : c.planGate === "twilioSmsEnabled"
              ? !!limits.twilioSmsEnabled
              : true
        return {
          provider: c.provider,
          category: c.category,
          name: c.name,
          description: c.description,
          fields: c.fields.map((f) => ({
            key: f.key,
            label: f.label,
            secret: !!f.secret,
            placeholder: f.placeholder || "",
            help: f.help || "",
          })),
          premiumOnly: !!c.premiumOnly,
          setupSteps: c.setupSteps || [],
          docsUrl: c.docsUrl || null,
          webhookPath: c.webhookPath || null,
          webhookUrl: c.webhookPath ? `${origin}${c.webhookPath}` : null,
          requiresPlatformAi: !!c.requiresPlatformAi,
          planGate: c.planGate || null,
          planAllowed,
          oauth: !!c.oauth,
          oauthAvailable:
            c.provider === "xero"
              ? isXeroOAuthConfigured()
              : c.provider === "google_calendar"
                ? isGoogleCalendarOAuthConfigured()
                : false,
        }
      }),
      connections,
      prerequisites: {
        aiReady,
        aiEnabled: isAIEnabled(aiConfig),
        hasProviderKeys: hasAIProviderKeys(aiConfig),
        aiAdminPath: "/admin/ai",
        twilioWebhookUrl: `${origin}/api/webhooks/twilio-sms`,
      },
      plan: {
        tier: limits.tier,
        aiSupplyForecast: limits.aiSupplyForecast,
        quickbooksEnabled: limits.quickbooksEnabled,
        aiInsights: limits.aiInsights,
        whatsappEnabled: limits.whatsappEnabled,
        twilioSmsEnabled: limits.twilioSmsEnabled,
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

  try {
    if (action === "disconnect") {
      await disconnectCompanyIntegration(companyId, provider, auth.tokenUser.userId)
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

    if (action === "enable" || action === "disable") {
      const plan = await assertMessagingPlan(companyId, provider)
      if (action === "enable" && !plan.allowed) {
        return NextResponse.json({ success: false, message: plan.message }, { status: 403 })
      }
      await setCompanyIntegrationEnabled({
        companyId,
        provider,
        enabled: action === "enable",
        userId: auth.tokenUser.userId,
      })
      await logAudit({
        companyId,
        userId: auth.tokenUser.userId,
        action: action === "enable" ? "integration_enable" : "integration_disable",
        entityType: "company",
        entityId: companyId,
        newValues: { provider },
      })
      return NextResponse.json({
        success: true,
        message:
          action === "enable" ? `${catalog.name} enabled` : `${catalog.name} disabled (credentials kept)`,
      })
    }

    if (action === "oauth_start") {
      const redirect = String(body.redirect || "")
      if (provider === "xero") {
        if (!isXeroOAuthConfigured()) {
          return NextResponse.json(
            {
              success: false,
              message:
                "Xero OAuth is not configured on the server. Set XERO_CLIENT_ID and XERO_CLIENT_SECRET, or paste credentials manually.",
            },
            { status: 503 }
          )
        }
        const { url } = buildXeroAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url } })
      }
      if (provider === "google_calendar") {
        if (!isGoogleCalendarOAuthConfigured()) {
          return NextResponse.json(
            {
              success: false,
              message:
                "Google Calendar OAuth is not configured. Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, or paste a refresh token manually.",
            },
            { status: 503 }
          )
        }
        const { url } = buildGoogleCalendarAuthUrl({
          companyId,
          userId: auth.tokenUser.userId,
          redirect,
        })
        return NextResponse.json({ success: true, data: { url } })
      }
      return NextResponse.json({ success: false, message: "OAuth not available for this provider" }, { status: 400 })
    }

    if (action === "test_sync" || action === "sync") {
      const result = await runIntegrationSync(companyId, provider)
      return NextResponse.json({
        success: result.ok,
        message: result.message,
        data: result,
      }, { status: result.ok ? 200 : 400 })
    }

    // connect
    const plan = await assertMessagingPlan(companyId, provider)
    if (!plan.allowed) {
      return NextResponse.json({ success: false, message: plan.message }, { status: 403 })
    }

    await connectCompanyIntegration({
      companyId,
      provider,
      secrets: body.secrets || {},
      publicConfig: body.publicConfig || {},
      userId: auth.tokenUser.userId,
    })

    await logAudit({
      companyId,
      userId: auth.tokenUser.userId,
      action: "integration_connect",
      entityType: "company",
      entityId: companyId,
      newValues: { provider },
    })

    // Auto-run Hostaway import after connect
    if (provider === "hostaway") {
      const sync = await runIntegrationSync(companyId, provider)
      return NextResponse.json({
        success: true,
        message: sync.ok
          ? `${catalog.name} connected. ${sync.message}`
          : `${catalog.name} connected, but sync failed: ${sync.message}`,
      })
    }

    return NextResponse.json({ success: true, message: `${catalog.name} connected` })
  } catch (e: any) {
    return NextResponse.json(
      { success: false, message: e?.message || "Could not update integration" },
      { status: 400 }
    )
  }
}
