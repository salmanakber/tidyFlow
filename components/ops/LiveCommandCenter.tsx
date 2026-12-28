"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import {
  OpsPageHeader,
  OpsKpi,
  OpsRefreshButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsCard,
  OpsSkeleton,
} from "@/components/ops/OpsChrome"
import { OpsDrawer, OpsSecondaryButton, OpsField, opsFieldCls } from "@/components/ops/OpsForm"
import { OpsPrimaryButton } from "@/components/ops/OpsChrome"
import LiveFleetMap, {
  type FleetMapMarker,
  type FleetMapGeofence,
  type FleetMapTrail,
} from "@/components/ops/LiveFleetMap"
import LiveFleetGlobe from "@/components/ops/LiveFleetGlobe"
import {
  fetchLiveCleaners,
  fetchActiveTrackingJobs,
  fetchTaskLocationLogs,
  mapsUrl,
  type LiveCleaner,
  type ActiveTrackingJob,
} from "@/lib/ops-tracking"
import {
  mergeCleanerLocationUpdate,
  computeCoverage,
  buildExceptions,
  buildIncidentTimeline,
  signalFromUpdatedAt,
  ageLabel,
  scheduleVsReality,
  type FleetFilter,
  type FleetException,
} from "@/lib/live-fleet"
import { useOpsRealtime } from "@/hooks/useOpsRealtime"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { adminGet, adminPatch } from "@/lib/admin-session"
import { getAiLiveAlerts, type AiLiveAlert } from "@/lib/ops-ai"
import {
  Crosshair,
  Radio,
  ShieldAlert,
  MapPin,
  Clock3,
  Phone,
  ExternalLink,
  Sparkles,
  Play,
  Pause,
  X,
  AlertTriangle,
  Wifi,
  WifiOff,
  Users,
  Focus,
  MessageSquare,
  Globe2,
  Map,
  Maximize2,
  Minimize2,
  SkipBack,
  SkipForward,
  Building2,
  UserRound,
} from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"
import { localizeSignal } from "@/i18n/localizeGenerated"

type ViewTab = "fleet" | "exceptions" | "sos" | "playback" | "timeline"

function asSosList(data: any): any[] {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.alerts)) return data.alerts
  if (Array.isArray(data?.items)) return data.items
  return []
}

function personName(u: any) {
  if (!u) return "—"
  return [u.firstName, u.lastName].filter(Boolean).join(" ").trim() || u.email || u.name || "—"
}

function FloatingKpi({
  label,
  value,
  warn,
}: {
  label: string
  value: string | number
  warn?: boolean
}) {
  return (
    <div
      className={`rounded-xl border border-[#E3E3E5] bg-white/95 px-3 py-2 shadow-md backdrop-blur-sm ${
        warn ? "border-red-200" : ""
      }`}
    >
      <p className="text-[10px] font-medium uppercase tracking-wide text-[#6D7175]">{label}</p>
      <p
        className={`mt-0.5 text-lg font-semibold tabular-nums ${
          warn ? "text-red-600" : "text-[#303030]"
        }`}
      >
        {value}
      </p>
    </div>
  )
}

/**
 * Full fleet command center — realtime map, triage, SOS, playback, AI alerts.
 * Web read-only (no GPS ping). Uses company AI config for smart alerts.
 */
