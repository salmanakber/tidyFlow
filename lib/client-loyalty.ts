export type LoyaltyTier = "newcomer" | "regular" | "partner"

export function completedJobsCount(tasks?: Array<{ status?: string | null }>) {
  if (!Array.isArray(tasks)) return 0
  return tasks.filter((t) => {
    const s = String(t.status || "").toUpperCase()
    return s === "APPROVED" || s === "COMPLETED"
  }).length
}

export function loyaltyFromCompleted(count: number): {
  tier: LoyaltyTier
  label: string
  chipClass: string
} {
  if (count >= 10) {
    return {
      tier: "partner",
      label: "Loyal Partner",
      chipClass:
        "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700",
    }
  }
  if (count >= 2) {
    return {
      tier: "regular",
      label: "Regular",
      chipClass:
        "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800",
    }
  }
  return {
    tier: "newcomer",
    label: "Newcomer",
    chipClass:
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-navy-900 dark:text-slate-300 dark:border-navy-700",
  }
}