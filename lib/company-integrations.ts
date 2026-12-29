/**
 * Unified company integrations registry.
 * Credentials stored encrypted in SystemSetting (no migration required).
 */
import prisma from "@/lib/prisma"
import { decryptSecret, encryptSecret } from "@/lib/integration-crypto"

/** Igloohome stays in the catalog and code, but is hidden until this flag is enabled. */
export const IGLOOHOME_ENABLED = false

export type IntegrationCategory =
  | "pms"
  | "messaging"
  | "accounting"
  | "payroll"
  | "calendar"
  | "access"
  | "ai"
  | "automation"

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
  | "airbnb"
  | "vacation_rental_calendar"
  | "gusto"
  | "remotelock"
  | "igloohome"
  | "booking_ai"
  | "support_ai"
  | "zapier"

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
  /** Minimum plan to connect (shown locked below this tier) */
  minPlanTier?: "STANDARD" | "PREMIUM"
  /** Shown in connect drawer — product setup, not marketing fluff */
  setupSteps?: string[]
  docsUrl?: string
  webhookPath?: string
  requiresPlatformAi?: boolean
  planGate?: IntegrationPlanGate
  oauth?: boolean
  /** Platform Admin configures API keys; company only enables the feature */
  platformManaged?: boolean
  /** Hide from company owner catalog (admin/platform only infrastructure) */
  ownerVisible?: boolean
}