export default function LiveCommandCenter({
  initialTab = "fleet",
}: {
  initialTab?: ViewTab
}) {
  const tx = useTx()
  const { href: wsHref } = useCompanyWorkspace()
  const [live, setLive] = useState<LiveCleaner[]>([]); const [jobs, setJobs] = useState<ActiveTrackingJob[]>([]); const [sos, setSos] = useState<any[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [tab, setTab] = useState<ViewTab>(initialTab); const [mapMode, setMapMode] = useState<"globe" | "map">("map")
  const [fleetFullscreen, setFleetFullscreen] = useState(false)
  const [viewportH, setViewportH] = useState(800)

  useEffect(() => {
    const sync = () => setViewportH(window.innerHeight)
    sync()
    window.addEventListener("resize", sync)
    return () => window.removeEventListener("resize", sync)
  }, [])

  useEffect(() => {
    if (!fleetFullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFleetFullscreen(false)
    }
    window.addEventListener("keydown", onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      window.removeEventListener("keydown", onKey)
      document.body.style.overflow = prev
    }
  }, [fleetFullscreen])
  const [filter, setFilter] = useState<FleetFilter>("all"); const [focusedJobIds, setFocusedJobIds] = useState<number[]>([]); const [selected, setSelected] = useState<FleetMapMarker | null>(null); const [actionOpen, setActionOpen] = useState(false); const [sosBusy, setSosBusy] = useState<number | null>(null); const [sosNotes, setSosNotes] = useState(""); const [focusLatLng, setFocusLatLng] = useState<{ lat: number; lng: number } | null>(null); const [playbackJobId, setPlaybackJobId] = useState<number | null>(null); const [playbackLogs, setPlaybackLogs] = useState<
    Array<{ lat: number; lng: number; at: string; within?: boolean | null }>
  >([]); const [playbackIdx, setPlaybackIdx] = useState(0); const [playbackPlaying, setPlaybackPlaying] = useState(false); const [playbackSpeed, setPlaybackSpeed] = useState<1 | 2 | 4>(1); const [playbackChoices, setPlaybackChoices] = useState<Array<{ taskId: number; title: string; status?: string; address?: string | null }>>([]); const [playbackMeta, setPlaybackMeta] = useState<{ title: string; address: string | null; lat: number | null; lng: number | null; status?: string } | null>(null); const [aiAlerts, setAiAlerts] = useState<AiLiveAlert[]>([]); const [aiGenerated, setAiGenerated] = useState(false); const softRefetchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadSos = useCallback(async () => {
    try {
      const res = await adminGet("/api/safety/sos", { params: { status: "active" } })
      if (res.data?.success !== false) setSos(asSosList(res.data?.data))
      else setSos([])
    } catch {
      setSos([])
    }
  }, [])

  const loadTracking = useCallback(async () => {
    const [liveList, active] = await Promise.all([
      fetchLiveCleaners(),
      fetchActiveTrackingJobs(),
    ])
    setLive(liveList)
    setJobs(active.jobs)
  }, [])

  const load = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      await Promise.all([loadTracking(), loadSos()])
    } catch (e: any) {
      setError(e?.response?.data?.message || tx("Failed to load fleet"))
    } finally {
      setLoading(false)
    }
  }, [loadTracking, loadSos])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    setTab(initialTab)
  }, [initialTab])

  // Soft poll as backup when socket offline
  useEffect(() => {
    const id = setInterval(() => {
      loadTracking().catch(() => undefined)
      loadSos().catch(() => undefined)
    }, 45000)
    return () => clearInterval(id)
  }, [loadTracking, loadSos])

  const scheduleSoftRefetch = useCallback(() => {
    if (softRefetchTimer.current) clearTimeout(softRefetchTimer.current)
    softRefetchTimer.current = setTimeout(() => {
      loadTracking().catch(() => undefined)
      loadSos().catch(() => undefined)
    }, 2500)
  }, [loadTracking, loadSos])

  const { status: socketStatus } = useOpsRealtime((eventName, payload) => {
    if (eventName === "cleaner:location" && payload) {
      setLive((prev) => mergeCleanerLocationUpdate(prev, payload))
      // Also patch active job cleaner coords when present
      const uid = Number(payload.userId)
      const tid = payload.taskId != null ? Number(payload.taskId) : null
      if (uid && (payload.latitude != null || payload.longitude != null)) {
        setJobs((prev) =>
          prev.map((j) => {
            if (tid && j.taskId !== tid) return j
            return {
              ...j,
              cleaners: (j.cleaners || []).map((c) =>
                c.userId === uid
                  ? {
                      ...c,
                      latitude: payload.latitude ?? c.latitude,
                      longitude: payload.longitude ?? c.longitude,
                      updatedAt: payload.updatedAt || new Date().toISOString(),
                      withinGeofence: payload.withinGeofence ?? c.withinGeofence,
                      distanceFromProperty:
                        payload.distanceFromProperty ?? c.distanceFromProperty,
                      trackerActive: true,
                    }
                  : c
              ),
              hasOffSiteCleaner:
                payload.withinGeofence === false
                  ? true
                  : j.hasOffSiteCleaner,
            }
          })
        )
      }
      return
    }
    if (eventName === "safety:sos") {
      void loadSos()
      try {
        if (typeof window !== "undefined" && "Notification" in window) {
          if (Notification.permission === "granted") {
            new Notification("TidyFlow SOS", {
              body: payload?.cleanerName
                ? `${payload.cleanerName} triggered SOS`
                : tx("Emergency alert"),
            })
          } else if (Notification.permission === "default") {
            Notification.requestPermission().catch(() => undefined)
          }
        }
      } catch {
        /* ignore */
      }
      return
    }
    scheduleSoftRefetch()
  }, true)

  const coverage = useMemo(() => computeCoverage(jobs), [jobs])
  const exceptions = useMemo(
    () => buildExceptions({ sos, live, jobs }),
    [sos, live, jobs, tx.language]
  )
  const timeline = useMemo(
    () => buildIncidentTimeline({ sos, jobs, live }),
    [sos, jobs, live, tx.language]
  )

  // AI smart alerts (company AI config)
  useEffect(() => {
    if (loading) return
    let cancelled = false
    const t = setTimeout(() => {
      void getAiLiveAlerts({
        coveragePct: coverage.coveragePct,
        offSite: coverage.offSite,
        stale: coverage.stale,
        noGps: coverage.noGps,
        sosCount: exceptions.filter((e) => e.kind === "sos").length,
        exceptions: exceptions.slice(0, 10).map((e) => ({
          kind: e.kind,
          title: e.title,
          detail: e.detail,
        })),
      }).then((res) => {
        if (cancelled) return
        setAiAlerts(res.alerts)
        setAiGenerated(res.aiGenerated)
      })
    }, 600)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [
    loading,
    coverage.coveragePct,
    coverage.offSite,
    coverage.stale,
    coverage.noGps,
    exceptions.length,
  ])

  const filteredExceptions = useMemo(() => {
    if (filter === "all") return exceptions
    if (filter === "offsite") return exceptions.filter((e) => e.kind === "offsite")
    if (filter === "stale") return exceptions.filter((e) => e.kind === "stale")
    if (filter === "nogps") return exceptions.filter((e) => e.kind === "no_gps")
    if (filter === "sos") return exceptions.filter((e) => e.kind === "sos")
    if (filter === "break") return exceptions.filter((e) => e.kind === "break")
    return exceptions
  }, [exceptions, filter])

  const visibleJobs = useMemo(() => {
    if (focusedJobIds.length === 0) return jobs
    return jobs.filter((j) => focusedJobIds.includes(j.taskId))
  }, [jobs, focusedJobIds])

  const mapData = useMemo(() => {
    const markers: FleetMapMarker[] = []
    const geofences: FleetMapGeofence[] = []
    const trails: FleetMapTrail[] = []

    if (tab === "playback") {
      if (playbackMeta?.lat != null && playbackMeta?.lng != null) {
        geofences.push({
          id: `geo-playback-${playbackJobId}`,
          lat: playbackMeta.lat,
          lng: playbackMeta.lng,
          radiusM: 150,
          label: playbackMeta.address || playbackMeta.title,
        })
        markers.push({
          id: `prop-playback-${playbackJobId}`,
          lat: playbackMeta.lat,
          lng: playbackMeta.lng,
          label: playbackMeta.address || playbackMeta.title,
          sub: playbackMeta.status,
          kind: "property",
          meta: { taskId: playbackJobId },
        })
      }
      if (playbackLogs.length > 0) {
        const start = playbackLogs[0]
        const current = playbackLogs[Math.min(playbackIdx, playbackLogs.length - 1)]
        markers.push({
          id: "playback-start",
          lat: start.lat,
          lng: start.lng,
          label: tx("Visit start"),
          sub: new Date(start.at).toLocaleString(),
          kind: "playback",
          meta: { role: "start", taskId: playbackJobId },
        })
        if (current) {
          markers.push({
            id: "playback-now",
            lat: current.lat,
            lng: current.lng,
            label: playbackMeta?.title || tx("Current point"),
            sub: [
              new Date(current.at).toLocaleString(),
              current.within === false ? tx("Off-site") : current.within ? tx("On-site") : null,
            ]
              .filter(Boolean)
              .join(" · "),
            kind: "playback",
            signal: "live",
            warn: current.within === false,
            meta: { role: "now", taskId: playbackJobId },
          })
        }
        trails.push({
          id: "playback",
          points: playbackLogs,
          color: "#D97706",
        })
      }
      return { markers, geofences, trails }
    }

    for (const a of sos) {
      if (a.latitude == null || a.longitude == null) continue
      markers.push({
        id: `sos-${a.id}`,
        lat: Number(a.latitude),
        lng: Number(a.longitude),
        label: `SOS · ${personName(a.user) || a.cleanerName || tx("Alert")}`,
        sub: String(a.status || "active"),
        kind: "sos",
        warn: true,
        signal: "live",
        meta: { sosId: a.id, taskId: a.taskId },
      })
    }

    for (const j of visibleJobs) {
      if (j.propertyLatitude != null && j.propertyLongitude != null) {
        geofences.push({
          id: `geo-${j.taskId}`,
          lat: Number(j.propertyLatitude),
          lng: Number(j.propertyLongitude),
          radiusM: j.geofenceRadius || 150,
          label: j.propertyAddress || j.title,
          warn: j.hasOffSiteCleaner,
        })
        markers.push({
          id: `prop-${j.taskId}`,
          lat: Number(j.propertyLatitude),
          lng: Number(j.propertyLongitude),
          label: j.propertyAddress || j.title || `Job #${j.taskId}`,
          sub: j.status,
          kind: "property",
          meta: { taskId: j.taskId },
        })
      }
      for (const c of j.cleaners || []) {
        if (c.recentGps && c.recentGps.length > 1) {
          trails.push({
            id: `trail-${j.taskId}-${c.userId}`,
            warn: c.withinGeofence === false,
            points: c.recentGps.map((g) => ({
              lat: Number(g.latitude),
              lng: Number(g.longitude),
              at: g.recordedAt,
            })),
          })
        }
        if (c.latitude == null || c.longitude == null) continue
        const sig = signalFromUpdatedAt(c.updatedAt, c.trackerActive)
        markers.push({
          id: `c-${j.taskId}-${c.userId}`,
          lat: Number(c.latitude),
          lng: Number(c.longitude),
          label: c.name,
          sub: [
            localizeSignal(sig),
            ageLabel(c.updatedAt),
            c.onBreak ? tx("Break") : null,
            c.withinGeofence === false ? tx("Off-site") : c.withinGeofence ? tx("On-site") : null,
            scheduleVsReality(c, j.scheduledDate).label,
          ]
            .filter(Boolean)
            .join(" · "),
          kind: "cleaner",
          warn: c.withinGeofence === false || scheduleVsReality(c, j.scheduledDate).late,
          signal: sig,
          meta: { taskId: j.taskId, userId: c.userId, name: c.name },
        })
      }
    }

    // Live cleaners not yet on a visible job card
    for (const c of live) {
      if (c.latitude == null || c.longitude == null) continue
      if (focusedJobIds.length && c.taskId && !focusedJobIds.includes(c.taskId)) continue
      const already = markers.some(
        (m) => m.meta?.userId === c.userId || m.id === `c-${c.taskId}-${c.userId}`
      )
      if (already) continue
      const sig = signalFromUpdatedAt(c.updatedAt, c.isLive)
      markers.push({
        id: `live-${c.userId}`,
        lat: Number(c.latitude),
        lng: Number(c.longitude),
        label: c.name,
        sub: [localizeSignal(sig), ageLabel(c.updatedAt), c.taskTitle].filter(Boolean).join(" · "),
        kind: "cleaner",
        warn: c.withinGeofence === false,
        signal: sig,
        meta: { taskId: c.taskId, userId: c.userId, name: c.name },
      })
    }

    return { markers, geofences, trails }
  }, [visibleJobs, live, sos, focusedJobIds, tab, playbackLogs, playbackIdx, playbackJobId, playbackMeta, tx.language])

  // Playback animation
  useEffect(() => {
    if (!playbackPlaying || playbackLogs.length < 2) return
    const id = setInterval(() => {
      setPlaybackIdx((i) => {
        if (i >= playbackLogs.length - 1) {
          setPlaybackPlaying(false)
          return i
        }
        return i + 1
      })
    }, Math.round(700 / playbackSpeed))
    return () => clearInterval(id)
  }, [playbackPlaying, playbackLogs.length, playbackSpeed])

  useEffect(() => {
    if (tab !== "playback" || playbackLogs.length === 0) return
    const p = playbackLogs[Math.min(playbackIdx, playbackLogs.length - 1)]
    if (p) setFocusLatLng({ lat: p.lat, lng: p.lng })
  }, [playbackIdx, playbackLogs, tab])

  const startPlayback = async (taskId: number) => {
    setTab("playback")
    setMapMode("map")
    setPlaybackJobId(taskId)
    setPlaybackPlaying(false)
    setPlaybackIdx(0)
    setPlaybackLogs([])
    const [logs, taskRes] = await Promise.all([
      fetchTaskLocationLogs(taskId),
      adminGet(`/api/tasks/${taskId}`).catch(() => null),
    ])
    const task = taskRes?.data?.data?.task || taskRes?.data?.data || taskRes?.data?.task || {}
    const property = task.property || {}
    const job = jobs.find((j) => j.taskId === taskId)
    const lat = Number(property.latitude ?? job?.propertyLatitude)
    const lng = Number(property.longitude ?? job?.propertyLongitude)
    setPlaybackMeta({
      title: task.title || job?.title || `Job #${taskId}`,
      address: property.address || job?.propertyAddress || null,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      status: task.status || job?.status,
    })
    const pts = logs
      .filter((l) => l.latitude != null && l.longitude != null)
      .map((l) => ({
        lat: Number(l.latitude),
        lng: Number(l.longitude),
        at: l.recordedAt || l.createdAt || new Date().toISOString(),
        within: l.withinGeofence,
      }))
      .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
    setPlaybackLogs(pts)
    if (pts[0]) setFocusLatLng({ lat: pts[0].lat, lng: pts[0].lng })
    else if (Number.isFinite(lat) && Number.isFinite(lng)) setFocusLatLng({ lat, lng })
    if (!pts.length) setToast(tx("No GPS history for this job yet"))
  }

  useEffect(() => {
    if (tab !== "playback") return
    let alive = true
    void adminGet("/api/tasks", { params: { page: 1, limit: 20 } })
      .then((res) => {
        if (!alive) return
        const list = res.data?.data?.tasks || res.data?.data || []
        const rows = Array.isArray(list) ? list : []
        setPlaybackChoices(
          rows.map((row: { id: number; title?: string; status?: string; property?: { address?: string | null }; propertyAddress?: string | null }) => ({
            taskId: row.id,
            title: row.title || `Job ${row.id}`,
            status: row.status,
            address: row.property?.address || row.propertyAddress || null,
          }))
        )
      })
      .catch(() => {
        if (alive) setPlaybackChoices([])
      })
    return () => {
      alive = false
    }
  }, [tab])

  const toggleJobFocus = (taskId: number) => {
    setFocusedJobIds((prev) => {
      if (prev.includes(taskId)) return prev.filter((id) => id !== taskId)
      // Allow up to 2 for split compare
      if (prev.length >= 2) return [prev[1], taskId]
      return [...prev, taskId]
    })
    const j = jobs.find((x) => x.taskId === taskId)
    if (j?.propertyLatitude != null && j.propertyLongitude != null) {
      setFocusLatLng({
        lat: Number(j.propertyLatitude),
        lng: Number(j.propertyLongitude),
      })
    }
  }

  const openException = (e: FleetException) => {
    if (e.lat != null && e.lng != null) {
      setFocusLatLng({ lat: e.lat, lng: e.lng })
    }
    if (e.taskId) {
      setFocusedJobIds((prev) =>
        prev.includes(e.taskId!) ? prev : [...prev.slice(-1), e.taskId!]
      )
    }
    setSelected({
      id: e.id,
      lat: e.lat || 0,
      lng: e.lng || 0,
      label: e.title,
      sub: e.detail,
      kind: e.kind === "sos" ? "sos" : "cleaner",
      warn: e.urgency === "critical",
      meta: { taskId: e.taskId, userId: e.userId, sosId: e.id.startsWith("sos-") ? Number(e.id.replace("sos-", "")) : undefined },
    })
    setActionOpen(true)
  }

  const resolveSos = async (id: number, status: "acknowledged" | "resolved") => {
    try {
      setSosBusy(id)
      const res = await adminPatch(`/api/safety/sos/${id}`, {
        status,
        notes: sosNotes || undefined,
      })
      if (res.data?.success !== false) {
        setToast(status === "resolved" ? tx("SOS resolved") : tx("SOS acknowledged"))
        setSosNotes("")
        setActionOpen(false)
        await loadSos()
      } else setError(res.data?.message || tx("SOS update failed"))
    } catch (e: any) {
      setError(e?.response?.data?.message || tx("SOS update failed"))
    } finally {
      setSosBusy(null)
    }
  }

  if (loading && live.length === 0 && jobs.length === 0) {
    return (
      <div className="space-y-4 p-1">
        <OpsSkeleton rows={3} cols={4} />
        <OpsSkeleton rows={8} cols={4} />
      </div>
    )
  }

  const sosActive = exceptions.filter((e) => e.kind === "sos").length

  const globeImmersive =
    fleetFullscreen && mapMode === "globe" && tab !== "playback"
  const fleetMapHeight = fleetFullscreen
    ? Math.max(560, viewportH - (globeImmersive ? 108 : 200))
    : mapMode === "globe"
      ? 520
      : tab === "playback"
        ? 540
        : 500

  return (
    <div className="space-y-4">
      <OpsPageHeader
        eyebrow={tx("Fleet command")}
        title={tx("Live monitor")}
        subtitle={tx("Realtime GPS · geofence · exceptions · SOS — last known when signal drops")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold ${
                socketStatus === "live"
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : socketStatus === "connecting"
                    ? "bg-amber-50 text-amber-700"
                    : "bg-slate-100 text-slate-500"
              }`}
            >
              {socketStatus === "live" ? <Wifi size={11} /> : <WifiOff size={11} />}
              {socketStatus === "live" ? tx("SOCKET LIVE") : socketStatus === "connecting" ? tx("CONNECTING") : tx("POLLING")}
            </span>
            <OpsRefreshButton onClick={load} loading={loading} />
          </div>
        }
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      {/* Coverage health */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <OpsKpi label={tx("Coverage")} value={`${coverage.coveragePct}%`} hint={tx("Live GPS on active")} />
        <OpsKpi label={tx("Active jobs")} value={coverage.activeJobs} />
        <OpsKpi label={tx("Live GPS")} value={coverage.withLiveGps} />
        <OpsKpi label={tx("Stale")} value={coverage.stale} hint={tx(">3 min")} />
        <OpsKpi label={tx("Off-site")} value={coverage.offSite} hint={coverage.offSite ? tx("Outside fence") : undefined} />
        <OpsKpi label={tx("SOS")} value={sosActive} hint={sosActive ? tx("Respond now") : tx("Clear")} />
      </div>

      {/* AI smart alerts */}
      {aiAlerts.length > 0 && (
        <section className="overflow-hidden rounded-xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white dark:border-amber-900/40 dark:from-amber-950/20 dark:to-navy-950">
          <div className="flex items-center justify-between gap-2 border-b border-amber-100 px-4 py-2 dark:border-navy-800">
            <p className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              <Sparkles size={12} />
              {aiGenerated ? tx("AI ops alerts · your config") : tx("Ops alerts")}
            </p>
          </div>
          <ul className="divide-y divide-amber-100 dark:divide-navy-800">
            {aiAlerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-navy-900 dark:text-white">{tx(a.title)}</p>
                  <p className="text-xs text-slate-500">{tx(a.detail)}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (a.action === "resolve_sos") setTab("sos")
                    else setTab("exceptions")
                  }}
                  className="shrink-0 rounded-lg bg-amber-600 px-2.5 py-1 text-[10px] font-bold uppercase text-white hover:bg-amber-700"
                >{tx("Review")}</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 rounded-xl border border-control-border bg-white p-1 dark:border-navy-800 dark:bg-navy-950">
        {(
          [
            ["fleet", tx("Fleet map")],
            ["exceptions", `${tx("Exceptions")} (${exceptions.length})`],
            ["sos", `SOS (${sosActive})`],
            ["playback", tx("Playback")],
            ["timeline", tx("Timeline")],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id)
              if (id === "playback") setMapMode("map")
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
              tab === id
                ? "bg-navy-950 text-amber-300"
                : "text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-navy-900"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        className={
          fleetFullscreen
            ? `fixed inset-0 z-[70] flex flex-col p-2 sm:p-3 ${
                globeImmersive ? "bg-[#F6F6F7]" : "bg-slate-100 dark:bg-navy-950"
              }`
            : "grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(300px,0.85fr)]"
        }
      >
        {fleetFullscreen && (
          <div
            className={`mb-2 flex flex-shrink-0 items-center gap-3 ${
              globeImmersive ? "justify-end px-1" : "justify-between rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm dark:border-navy-800 dark:bg-control-darkCard"
            }`}
          >
            {!globeImmersive && (
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{tx("Fleet command")}</p>
                <p className="text-sm font-extrabold text-navy-900 dark:text-white">{tx("Fullscreen live operations")}</p>
              </div>
            )}
            <button
              type="button"
              onClick={() => setFleetFullscreen(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3E3E5] bg-white px-3 py-2 text-xs font-semibold text-[#303030] shadow-sm hover:bg-[#FAFAFA] dark:border-navy-700 dark:bg-navy-950 dark:text-slate-200"
            >
              <Minimize2 size={14} /> {globeImmersive ? tx("Exit full screen") : tx("Exit fullscreen")}
            </button>
          </div>
        )}

        <div
          className={
            fleetFullscreen
              ? globeImmersive
                ? "grid min-h-0 flex-1 gap-2 overflow-hidden xl:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]"
                : "grid min-h-0 flex-1 gap-3 overflow-hidden lg:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.9fr)]"
              : "contents"
          }
        >
        <div className={`space-y-3 ${fleetFullscreen ? "min-h-0 overflow-y-auto" : ""}`}>
          {(tab === "fleet" || tab === "playback" || tab === "exceptions" || fleetFullscreen) && (
            <OpsCard
              padding={false}
              className={
                globeImmersive
                  ? "relative min-h-0 flex-1 overflow-hidden border-[#E3E3E5] bg-[#F6F6F7] shadow-sm"
                  : undefined
              }
            >
              {!globeImmersive && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-control-border px-4 py-2.5 dark:border-navy-800">
                  <div className="flex items-center gap-2">
                    <Crosshair size={15} className="text-amber-600" />
                    <p className="text-sm font-bold text-navy-900 dark:text-white">
                      {tab === "playback" && !fleetFullscreen
                        ? tx("Playback map")
                        : mapMode === "globe"
                          ? tx("Live fleet globe")
                          : tx("Live fleet map")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {(tab !== "playback" || fleetFullscreen) && (
                      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-navy-800 dark:bg-navy-950">
                        <button
                          type="button"
                        onClick={() => {
                          setMapMode("globe")
                        }}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${
                            mapMode === "globe"
                              ? "bg-navy-900 text-amber-300"
                              : "text-slate-500 hover:text-navy-800 dark:hover:text-slate-200"
                          }`}
                        >
                          <Globe2 size={12} />{tx("Globe")}</button>
                        <button
                          type="button"
                          onClick={() => setMapMode("map")}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold ${
                            mapMode === "map"
                              ? "bg-navy-900 text-amber-300"
                              : "text-slate-500 hover:text-navy-800 dark:hover:text-slate-200"
                          }`}
                        >
                          <Map size={12} />{tx("Flat")}</button>
                      </div>
                    )}
                    {focusedJobIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFocusedJobIds([])}
                        className="text-[11px] font-bold text-amber-700"
                      >
                        Clear focus ({focusedJobIds.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFleetFullscreen((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:border-amber-500 hover:text-amber-700 dark:border-navy-700 dark:text-slate-300"
                      title={fleetFullscreen ? tx("Exit fullscreen") : tx("Fullscreen")}
                    >
                      {fleetFullscreen ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                      {fleetFullscreen ? tx("Exit") : tx("Fullscreen")}
                    </button>
                  </div>
                </div>
              )}

              {globeImmersive && (
                <>
                  <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-2">
                    <div className="pointer-events-auto inline-flex rounded-xl border border-[#E3E3E5] bg-white p-0.5 shadow-sm">
                      <button
                        type="button"
                        onClick={() => setMapMode("globe")}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold ${
                          mapMode === "globe" ? "bg-[#303030] text-white" : "text-[#6D7175]"
                        }`}
                      >
                        <Globe2 size={12} />{tx("Globe")}</button>
                      <button
                        type="button"
                        onClick={() => setMapMode("map")}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#6D7175]"
                      >
                        <Map size={12} />{tx("Flat")}</button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setFleetFullscreen(false)}
                      className="pointer-events-auto inline-flex items-center gap-1 rounded-xl border border-[#E3E3E5] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#303030] shadow-sm hover:bg-[#FAFAFA]"
                    >
                      <Minimize2 size={12} />{tx("Exit")}</button>
                  </div>
                  <div className="pointer-events-none absolute left-3 right-3 top-14 z-10 hidden gap-2 sm:grid sm:grid-cols-3 lg:grid-cols-6">
                    <FloatingKpi label={tx("Coverage")} value={`${coverage.coveragePct}%`} />
                    <FloatingKpi label={tx("Active jobs")} value={coverage.activeJobs} />
                    <FloatingKpi label={tx("Live GPS")} value={coverage.withLiveGps} />
                    <FloatingKpi label={tx("Stale")} value={coverage.stale} />
                    <FloatingKpi label={tx("Off-site")} value={coverage.offSite} />
                    <FloatingKpi label={tx("SOS")} value={sosActive} warn={sosActive > 0} />
                  </div>
                </>
              )}

              <div className={globeImmersive ? "h-full min-h-0" : "p-3"}>
                {mapMode === "globe" && (tab !== "playback" || fleetFullscreen) ? (
                  <LiveFleetGlobe
                    markers={mapData.markers}
                    height={fleetMapHeight}
                    immersive={globeImmersive}
                    onMarkerClick={(m) => {
                      setSelected(m)
                      setActionOpen(true)
                      setFocusLatLng({ lat: m.lat, lng: m.lng })
                    }}
                  />
                ) : (
                  <div className="relative">
                    <LiveFleetMap
                      markers={mapData.markers}
                      geofences={mapData.geofences}
                      trails={mapData.trails}
                      height={fleetMapHeight}
                      focusLatLng={focusLatLng}
                      playbackIndex={tab === "playback" ? playbackIdx : null}
                      onMarkerClick={(m) => {
                        setSelected(m)
                        setActionOpen(true)
                        setFocusLatLng({ lat: m.lat, lng: m.lng })
                      }}
                      emptyMessage={
                        tab === "playback"
                          ? playbackJobId
                            ? tx("This job has no GPS points yet. Playback needs location pings from the cleaner phone during the visit.")
                            : tx("Choose a job to replay the cleaner GPS path on this map.")
                          : tx("No cleaners sharing GPS yet — positions appear when mobile tracking is on")
                      }
                    />
                    {tab === "playback" && playbackMeta && (
                      <div className="pointer-events-none absolute right-3 top-3 z-[400] max-w-[240px] rounded-2xl border border-white/80 bg-white/95 px-3 py-2 shadow-md backdrop-blur-sm">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6D7175]">{tx("Route replay")}</p>
                        <p className="truncate text-sm font-semibold text-[#303030]">{playbackMeta.title}</p>
                        {playbackMeta.address && (
                          <p className="mt-0.5 truncate text-[11px] text-[#6D7175]">{playbackMeta.address}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {!globeImmersive && tab !== "playback" && (
                  <p className="mt-2 text-[11px] text-slate-400">
                    {tx("Read-only · pins show only when GPS is live · scroll or buttons to zoom")}
                    {mapMode === "globe" ? ` · ${tx("drag to orbit")}` : ""}
                  </p>
                )}
              </div>
            </OpsCard>
          )}

          {tab === "playback" && (
            <OpsCard padding={false} className="overflow-hidden">
              <div className="border-b border-[#E8EAED] bg-gradient-to-r from-[#F7F8F9] to-white px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6D7175]">{tx("Route replay")}</p>
                <p className="mt-0.5 text-sm font-semibold text-[#303030]">
                  {playbackMeta?.title || tx("Choose a job to replay the cleaner GPS path")}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#6D7175]">
                  {tx("Playback walks through each recorded GPS ping so you can see where the cleaner went, when they arrived, and whether they stayed on site.")}
                </p>
              </div>

              <div className="space-y-4 p-4">
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[#6D7175]">{tx("Choose a job")}</p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {[
                      ...jobs.map((j) => ({
                        taskId: j.taskId,
                        title: j.title,
                        status: j.status,
                        address: j.propertyAddress,
                      })),
                      ...playbackChoices,
                    ]
                      .filter((job, index, list) => list.findIndex((item) => item.taskId === job.taskId) === index)
                      .map((j) => {
                        const active = playbackJobId === j.taskId
                        return (
                          <button
                            key={j.taskId}
                            type="button"
                            onClick={() => void startPlayback(j.taskId)}
                            className={`min-w-[210px] rounded-2xl border px-3 py-2.5 text-left transition ${
                              active
                                ? "border-amber-600 bg-amber-50 shadow-sm"
                                : "border-control-border bg-white hover:border-amber-400 hover:bg-amber-50/60"
                            }`}
                          >
                            <span className="flex items-start gap-2">
                              <span
                                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                                  active ? "bg-navy-950 text-amber-300" : "bg-navy-50 text-navy-700"
                                }`}
                              >
                                {active ? <Play size={14} /> : <Building2 size={14} />}
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-xs font-semibold text-[#303030]">
                                  {j.title || `Job #${j.taskId}`}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] text-[#6D7175]">
                                  {j.address || `#${j.taskId}`}
                                </span>
                              </span>
                            </span>
                          </button>
                        )
                      })}
                    {jobs.length === 0 && playbackChoices.length === 0 && (
                      <p className="text-xs text-slate-400">{tx("No jobs available for playback yet")}</p>
                    )}
                  </div>
                </div>

                {playbackJobId && playbackLogs.length === 0 ? (
                  <div className="flex items-start gap-3 rounded-2xl border border-dashed border-[#D0D5DD] bg-[#F7F8F9] px-4 py-4">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-700 shadow-sm">
                      <MapPin size={18} />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-[#303030]">{tx("No GPS path yet")}</p>
                      <p className="mt-1 text-xs leading-relaxed text-[#6D7175]">
                        {tx("The map will draw the cleaner route as soon as the phone records location pings.")}
                      </p>
                    </div>
                  </div>
                ) : null}

                {playbackLogs.length > 0 && (
                  <div className="rounded-2xl border border-[#E3E3E5] bg-[#F7F8F9] p-4">
                    <div className="mb-3 grid grid-cols-3 gap-2">
                      <div className="rounded-xl bg-white px-3 py-2 shadow-sm">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6D7175]">{tx("GPS points")}</p>
                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#303030]">{playbackLogs.length}</p>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2 shadow-sm">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6D7175]">{tx("Visit start")}</p>
                        <p className="mt-0.5 truncate text-xs font-semibold text-[#303030]">
                          {new Date(playbackLogs[0].at).toLocaleTimeString()}
                        </p>
                      </div>
                      <div className="rounded-xl bg-white px-3 py-2 shadow-sm">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-[#6D7175]">{tx("Current point")}</p>
                        <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#303030]">
                          {playbackIdx + 1}/{playbackLogs.length}
                        </p>
                      </div>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, playbackLogs.length - 1)}
                      value={playbackIdx}
                      onChange={(e) => {
                        setPlaybackPlaying(false)
                        setPlaybackIdx(Number(e.target.value))
                      }}
                      className="w-full accent-amber-600"
                    />
                    <div className="mt-1 flex justify-between text-[10px] text-[#6D7175]">
                      <span>{new Date(playbackLogs[0].at).toLocaleTimeString()}</span>
                      <span>{new Date(playbackLogs[playbackLogs.length - 1].at).toLocaleTimeString()}</span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPlaybackPlaying(false)
                            setPlaybackIdx((i) => Math.max(0, i - 1))
                          }}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E3E3E5] bg-white text-[#303030] hover:bg-[#FAFAFA]"
                          title={tx("Step back")}
                        >
                          <SkipBack size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPlaybackPlaying((p) => !p)}
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700"
                        >
                          {playbackPlaying ? <Pause size={14} /> : <Play size={14} />}
                          {playbackPlaying ? tx("Pause") : tx("Play")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPlaybackPlaying(false)
                            setPlaybackIdx((i) => Math.min(playbackLogs.length - 1, i + 1))
                          }}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#E3E3E5] bg-white text-[#303030] hover:bg-[#FAFAFA]"
                          title={tx("Step forward")}
                        >
                          <SkipForward size={15} />
                        </button>
                      </div>
                      <div className="inline-flex rounded-xl border border-[#E3E3E5] bg-white p-0.5">
                        {([1, 2, 4] as const).map((speed) => (
                          <button
                            key={speed}
                            type="button"
                            onClick={() => setPlaybackSpeed(speed)}
                            className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                              playbackSpeed === speed ? "bg-navy-950 text-amber-300" : "text-slate-500"
                            }`}
                          >
                            {speed}x
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="mt-3 flex items-start gap-2 rounded-xl bg-white px-3 py-2.5 shadow-sm">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                        <UserRound size={15} />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#303030]">
                          {new Date(playbackLogs[playbackIdx]?.at || "").toLocaleString()}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#6D7175]">
                          {playbackLogs[playbackIdx]?.within === false
                            ? tx("Off-site")
                            : playbackLogs[playbackIdx]?.within
                              ? tx("On-site")
                              : tx("GPS ping")}
                          {" · "}
                          {playbackLogs[playbackIdx]?.lat.toFixed(5)}, {playbackLogs[playbackIdx]?.lng.toFixed(5)}
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </OpsCard>
          )}

          {tab === "sos" && (
            <OpsCard padding={false}>
              <div className="border-b border-control-border px-4 py-3 dark:border-navy-800">
                <p className="flex items-center gap-2 text-sm font-bold text-navy-900 dark:text-white">
                  <ShieldAlert size={15} className="text-red-600" />{tx("SOS workflow")}</p>
              </div>
              <div className="max-h-[520px] space-y-2 overflow-y-auto p-3">
                {sos.length === 0 ? (
                  <OpsEmpty message={tx("No active SOS alerts")} />
                ) : (
                  sos.map((a) => (
                    <div
                      key={a.id}
                      className="rounded-xl border border-red-200 bg-red-50/50 p-3 dark:border-red-900/40 dark:bg-red-950/20"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-navy-900 dark:text-white">
                            {personName(a.user) || a.cleanerName || tx("Cleaner")}
                          </p>
                          <p className="text-xs text-slate-500">
                            {a.createdAt ? new Date(a.createdAt).toLocaleString() : "—"}
                            {a.taskId ? ` · Job #${a.taskId}` : ""}
                          </p>
                        </div>
                        <OpsBadge status={a.status || "active"} />
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {a.latitude != null && (
                          <a
                            href={mapsUrl(Number(a.latitude), Number(a.longitude))}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold uppercase text-amber-700"
                          >
                            <MapPin size={10} />{tx("Map")}<ExternalLink size={9} />
                          </a>
                        )}
                        <button
                          type="button"
                          disabled={sosBusy === a.id}
                          onClick={() => resolveSos(a.id, "acknowledged")}
                          className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold uppercase text-amber-800"
                        >{tx("Ack")}</button>
                        <button
                          type="button"
                          disabled={sosBusy === a.id}
                          onClick={() => resolveSos(a.id, "resolved")}
                          className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold uppercase text-white"
                        >{tx("Resolve")}</button>
                        {a.taskId && (
                          <Link
                            href={`${wsHref("jobs")}?task=${a.taskId}`}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold uppercase text-slate-600"
                          >{tx("Open job")}</Link>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </OpsCard>
          )}

          {tab === "timeline" && (
            <OpsCard padding={false}>
              <div className="border-b border-control-border px-4 py-3 dark:border-navy-800">
                <p className="text-sm font-bold text-navy-900 dark:text-white">{tx("Incident timeline")}</p>
              </div>
              <ul className="max-h-[560px] divide-y divide-slate-100 overflow-y-auto dark:divide-navy-900">
                {timeline.length === 0 ? (
                  <li className="p-6">
                    <OpsEmpty message={tx("No recent GPS / SOS events")} />
                  </li>
                ) : (
                  timeline.map((ev) => (
                    <li key={ev.id} className="flex gap-3 px-4 py-2.5">
                      <span
                        className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                          ev.warn ? "bg-red-500" : "bg-amber-500"
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-navy-900 dark:text-white">{ev.label}</p>
                        {ev.detail && (
                          <p className="text-[11px] text-slate-500">{ev.detail}</p>
                        )}
                        <p className="mt-0.5 font-mono text-[9px] text-slate-400">
                          {new Date(ev.at).toLocaleString()}
                        </p>
                      </div>
                    </li>
                  ))
                )}
              </ul>
            </OpsCard>
          )}
        </div>

        {/* Right rail — exceptions + jobs */}
        <div className={`space-y-3 ${fleetFullscreen ? "min-h-0 overflow-y-auto" : ""}`}>
          <OpsCard padding={false}>
            <div className="flex items-center justify-between border-b border-control-border px-4 py-2.5 dark:border-navy-800">
              <p className="flex items-center gap-1.5 text-sm font-bold text-navy-900 dark:text-white">
                <AlertTriangle size={14} className="text-amber-600" />{tx("Triage")}</p>
              <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                {filteredExceptions.length}
              </span>
            </div>
            <div className="flex flex-wrap gap-1 border-b border-slate-100 px-3 py-2 dark:border-navy-900">
              {(
                [
                  ["all", tx("All")],
                  ["sos", "SOS"],
                  ["offsite", tx("Off-site")],
                  ["stale", tx("Stale")],
                  ["nogps", tx("No GPS")],
                  ["break", tx("Break")],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setFilter(id)
                    setTab("exceptions")
                  }}
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    filter === id
                      ? "bg-amber-600 text-white"
                      : "bg-slate-100 text-slate-600 dark:bg-navy-900 dark:text-slate-300"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ul
              className={`divide-y divide-slate-100 overflow-y-auto dark:divide-navy-900 ${
                fleetFullscreen ? "max-h-[min(42vh,420px)]" : "max-h-[280px]"
              }`}
            >
              {filteredExceptions.length === 0 ? (
                <li className="p-4 text-center text-xs text-slate-400">{tx("Queue clear")}</li>
              ) : (
                filteredExceptions.slice(0, 30).map((e) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => openException(e)}
                      className="flex w-full items-start gap-2 px-3 py-2.5 text-left hover:bg-amber-50/50 dark:hover:bg-navy-900/50"
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md ${
                          e.urgency === "critical"
                            ? "bg-red-600 text-white"
                            : e.urgency === "high"
                              ? "bg-amber-500 text-white"
                              : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {e.kind === "sos" ? (
                          <ShieldAlert size={13} />
                        ) : e.kind === "offsite" ? (
                          <MapPin size={13} />
                        ) : (
                          <Radio size={13} />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-bold text-navy-900 dark:text-white">
                          {tx(e.title)}
                        </span>
                        <span className="block truncate text-[11px] text-slate-500">{e.detail ? tx(e.detail) : ""}</span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </OpsCard>

          <OpsCard padding={false}>
            <div className="flex items-center justify-between border-b border-control-border px-4 py-2.5 dark:border-navy-800">
              <p className="flex items-center gap-1.5 text-sm font-bold text-navy-900 dark:text-white">
                <Users size={14} className="text-amber-600" />{tx("Active jobs")}</p>
            </div>
            <div
              className={`space-y-2 overflow-y-auto p-3 ${
                fleetFullscreen ? "max-h-[min(48vh,520px)]" : "max-h-[360px]"
              }`}
            >
              {jobs.length === 0 ? (
                <OpsEmpty message={tx("No jobs tracking")} ctaLabel={tx("Open jobs")} ctaHref={wsHref("jobs")} />
              ) : (
                jobs.map((job) => {
                  const focused = focusedJobIds.includes(job.taskId)
                  return (
                    <div
                      key={job.taskId}
                      className={`rounded-xl border p-3 ${
                        focused
                          ? "border-amber-500 bg-amber-50/70 dark:border-amber-600 dark:bg-amber-950/20"
                          : job.hasOffSiteCleaner
                            ? "border-red-200 dark:border-red-900/40"
                            : "border-control-border dark:border-navy-800"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-navy-900 dark:text-white">
                            {job.title || `Job #${job.taskId}`}
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                            <MapPin size={10} />
                            <span className="truncate">{job.propertyAddress || "—"}</span>
                          </p>
                        </div>
                        <OpsBadge status={job.status} />
                      </div>
                      <div className="mt-2 space-y-1">
                        {(job.cleaners || []).map((c) => {
                          const sig = signalFromUpdatedAt(c.updatedAt, c.trackerActive)
                          const sv = scheduleVsReality(c, job.scheduledDate)
                          return (
                            <div
                              key={c.userId}
                              className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5 dark:bg-navy-950/50"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[11px] font-semibold">{c.name}</p>
                                <p
                                  className={`font-mono text-[9px] ${
                                    sv.late || c.withinGeofence === false
                                      ? "text-red-600"
                                      : "text-slate-400"
                                  }`}
                                >
                                  {localizeSignal(sig)} · {ageLabel(c.updatedAt)} · {sv.label}
                                  {c.withinGeofence === false ? ` · ${tx("OFF-SITE")}` : ""}
                                </p>
                              </div>
                              <Clock3 size={11} className="text-slate-400" />
                            </div>
                          )
                        })}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleJobFocus(job.taskId)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold uppercase dark:border-navy-700"
                        >
                          <Focus size={10} /> {focused ? tx("Unfocus") : tx("Focus")}
                        </button>
                        <button
                          type="button"
                          onClick={() => void startPlayback(job.taskId)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-bold uppercase dark:border-navy-700"
                        >
                          <Play size={10} />{tx("Playback")}</button>
                        <Link
                          href={`${wsHref("jobs")}?task=${job.taskId}`}
                          className="inline-flex items-center gap-1 rounded-md bg-navy-950 px-2 py-1 text-[10px] font-bold uppercase text-amber-300"
                        >{tx("Open")}</Link>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </OpsCard>
        </div>
        </div>
      </div>

      {/* Pin action sheet */}
      <OpsDrawer
        open={actionOpen && !!selected}
        onClose={() => setActionOpen(false)}
        eyebrow={tx("Actions")}
        title={selected?.label || tx("Selection")}
        subtitle={selected?.sub || tx("Confirm before any change")}
        footer={
          <OpsSecondaryButton onClick={() => setActionOpen(false)}>{tx("Close")}</OpsSecondaryButton>
        }
      >
        {selected && (
          <div className="space-y-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-navy-800 dark:bg-navy-950">
              <p className="font-mono text-[10px] uppercase text-slate-400">{selected.kind}</p>
              <p className="mt-1 font-semibold text-navy-900 dark:text-white">{selected.label}</p>
              {selected.sub && <p className="mt-0.5 text-slate-500">{selected.sub}</p>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {selected.lat != null && selected.lng != null && Number.isFinite(selected.lat) && (
                <a
                  href={mapsUrl(selected.lat, selected.lng)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2.5 text-xs font-bold dark:border-navy-700"
                >
                  <MapPin size={14} />{tx("Open maps")}</a>
              )}
              {selected.meta?.taskId != null && (
                <Link
                  href={`${wsHref("jobs")}?task=${selected.meta.taskId}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-navy-950 py-2.5 text-xs font-bold text-amber-300"
                >{tx("Open job")}</Link>
              )}
              {selected.meta?.taskId != null && (
                <Link
                  href={`${wsHref("jobs")}?task=${selected.meta.taskId}&smart=1`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 py-2.5 text-xs font-bold text-white"
                >
                  <Sparkles size={14} />{tx("Reassign AI")}</Link>
              )}
              <a
                href={`sms:`}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2.5 text-xs font-bold dark:border-navy-700"
              >
                <MessageSquare size={14} />{tx("Message")}</a>
              <a
                href={`tel:`}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2.5 text-xs font-bold dark:border-navy-700"
              >
                <Phone size={14} />{tx("Call")}</a>
            </div>
            {selected.kind === "sos" && selected.meta?.sosId != null && (
              <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/50 p-3 dark:border-red-900/40 dark:bg-red-950/20">
                <OpsField label={tx("SOS notes")}>
                  <textarea
                    value={sosNotes}
                    onChange={(e) => setSosNotes(e.target.value)}
                    rows={2}
                    className={`${opsFieldCls} resize-none`}
                    placeholder={tx("What you did / who you called…")}
                  />
                </OpsField>
                <div className="flex gap-2">
                  <OpsSecondaryButton
                    onClick={() => resolveSos(Number(selected.meta!.sosId), "acknowledged")}
                    disabled={sosBusy === selected.meta.sosId}
                  >{tx("Acknowledge")}</OpsSecondaryButton>
                  <OpsPrimaryButton
                    onClick={() => resolveSos(Number(selected.meta!.sosId), "resolved")}
                    disabled={sosBusy === selected.meta.sosId}
                  >{tx("Resolve SOS")}</OpsPrimaryButton>
                </div>
              </div>
            )}
            {selected.meta?.taskId != null && (
              <button
                type="button"
                onClick={() => {
                  setActionOpen(false)
                  void startPlayback(Number(selected.meta!.taskId))
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 py-2.5 text-xs font-bold dark:border-navy-700"
              >
                <Play size={14} />{tx("Playback this job")}</button>
            )}
            <button
              type="button"
              onClick={() => setActionOpen(false)}
              className="inline-flex w-full items-center justify-center gap-1 text-xs text-slate-400"
            >
              <X size={12} />{tx("Dismiss")}</button>
          </div>
        )}
      </OpsDrawer>
    </div>
  )
}
