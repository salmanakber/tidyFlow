"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import axios from "axios"
import { useRouter } from "next/navigation"
import { OpsCard, OpsEmpty, OpsFlash, OpsRefreshButton } from "@/components/ops/OpsChrome"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { AlertTriangle, Sparkles, ArrowRight } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"
import { getAdminAuthHeaders } from "@/lib/admin-session"

function headers() {
  return getAdminAuthHeaders()
}

type InsightAction = { id: string; label: string; hrefKey: string }

const HREF_LABELS: Record<string, string> = {
  rota: "Review rota",
  jobs: "Open jobs",
  supplies: "Check supplies",
  team: "View team",
  payroll: "Open payroll",
  bookings: "Open bookings",
}

function mapSingleHrefKey(raw: string): string | null {
  const key = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^\/+/, "")
    .replace(/^admin\//, "")
  if (!key) return null
  if (["rota", "schedule", "calendar", "coverage"].includes(key)) return "rota"
  if (["jobs", "tasks", "job", "task", "assign", "unassigned"].includes(key)) return "jobs"
  if (["supplies", "supply", "inventory", "stock"].includes(key)) return "supplies"
  if (["team", "cleaners", "staff", "users"].includes(key)) return "team"
  if (["payroll"].includes(key)) return "payroll"
  if (["bookings", "booking"].includes(key)) return "bookings"
  // Reject garbage like "rota|jobs|supplies|team" if somehow unsplit
  if (key.includes("|") || key.includes(",") || key.includes(" ")) return null
  return key
}

/** AI often returns "rota|jobs|supplies|team" — expand into real page keys. */
function expandHrefKeys(raw: unknown): string[] {
  const parts = String(raw || "")
    .split(/[|,/]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const mapped = parts
    .map(mapSingleHrefKey)
    .filter((k): k is string => !!k)
  return Array.from(new Set(mapped))
}

function normalizeHrefKey(raw: unknown): string {
  return expandHrefKeys(raw)[0] || "jobs"
}

function fallbackActions(data: any): InsightAction[] {
  const actions: InsightAction[] = []
  if (Number(data?.unassignedTotal || 0) > 0) {
    actions.push({ id: "fb-jobs", label: tx("Assign open jobs"), hrefKey: "jobs" })
  }
  if ((data?.understaffedDays || []).length > 0) {
    actions.push({ id: "fb-rota", label: tx("Review rota coverage"), hrefKey: "rota" })
  }
  actions.push({ id: "fb-team", label: tx("View team"), hrefKey: "team" })
  if (data?.planAllowsSupplyForecast) {
    actions.push({ id: "fb-supplies", label: tx("Check supplies"), hrefKey: "supplies" })
  }
  return actions.slice(0, 4)
}

export default function StaffingInsightsPanel() {
  const tx = useTx()
  const router = useRouter()
  const { href } = useCompanyWorkspace()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      const res = await axios.get("/api/ai/staffing-insights", { headers: headers() })
      if (res.data?.success) setData(res.data.data)
      else setError(res.data?.message || tx("Could not load insights"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Could not load staffing insights"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const hrefFor = useCallback(
    (key: string) => {
      const page = normalizeHrefKey(key)
      try {
        return href(page)
      } catch {
        return href("jobs")
      }
    },
    [href]
  )

  const actions = useMemo(() => {
    const raw = Array.isArray(data?.actions) ? (data.actions as InsightAction[]) : []
    const cleaned: InsightAction[] = []
    const seen = new Set<string>()
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i]
      const keys = expandHrefKeys(a?.hrefKey)
      const label = String(a?.label || "").trim()
      // One mashed label + many keys ("View Rota, Jobs, Supplies, Team") → one button per key
      if (keys.length > 1) {
        for (const key of keys) {
          if (seen.has(key)) continue
          seen.add(key)
          cleaned.push({
            id: `${a?.id || `a-${i}`}-${key}`,
            label: HREF_LABELS[key] || `Open ${key}`,
            hrefKey: key,
          })
        }
        continue
      }
      const key = keys[0] || normalizeHrefKey(a?.hrefKey)
      if (seen.has(key)) continue
      seen.add(key)
      cleaned.push({
        id: String(a?.id || `a-${i}`),
        label: label || HREF_LABELS[key] || tx("Open"),
        hrefKey: key,
      })
    }

    if (cleaned.length > 0) return cleaned.slice(0, 4)
    if (!data) return []
    return fallbackActions(data)
  }, [data])

  const go = (key: string) => {
    const target = hrefFor(key)
    if (!target || target === "#" ) return
    router.push(target)
  }

  return (
    <OpsCard>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">{tx("Premium insights")}</p>
          <h2 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Staffing & supply")}</h2>
        </div>
        <OpsRefreshButton onClick={load} loading={loading} />
      </div>

      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      {loading && !data ? (
        <p className="py-8 text-center text-sm text-slate-400">{tx("Crunching the next 7 days…")}</p>
      ) : !data ? (
        <OpsEmpty message={tx("No staffing data yet")} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
              <p className="text-[10px] font-bold uppercase text-slate-400">{tx("Cleaners")}</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">
                {data.activeCleaners}
              </p>
            </div>
            <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
              <p className="text-[10px] font-bold uppercase text-slate-400">{tx("Jobs / 7d")}</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">
                {data.jobsNext7Days}
              </p>
            </div>
            <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
              <p className="text-[10px] font-bold uppercase text-slate-400">{tx("Unassigned")}</p>
              <p className="mt-1 text-xl font-extrabold text-amber-700">{data.unassignedTotal}</p>
            </div>
          </div>

          <div className="flex gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 dark:border-amber-900/40 dark:bg-amber-950/20">
            <Sparkles size={18} className="mt-0.5 flex-shrink-0 text-amber-700" />
            <p className="text-sm leading-relaxed text-navy-900 dark:text-amber-50">{tx(data.narrative)}</p>
          </div>

          {(data.understaffedDays || []).length > 0 && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <AlertTriangle size={12} className="text-amber-600" />{tx("Risk days")}</p>
              <div className="flex flex-wrap gap-2">
                {data.understaffedDays.slice(0, 5).map((d: any) => (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => go("rota")}
                    className="rounded-lg border border-control-border bg-white px-2.5 py-1.5 font-mono text-[11px] font-bold text-navy-900 hover:border-amber-500 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                    title={tx("Open rota")}
                  >
                    {d.date} · {tx("{{count}} open", { count: d.unassigned })} · {tx("{{count}} jobs", { count: d.jobs })}
                  </button>
                ))}
              </div>
            </div>
          )}

          {actions.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {actions.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => go(a.hrefKey)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-navy-900 hover:border-amber-500 hover:bg-amber-50 dark:border-navy-700 dark:bg-navy-950 dark:text-white dark:hover:bg-navy-900"
                >
                  {tx(a.label)}
                  <ArrowRight size={13} className="opacity-60" />
                </button>
              ))}
            </div>
          )}

          {!data.planAllowsSupplyForecast && (
            <p className="text-xs text-slate-400">{tx("Supply forecast detail unlocks on Premium — staffing heuristics still run on your plan.")}</p>
          )}
        </div>
      )}
    </OpsCard>
  )
}
