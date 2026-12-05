/**
 * Unified company integrations registry.
 * Credentials stored encrypted in SystemSetting (no migration required).
 */
import prisma from "@/lib/prisma"
import { decryptSecret, encryptSecret } from "@/lib/integration-crypto"

export type IntegrationCategory =
  | "pms"
  | "messaging"
  | "accounting"
  | "calendar"
  | "access"
  | "ai"

export type IntegrationProvider =
  | "hostaway"
  | "guesty"
  | "lodgify"
  | "hospitable"
  | "whatsapp"
  | "twilio_sms"
  | "xero"
  | "freeagent"
  | "google_calendar"
  | "outlook_calendar"
  | "remotelock"
  | "igloohome"
  | "booking_ai"
  | "support_ai"

export type IntegrationStatus = "disconnected" | "connected" | "error" | "pending" | "disabled"

export type IntegrationRecord = {
  provider: IntegrationProvider
  category: IntegrationCategory
  status: IntegrationStatus
  label: string
  /** Soft switch — false when paused; credentials stay saved */
  enabled: boolean
  connectedAt?: string | null
  lastSyncAt?: string | null
  lastError?: string | null
  publicConfig?: Record<string, unknown>
  hasSecrets?: boolean
}

/** Plan limit key that gates this provider (if any). */
export type IntegrationPlanGate = "whatsappEnabled" | "twilioSmsEnabled" | null

export type IntegrationCatalogItem = {
  provider: IntegrationProvider
  category: IntegrationCategory
  name: string
  description: string
  fields: Array<{ key: string; label: string; secret?: boolean; placeholder?: string; help?: string }>
  premiumOnly?: boolean
  /** Shown in connect drawer — product setup, not marketing fluff */
  setupSteps?: string[]
  docsUrl?: string
  webhookPath?: string
  requiresPlatformAi?: boolean
  planGate?: IntegrationPlanGate
  oauth?: boolean
}

