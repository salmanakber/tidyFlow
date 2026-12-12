import prisma from "@/lib/prisma"

export const LEAD_STAGES = ["NEW", "CONTACTED", "DEMO", "TRIAL", "WON", "LOST"] as const
export const LEAD_SOURCES = [
  "LINKEDIN",
  "COLD_EMAIL",
  "EVENT",
  "PARTNER_SITE",
  "REFERRAL",
  "OTHER",
] as const
export const ACTIVITY_TYPES = ["CALL", "EMAIL", "MEETING", "NOTE", "OTHER"] as const

export function startOfWeek(d = new Date()) {
  const x = new Date(d)
  const day = x.getDay()
  const diff = (day + 6) % 7 // Monday-based
  x.setHours(0, 0, 0, 0)
  x.setDate(x.getDate() - diff)
  return x
}

export function endOfWeek(weekStart: Date) {
  const x = new Date(weekStart)
  x.setDate(x.getDate() + 6)
  x.setHours(23, 59, 59, 999)
  return x
}

export async function trackPartnerReferralClick(code?: string | null) {
  const c = String(code || "")
    .trim()
    .toUpperCase()
  if (!c) return null
  try {
    const partner = await (prisma as any).partner.findFirst({
      where: { referralCode: c, type: "MARKETER", status: "ACTIVE" },
      select: { id: true, referralCode: true },
    })
    if (!partner) return null
    await (prisma as any).partner.update({
      where: { id: partner.id },
      data: { linkClicks: { increment: 1 } },
    })
    return partner
  } catch {
    return null
  }
}

export async function getMarketerCrmBundle(partnerId: number) {
  const now = new Date()
  const [
    leads,
    overdueLeads,
    progressReports,
    assets,
    payoutRequests,
    partner,
    companies,
    referrals,
  ] = await Promise.all([
    (prisma as any).partnerLead.findMany({
      where: { partnerId },
      orderBy: [{ nextFollowUpAt: "asc" }, { updatedAt: "desc" }],
      take: 200,
      include: {
        activities: { orderBy: { occurredAt: "desc" }, take: 5 },
        _count: { select: { activities: true } },
      },
    }),
    (prisma as any).partnerLead.findMany({
      where: {
        partnerId,
        nextFollowUpAt: { lte: now },
        stage: { notIn: ["WON", "LOST"] },
      },
      orderBy: { nextFollowUpAt: "asc" },
      take: 20,
    }),
    (prisma as any).partnerProgressReport.findMany({
      where: { partnerId },
      orderBy: { weekStart: "desc" },
      take: 12,
    }),
    (prisma as any).partnerMarketingAsset.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    }),
    (prisma as any).partnerPayoutRequest.findMany({
      where: { partnerId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    (prisma as any).partner.findUnique({
      where: { id: partnerId },
      select: { linkClicks: true, commissionPercent: true },
    }),
    (prisma as any).company.findMany({
      where: { referredByPartnerId: partnerId },
      select: {
        id: true,
        subscriptionStatus: true,
        isTrialActive: true,
        planTier: true,
      },
    }),
    (prisma as any).partnerReferral.count({ where: { partnerId } }),
  ])

  const stageCounts: Record<string, number> = {}
  for (const s of LEAD_STAGES) stageCounts[s] = 0
  for (const lead of leads) stageCounts[lead.stage] = (stageCounts[lead.stage] || 0) + 1

  const paid = companies.filter(
    (c: any) =>
      String(c.subscriptionStatus || "").toUpperCase() === "ACTIVE" && !c.isTrialActive
  ).length
  const trials = companies.filter((c: any) => !!c.isTrialActive).length
  const signups = Math.max(companies.length, referrals)

  return {
    leads,
    overdueFollowUps: overdueLeads,
    stageCounts,
    progressReports,
    assets,
    payoutRequests,
    funnel: {
      clicks: Number(partner?.linkClicks || 0),
      signups,
      trials,
      paid,
    },
  }
}

export async function getPendingCommissionBalance(partnerId: number) {
  const rows = await (prisma as any).partnerCommission.findMany({
    where: {
      partnerId,
      status: { in: ["PENDING", "APPROVED"] },
      payoutId: null,
    },
    select: { commissionAmount: true },
  })
  return rows.reduce((s: number, r: any) => s + Number(r.commissionAmount || 0), 0)
}