export const INTEGRATION_CATALOG: IntegrationCatalogItem[] = [
  {
    provider: "hostaway",
    category: "pms",
    name: "Hostaway",
    description: "Sync short-term rental properties and reservations into TidyFlow jobs.",
    docsUrl: "https://api.hostaway.com/documentation",
    ownerVisible: false,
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
    description: "Import Guesty listings and create checkout turnover jobs with the Guesty mark.",
    docsUrl: "https://open-api-docs.guesty.com/",
    ownerVisible: true,
    setupSteps: [
      "In Guesty, open Integrations → Developer tools → OAuth applications and create an Open API app.",
      "Paste the Client ID and Client secret below.",
      "Save and sync to import listings and upcoming checkout jobs.",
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
    name: "WhatsApp",
    description: "Send job updates and client messages on WhatsApp.",
    planGate: "whatsappEnabled",
    platformManaged: true,
    ownerVisible: true,
    setupSteps: ["Turn on to send client messages via WhatsApp on your plan."],
    fields: [],
  },
  {
    provider: "twilio_sms",
    category: "messaging",
    name: "SMS",
    description: "Text clients for job alerts, ETAs, and support replies.",
    planGate: "twilioSmsEnabled",
    platformManaged: true,
    ownerVisible: true,
    setupSteps: ["Turn on to text clients from TidyFlow on your plan."],
    fields: [],
  },
  {
    provider: "xero",
    category: "accounting",
    name: "Xero",
    description: "Sync client invoices and payments to Xero (UK/EU accounting).",
    docsUrl: "https://developer.xero.com/",
    oauth: true,
    platformManaged: true,
    ownerVisible: true,
    minPlanTier: "STANDARD",
    setupSteps: ["Connect your Xero organisation with one click — no API keys to enter."],
    fields: [],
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
    description:
      "Scheduled jobs are added, updated, and removed on Google Calendar when you create, reschedule, or cancel them.",
    docsUrl: "https://console.cloud.google.com/",
    oauth: true,
    platformManaged: true,
    ownerVisible: true,
    setupSteps: [
      "Connect Google Calendar with one click — no API keys to enter.",
      "Jobs with a scheduled time sync to the primary calendar automatically. Cancelling or clearing the date removes the event.",
      "Client booking requests are not synced until they become a job.",
    ],
    fields: [],
  },
  {
    provider: "airbnb",
    category: "calendar",
    name: "Airbnb",
    description: "Import Airbnb stays from the listing calendar so turnover jobs appear with the Airbnb mark.",
    ownerVisible: true,
    setupSteps: [
      "Airbnb does not offer a public host login API, so TidyFlow onboards from the listing calendar.",
      "In Airbnb, open the listing calendar and copy the iCal export link.",
      "Paste the calendar URL below and connect. Turnover jobs are scheduled on checkout.",
      "For extra Airbnb automations, connect Zapier and send new stays into TidyFlow.",
    ],
    fields: [{ key: "icalUrl", label: "Airbnb calendar URL", secret: true, placeholder: "https://www.airbnb.com/calendar/ical/..." }],
  },
  {
    provider: "vacation_rental_calendar",
    category: "calendar",
    name: "Vacation rental calendar",
    description: "Import stays from any vacation-rental iCal feed (VRBO, Booking.com, or a shared occupancy calendar).",
    ownerVisible: true,
    setupSteps: [
      "Copy the iCal / calendar export URL from the rental platform.",
      "Paste it below and connect.",
      "Run Sync to place occupancy jobs on the board.",
    ],
    fields: [{ key: "icalUrl", label: "Calendar URL", secret: true, placeholder: "https://..." }],
  },
  {
    provider: "gusto",
    category: "payroll",
    name: "Gusto",
    description: "Connect Gusto so payroll, contractor pay, and employee records stay aligned with TidyFlow payroll.",
    docsUrl: "https://docs.gusto.com/",
    ownerVisible: true,
    setupSteps: [
      "Click Connect Gusto and sign in with a Gusto company admin account.",
      "Approve TidyFlow in Gusto. You do not need to paste an API token.",
      "If OAuth is not enabled yet, paste a Gusto company API token.",
      "Company UUID is optional if the token is company-scoped.",
      "Save and sync to verify the connection.",
    ],
    fields: [
      { key: "apiToken", label: "API token", secret: true },
      { key: "companyUuid", label: "Company UUID" },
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
    ownerVisible: IGLOOHOME_ENABLED,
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
    description: "Clients describe what they need on your booking page — we suggest the right service.",
    fields: [],
    premiumOnly: false,
    minPlanTier: "STANDARD",
    requiresPlatformAi: true,
    platformManaged: true,
    ownerVisible: true,
    setupSteps: ["Turn on to show the booking assistant on your public booking page."],
  },
  {
    provider: "support_ai",
    category: "ai",
    name: "Client support auto-replies",
    description: "Auto answers for cleaner ETA, reschedule, and review follow-ups.",
    fields: [],
    premiumOnly: true,
    requiresPlatformAi: true,
    platformManaged: true,
    ownerVisible: true,
    setupSteps: ["Turn on automatic replies when clients text about their booking."],
  },
  {
    provider: "zapier",
    category: "automation",
    name: "Zapier",
    description:
      "Connect Zapier to send TidyFlow jobs, clients, and invoices into thousands of apps, including Airbnb and Gusto workflows.",
    docsUrl: "https://zapier.com/apps",
    ownerVisible: true,
    setupSteps: [
      "Click Connect Zapier. TidyFlow opens the Zapier invite for the TidyFlow app.",
      "Accept the invite, then create a Zap and choose TidyFlow as the app.",
      "Sign in with your TidyFlow owner account and tap Allow. The Integrations card turns Connected after that.",
      "Use Zapier for Airbnb, Gusto, Slack, and other apps that TidyFlow does not connect natively.",
    ],
    fields: [],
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
  if (stored.publicConfig?.enabled === false) return "disabled"
  // Treat last-sync "error" as still connected so the UI matches OAuth reality.
  if (stored.status === "error") return "connected"
  return stored.status || "disconnected"
}

export async function markIntegrationPending(opts: {
  companyId: number
  provider: IntegrationProvider
  userId?: number
}) {
  const existing = await readStored(opts.companyId, opts.provider)
  if (existing?.status === "connected" || existing?.status === "error") return
  await writeStored(
    opts.companyId,
    opts.provider,
    {
      status: "pending",
      connectedAt: existing?.connectedAt || null,
      lastSyncAt: existing?.lastSyncAt || null,
      lastError: null,
      publicConfig: { ...(existing?.publicConfig || {}), enabled: true },
      secretsEnc: existing?.secretsEnc || null,
    },
    opts.userId
  )
}

export async function listCompanyIntegrations(companyId: number): Promise<IntegrationRecord[]> {
  return Promise.all(
    INTEGRATION_CATALOG.filter((item) => item.provider !== "igloohome" || IGLOOHOME_ENABLED).map(async (item) => {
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
  if (opts.provider === "igloohome" && !IGLOOHOME_ENABLED) {
    throw new Error("Igloohome is disabled")
  }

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
  if (opts.provider === "igloohome" && !IGLOOHOME_ENABLED) {
    throw new Error("Igloohome is disabled")
  }

  const existing = await readStored(opts.companyId, opts.provider)

  // Platform-managed / empty-field toggles — no company credentials
  if (!existing && (catalog.fields.length === 0 || catalog.platformManaged)) {
    if (!opts.enabled) return
    await connectCompanyIntegration({
      companyId: opts.companyId,
      provider: opts.provider,
      userId: opts.userId,
    })
    return
  }

  if (!existing) {
    throw new Error("Not available")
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

/** Merge secret keys on an existing connection (token refresh). Does not clear other secrets. */
export async function mergeIntegrationSecrets(opts: {
  companyId: number
  provider: IntegrationProvider
  secrets: Record<string, string>
  publicConfig?: Record<string, unknown>
}) {
  const existing = await readStored(opts.companyId, opts.provider)
  if (!existing || existing.status === "disconnected") {
    throw new Error("Integration is not connected")
  }

  let current: Record<string, string> = {}
  if (existing.secretsEnc) {
    try {
      current = JSON.parse(decryptSecret(existing.secretsEnc)) as Record<string, string>
    } catch {
      throw new Error("Stored integration credentials could not be read. Reconnect from Integrations.")
    }
  }

  const merged: Record<string, string> = { ...current }
  for (const [key, value] of Object.entries(opts.secrets)) {
    if (value != null && String(value).length) merged[key] = String(value)
  }

  await writeStored(opts.companyId, opts.provider, {
    ...existing,
    status: existing.status === "error" ? "connected" : existing.status,
    lastError: null,
    secretsEnc: encryptSecret(JSON.stringify(merged)),
    publicConfig: {
      ...(existing.publicConfig || {}),
      ...(opts.publicConfig || {}),
    },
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
  // "error" means last sync failed — OAuth is still linked; keep auto-sync alive.
  if (!stored || (stored.status !== "connected" && stored.status !== "error")) return false
  if (stored.publicConfig?.enabled === false) return false
  return true
}

export async function markIntegrationSync(
  companyId: number,
  provider: IntegrationProvider,
  opts: { ok: boolean; error?: string; publicConfig?: Record<string, unknown> }
) {
  const existing = await readStored(companyId, provider)
  if (!existing) return
  if (existing.status === "disconnected" || existing.status === "disabled") return
  await writeStored(companyId, provider, {
    ...existing,
    lastSyncAt: new Date().toISOString(),
    lastError: opts.ok ? null : opts.error || "Sync failed",
    // Stay connected on sync failure so new jobs keep pushing; lastError surfaces in UI.
    status: "connected",
    publicConfig: { ...(existing.publicConfig || {}), ...(opts.publicConfig || {}) },
  })
}