export const INTEGRATION_CATALOG: IntegrationCatalogItem[] = [
  {
    provider: "hostaway",
    category: "pms",
    name: "Hostaway",
    description: "Sync short-term rental properties and reservations into TidyFlow jobs.",
    docsUrl: "https://api.hostaway.com/documentation",
    setupSteps: [
      "In Hostaway → Settings → API, create an API key for TidyFlow.",
      "Copy Account ID and API key into the fields below.",
      "Save, then run Test to verify credentials.",
    ],
    fields: [
      { key: "accountId", label: "Account ID", placeholder: "Hostaway account id" },
      { key: "apiKey", label: "API key", secret: true, help: "From Hostaway API settings" },
    ],
  },
  {
    provider: "guesty",
    category: "pms",
    name: "Guesty",
    description: "Import listings and turnover windows from Guesty.",
    docsUrl: "https://open-api-docs.guesty.com/",
    setupSteps: [
      "Create an Open API application in Guesty.",
      "Paste Client ID and Client secret below.",
      "Test connection after saving.",
    ],
    fields: [
      { key: "clientId", label: "Client ID" },
      { key: "clientSecret", label: "Client secret", secret: true },
    ],
  },
  {
    provider: "lodgify",
    category: "pms",
    name: "Lodgify",
    description: "Pull property calendars and bookings from Lodgify.",
    docsUrl: "https://docs.lodgify.com/",
    setupSteps: ["Generate an API key in Lodgify → Settings → Public API.", "Paste it below and connect."],
    fields: [{ key: "apiKey", label: "API key", secret: true }],
  },
  {
    provider: "hospitable",
    category: "pms",
    name: "Hospitable",
    description: "Connect Hospitable properties and cleaning schedules.",
    docsUrl: "https://developers.hospitable.com/",
    setupSteps: ["Create an API key in Hospitable developer settings.", "Paste below and connect."],
    fields: [{ key: "apiKey", label: "API key", secret: true }],
  },
  {
    provider: "whatsapp",
    category: "messaging",
    name: "WhatsApp Business",
    description: "Send job updates, invoices, and review requests via WhatsApp Cloud API.",
    docsUrl: "https://developers.facebook.com/docs/whatsapp/cloud-api",
    planGate: "whatsappEnabled",
    setupSteps: [
      "Confirm your plan includes WhatsApp (Premium by default — toggle in Subscription Plans).",
      "In Meta Business Suite, open your WhatsApp Cloud API app.",
      "Copy Phone number ID, Business account ID, and a permanent access token.",
      "Paste below, Connect, then use Enable/Disable to control outbound without deleting keys.",
    ],
    fields: [
      {
        key: "phoneNumberId",
        label: "Phone number ID",
        help: "Meta WhatsApp → API setup → Phone number ID",
      },
      { key: "businessAccountId", label: "Business account ID" },
      { key: "accessToken", label: "Access token", secret: true },
    ],
  },
  {
    provider: "twilio_sms",
    category: "messaging",
    name: "Twilio SMS",
    description: "Company SMS for job alerts, ETAs, and support auto-replies.",
    docsUrl: "https://console.twilio.com/",
    webhookPath: "/api/webhooks/twilio-sms",
    planGate: "twilioSmsEnabled",
    setupSteps: [
      "Confirm your plan includes Twilio SMS (Standard+ by default).",
      "In Twilio Console, copy Account SID, Auth Token, and a From number.",
      "Paste credentials below and Connect.",
      "Set the number’s Messaging webhook (HTTP POST) to the webhook URL shown after connect.",
      "Use Enable/Disable anytime without re-entering credentials.",
    ],
    fields: [
      { key: "accountSid", label: "Account SID", help: "Twilio Console dashboard" },
      { key: "authToken", label: "Auth token", secret: true },
      { key: "fromNumber", label: "From number", placeholder: "+44…", help: "E.164 format" },
    ],
  },
  {
    provider: "xero",
    category: "accounting",
    name: "Xero",
    description: "Sync client invoices and payments to Xero (UK/EU accounting).",
    docsUrl: "https://developer.xero.com/",
    oauth: true,
    setupSteps: [
      "Prefer Connect with Xero (OAuth) when platform Xero app credentials are configured.",
      "Or paste Client ID / Client secret / Tenant ID manually.",
      "After connect, run Sync to verify.",
    ],
    fields: [
      { key: "clientId", label: "Client ID (manual)" },
      { key: "clientSecret", label: "Client secret (manual)", secret: true },
      { key: "tenantId", label: "Tenant ID (optional)" },
    ],
  },
  {
    provider: "freeagent",
    category: "accounting",
    name: "FreeAgent",
    description: "Push invoices to FreeAgent for UK freelancers and small firms.",
    docsUrl: "https://dev.freeagent.com/",
    setupSteps: ["Register a FreeAgent API app.", "Paste Client ID and Client secret, then Connect."],
    fields: [
      { key: "clientId", label: "Client ID" },
      { key: "clientSecret", label: "Client secret", secret: true },
    ],
  },
  {
    provider: "google_calendar",
    category: "calendar",
    name: "Google Calendar",
    description: "Push assigned jobs to a Google Calendar for owners and managers.",
    docsUrl: "https://console.cloud.google.com/",
    oauth: true,
    setupSteps: [
      "Prefer Connect with Google (OAuth) when platform Google OAuth is configured.",
      "Or paste Calendar ID + refresh token manually.",
    ],
    fields: [
      { key: "calendarId", label: "Calendar ID", placeholder: "primary or calendar email" },
      { key: "refreshToken", label: "OAuth refresh token (manual)", secret: true },
    ],
  },
  {
    provider: "outlook_calendar",
    category: "calendar",
    name: "Outlook Calendar",
    description: "Sync rota assignments to Microsoft Outlook / Microsoft 365.",
    docsUrl: "https://portal.azure.com/",
    setupSteps: [
      "Register an app in Microsoft Entra ID with Calendars.ReadWrite.",
      "Copy Directory (tenant) ID, Application ID, and a client secret.",
      "Paste below and Connect.",
    ],
    fields: [
      { key: "tenantId", label: "Directory (tenant) ID" },
      { key: "clientId", label: "Application (client) ID" },
      { key: "clientSecret", label: "Client secret", secret: true },
    ],
  },
  {
    provider: "remotelock",
    category: "access",
    name: "RemoteLock",
    description: "Issue temporary door codes per job; revoke when the clean completes.",
    docsUrl: "https://developer.remotelock.com/",
    setupSteps: [
      "Create a RemoteLock OAuth application (client credentials).",
      "Paste Client ID / Client secret.",
      "Optional: set a default device ID so cleaners get a PIN on each assigned job.",
    ],
    fields: [
      { key: "clientId", label: "Client ID" },
      { key: "clientSecret", label: "Client secret", secret: true },
      {
        key: "defaultDeviceId",
        label: "Default device ID (optional)",
        help: "Used when a property has no lock mapped yet",
      },
    ],
  },
  {
    provider: "igloohome",
    category: "access",
    name: "Igloohome",
    description: "Generate Igloohome PIN codes for property access on assignment.",
    docsUrl: "https://www.igloohome.co/",
    setupSteps: [
      "Generate an Igloohome API key from your partner dashboard.",
      "Paste API key and optional default lock ID.",
      "Cleaners reveal the PIN on the job in the mobile app.",
    ],
    fields: [
      { key: "apiKey", label: "API key", secret: true },
      { key: "defaultLockId", label: "Default lock ID (optional)" },
    ],
  },
  {
    provider: "booking_ai",
    category: "ai",
    name: "Booking assistant",
    description: "Natural-language booking on your public page: quote + available slots.",
    fields: [],
    premiumOnly: true,
    requiresPlatformAi: true,
    setupSteps: [
      "Ensure TidyFlow AI keys are configured (platform Admin → TidyFlow AI).",
      "Enable this toggle for your company.",
      "Clients see the assistant on your public booking page automatically.",
    ],
  },
  {
    provider: "support_ai",
    category: "ai",
    name: "Client support auto-replies",
    description: "Auto answers for cleaner ETA, reschedule, and review recovery via SMS/WhatsApp.",
    fields: [],
    premiumOnly: true,
    requiresPlatformAi: true,
    webhookPath: "/api/webhooks/twilio-sms",
    setupSteps: [
      "Ensure TidyFlow AI keys are configured (platform Admin → TidyFlow AI).",
      "Connect Twilio SMS (or WhatsApp) with credentials above.",
      "Enable this feature, then set Twilio inbound webhook to the URL shown on this page.",
      "Use Auto-reply studio to draft/send a test before going live.",
    ],
  },
]

