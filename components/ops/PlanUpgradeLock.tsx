"use client"

import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, Lock, Sparkles, X } from "lucide-react"

type Props = {
  featureName: string
  /** e.g. "Standard or Premium" */
  requiredPlanLabel?: string
  billingHref: string
  className?: string
}

/**
 * Lock control for plan-gated integrations.
 * Opens a polished upgrade panel anchored to the top-right of the viewport.
 */
export default function PlanUpgradeLock({
  featureName,
  requiredPlanLabel = "Standard or Premium",
  billingHref,
  className = "",
}: Props) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const btnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(true)}
        className={`group inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 px-4 text-xs font-bold text-slate-600 shadow-[0_8px_20px_rgba(15,23,42,0.04)] transition hover:border-amber-300 hover:text-navy-900 hover:shadow-[0_12px_28px_rgba(245,158,11,0.12)] dark:border-navy-700 dark:from-navy-900 dark:to-navy-950 dark:text-slate-300 ${className}`}
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-slate-500 transition group-hover:bg-amber-100 group-hover:text-amber-700 dark:bg-navy-800">
          <Lock size={13} strokeWidth={2.5} />
        </span>
        Unlock
      </button>

      {open ? (
        <div className="fixed inset-0 z-[80]">
          <button
            type="button"
            aria-label="Close"
            className="absolute inset-0 bg-navy-950/25 backdrop-blur-[2px] transition-opacity duration-200"
            onClick={() => setOpen(false)}
          />
          <div
            id={panelId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${panelId}-title`}
            className="absolute right-4 top-4 w-[min(100vw-2rem,22rem)] origin-top-right overflow-hidden rounded-2xl border border-white/20 bg-gradient-to-br from-navy-950 via-navy-900 to-[#152338] p-5 text-white shadow-[0_30px_80px_rgba(13,27,42,0.45)] transition duration-200 sm:right-6 sm:top-6"
            style={{ animation: "planLockIn 0.22s cubic-bezier(0.16,1,0.3,1)" }}
          >
            <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-amber-400/20 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-12 left-0 h-28 w-28 rounded-full bg-sky-400/10 blur-3xl" />

            <div className="relative flex items-start justify-between gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 ring-1 ring-amber-300/30">
                <Sparkles size={18} className="text-amber-300" />
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white"
                aria-label="Dismiss"
              >
                <X size={16} />
              </button>
            </div>

            <h3 id={`${panelId}-title`} className="relative mt-4 text-lg font-extrabold tracking-tight">
              Unlock {featureName}
            </h3>
            <p className="relative mt-2 text-sm leading-relaxed text-slate-300">
              Available on <span className="font-semibold text-amber-300">{requiredPlanLabel}</span>.
              Upgrade your workspace to connect this integration in one click.
            </p>

            <Link
              href={billingHref}
              onClick={() => setOpen(false)}
              className="relative mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-amber-400 text-sm font-bold text-navy-950 transition hover:bg-amber-300"
            >
              View plans & upgrade
              <ArrowUpRight size={16} strokeWidth={2.5} />
            </Link>
            <p className="relative mt-3 text-center text-[11px] text-slate-500">
              Change plans anytime from Billing
            </p>
          </div>

          <style>{`
            @keyframes planLockIn {
              from { opacity: 0; transform: translateY(-10px) scale(0.96); }
              to { opacity: 1; transform: translateY(0) scale(1); }
            }
          `}</style>
        </div>
      ) : null}
    </>
  )
}
