export type JobPriorityInput = {
  id?: number
  status?: string | null
  scheduledDate?: string | Date | null
  assignedUserId?: number | null
  assignedUser?: { id?: number } | null
}

export type JobPriorityTone = "critical" | "high" | "medium" | "normal"

const DONE = new Set(["APPROVED", "COMPLETED", "ARCHIVED", "CANCELLED"])

function scheduledMs(value?: string | Date | null) {
  if (!value) return Number.POSITIVE_INFINITY
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : Number.POSITIVE_INFINITY
}

export function jobPriorityTone(task: JobPriorityInput, now = new Date()): JobPriorityTone {
  const status = String(task.status || "")
  if (status === "REJECTED") return "critical"
  const due = scheduledMs(task.scheduledDate)
  const overdue = !DONE.has(status) && due < now.getTime()
  if (status === "SUBMITTED" || overdue) return "high"
  if (status === "IN_PROGRESS") return "medium"
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const endOfToday = startOfToday + 24 * 60 * 60 * 1000
  if (!DONE.has(status) && due >= startOfToday && due < endOfToday) return "medium"
  return "normal"
}

export function jobPriorityRank(task: JobPriorityInput, now = new Date()) {
  const tone = jobPriorityTone(task, now)
  if (tone === "critical") return 0
  if (tone === "high") return 1
  if (tone === "medium") return 2
  if (!task.assignedUserId && !task.assignedUser) return 3
  if (DONE.has(String(task.status || ""))) return 5
  return 4
}

export function compareJobsForList(a: JobPriorityInput, b: JobPriorityInput, now = new Date()) {
  const rank = jobPriorityRank(a, now) - jobPriorityRank(b, now)
  if (rank !== 0) return rank
  const due = scheduledMs(a.scheduledDate) - scheduledMs(b.scheduledDate)
  if (due !== 0) return due
  return Number(b.id || 0) - Number(a.id || 0)
}

export function jobPriorityRowClass(task: JobPriorityInput, now = new Date()) {
  const tone = jobPriorityTone(task, now)
  if (tone === "critical") {
    return "border-l-4 border-l-rose-500 bg-rose-50/80 hover:bg-rose-50 dark:border-l-rose-400 dark:bg-rose-950/25 dark:hover:bg-rose-950/40"
  }
  if (tone === "high") {
    return "border-l-4 border-l-amber-500 bg-amber-50/70 hover:bg-amber-50 dark:border-l-amber-400 dark:bg-amber-950/20 dark:hover:bg-amber-950/35"
  }
  if (tone === "medium") {
    return "border-l-4 border-l-sky-500 bg-sky-50/60 hover:bg-sky-50 dark:border-l-sky-400 dark:bg-sky-950/20 dark:hover:bg-sky-950/30"
  }
  return "border-l-4 border-l-transparent bg-white hover:bg-slate-50 dark:bg-transparent dark:hover:bg-navy-950/40"
}

export function jobPriorityBadgeClass(task: JobPriorityInput, now = new Date()) {
  const tone = jobPriorityTone(task, now)
  if (tone === "critical") {
    return "border-rose-200 bg-rose-50 text-rose-800 shadow-[0_1px_0_rgba(244,63,94,0.08)] dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100"
  }
  if (tone === "high") {
    return "border-amber-200 bg-amber-50 text-amber-900 shadow-[0_1px_0_rgba(245,158,11,0.08)] dark:border-amber-800 dark:bg-amber-950/45 dark:text-amber-100"
  }
  if (tone === "medium") {
    return "border-sky-200 bg-sky-50 text-sky-900 shadow-[0_1px_0_rgba(14,165,233,0.08)] dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100"
  }
  return "border-slate-200 bg-slate-50 text-slate-600"
}

export function jobPriorityCardClass(task: JobPriorityInput, now = new Date()) {
  const tone = jobPriorityTone(task, now)
  if (tone === "critical") {
    return "border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-950/30"
  }
  if (tone === "high") {
    return "border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/25"
  }
  if (tone === "medium") {
    return "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/20"
  }
  return "border-control-border bg-white dark:border-control-darkBorder dark:bg-control-darkCard"
}
