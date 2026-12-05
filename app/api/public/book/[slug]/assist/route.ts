import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { getAIConfig, isAIEnabled, hasAIProviderKeys, aiChat, parseJSONResponse } from "@/lib/ai"
import { isIntegrationConnected } from "@/lib/company-integrations"
import { getPlanLimits, logAIUsage, isCompanySubscriptionEntitled } from "@/lib/subscription"
import { serializeWidgetPublic } from "@/lib/booking-widget"

export const dynamic = "force-dynamic"

type Ctx = { params: Promise<{ slug: string }> }

/**
 * Public booking assistant — NL → suggested service, duration, notes, clarifying questions.
 */
export async function POST(request: NextRequest, context: Ctx) {
  try {
    const { slug: rawSlug } = await context.params
    const slug = String(rawSlug || "").trim()
    const body = await request.json().catch(() => ({}))
    const message = String(body.message || "").trim().slice(0, 500)
    if (!slug || message.length < 3) {
      return NextResponse.json(
        { success: false, message: "Describe what you need in a short sentence." },
        { status: 400 }
      )
    }

    const widget = await prisma.bookingWidgetConfig.findUnique({
      where: { publicSlug: slug },
      include: { company: { select: { id: true, name: true, planTier: true, subscriptionStatus: true, isTrialActive: true, trialEndsAt: true } } },
    })
    if (!widget || !widget.enabled || !widget.company) {
      return NextResponse.json({ success: false, message: "Booking page not found" }, { status: 404 })
    }

    const company = widget.company
    const companyId = company.id
    if (!isCompanySubscriptionEntitled(company)) {
      return NextResponse.json(
        { success: false, message: "Online booking assistant is unavailable for this company." },
        { status: 403 }
      )
    }

    const enabled = await isIntegrationConnected(companyId, "booking_ai")
    if (!enabled) {
      return NextResponse.json(
        {
          success: false,
          message: "Booking assistant is not enabled for this company yet.",
          code: "BOOKING_AI_OFF",
        },
        { status: 403 }
      )
    }

    const limits = await getPlanLimits(company.planTier)
    if (!limits.aiInsights && !limits.aiTaskSuggestions) {
      return NextResponse.json(
        { success: false, message: "AI booking assistant requires an eligible plan." },
        { status: 403 }
      )
    }

    const aiConfig = await getAIConfig(companyId)
    if (!isAIEnabled(aiConfig) || !hasAIProviderKeys(aiConfig)) {
      return NextResponse.json(
        { success: false, message: "AI is not configured for this company." },
        { status: 503 }
      )
    }

    const publicCfg = serializeWidgetPublic({
      ...widget,
      companyName: company.name,
    } as any)
    const services = (publicCfg.serviceOptions || [])
      .map((s: any) => `- ${s.id}: ${s.label} (~${s.durationMinutes || 60}m)`)
      .join("\n")

    const result = await aiChat(
      [
        {
          role: "system",
          content: `You help clients book cleaning with ${company.name}.
Available services:
${services || "- general: General clean (~90m)"}
Return ONLY JSON:
{"summary":"friendly one-line paraphrase","suggestedServiceId":"id or null","suggestedServiceLabel":"exact service label from list","estimatedDurationMinutes":number,"clarifyingQuestions":["short optional detail chips"],"clientNotes":"notes to prefill the booking form","urgency":"normal|soon|flexible"}
Rules:
- Match the closest service id/label from the list when possible (e.g. outdoor/patio/garden → outdoor or exterior clean if listed; otherwise nearest general/standard and note outdoor in clientNotes).
- clarifyingQuestions are optional detail chips the client can tap (max 3). Write them as short phrases like "Patio & deck" or "Need pressure wash" — not long interview questions.
- clientNotes should be a clean booking note from what they said.`,
        },
        { role: "user", content: message },
      ],
      { companyId, jsonMode: true, temperature: 0.2, maxTokens: 500 }
    )

    const parsed = parseJSONResponse<{
      summary?: string
      suggestedServiceId?: string | null
      suggestedServiceLabel?: string
      estimatedDurationMinutes?: number
      clarifyingQuestions?: string[]
      clientNotes?: string
      urgency?: string
    }>(result.text)

    await logAIUsage(companyId, "insights").catch(() => null)

    return NextResponse.json({
      success: true,
      data: {
        summary: parsed?.summary || message,
        suggestedServiceId: parsed?.suggestedServiceId || null,
        suggestedServiceLabel: parsed?.suggestedServiceLabel || null,
        estimatedDurationMinutes: Number(parsed?.estimatedDurationMinutes) || 90,
        clarifyingQuestions: Array.isArray(parsed?.clarifyingQuestions)
          ? parsed!.clarifyingQuestions.slice(0, 3)
          : [],
        clientNotes: parsed?.clientNotes || message,
        urgency: parsed?.urgency || "normal",
        provider: result.provider,
      },
    })
  } catch (error) {
    console.error("Booking assist error:", error)
    return NextResponse.json(
      { success: false, message: "Assistant is temporarily unavailable. Use the form below." },
      { status: 500 }
    )
  }
}
