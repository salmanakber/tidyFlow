"use client"

/**
 * Soft banner when the company is at / near plan caps (cleaners, properties, invoices, AI, PDF).
 */
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import axios from "axios"
import { AlertTriangle, ArrowUpRight, X } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"

type UsageSnap = {
  subscriptionActive?: boolean
  label?: string
  upgradeMessage?: string
  blocked?: {
    addCleaner?: boolean
    addProperty?: boolean
    addManager?: boolean
    invoices?: boolean
    ai?: boolean
    pdfGeneration?: boolean
  }
  usage?: {
    cleaners?: { current: number; max: number; atLimit: boolean }
    properties?: { current: number; max: number; atLimit: boolean }
    managers?: { current: number; max: number; atLimit: boolean }
    invoicesThisMonth?: { current: number; max: number; atLimit: boolean }
    aiThisMonth?: { current: number; max: number; atLimit: boolean }
    pdfGenerationsThisMonth?: { current: number; max: number; atLimit: boolean }
  }
  remaining?: {
    aiThisMonth?: number
    invoicesThisMonth?: number
    pdfGenerationsThisMonth?: number
  }
}

function authHeaders() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      : null
  const companyId =
    typeof window !== "undefined" ? localStorage.getItem("selectedCompanyId") : null
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (companyId) headers["X-Company-Id"] = companyId
  return headers
}

function nearLimit(u?: { current: number; max: number; atLimit: boolean }) {
  if (!u || !u.max || u.max >= 9990) return false
  if (u.atLimit) return true
  return u.current / u.max >= 0.85
}

export default function PlanLimitBanner() {
  const tx = useTx()
  const [snap, setSnap] = useState<UsageSnap | null>(null)
  const [dismissed, setDismissed] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await axios.get("/api/subscription/usage", { headers: authHeaders() })
      if (res.data?.success) setSnap(res.data.data)
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  if (dismissed || !snap?.subscriptionActive) return null

  const warnings: string[] = []
  if (nearLimit(snap.usage?.cleaners)) {
    warnings.push(
      `Cleaners ${snap.usage!.cleaners!.current}/${snap.usage!.cleaners!.max}`
    )
  }
  if (nearLimit(snap.usage?.properties)) {
    warnings.push(
      `Properties ${snap.usage!.properties!.current}/${snap.usage!.properties!.max}`
    )
  }
  if (nearLimit(snap.usage?.managers)) {
    warnings.push(
      `Managers ${snap.usage!.managers!.current}/${snap.usage!.managers!.max}`
    )
  }
  if (nearLimit(snap.usage?.invoicesThisMonth)) {
    warnings.push(
      `Invoices ${snap.usage!.invoicesThisMonth!.current}/${snap.usage!.invoicesThisMonth!.max} this month`
    )
  }
  if (nearLimit(snap.usage?.aiThisMonth)) {
    warnings.push(
      `AI ${snap.usage!.aiThisMonth!.current}/${snap.usage!.aiThisMonth!.max} this month`
    )
  }
  if (nearLimit(snap.usage?.pdfGenerationsThisMonth)) {
    warnings.push(
      `PDF reports ${snap.usage!.pdfGenerationsThisMonth!.current}/${snap.usage!.pdfGenerationsThisMonth!.max} this month`
    )
  }

  if (warnings.length === 0 && !snap.upgradeMessage) return null

  const atHard =
    !!snap.blocked?.addCleaner ||
    !!snap.blocked?.addProperty ||
    !!snap.blocked?.invoices ||
    !!snap.blocked?.ai ||
    !!snap.blocked?.pdfGeneration

  return (
    <div
      className={`mb-4 flex flex-wrap items-start justify-between gap-3 rounded-xl border px-4 py-3 ${
        atHard
          ? "border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
          : "border-slate-200 bg-slate-50 text-slate-800 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-200"
      }`}
    >
      <div className="flex min-w-0 flex-1 gap-2.5">
        <AlertTriangle
          size={18}
          className={`mt-0.5 shrink-0 ${atHard ? "text-amber-600" : "text-slate-400"}`}
        />
        <div className="min-w-0">
          <p className="text-sm font-bold">
            {atHard
              ? `${snap.label || tx("Plan")} limit reached`
              : `Approaching ${snap.label || "plan"} limits`}
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed opacity-80">
            {warnings.length > 0
              ? warnings.join(" · ")
              : snap.upgradeMessage}
            {atHard
              ? " — new adds for those resources are blocked until you upgrade or free seats."
              : ""}
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href="/account/billing"
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-navy-900 px-3 text-[11px] font-bold text-white hover:bg-navy-800"
        >{tx("Manage plan")}<ArrowUpRight size={12} />
        </Link>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="rounded-md p-1.5 opacity-50 hover:bg-black/5 hover:opacity-100"
          aria-label={tx("Dismiss")}
        >
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
