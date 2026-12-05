import { NextRequest, NextResponse } from "next/server"
import { UserRole } from "@prisma/client"
import prisma from "@/lib/prisma"
import { requireAuth, resolveCompanyIdAsync, isManagerPlusRole } from "@/lib/rbac"
import { getAIConfig, isAIEnabled, hasAIProviderKeys, aiChat, parseJSONResponse } from "@/lib/ai"
import { isIntegrationConnected } from "@/lib/company-integrations"
import { requireAIFeature, logAIUsage } from "@/lib/subscription"
import { sendCompanySMS } from "@/lib/company-sms"
import { logAudit } from "@/lib/audit"

export const dynamic = "force-dynamic"

/**
 * Client support auto-replies — draft (and optionally send) answers for
 * ETA, reschedule, and review recovery using live job context.
 */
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

  const enabled = await isIntegrationConnected(companyId, "support_ai")
  if (!enabled) {
    return NextResponse.json(
      {
        success: false,
        message: "Enable Client support auto-replies under Integrations first.",
        code: "SUPPORT_AI_OFF",
      },
      { status: 403 }
    )
  }

  const gate = await requireAIFeature(companyId, "insights")
  if (!gate.allowed) {
    return NextResponse.json({ success: false, message: gate.message }, { status: 403 })
  }

  const body = await request.json().catch(() => ({}))
  const message = String(body.message || "").trim().slice(0, 800)
  const clientPhone = String(body.clientPhone || "").trim()
  const clientName = String(body.clientName || "").trim()
  const send = !!body.send

  if (message.length < 2) {
    return NextResponse.json({ success: false, message: "Message required" }, { status: 400 })
  }

  const aiConfig = await getAIConfig(companyId)
  if (!isAIEnabled(aiConfig) || !hasAIProviderKeys(aiConfig)) {
    return NextResponse.json(
      { success: false, message: "AI is not configured for this company." },
      { status: 503 }
    )
  }

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { name: true },
  })

  const now = new Date()
  const horizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)

  const phoneDigits = clientPhone.replace(/\D/g, "").slice(-10)
  const tasks = await prisma.task.findMany({
    where: {
      companyId,
      scheduledDate: { gte: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000), lte: horizon },
      status: { in: ["PLANNED", "ASSIGNED", "IN_PROGRESS", "RESERVED", "AWAITING"] },
      ...(phoneDigits
        ? {
            OR: [
              { property: { clientPhone: { contains: phoneDigits } } },
              { property: { client: { phone: { contains: phoneDigits } } } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      title: true,
      status: true,
      scheduledDate: true,
      property: {
        select: {
          address: true,
          clientName: true,
          clientPhone: true,
        },
      },
      taskAssignments: {
        select: {
          user: { select: { firstName: true, lastName: true } },
          startedAt: true,
        },
        take: 3,
      },
    },
    orderBy: { scheduledDate: "asc" },
    take: phoneDigits ? 8 : 12,
  })

  const contextLines = tasks
    .map((t) => {
      const when = t.scheduledDate ? new Date(t.scheduledDate).toISOString() : "unscheduled"
      const cleaners = t.taskAssignments
        .map((a) => [a.user.firstName, a.user.lastName].filter(Boolean).join(" ") || "cleaner")
        .join(", ")
      return `- #${t.id} ${t.title} @ ${t.property?.address || "?"} · ${when} · ${t.status} · team: ${cleaners || "unassigned"} · client: ${t.property?.clientName || "?"}`
    })
    .join("\n")

  const result = await aiChat(
    [
      {
        role: "system",
        content: `You are the client-facing support assistant for ${company?.name || "a cleaning company"}.
Tone: warm, concise, professional SMS/WhatsApp style (max ~320 chars for replyText).
Never invent job times that contradict context. If unsure, ask one clarifying question.
Intent taxonomy: eta | reschedule | cancel | complaint | review | billing | other
Return ONLY JSON:
{"intent":"...","replyText":"...","confidence":0-1,"suggestedActions":["..."],"matchedTaskId":number|null,"needsHuman":boolean}`,
      },
      {
        role: "user",
        content: `Client name: ${clientName || "unknown"}
Client phone: ${clientPhone || "unknown"}
Inbound message:
"""
${message}
"""

Upcoming / recent jobs:
${contextLines || "(no matching jobs in the next 14 days)"}`,
      },
    ],
    { companyId, jsonMode: true, temperature: 0.25, maxTokens: 500 }
  )

  const parsed = parseJSONResponse<{
    intent?: string
    replyText?: string
    confidence?: number
    suggestedActions?: string[]
    matchedTaskId?: number | null
    needsHuman?: boolean
  }>(result.text)

  const replyText =
    parsed?.replyText?.trim() ||
    "Thanks for getting in touch — we're checking your booking and will confirm shortly."

  await logAIUsage(companyId, "insights").catch(() => null)

  let delivery: { sent: boolean; via?: string } | null = null
  if (send) {
    if (!clientPhone) {
      return NextResponse.json(
        { success: false, message: "clientPhone required to send" },
        { status: 400 }
      )
    }
    const sms = await sendCompanySMS({
      companyId,
      to: clientPhone,
      message: replyText,
    })
    delivery = { sent: sms.sent, via: sms.via }
    await logAudit({
      companyId,
      userId: auth.tokenUser.userId,
      action: "support_ai_send",
      entityType: "company",
      entityId: companyId,
      newValues: { intent: parsed?.intent, via: sms.via, to: clientPhone.slice(-4) },
    })
  }

  return NextResponse.json({
    success: true,
    data: {
      intent: parsed?.intent || "other",
      replyText,
      confidence: typeof parsed?.confidence === "number" ? parsed.confidence : 0.6,
      suggestedActions: Array.isArray(parsed?.suggestedActions)
        ? parsed!.suggestedActions.slice(0, 4)
        : [],
      matchedTaskId: parsed?.matchedTaskId ?? null,
      needsHuman: !!parsed?.needsHuman,
      provider: result.provider,
      delivery,
      matchedJobs: tasks.slice(0, 5).map((t) => ({
        id: t.id,
        title: t.title,
        scheduledDate: t.scheduledDate,
        address: t.property?.address,
        status: t.status,
      })),
    },
  })
}
