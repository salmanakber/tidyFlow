"use client"

import { useCallback, useEffect, useState } from "react"
import axios from "axios"
import Link from "next/link"
import { OpsCard, OpsEmpty, OpsFlash, OpsRefreshButton } from "@/components/ops/OpsChrome"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { AlertTriangle, Sparkles, Users } from "lucide-react"

function headers() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

export default function StaffingInsightsPanel() {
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
      else setError(res.data?.message || "Could not load insights")
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not load staffing insights")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const hrefFor = (key: string) => {
    const map: Record<string, string> = {
      rota: href("rota"),
      jobs: href("jobs"),
      supplies: href("supplies"),
      team: href("team"),
    }
    return map[key] || href("dashboard")
  }

  return (
    <OpsCard>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
            Premium insights
          </p>
          <h2 className="text-sm font-bold text-navy-900 dark:text-white">Staffing & supply</h2>
        </div>
        <OpsRefreshButton onClick={load} loading={loading} />
      </div>

      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      {loading && !data ? (
        <p className="py-8 text-center text-sm text-slate-400">Crunching the next 7 days…</p>
      ) : !data ? (
        <OpsEmpty message="No staffing data yet" />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
              <p className="text-[10px] font-bold uppercase text-slate-400">Cleaners</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">
                {data.activeCleaners}
              </p>
            </div>
            <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
              <p className="text-[10px] font-bold uppercase text-slate-400">Jobs / 7d</p>
              <p className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">
                {data.jobsNext7Days}
              </p>
            </div>
            <div className="rounded-lg border border-control-border bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
              <p className="text-[10px] font-bold uppercase text-slate-400">Unassigned</p>
              <p className="mt-1 text-xl font-extrabold text-amber-700">{data.unassignedTotal}</p>
            </div>
          </div>

          <div className="flex gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 p-4 dark:border-amber-900/40 dark:bg-amber-950/20">
            <Sparkles size={18} className="mt-0.5 flex-shrink-0 text-amber-700" />
            <p className="text-sm leading-relaxed text-navy-900 dark:text-amber-50">{data.narrative}</p>
          </div>

          {(data.understaffedDays || []).length > 0 && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <AlertTriangle size={12} className="text-amber-600" /> Risk days
              </p>
              <div className="flex flex-wrap gap-2">
                {data.understaffedDays.slice(0, 5).map((d: any) => (
                  <span
                    key={d.date}
                    className="rounded-lg border border-control-border bg-white px-2.5 py-1.5 font-mono text-[11px] font-bold text-navy-900 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                  >
                    {d.date} · {d.unassigned} open · {d.jobs} jobs
                  </span>
                ))}
              </div>
            </div>
          )}

          {(data.actions || []).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {data.actions.map((a: any) => (
                <Link
                  key={a.id}
                  href={hrefFor(a.hrefKey)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-navy-900 hover:border-amber-500 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                >
                  <Users size={13} />
                  {a.label}
                </Link>
              ))}
            </div>
          )}

          {!data.planAllowsSupplyForecast && (
            <p className="text-xs text-slate-400">
              Supply forecast detail unlocks on Premium — staffing heuristics still run on your plan.
            </p>
          )}
        </div>
      )}
    </OpsCard>
  )
}
