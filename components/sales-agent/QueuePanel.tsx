"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { saGet, saPost, LoadingBlock, ProgressBar } from "./shared"
import {
  RefreshCw,
  ListOrdered,
  CheckCircle2,
  AlertCircle,
  Activity,
  Clock,
  Loader2,
  AlertTriangle,
  Square,
} from "lucide-react"

type QueueData = {
  redis?: boolean
  counts?: Record<string, number>
  progressPct?: number
  groupProgress?: any[]
  stuckActive?: any[]
  waiting?: any[]
  active?: any[]
  delayed?: any[]
  failed?: any[]
  completed?: any[]
  howItWorks?: { discovery?: string; emails?: string }
  recentLogs?: any[]
}

export default function QueuePanel({
  compact = false,
  onQueueUpdate,
  onQueueBecameIdle,
}: {
  compact?: boolean
  onQueueUpdate?: (data: QueueData) => void
  onQueueBecameIdle?: () => void
}) {
  const [data, setData] = useState<QueueData | null>(null)
  const [loading, setLoading] = useState(true)
  const [showProgress, setShowProgress] = useState(false)
  const [unsticking, setUnsticking] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const wasBusy = useRef(false)
  const onUpdateRef = useRef(onQueueUpdate)
  const onIdleRef = useRef(onQueueBecameIdle)
  onUpdateRef.current = onQueueUpdate
  onIdleRef.current = onQueueBecameIdle

  const load = useCallback(async () => {
    try {
      const next = await saGet("/jobs")
      setData(next)
      onUpdateRef.current?.(next)

      const c = next?.counts || {}
      const busy = (c.active || 0) + (c.waiting || 0)
      if (busy > 0 || (next?.groupProgress || []).length) {
        wasBusy.current = true
        setShowProgress(true)
      } else if (wasBusy.current) {
        wasBusy.current = false
        setShowProgress(true)
        onIdleRef.current?.()
        setTimeout(() => setShowProgress(false), 4000)
      }
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const t = setInterval(load, 3000)
    return () => clearInterval(t)
  }, [load])

  const unstick = async () => {
    setUnsticking(true)
    setHint(null)
    try {
      const r = await saPost("/jobs", { action: "force_clear_find" })
      setHint(
        `Cleared find queue — waiting ${r.removedWaiting || 0}, delayed ${r.removedDelayed || 0}, active ${r.removedActive || 0}.` +
          (r.needsWorkerRestart
            ? ` ${r.lockedActive || 0} still locked — restart the automation worker now.`
            : " Autopilot paused.")
      )
      await load()
    } catch (e: any) {
      setHint(e.message || "Could not clear find queue")
    } finally {
      setUnsticking(false)
    }
  }

  const stopQueue = async () => {
    if (
      !window.confirm(
        "Stop the find/analyze queue now?\n\n• Removes waiting search jobs\n• Marks running groups as STOPPED\n• Pauses continuous Autopilot\n\nActive jobs already mid-crawl may need a worker restart to fully clear."
      )
    ) {
      return
    }
    setStopping(true)
    setHint(null)
    try {
      const r = await saPost("/jobs", { action: "stop_queue", stopEmails: false })
      setHint(
        `Queue stopped — removed ${r.removedWaiting || 0} waiting, ${r.removedDelayed || 0} delayed, ${r.removedActive || 0} active · ${r.groupsStopped || 0} groups stopped${
          r.ghostsRemoved ? ` · ${r.ghostsRemoved} empty ghost group(s) removed` : ""
        } · Autopilot paused. Progress numbers were searches finished, not leads in the list.`
      )
      // Clear local progress immediately so "314/5217" does not linger after Stop
      setData((prev) =>
        prev
          ? {
              ...prev,
              groupProgress: [],
              progressPct: 100,
              counts: {
                ...(prev.counts || {}),
                waiting: 0,
                active: 0,
                discoverWaiting: 0,
                discoverActive: 0,
                progressPct: 100,
              },
              waiting: [],
              active: [],
            }
          : prev
      )
      setShowProgress(false)
      wasBusy.current = false
      onIdleRef.current?.()
      await load()
    } catch (e: any) {
      setHint(e.message || "Could not stop queue")
    } finally {
      setStopping(false)
    }
  }

  if (loading && !data) return <LoadingBlock />

  const c = data?.counts || {}
  const busy = (c.active || 0) + (c.waiting || 0)
  const delayed = c.delayed || 0
  const failed = c.failed || 0
  const analyzeBusy = (c.analyzeActive || 0) + (c.analyzeWaiting || 0)
  const discoverBusy = (c.discoverActive || 0) + (c.discoverWaiting || 0)
  const groupRaw = data?.groupProgress?.[0]
  // Never show STOPPED ghost progress (e.g. 314/5217 with 0 companies)
  const group =
    groupRaw && groupRaw.status !== "STOPPED" && groupRaw.status !== "CANCELED" ? groupRaw : null
  const pct =
    typeof data?.progressPct === "number" && group
      ? data.progressPct
      : typeof c.progressPct === "number" && busy > 0
        ? c.progressPct
        : busy > 0
          ? 8
          : 100
  const stuckCount = data?.stuckActive?.length || c.stuckActive || 0

  const rows = [
    ...(data?.active || []).map((j: any) => ({ ...j, state: "active" })),
    ...(data?.waiting || []).map((j: any) => ({ ...j, state: "waiting" })),
    ...(data?.delayed || []).slice(0, 8).map((j: any) => ({ ...j, state: "delayed" })),
    ...(data?.failed || []).slice(0, 5).map((j: any) => ({ ...j, state: "failed" })),
    ...(data?.completed || []).slice(0, 5).map((j: any) => ({ ...j, state: "completed" })),
  ]

  return (
    <div className="space-y-3 rounded-xl border border-[#E3E7F0] bg-white p-3 shadow-sm sm:p-4">
      <div className="flex flex-col gap-2 border-b border-gray-100 pb-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <div className="rounded-lg bg-slate-100 p-1.5 text-[#0D1E36]">
            <ListOrdered className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0D1E36]">
              Live queue
            </h3>
            <p className="text-[11px] text-gray-400">
              {group
                ? `${group.createdCount ?? 0} companies · ${group.completedChunks}/${group.totalChunks} searches`
                : "Find · analyze · send jobs"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              data?.redis
                ? "border-green-100 bg-green-50 text-green-700"
                : "border-[#FEF3C7] bg-amber-50 text-[#D97706]"
            }`}
          >
            {data?.redis ? (
              <>
                <CheckCircle2 className="h-3 w-3" /> Online
              </>
            ) : (
              <>
                <AlertCircle className="h-3 w-3" /> Offline
              </>
            )}
          </span>

          {busy > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#FEF3C7] bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold uppercase text-[#B45309]">
              <Activity className="h-3 w-3" /> {busy} working
            </span>
          )}

          {(busy > 0 || (group && group.status !== "COMPLETED" && group.status !== "STOPPED")) && (
            <button
              type="button"
              onClick={stopQueue}
              disabled={stopping}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0B1B3B] px-2.5 py-1 text-[10px] font-bold text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {stopping ? <Loader2 className="h-3 w-3 animate-spin" /> : <Square className="h-3 w-3 fill-current" />}
              Stop queue
            </button>
          )}

          {stuckCount > 0 && (
            <button
              type="button"
              onClick={unstick}
              disabled={unsticking}
              className="inline-flex items-center gap-1 rounded-lg bg-rose-700 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-rose-800 disabled:opacity-60"
            >
              {unsticking ? <Loader2 className="h-3 w-3 animate-spin" /> : <AlertTriangle className="h-3 w-3" />}
              Unstick ({stuckCount})
            </button>
          )}

          <button
            type="button"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 text-[11px] font-semibold text-[#0D1E36] hover:bg-slate-50"
            onClick={load}
          >
            <RefreshCw className="h-3 w-3 text-[#D97706]" /> Refresh
          </button>
        </div>
      </div>

      {hint && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">
          {hint}
        </p>
      )}

      {(showProgress || group || busy > 0) && (
        <ProgressBar
          label={
            group
              ? `${group.label || "Lead search"} — ${group.createdCount ?? 0} companies saved · ${group.completedChunks}/${group.totalChunks} searches${
                  busy > 0 ? ` · ${busy} job(s)` : ""
                }`
              : busy > 0
                ? `Working — ${busy} job(s)${discoverBusy ? ` · ${discoverBusy} find` : ""}${
                    analyzeBusy ? ` · ${analyzeBusy} analyze` : ""
                  }${delayed ? ` · ${delayed} delayed` : ""}`
                : "Queue idle"
          }
          pct={busy > 0 || group ? Math.max(pct, group ? 2 : 8) : 100}
          tone={stuckCount > 0 ? "amber" : busy > 0 || group ? "navy" : "green"}
        />
      )}

      {group && (group.createdCount ?? 0) === 0 && (group.completedChunks ?? 0) > 5 && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
          <strong>{group.completedChunks} searches finished but 0 companies saved.</strong> That usually
          means search timed out, API/key issues, or everything was filtered. The Leads tab stays empty until
          a search actually creates companies. Hit <strong>Stop queue</strong>, then run a smaller Find
          (1 keyword · 1 country · 1–2 cities).
        </p>
      )}

      {busy > 0 && (
        <p className="text-[11px] leading-relaxed text-slate-500">
          Changing timestamps while % stays still usually means <strong>one search chunk is still crawling
          websites</strong> (can take a few minutes). That is normal. If a job stays Active over ~5–6 minutes,
          Autopilot self-heals hung finds; use <strong>Unstick</strong> only as a last resort.
        </p>
      )}

      {!compact && data?.howItWorks && (
        <p className="text-[11px] text-slate-500">
          {data.howItWorks.discovery} {data.howItWorks.emails}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-5">
        {[
          ["Active", c.active, "text-[#0D1E36] bg-slate-50 border-slate-200"],
          ["Waiting", c.waiting, "text-slate-500 bg-slate-50 border-slate-100"],
          ["Delayed", c.delayed, "text-[#B45309] bg-[#FEF3C7]/40 border-[#FEF3C7]"],
          ["Done", c.completed, "text-green-700 bg-green-50/50 border-green-100"],
          ["Failed", failed, "text-rose-700 bg-rose-50/50 border-rose-100"],
        ].map(([label, val, cls]) => (
          <div key={String(label)} className={`rounded-lg border p-2.5 ${cls}`}>
            <div className="font-mono text-lg font-bold tracking-tight">{val ?? 0}</div>
            <div className="text-[9px] font-bold uppercase tracking-wider opacity-80">{label}</div>
          </div>
        ))}
      </div>

      {rows.length === 0 ? (
        <div className="rounded-lg border border-gray-100 bg-slate-50 py-5 text-center">
          <p className="text-xs text-gray-400">No jobs in the queue right now.</p>
        </div>
      ) : (
        <div className="max-h-56 overflow-y-auto overflow-x-auto rounded-lg border border-gray-100">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-gray-100 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-gray-500">
                <th className="p-2 pl-3">State</th>
                <th className="p-2">Job</th>
                <th className="p-2">Target</th>
                <th className="p-2 text-right pr-3">Age / time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((j) => (
                <tr key={`${j.state}-${j.id}`} className="hover:bg-[#F8F9FC]">
                  <td className="p-2 pl-3">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        j.state === "failed"
                          ? "bg-rose-50 text-rose-700"
                          : j.state === "completed"
                            ? "bg-green-50 text-green-700"
                            : j.state === "active"
                              ? j.possiblyStuck
                                ? "bg-rose-100 text-rose-800"
                                : "bg-[#FEF3C7] text-[#B45309]"
                              : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {j.state}
                      {j.possiblyStuck ? " · stuck?" : ""}
                    </span>
                  </td>
                  <td className="p-2 font-mono text-[11px] font-semibold text-[#0D1E36]">{j.name}</td>
                  <td
                    className="max-w-[200px] truncate p-2 text-[11px] text-slate-500"
                    title={JSON.stringify(j.data)}
                  >
                    {j.data?.keyword
                      ? `${j.data.keyword}${j.data.city ? ` · ${j.data.city}` : ""}${
                          j.data.country ? ` · ${j.data.country}` : ""
                        }`
                      : j.data?.companyId
                        ? `lead #${j.data.companyId}`
                        : j.data?.sentEmailId
                          ? `email #${j.data.sentEmailId}`
                          : j.data?.discoveryGroupId
                            ? `group #${j.data.discoveryGroupId}`
                            : "—"}
                  </td>
                  <td className="p-2 pr-3 text-right font-mono text-[10px] text-gray-400">
                    {j.state === "active" && j.ageSec != null
                      ? `${j.ageSec}s running`
                      : j.finishedOn
                        ? new Date(j.finishedOn).toLocaleTimeString()
                        : j.processedOn
                          ? new Date(j.processedOn).toLocaleTimeString()
                          : j.timestamp
                            ? new Date(j.timestamp).toLocaleTimeString()
                            : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {!compact && data?.recentLogs?.length ? (
        <div className="space-y-1.5 border-t border-gray-100 pt-2">
          <div className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <h4 className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Recent activity
            </h4>
          </div>
          <ul className="max-h-28 space-y-1 overflow-y-auto rounded-lg border border-gray-100 bg-slate-50/50 p-2 text-xs text-slate-600">
            {data.recentLogs.slice(0, 12).map((log: any) => (
              <li key={log.id} className="flex items-start gap-2 leading-relaxed">
                <span className="shrink-0 font-mono text-[10px] text-gray-400">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </span>
                <span className="shrink-0 font-bold text-[#0D1E36]">{log.action}</span>
                <span className="truncate text-gray-500" title={log.message}>
                  {log.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
