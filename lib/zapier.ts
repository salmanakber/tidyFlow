import crypto from "crypto"
import prisma from "@/lib/prisma"
import {
  connectCompanyIntegration,
  disconnectCompanyIntegration,
  getIntegrationSecrets,
  isIntegrationConnected,
  mergeIntegrationSecrets,
} from "@/lib/company-integrations"
import { getApiOrigin } from "@/lib/domains"
import { TaskStatus } from "@prisma/client"

export const ZAPIER_EVENTS = ["job.created", "job.completed", "client.created", "invoice.created"] as const
export type ZapierEvent = (typeof ZAPIER_EVENTS)[number]

type ZapierHook = { id: string; event: ZapierEvent; targetUrl: string }

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex")
}

function indexKey(tokenHash: string) {
  return `zapier_key_${tokenHash}`
}

function newToken() {
  return `tfz_${crypto.randomBytes(24).toString("hex")}`
}

function parseHooks(raw?: string): ZapierHook[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as ZapierHook[]
    return Array.isArray(parsed) ? parsed.filter((h) => h?.id && h?.event && h?.targetUrl) : []
  } catch {
    return []
  }
}

export function zapierInboundUrl() {
  return `${getApiOrigin().replace(/\/+$/, "")}/api/zapier/inbound`
}

export function zapierApiBase() {
  return `${getApiOrigin().replace(/\/+$/, "")}/api/zapier`
}

export async function connectZapier(companyId: number, userId?: number) {
  const existing = await getIntegrationSecrets(companyId, "zapier")
  if (existing?.tokenHash) {
    await prisma.systemSetting.delete({ where: { key: indexKey(existing.tokenHash) } }).catch(() => null)
  }
  const token = newToken()
  const tokenHash = hashToken(token)
  await connectCompanyIntegration({
    companyId,
    provider: "zapier",
    secrets: {
      apiToken: token,
      tokenHash,
      hooks: existing?.hooks || "[]",
      ...(existing?.refreshToken ? { refreshToken: existing.refreshToken } : {}),
      ...(existing?.refreshHash ? { refreshHash: existing.refreshHash } : {}),
    },
    publicConfig: {
      tokenLast4: token.slice(-4),
      inboundUrl: zapierInboundUrl(),
      apiBase: zapierApiBase(),
    },
    userId,
  })
  await prisma.systemSetting.upsert({
    where: { key: indexKey(tokenHash) },
    create: {
      key: indexKey(tokenHash),
      value: String(companyId),
      category: "integrations",
      description: `Zapier token for company ${companyId}`,
    },
    update: { value: String(companyId), category: "integrations" },
  })
  return token
}

export async function disconnectZapier(companyId: number, userId?: number) {
  const secrets = await getIntegrationSecrets(companyId, "zapier")
  if (secrets?.tokenHash) {
    await prisma.systemSetting.delete({ where: { key: indexKey(secrets.tokenHash) } }).catch(() => null)
  }
  if (secrets?.refreshHash) {
    await prisma.systemSetting.delete({ where: { key: `zapier_oauth_refresh_${secrets.refreshHash}` } }).catch(() => null)
  }
  await disconnectCompanyIntegration(companyId, "zapier", userId)
}

export async function companyIdFromZapierRequest(request: Request): Promise<number | null> {
  const header = request.headers.get("authorization") || ""
  const bearer = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : ""
  const alt = request.headers.get("x-tidyflow-key") || ""
  const token = bearer || alt
  if (!token.startsWith("tfz_")) return null
  const row = await prisma.systemSetting.findUnique({ where: { key: indexKey(hashToken(token)) } })
  const companyId = Number(row?.value)
  if (!companyId) return null
  const connected = await isIntegrationConnected(companyId, "zapier")
  if (!connected) return null
  const secrets = await getIntegrationSecrets(companyId, "zapier")
  if (!secrets?.apiToken) return null
  const a = Buffer.from(secrets.apiToken)
  const b = Buffer.from(token)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  return companyId
}

export async function listZapierHooks(companyId: number) {
  const secrets = await getIntegrationSecrets(companyId, "zapier")
  return parseHooks(secrets?.hooks)
}

