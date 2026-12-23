import { NextRequest, NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { requireAuth, resolveCompanyIdAsync } from "@/lib/rbac"
import { getPlanLimits, requireAIFeature, logAIUsage } from "@/lib/subscription"
import { getCompanySupplyForecast } from "@/lib/supply-forecast"
import { getAIConfig, isAIEnabled, hasAIProviderKeys, aiChat, parseJSONResponse } from "@/lib/ai"
import { getRequestLocale } from "@/lib/locale"

export const dynamic = "force-dynamic"

/**
 * Premium staffing + supply insights for owners/managers.
 * Supply forecast is always computed when plan allows; narrative uses AI when configured.
 */
export async function GET(request: NextRequest) {
  const auth = requireAuth(request)
  if (!auth) return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 })

  const companyId = await resolveCompanyIdAsync(request, auth.tokenUser)
  if (!companyId) {
    return NextResponse.json({ success: false, message: "Company required" }, { status: 400 })
  }

  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: { planTier: true, name: true },
  })
  const limits = await getPlanLimits(company?.planTier)
  const locale = getRequestLocale(request)

  const now = new Date()
  const weekEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)

  const [tasks, cleaners, forecast] = await Promise.all([
    prisma.task.findMany({
      where: {
        companyId,
        scheduledDate: { gte: now, lte: weekEnd },
        status: { in: ["DRAFT", "PLANNED", "ASSIGNED", "IN_PROGRESS", "RESERVED", "AWAITING"] },
      },
      select: {
        id: true,
        scheduledDate: true,
        status: true,
        estimatedDurationMinutes: true,
        taskAssignments: { select: { userId: true } },
        assignedUserId: true,
      },
      take: 400,
    }),
    prisma.user.count({
      where: { companyId, role: "CLEANER", isActive: true },
    }),
    limits.aiSupplyForecast
      ? getCompanySupplyForecast(companyId).catch(() => null)
      : Promise.resolve(null),
  ])

  const byDay: Record<string, { jobs: number; unassigned: number; minutes: number }> = {}
  for (const t of tasks) {
    const key = t.scheduledDate
      ? new Date(t.scheduledDate).toISOString().slice(0, 10)
      : "unscheduled"
    if (!byDay[key]) byDay[key] = { jobs: 0, unassigned: 0, minutes: 0 }
    byDay[key].jobs += 1
    const assigned = (t.taskAssignments?.length || 0) > 0 || !!t.assignedUserId
    if (!assigned) byDay[key].unassigned += 1
    byDay[key].minutes += Number(t.estimatedDurationMinutes || 90)
  }

  const dayRows = Object.entries(byDay)
    .filter(([k]) => k !== "unscheduled")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, row]) => ({
      date,
      ...row,
      cleanerCapacityMinutes: cleaners * 8 * 60,
      understaffed: row.minutes > cleaners * 8 * 60 * 0.85 || row.unassigned > 0,
    }))

  const understaffedDays = dayRows.filter((d) => d.understaffed)
  const unassignedTotal = tasks.filter(
    (t) => !(t.taskAssignments?.length || 0) && !t.assignedUserId
  ).length

  let narrative: string | null = null
  let actions: Array<{ id: string; label: string; hrefKey: string }> = []

  if (limits.aiSupplyForecast || limits.aiInsights) {
    const aiCheck = await requireAIFeature(companyId, "insights")
    const config = await getAIConfig(companyId)
    if (aiCheck.allowed && isAIEnabled(config) && hasAIProviderKeys(config)) {
      try {
        const result = await aiChat(
          [
            {
              role: "system",
              content: `You are TidyFlow ops advisor for ${company?.name || "a cleaning company"}.
Given staffing & supply stats, return ONLY JSON:
{"narrative":"2 short sentences for the owner","actions":[{"id":"a1","label":"button label","hrefKey":"rota|jobs|supplies|team"}]}
Rules for actions:
- Each action MUST have exactly ONE hrefKey from: rota, jobs, supplies, team
- NEVER combine keys with | or commas (invalid: "rota|jobs|supplies")
- Short button labels (2-4 words). Be concrete. No fluff.`,
            },
            {
              role: "user",
              content: JSON.stringify({
                activeCleaners: cleaners,
                jobsNext7Days: tasks.length,
                unassignedTotal,
                understaffedDays: understaffedDays.slice(0, 5),
                supply: forecast
                  ? {
                      lowStock:
                        (forecast as any)?.lowStock?.length ??
                        (forecast as any)?.items?.filter?.((i: any) => i.low)?.length,
                      summary: (forecast as any)?.summary || null,
                    }
                  : null,
              }),
            },
          ],
          { companyId, jsonMode: true, temperature: 0.2, maxTokens: 400, locale }
        )
        const parsed = parseJSONResponse<{
          narrative?: string
          actions?: Array<{ id: string; label: string; hrefKey: string }>
        }>(result.text)
        narrative = parsed?.narrative || null
        const allowed = new Set(["rota", "jobs", "supplies", "team"])
        actions = Array.isArray(parsed?.actions)
          ? parsed!.actions
              .flatMap((a, idx) => {
                const parts = String(a?.hrefKey || "")
                  .split(/[|,]+/)
                  .map((p) => p.trim().toLowerCase())
                  .filter((p) => allowed.has(p))
                if (parts.length <= 1) {
                  const key = parts[0] || String(a?.hrefKey || "").trim().toLowerCase()
                  if (!allowed.has(key)) return []
                  return [
                    {
                      id: String(a?.id || `a${idx}`),
                      label: String(a?.label || key).trim(),
                      hrefKey: key,
                    },
                  ]
                }
                const labels: Record<string, string> = {
                  rota: "Review rota",
                  jobs: "Open jobs",
                  supplies: "Check supplies",
                  team: "View team",
                }
                return parts.map((key) => ({
                  id: `${a?.id || `a${idx}`}-${key}`,
                  label: labels[key] || key,
                  hrefKey: key,
                }))
              })
              .slice(0, 4)
          : []
        await logAIUsage(companyId, "insights").catch(() => null)
      } catch {
        /* keep deterministic insights */
      }
    }
  }

  if (!narrative) {
    narrative =
      understaffedDays.length > 0
        ? `${understaffedDays.length} day(s) in the next week look tight (${unassignedTotal} unassigned jobs). Review rota coverage before the week starts.`
        : unassignedTotal > 0
          ? `${unassignedTotal} jobs still need a cleaner. Smart assign can propose coverage.`
          : "Staffing looks balanced for the next 7 days."
  }

  // Always provide working action targets (AI keys can be inconsistent)
  if (!actions.length) {
    if (unassignedTotal > 0) {
      actions.push({ id: "jobs", label: "Assign open jobs", hrefKey: "jobs" })
    }
    if (understaffedDays.length > 0) {
      actions.push({ id: "rota", label: "Review rota coverage", hrefKey: "rota" })
    }
    actions.push({ id: "team", label: "View team", hrefKey: "team" })
    if (limits.aiSupplyForecast) {
      actions.push({ id: "supplies", label: "Check supplies", hrefKey: "supplies" })
    }
  }

  return NextResponse.json({
    success: true,
    data: {
      planAllowsSupplyForecast: limits.aiSupplyForecast,
      activeCleaners: cleaners,
      jobsNext7Days: tasks.length,
      unassignedTotal,
      understaffedDays,
      dayRows,
      supplyForecast: forecast,
      narrative,
      actions: actions.slice(0, 4),
    },
  })
}