function settingKey(companyId: number, provider: IntegrationProvider) {
  return `company_integration_${companyId}_${provider}`
}

type StoredPayload = {
  status: IntegrationStatus
  connectedAt?: string | null
  lastSyncAt?: string | null
  lastError?: string | null
  publicConfig?: Record<string, unknown>
  secretsEnc?: string | null
}

async function readStored(
  companyId: number,
  provider: IntegrationProvider
): Promise<StoredPayload | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: settingKey(companyId, provider) },
  })
  if (!row?.value) return null
  try {
    return JSON.parse(row.value) as StoredPayload
  } catch {
    return null
  }
}

async function writeStored(
  companyId: number,
  provider: IntegrationProvider,
  payload: StoredPayload,
  userId?: number
) {
  const value = JSON.stringify(payload)
  await prisma.systemSetting.upsert({
    where: { key: settingKey(companyId, provider) },
    create: {
      key: settingKey(companyId, provider),
      value,
      category: "integrations",
      description: `Company ${companyId} · ${provider}`,
      updatedBy: userId || null,
    },
    update: {
      value,
      category: "integrations",
      updatedBy: userId || null,
    },
  })
}

function deriveStatus(stored: StoredPayload | null): IntegrationStatus {
  if (!stored) return "disconnected"
  if (stored.status === "connected" && stored.publicConfig?.enabled === false) return "disabled"
  return stored.status || "disconnected"
}

export async function listCompanyIntegrations(companyId: number): Promise<IntegrationRecord[]> {
  return Promise.all(
    INTEGRATION_CATALOG.map(async (item) => {
      const stored = await readStored(companyId, item.provider)
      const status = deriveStatus(stored)
      return {
        provider: item.provider,
        category: item.category,
        label: item.name,
        status,
        enabled: status === "connected",
        connectedAt: stored?.connectedAt || null,
        lastSyncAt: stored?.lastSyncAt || null,
        lastError: stored?.lastError || null,
        publicConfig: stored?.publicConfig || {},
        hasSecrets: !!stored?.secretsEnc,
      } satisfies IntegrationRecord
    })
  )
}

