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
  hint: string
} {
  if (count >= 10) {
    return {
      tier: "partner",
      label: "Loyal partner",
      hint: "10+ completed jobs",
      chipClass:
        "border-slate-300 bg-white text-slate-700 dark:border-navy-600 dark:bg-navy-900 dark:text-slate-200",
    }
  }
  if (count >= 2) {
    return {
      tier: "regular",
      label: "Regular",
      hint: "2–9 completed jobs",
      chipClass:
        "border-slate-200 bg-slate-50 text-slate-600 dark:border-navy-700 dark:bg-navy-950 dark:text-slate-300",
    }
  }
  return {
    tier: "newcomer",
    label: "Newcomer",
    hint: "0–1 completed jobs",
    chipClass:
      "border-slate-200/80 bg-transparent text-slate-500 dark:border-navy-800 dark:text-slate-400",
  }
}
