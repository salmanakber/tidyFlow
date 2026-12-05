"use client"

import { useEffect, useState } from "react"
import {
  Sparkles,
  Loader2,
  Clock,
  ListChecks,
  Package,
  CreditCard,
  X,
  Zap,
} from "lucide-react"
import { getTaskSuggestions, type TaskSuggestions } from "@/lib/ops-ai"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"

/**
 * Notes / checklist AI assist — confirmation modal (same pattern as SmartAssign).
 */
export default function TaskSuggestionsPanel({
  open,
  onClose,
  taskId,
  propertyId,
  title,
  description,
  scheduledDate,
  onApplyChecklist,
  billingHref = "billing",
}: {
  open: boolean
  onClose: () => void
  taskId?: number
  propertyId?: number
  title?: string
  description?: string
  scheduledDate?: string
  onApplyChecklist?: (items: string[]) => void
  billingHref?: string
}) {
  const { href: wsHref } = useCompanyWorkspace()
  const [loading, setLoading] = useState(false)
  const [upsell, setUpsell] = useState(false)
  const [error, setError] = useState("")
  const [data, setData] = useState<TaskSuggestions | null>(null)

  const billingLink = billingHref.startsWith("/") ? billingHref : wsHref(billingHref)

  const run = async () => {
    if (!propertyId && !taskId) {
      setError("Select a property first")
      return
    }
    try {
      setLoading(true)
      setError("")
      setUpsell(false)
      const res = await getTaskSuggestions({
        taskId,
        propertyId,
        title,
        description,
        scheduledDate,
      })
      if (!res) {
        setUpsell(true)
        setData(null)
        return
      }
      setData(res)
    } catch (e: any) {
      if (e?.response?.status === 403) {
        setUpsell(true)
        setData(null)
      } else {
        setError("AI suggestions failed — try again")
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!open) return
    setData(null)
    setError("")
    setUpsell(false)
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, taskId, propertyId, title, description, scheduledDate])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null

  const canApply = !!(data?.checklist && data.checklist.length > 0 && onApplyChecklist)

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-navy-950/50 backdrop-blur-[3px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-notes-title"
        className="relative z-[1] flex max-h-[min(92vh,720px)] w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-white/15 bg-white shadow-[0_40px_100px_rgba(13,27,42,0.4)] dark:border-navy-700 dark:bg-control-darkCard"
        style={{ animation: "aiNotesIn 0.28s cubic-bezier(0.16,1,0.3,1)" }}
      >
        <style>{`
          @keyframes aiNotesIn {
            from { opacity: 0; transform: translateY(16px) scale(0.96); }
            to { opacity: 1; transform: none; }
          }
        `}</style>

        <div className="relative overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-[#1a2740] px-5 py-5 text-white sm:px-6">
          <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber-400/25 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-16 left-6 h-36 w-36 rounded-full bg-emerald-400/15 blur-3xl" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-300/30">
                <Sparkles size={20} className="text-amber-300" />
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-300/90">
                  AI suggestion
                </p>
                <h3 id="ai-notes-title" className="mt-1 text-xl font-extrabold tracking-tight">
                  Apply notes from history?
                </h3>
                <p className="mt-1 text-sm text-slate-300">
                  Review checklist ideas, then confirm to add them to notes.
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
                Task suggestions need a plan upgrade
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
              <p className="text-sm font-bold text-navy-900 dark:text-white">Building suggestions…</p>
              <p className="text-xs text-slate-500">From this property’s history</p>
            </div>
          )}

          {!loading && data && (
            <div className="space-y-4">
              {data.propertySummary ? (
                <p className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-600 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-300">
                  {data.propertySummary}
                </p>
              ) : null}

              {data.estimatedMinutes != null ? (
                <p className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  <Clock size={13} /> ~{data.estimatedMinutes} min estimated
                </p>
              ) : null}

              {data.checklist?.length > 0 ? (
                <div className="overflow-hidden rounded-2xl border-2 border-amber-400/70 bg-white shadow-[0_16px_40px_-20px_rgba(245,158,11,0.45)] dark:bg-navy-950">
                  <div className="flex items-center gap-2 bg-gradient-to-r from-amber-500 to-amber-600 px-4 py-2.5 text-white">
                    <ListChecks size={14} />
                    <span className="text-[11px] font-bold uppercase tracking-wide">
                      Checklist to apply
                    </span>
                  </div>
                  <ul className="divide-y divide-slate-100 dark:divide-navy-800">
                    {data.checklist.slice(0, 10).map((item, i) => (
                      <li
                        key={`${i}-${item.slice(0, 24)}`}
                        className="px-4 py-2.5 text-sm text-slate-700 dark:text-slate-200"
                      >
                        <span className="mr-2 text-amber-500">•</span>
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                !upsell &&
                !error && (
                  <p className="text-center text-sm text-slate-500">No checklist ideas this time.</p>
                )
              )}

              {data.supplies?.length > 0 ? (
                <div>
                  <p className="mb-2 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Package size={11} /> Suggested supplies
                  </p>
                  <ul className="flex flex-wrap gap-1.5">
                    {data.supplies.slice(0, 8).map((s) => (
                      <li
                        key={s.supplyItemId}
                        className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-300"
                        title={s.reason}
                      >
                        {s.name} · {s.quantity}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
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
            disabled={!canApply || loading}
            onClick={() => {
              if (!data?.checklist?.length || !onApplyChecklist) return
              onApplyChecklist(data.checklist)
              onClose()
            }}
            className="inline-flex h-11 flex-[1.4] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 text-sm font-bold text-white shadow-[0_12px_28px_rgba(245,158,11,0.35)] hover:from-amber-400 hover:to-amber-500 disabled:opacity-40"
          >
            <Zap size={15} />
            Apply to notes
          </button>
        </div>
      </div>
    </div>
  )
}