export async function subscribeZapierHook(companyId: number, event: string, targetUrl: string) {
  if (!ZAPIER_EVENTS.includes(event as ZapierEvent)) throw new Error("Unknown Zapier event")
  if (!/^https:\/\//i.test(targetUrl)) throw new Error("Webhook URL must be https")
  const hooks = await listZapierHooks(companyId)
  const hook: ZapierHook = {
    id: crypto.randomBytes(8).toString("hex"),
    event: event as ZapierEvent,
    targetUrl,
  }
  hooks.push(hook)
  await mergeIntegrationSecrets({
    companyId,
    provider: "zapier",
    secrets: { hooks: JSON.stringify(hooks) },
    publicConfig: { hookCount: hooks.length },
  })
  return hook
}

export async function unsubscribeZapierHook(companyId: number, hookId: string) {
  const hooks = (await listZapierHooks(companyId)).filter((h) => h.id !== hookId)
  await mergeIntegrationSecrets({
    companyId,
    provider: "zapier",
    secrets: { hooks: JSON.stringify(hooks) },
    publicConfig: { hookCount: hooks.length },
  })
}

export async function fireZapierEvent(companyId: number, event: ZapierEvent, payload: Record<string, unknown>) {
  try {
    const { isZapierEnabled } = await import("@/lib/zapier-feature")
    if (!(await isZapierEnabled())) return
    if (!(await isIntegrationConnected(companyId, "zapier"))) return
    const hooks = (await listZapierHooks(companyId)).filter((h) => h.event === event)
    await Promise.all(
      hooks.map((hook) =>
        fetch(hook.targetUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event, ...payload }),
          signal: AbortSignal.timeout(8000),
        }).catch(() => null)
      )
    )
  } catch {
    /* Zapier delivery must not block the product action */
  }
}

export function serializeJob(task: {
  id: number
  title: string
  status: string
  scheduledDate: Date | null
  completedAt: Date | null
  createdAt: Date
  property?: { address?: string | null; postcode?: string | null } | null
}) {
  return {
    id: task.id,
    title: task.title,
    status: task.status,
    property: [task.property?.address, task.property?.postcode].filter(Boolean).join(", "),
    scheduledDate: task.scheduledDate?.toISOString() || null,
    completedAt: task.completedAt?.toISOString() || null,
    createdAt: task.createdAt.toISOString(),
  }
}

export async function listZapierJobs(companyId: number, completedOnly = false) {
  const tasks = await prisma.task.findMany({
    where: {
      companyId,
      status: completedOnly
        ? { in: [TaskStatus.COMPLETED, TaskStatus.APPROVED] }
        : { not: TaskStatus.ARCHIVED },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
    include: { property: { select: { address: true, postcode: true } } },
  })
  return tasks.map(serializeJob)
}

export async function listZapierClients(companyId: number) {
  const clients = await prisma.client.findMany({
    where: { companyId, isActive: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  })
  return clients.map((c) => ({
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    createdAt: c.createdAt.toISOString(),
  }))
}

export async function listZapierProperties(companyId: number) {
  const properties = await prisma.property.findMany({
    where: { companyId, isActive: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 100,
  })
  return properties.map((p) => ({
    id: p.id,
    address: p.address,
    postcode: p.postcode,
    clientName: p.clientName,
  }))
}

export async function listZapierInvoices(companyId: number) {
  const invoices = await prisma.clientInvoice.findMany({
    where: { companyId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 50,
  })
  return invoices.map((inv) => ({
    id: inv.id,
    invoiceNumber: inv.invoiceNumber,
    clientName: inv.clientName,
    totalAmount: String(inv.totalAmount),
    currency: inv.currency,
    status: inv.status,
    createdAt: inv.createdAt.toISOString(),
  }))
}

export async function createZapierClient(companyId: number, body: Record<string, unknown>) {
  const name = String(body.name || "").trim()
  if (!name) throw new Error("Name required")
  const client = await prisma.client.create({
    data: {
      companyId,
      name,
      email: body.email ? String(body.email).trim() : null,
      phone: body.phone ? String(body.phone).trim() : null,
      notes: body.notes ? String(body.notes).trim() : null,
      source: "zapier",
    },
  })
  await fireZapierEvent(companyId, "client.created", {
    id: client.id,
    name: client.name,
    email: client.email,
    phone: client.phone,
  })
  return client
}

export async function createZapierJob(companyId: number, body: Record<string, unknown>) {
  const title = String(body.title || body.jobTitle || "").trim()
  if (!title) throw new Error("Title required")

  let propertyId = Number(body.propertyId || 0)
  if (!propertyId) {
    const address = String(body.property || body.address || "").trim()
    if (address) {
      const match = await prisma.property.findFirst({
        where: { companyId, address: { contains: address, mode: "insensitive" } },
        select: { id: true },
      })
      propertyId = match?.id || 0
    }
  }
  if (!propertyId) {
    const first = await prisma.property.findFirst({
      where: { companyId, isActive: true },
      orderBy: { id: "asc" },
      select: { id: true },
    })
    propertyId = first?.id || 0
  }
  if (!propertyId) throw new Error("Add a property in TidyFlow before creating jobs from Zapier")

  const scheduled = body.scheduledDate || body.date
  const task = await prisma.task.create({
    data: {
      companyId,
      propertyId,
      title,
      description: body.description ? String(body.description) : null,
      scheduledDate: scheduled ? new Date(String(scheduled)) : undefined,
      status: TaskStatus.DRAFT,
    },
    include: { property: { select: { address: true, postcode: true } } },
  })
  const payload = serializeJob(task)
  await fireZapierEvent(companyId, "job.created", payload)
  return payload
}
