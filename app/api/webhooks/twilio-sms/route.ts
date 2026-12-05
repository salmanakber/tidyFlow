import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { getAIConfig, isAIEnabled, hasAIProviderKeys, aiChat, parseJSONResponse } from "@/lib/ai"
import { isIntegrationConnected } from "@/lib/company-integrations"
import { findCompanyIdByClientPhone, sendCompanySMS } from "@/lib/platform-messaging"
import { logAIUsage } from "@/lib/subscription"

export const dynamic = "force-dynamic"

/**
 * Twilio inbound SMS webhook.
 * When support_ai is connected, auto-replies with job-aware copy.
 * Configure Messaging webhook URL → POST /api/webhooks/twilio-sms
 */
export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") || ""
    let From = ""
    let Body = ""

    if (contentType.includes("application/json")) {
      const json = await request.json().catch(() => ({}))
      From = String(json.From || json.from || "")
      Body = String(json.Body || json.body || json.message || "")
    } else {
      const form = await request.formData().catch(() => null)
      From = String(form?.get("From") || "")
      Body = String(form?.get("Body") || "")
    }

    Body = Body.trim().slice(0, 800)
    if (!From || !Body) {
      return new NextResponse("<Response></Response>", {
        status: 200,
        headers: { "Content-Type": "text/xml" },
      })
    }

    // Platform Twilio uses one shared number — resolve company from the client (From).
    const companyId = await findCompanyIdByClientPhone(From)
    if (!companyId) {
      return new NextResponse("<Response></Response>", {
        status: 200,
        headers: { "Content-Type": "text/xml" },
      })
    }

    const enabled = await isIntegrationConnected(companyId, "support_ai")
    if (!enabled) {
      return new NextResponse("<Response></Response>", {
        status: 200,
        headers: { "Content-Type": "text/xml" },
      })
    }

    const aiConfig = await getAIConfig(companyId)
    if (!isAIEnabled(aiConfig) || !hasAIProviderKeys(aiConfig)) {
      return new NextResponse("<Response></Response>", {
        status: 200,
        headers: { "Content-Type": "text/xml" },
      })
    }

    const company = await prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true },
    })

    const phoneDigits = From.replace(/\D/g, "").slice(-10)
    const now = new Date()
    const tasks = await prisma.task.findMany({
      where: {
        companyId,
        scheduledDate: {
          gte: new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000),
          lte: new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000),
        },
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
        property: { select: { address: true, clientName: true } },
        taskAssignments: {
          select: { user: { select: { firstName: true, lastName: true } } },
          take: 2,
        },
      },
      orderBy: { scheduledDate: "asc" },
      take: 6,
    })

    const context = tasks
      .map((t) => {
        const when = t.scheduledDate ? new Date(t.scheduledDate).toISOString() : "?"
        const team = t.taskAssignments
          .map((a) => [a.user.firstName, a.user.lastName].filter(Boolean).join(" "))
          .join(", ")
        return `#${t.id} ${t.title} @ ${t.property?.address} ${when} ${t.status} (${team || "unassigned"})`
      })
      .join("\n")

    const result = await aiChat(
      [
        {
          role: "system",
          content: `You reply to client SMS for ${company?.name || "the cleaning company"}.
Keep under 300 characters. Be accurate to job context. Return ONLY JSON {"replyText":"...","needsHuman":boolean}`,
        },
        {
          role: "user",
          content: `From: ${From}\nMessage: ${Body}\nJobs:\n${context || "none"}`,
        },
      ],
      { companyId, jsonMode: true, temperature: 0.2, maxTokens: 300 }
    )

    const parsed = parseJSONResponse<{ replyText?: string; needsHuman?: boolean }>(result.text)
    let reply =
      parsed?.replyText?.trim() ||
      "Thanks — we've received your message and a teammate will confirm shortly."

    if (parsed?.needsHuman) {
      reply = `${reply} A manager has been notified.`
    }

    await logAIUsage(companyId, "insights").catch(() => null)
    await sendCompanySMS({ companyId, to: From, message: reply })

    // Empty TwiML — we already sent via API (avoids duplicate)
    return new NextResponse("<Response></Response>", {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    })
  } catch (e) {
    console.error("Twilio SMS webhook error:", e)
    return new NextResponse("<Response></Response>", {
      status: 200,
      headers: { "Content-Type": "text/xml" },
    })
  }
}
