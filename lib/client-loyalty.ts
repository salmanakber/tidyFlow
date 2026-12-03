export type LoyaltyTier = "newcomer" | "regular" | "partner"

export function completedJobsCount(tasks?: Array<{ status?: string | null }>) {
  if (!Array.isArray(tasks)) return 0
  return tasks.filter((t) => {
    const s = String(t.status || "").toUpperCase()
    return s === "APPROVED" || s === "COMPLETED"
  }).length
}

export type LoyaltyMeta = {
  tier: LoyaltyTier
  label: string
  shortLabel: string
  hint: string
  /** Soft chip next to name (legacy / compact) */
  chipClass: string
  /** Avatar ring / gradient shell */
  avatarRing: string
  avatarBg: string
  avatarText: string
  /** Floating reputation badge on avatar */
  badgeBg: string
  badgeText: string
  badgeBorder: string
  /** Accent bar / glow */
  accent: string
}

export function loyaltyFromCompleted(count: number): LoyaltyMeta {
  if (count >= 10) {
    return {
      tier: "partner",
      label: "Loyal partner",
      shortLabel: "Partner",
      hint: "10+ completed jobs — top reputation",
      chipClass:
        "border-amber-300/70 bg-gradient-to-r from-amber-50 to-orange-50 text-amber-950 dark:border-amber-700/50 dark:from-amber-950/40 dark:to-orange-950/30 dark:text-amber-200",
      avatarRing: "ring-2 ring-amber-400/80 ring-offset-2 ring-offset-white dark:ring-offset-navy-950",
      avatarBg: "bg-gradient-to-br from-navy-900 via-navy-800 to-amber-700",
      avatarText: "text-amber-200",
      badgeBg: "bg-gradient-to-br from-amber-400 to-amber-600",
      badgeText: "text-navy-950",
      badgeBorder: "border-white dark:border-navy-950",
      accent: "amber",
    }
  }
  if (count >= 2) {
    return {
      tier: "regular",
      label: "Regular",
      shortLabel: "Regular",
      hint: "2–9 completed jobs — returning customer",
      chipClass:
        "border-sky-200/80 bg-gradient-to-r from-sky-50 to-slate-50 text-sky-950 dark:border-sky-800/40 dark:from-sky-950/30 dark:to-navy-950 dark:text-sky-200",
      avatarRing: "ring-2 ring-sky-400/70 ring-offset-2 ring-offset-white dark:ring-offset-navy-950",
      avatarBg: "bg-gradient-to-br from-navy-900 to-sky-800",
      avatarText: "text-sky-100",
      badgeBg: "bg-gradient-to-br from-sky-500 to-cyan-600",
      badgeText: "text-white",
      badgeBorder: "border-white dark:border-navy-950",
      accent: "sky",
    }
  }
  return {
    tier: "newcomer",
    label: "Newcomer",
    shortLabel: "New",
    hint: "0–1 completed jobs — first visits",
    chipClass:
      "border-slate-200 bg-slate-50 text-slate-600 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-300",
    avatarRing: "ring-1 ring-slate-200/90 ring-offset-2 ring-offset-white dark:ring-navy-700 dark:ring-offset-navy-950",
    avatarBg: "bg-gradient-to-br from-slate-100 to-slate-200 dark:from-navy-800 dark:to-navy-900",
    avatarText: "text-slate-700 dark:text-slate-200",
    badgeBg: "bg-slate-500",
    badgeText: "text-white",
    badgeBorder: "border-white dark:border-navy-950",
    accent: "slate",
  }
}

export function clientInitials(name?: string | null) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return "?"
  if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}