export async function connectCompanyIntegration(opts: {
  companyId: number
  provider: IntegrationProvider
  secrets?: Record<string, string>
  publicConfig?: Record<string, unknown>
  userId?: number
}) {
  const catalog = INTEGRATION_CATALOG.find((c) => c.provider === opts.provider)
  if (!catalog) throw new Error("Unknown integration")

  const existing = await readStored(opts.companyId, opts.provider)
  let secretsEnc = existing?.secretsEnc || null
  if (opts.secrets && Object.keys(opts.secrets).length > 0) {
    const cleaned: Record<string, string> = {}
    for (const [k, v] of Object.entries(opts.secrets)) {
      if (v != null && String(v).trim()) cleaned[k] = String(v).trim()
    }
    if (Object.keys(cleaned).length) {
      secretsEnc = encryptSecret(JSON.stringify(cleaned))
    }
  }

  // AI toggles may connect with no secrets
  if (catalog.fields.some((f) => f.secret) && !secretsEnc && catalog.fields.length > 0) {
    throw new Error("Credentials are required to connect this integration")
  }

  await writeStored(
    opts.companyId,
    opts.provider,
    {
      status: "connected",
      connectedAt: existing?.connectedAt || new Date().toISOString(),
      lastSyncAt: new Date().toISOString(),
      lastError: null,
      publicConfig: {
        ...(existing?.publicConfig || {}),
        ...(opts.publicConfig || {}),
        enabled: true,
      },
      secretsEnc,
    },
    opts.userId
  )
}

/** Soft enable/disable — keeps encrypted credentials. */
export async function setCompanyIntegrationEnabled(opts: {
  companyId: number
  provider: IntegrationProvider
  enabled: boolean
  userId?: number
}) {
  const catalog = INTEGRATION_CATALOG.find((c) => c.provider === opts.provider)
  if (!catalog) throw new Error("Unknown integration")

  const existing = await readStored(opts.companyId, opts.provider)

  // Feature toggles with no credential fields (Booking AI / Support AI)
  if (!existing && catalog.fields.length === 0) {
    if (!opts.enabled) throw new Error("Nothing to disable — connect/enable first")
    await connectCompanyIntegration({
      companyId: opts.companyId,
      provider: opts.provider,
      userId: opts.userId,
    })
    return
  }

  if (!existing) {
    throw new Error("Save credentials first, then you can enable or disable this channel")
  }

  // Messaging: require secrets before enable
  if (
    opts.enabled &&
    catalog.fields.some((f) => f.secret) &&
    !existing.secretsEnc &&
    catalog.fields.length > 0
  ) {
    throw new Error("Credentials are required before enabling")
  }

  await writeStored(
    opts.companyId,
    opts.provider,
    {
      ...existing,
      status: "connected",
      lastError: null,
      publicConfig: { ...(existing.publicConfig || {}), enabled: opts.enabled },
    },
    opts.userId
  )
}

export async function disconnectCompanyIntegration(
  companyId: number,
  provider: IntegrationProvider,
  userId?: number
) {
  await prisma.systemSetting
    .delete({ where: { key: settingKey(companyId, provider) } })
    .catch(async () => {
      await writeStored(
        companyId,
        provider,
        { status: "disconnected", connectedAt: null, secretsEnc: null, publicConfig: {} },
        userId
      )
    })
}

export async function getIntegrationSecrets(
  companyId: number,
  provider: IntegrationProvider
): Promise<Record<string, string> | null> {
  const stored = await readStored(companyId, provider)
  if (!stored?.secretsEnc) return null
  try {
    return JSON.parse(decryptSecret(stored.secretsEnc)) as Record<string, string>
  } catch {
    return null
  }
}

export async function isIntegrationConnected(
  companyId: number,
  provider: IntegrationProvider
): Promise<boolean> {
  const stored = await readStored(companyId, provider)
  if (!stored || stored.status !== "connected") return false
  if (stored.publicConfig?.enabled === false) return false
  return true
}

export async function markIntegrationSync(
  companyId: number,
  provider: IntegrationProvider,
  opts: { ok: boolean; error?: string; publicConfig?: Record<string, unknown> }
) {
  const existing = await readStored(companyId, provider)
  if (!existing || existing.status !== "connected") return
  await writeStored(companyId, provider, {
    ...existing,
    lastSyncAt: new Date().toISOString(),
    lastError: opts.ok ? null : opts.error || "Sync failed",
    status: opts.ok ? "connected" : "error",
    publicConfig: { ...(existing.publicConfig || {}), ...(opts.publicConfig || {}) },
  })
}
