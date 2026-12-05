"use client"

import { useEffect, useState } from "react"
import {
  Sparkles,
  Loader2,
  Star,
  MapPin,
  CreditCard,
  Zap,
  X,
  Check,
} from "lucide-react"
import {
  getCleanerRecommendations,
  type AssignmentRecommendations,
  type CleanerRecommendation,
} from "@/lib/ops-ai"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"

function formatMetersLabel(meters: number) {
  if (meters < 1000) return `${Math.round(meters)}m`
  return `${(meters / 1000).toFixed(1)}km`
}

export default function SmartAssignPanel({
  open,
  onClose,
  taskId,
  propertyId,
  scheduledDate,
  selectedUserId,
  onSelect,
  billingHref = "billing",
}: {
  open: boolean
  onClose: () => void
  taskId?: number
  propertyId?: number
  scheduledDate?: string
  selectedUserId?: string
  onSelect: (userId: number, name: string) => void
  billingHref?: string
}) {
  const { href: wsHref } = useCompanyWorkspace()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [upsell, setUpsell] = useState(false)
  const [data, setData] = useState<AssignmentRecommendations | null>(null)
  const [pending, setPending] = useState<CleanerRecommendation | null>(null)

  const billingLink = billingHref.startsWith("/")
    ? billingHref
    : wsHref(billingHref)

  const run = async () => {
    if (!propertyId && !taskId) {
      setError("Select a property first")
      return
    }
    try {
      setLoading(true)
      setError("")
      setUpsell(false)
      setPending(null)
      const res = await getCleanerRecommendations({
        taskId,
        propertyId,
        scheduledDate,
      })
      if (!res) {
        setUpsell(true)
        setData(null)
        return
      }
      if (!res.recommended && !(res.alternatives?.length > 0)) {
        setError(
          "No recommendations available — check AI assignment is enabled on your plan, or try again."
        )
        setData(null)
        return
      }
      setData(res)
      if (res.recommended) setPending(res.recommended)
    } catch (e: any) {
      if (e?.response?.status === 403) {
        setUpsell(true)
        setData(null)
      } else {
        setError("AI recommend failed — try again")
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setData(null)
    setPending(null)
    setError("")
    setUpsell(false)
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId, propertyId, scheduledDate])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null

  const rows: CleanerRecommendation[] = []
  if (data?.recommended) rows.push(data.recommended)
  for (const a of data?.alternatives || []) {
    if (!rows.some((r) => r.userId === a.userId)) rows.push(a)
  }

  const applyPending = () => {
    if (!pending) return
    onSelect(pending.userId, pending.name)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-navy-950/50 backdrop-blur-[3px] transition-opacity"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-assign-title"
        className="relative z-[1] flex max-h-[min(92vh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-white/15 bg-white shadow-[0_40px_100px_rgba(13,27,42,0.4)] dark:border-navy-700 dark:bg-control-darkCard"
        style={{ animation: "aiAssignIn 0.28s cubic-bezier(0.16,1,0.3,1)" }}
      >
        <style>{`
          @keyframes aiAssignIn {
            from { opacity: 0; transform: translateY(16px) scale(0.96); }
            to { opacity: 1; transform: none; }
          }
          @keyframes aiAssignShine {
            0% { background-position: 0% 50%; }
            100% { background-position: 100% 50%; }
          }
        `}</style>

        <div className="relative overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-[#1a2740] px-5 py-5 text-white sm:px-6">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber-400/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 left-6 h-36 w-36 rounded-full bg-violet-400/15 blur-3xl" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-300/30">
                <Sparkles size={20} className="text-amber-300" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/90">
                  AI suggestion
                </p>
                <h3 id="ai-assign-title" className="mt-1 text-xl font-extrabold tracking-tight">
                  Apply cleaner match?
                </h3>
                <p className="mt-1 text-sm text-slate-300">
                  Review the recommendation, then confirm to assign.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
              aria-label="Dismiss"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
          {upsell && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800/50 dark:bg-amber-950/30">
              <p className="text-sm font-bold text-amber-900 dark:text-amber-200">
                Smart assign needs a plan upgrade
              </p>
              <p className="mt-1 text-xs text-amber-800/90 dark:text-amber-300/80">
                AI cleaner recommendations aren’t on your current plan.
              </p>
              <a
                href={billingLink}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-700"
              >
                <CreditCard size={13} /> View billing
              </a>
            </div>
          )}

          {error && !upsell && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}

          {loading && (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-amber-200/80 bg-gradient-to-b from-amber-50/80 to-white px-4 py-12 dark:border-amber-900/40 dark:from-amber-950/20 dark:to-navy-950">
              <div className="relative flex h-14 w-14 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/30" />
                <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 text-amber-300">
                  <Loader2 size={22} className="animate-spin" />
                </span>
              </div>
              <p className="text-sm font-bold text-navy-900 dark:text-white">Ranking cleaners…</p>
              <p className="text-xs text-slate-500">Distance, quality & history</p>
            </div>
          )}

          {!loading && pending && (
            <div className="overflow-hidden rounded-2xl border-2 border-amber-400/80 bg-white shadow-[0_16px_40px_-20px_rgba(245,158,11,0.55)] dark:bg-navy-950">
              <div
                className="flex items-center justify-between gap-2 bg-[linear-gradient(90deg,#f59e0b,#d97706,#b45309,#f59e0b)] bg-[length:200%_100%] px-4 py-2.5"
                style={{ animation: "aiAssignShine 4s linear infinite" }}
              >
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-white">
                  <Star size={13} /> Best match
                </span>
                <span className="rounded-full bg-white/20 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                  Score {Math.round(pending.score)}
                </span>
              </div>
              <div className="p-4">
                <p className="text-lg font-extrabold text-navy-900 dark:text-white">{pending.name}</p>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {pending.reason || "Top ranked for this slot"}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {pending.distance != null && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-navy-900 dark:text-slate-300">
                      <MapPin size={11} /> {formatMetersLabel(Number(pending.distance))}
                    </span>
                  )}
                  {pending.qualityScore != null && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-navy-900 dark:text-slate-300">
                      QA {Number(pending.qualityScore).toFixed(0)}
                    </span>
                  )}
                  {pending.tasksCompleted != null && (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:bg-navy-900 dark:text-slate-300">
                      {pending.tasksCompleted} jobs
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {!loading && rows.length > 1 && (
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Or choose another
              </p>
              <div className="space-y-2">
                {rows.map((r) => {
                  const active = pending?.userId === r.userId
                  return (
                    <button
                      key={r.userId}
                      type="button"
                      onClick={() => setPending(r)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-amber-500 bg-amber-50 ring-2 ring-amber-500/20 dark:bg-amber-950/20"
                          : "border-slate-200 hover:border-amber-300 dark:border-navy-800"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-navy-900 dark:text-white">
                          {r.name}
                        </span>
                        {active ? (
                          <Check size={14} className="text-amber-600" />
                        ) : (
                          <span className="font-mono text-[10px] text-slate-400">
                            {Math.round(r.score)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px] text-slate-500">{r.reason}</p>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 bg-slate-50/80 p-4 dark:border-navy-800 dark:bg-navy-950/50 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-slate-200 text-sm font-bold text-slate-600 hover:bg-white dark:border-navy-700 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!pending || loading}
            onClick={applyPending}
            className="inline-flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-sm font-bold text-white shadow-[0_12px_28px_rgba(245,158,11,0.35)] hover:from-amber-400 hover:to-amber-500 disabled:opacity-40"
          >
            <Zap size={15} />
            Apply suggestion
          </button>
        </div>
      </div>
    </div>
  )
}
