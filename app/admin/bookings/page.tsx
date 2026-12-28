"use client"

/**
 * Bookings — inbound client requests. Not the scheduled-job calendar.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsRefreshButton,
  OpsFlash,
  OpsKpi,
  OpsEmpty,
  OpsPrimaryButton,
} from "@/components/ops/OpsChrome"
import { OpsLoader } from "@/components/ops/OpsLoader"
import { adminGet, adminPatch } from "@/lib/admin-session"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { PageConnectedTools } from "@/components/ops/IntegrationMarks"
import {
  CalendarDays,
  CalendarHeart,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  LayoutGrid,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Search,
  User,
  X,
} from "lucide-react"
import { tx, useTx, uiDateLocale } from "@/i18n/useTx"

type Booking = {
  id: number
  guestName: string
  guestEmail?: string | null
  guestPhone?: string | null
  address?: string | null
  serviceType?: string | null
  notes?: string | null
  status: string
  requestedStart?: string | null
  requestedEnd?: string | null
  createdAt?: string
  wantsRecurring?: boolean
  client?: { id: number; name: string; email?: string | null } | null
  property?: { id: number; address?: string | null } | null
  task?: { id: number; title?: string; status?: string } | null
}

type ViewMode = "month" | "week" | "grid"

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const MAX_VISIBLE = 3

function monthMatrix(year: number, month: number) {
  const first = new Date(year, month, 1)
  const start = new Date(first)
  const dow = (first.getDay() + 6) % 7
  start.setDate(first.getDate() - dow)
  const weeks: Date[][] = []
  const cur = new Date(start)
  for (let w = 0; w < 6; w++) {
    const row: Date[] = []
    for (let d = 0; d < 7; d++) {
      row.push(new Date(cur))
      cur.setDate(cur.getDate() + 1)
    }
    weeks.push(row)
  }
  return weeks
}

function dayKey(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

function sameDay(a: Date, b: Date) {
  return dayKey(a) === dayKey(b)
}

function mondayOf(d: Date) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  const dow = (x.getDay() + 6) % 7
  x.setDate(x.getDate() - dow)
  return x
}

/** ~4 months of weeks as cards (16 weeks). */
function buildWeekCards(anchor: Date, weekCount = 16) {
  const start = mondayOf(anchor)
  const cards: { start: Date; end: Date; key: string; label: string }[] = []
  for (let i = 0; i < weekCount; i++) {
    const ws = new Date(start)
    ws.setDate(start.getDate() + i * 7)
    const we = new Date(ws)
    we.setDate(ws.getDate() + 6)
    const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }
    cards.push({
      start: ws,
      end: we,
      key: dayKey(ws),
      label: `${ws.toLocaleDateString(uiDateLocale(), opts)} – ${we.toLocaleDateString(uiDateLocale(), {
        ...opts,
        year: we.getFullYear() !== ws.getFullYear() ? "numeric" : undefined,
      })}`,
    })
  }
  return cards
}

function bookingDay(b: Booking) {
  if (!b.requestedStart) return null
  const d = new Date(b.requestedStart)
  if (Number.isNaN(d.getTime())) return null
  return dayKey(d)
}

function timeLabel(iso?: string | null) {
  if (!iso) return "—"
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return "—"
  return d.toLocaleTimeString(uiDateLocale(), { hour: "2-digit", minute: "2-digit" })
}

function statusTone(status: string) {
  const s = String(status || "").toLowerCase()
  if (s === "pending") {
    return {
      chip: "border-amber-200/80 bg-amber-50 text-amber-900 dark:border-amber-800/40 dark:bg-amber-950/40 dark:text-amber-200",
      bar: "from-amber-400 to-amber-600",
      dot: "bg-amber-500",
      label: tx("Pending"),
    }
  }
  if (s === "converted" || s === "approved") {
    return {
      chip: "border-emerald-200/80 bg-emerald-50 text-emerald-900 dark:border-emerald-800/40 dark:bg-emerald-950/40 dark:text-emerald-200",
      bar: "from-emerald-400 to-emerald-600",
      dot: "bg-emerald-500",
      label: s === "converted" ? tx("Converted") : tx("Approved"),
    }
  }
  if (s === "rejected" || s === "cancelled") {
    return {
      chip: "border-slate-200 bg-slate-50 text-slate-500 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-400",
      bar: "from-slate-300 to-slate-400",
      dot: "bg-slate-400",
      label: s === "rejected" ? tx("Rejected") : tx("Cancelled"),
    }
  }
  return {
    chip: "border-slate-200 bg-white text-slate-700 dark:border-navy-700 dark:bg-navy-950 dark:text-slate-200",
    bar: "from-slate-300 to-slate-500",
    dot: "bg-slate-400",
    label: status || "—",
  }
}

export default function BookingsPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Content />
    </AdminLayout>
  )
}

function Content() {
  const tx = useTx()
  const router = useRouter()
  const { href: wsHref } = useCompanyWorkspace()
  const now = new Date()
  const [year, setYear] = useState(now.getFullYear())
  const [month, setMonth] = useState(now.getMonth())
  const [bookings, setBookings] = useState<Booking[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [busyId, setBusyId] = useState<number | null>(null); const [dayModal, setDayModal] = useState<string | null>(null); const [selected, setSelected] = useState<Booking | null>(null); const [filter, setFilter] = useState<"active" | "all" | "pending">("active"); const [view, setView] = useState<ViewMode>("month")
  const [weekAnchor, setWeekAnchor] = useState(() => {
    const d = new Date()
    d.setMonth(d.getMonth() - 1)
    return mondayOf(d)
  })
  const [searchQ, setSearchQ] = useState("")
  const [serviceFilter, setServiceFilter] = useState("all")
  const [fullscreen, setFullscreen] = useState(false)
  const fsRef = useRef<HTMLDivElement | null>(null)

  const weeks = useMemo(() => monthMatrix(year, month), [year, month])
  const monthLabel = new Date(year, month, 1).toLocaleDateString(uiDateLocale(), {
    month: "long",
    year: "numeric",
  })

  const weekCards = useMemo(() => buildWeekCards(weekAnchor, 16), [weekAnchor])

  const weekRangeLabel = useMemo(() => {
    const a = weekCards[0]?.start
    const b = weekCards[weekCards.length - 1]?.end
    if (!a || !b) return tx("Weekly")
    const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" }
    return `${a.toLocaleDateString(uiDateLocale(), opts)} – ${b.toLocaleDateString(uiDateLocale(), opts)}`
  }, [weekCards])

  const range = useMemo(() => {
    if (view === "week") {
      const start = weekCards[0]?.start
      const end = weekCards[weekCards.length - 1]?.end
      return {
        from: start ? start.toISOString() : undefined,
        to: end
          ? new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59).toISOString()
          : undefined,
      }
    }
    const start = weeks[0]?.[0]
    const end = weeks[weeks.length - 1]?.[6]
    return {
      from: start ? start.toISOString() : undefined,
      to: end
        ? new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59).toISOString()
        : undefined,
    }
  }, [view, weeks, weekCards])

  const load = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      const params = new URLSearchParams()
      if (range.from) params.set("from", range.from)
      if (range.to) params.set("to", range.to)
      if (filter === "active") params.set("active", "1")
      if (filter === "pending") params.set("status", "pending")
      const res = await adminGet(`/api/booking-requests?${params.toString()}`)
      const list = Array.isArray(res.data?.data) ? res.data.data : []
      setBookings(list)
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load bookings"))
      setBookings([])
    } finally {
      setLoading(false)
    }
  }, [range.from, range.to, filter])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dayModal && !document.fullscreenElement) {
        setDayModal(null)
        setSelected(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [dayModal])

  useEffect(() => {
    const onFs = () => setFullscreen(!!document.fullscreenElement)
    document.addEventListener("fullscreenchange", onFs)
    return () => document.removeEventListener("fullscreenchange", onFs)
  }, [])

  const toggleBrowserFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
        return
      }
      const el = fsRef.current
      if (el?.requestFullscreen) {
        await el.requestFullscreen()
      } else {
        setFullscreen((v) => !v)
      }
    } catch {
      setFullscreen((v) => !v)
    }
  }

  const byDay = useMemo(() => {
    const map = new Map<string, Booking[]>()
    for (const b of bookings) {
      const k = bookingDay(b)
      if (!k) continue
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(b)
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          new Date(a.requestedStart || 0).getTime() -
          new Date(b.requestedStart || 0).getTime()
      )
    }
    return map
  }, [bookings])

  const stats = useMemo(() => {
    const pending = bookings.filter((b) => b.status === "pending").length
    const converted = bookings.filter((b) =>
      ["converted", "approved"].includes(b.status)
    ).length
    const upcoming = bookings.filter((b) => {
      if (!b.requestedStart) return false
      return new Date(b.requestedStart).getTime() >= Date.now()
    }).length
    return { total: bookings.length, pending, converted, upcoming }
  }, [bookings])

  const upcomingFromDay = useMemo(() => {
    if (!dayModal) return []
    const start = new Date(dayModal + "T00:00:00").getTime()
    return bookings
      .filter((b) => {
        if (!b.requestedStart) return false
        const t = new Date(b.requestedStart).getTime()
        return t > start + 24 * 60 * 60 * 1000 - 1
      })
      .slice(0, 8)
  }, [bookings, dayModal])

  const shiftMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1)
    setYear(d.getFullYear())
    setMonth(d.getMonth())
  }

  const shiftWeek = (delta: number) => {
    // Move the 16-week window by ~4 weeks (one month chunk)
    setWeekAnchor((prev) => {
      const d = new Date(prev)
      d.setDate(d.getDate() + delta * 28)
      return mondayOf(d)
    })
  }

  const serviceOptions = useMemo(() => {
    const set = new Set<string>()
    for (const b of bookings) {
      if (b.serviceType) set.add(b.serviceType)
    }
    return Array.from(set).sort()
  }, [bookings])

  const visibleBookings = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    return bookings.filter((b) => {
      if (serviceFilter !== "all" && b.serviceType !== serviceFilter) return false
      if (!q) return true
      const hay = [b.guestName, b.guestEmail, b.serviceType, b.address, b.property?.address]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      return hay.includes(q)
    })
  }, [bookings, serviceFilter, searchQ])

  const visibleByDay = useMemo(() => {
    const map = new Map<string, Booking[]>()
    for (const b of visibleBookings) {
      const k = bookingDay(b)
      if (!k) continue
      if (!map.has(k)) map.set(k, [])
      map.get(k)!.push(b)
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          new Date(a.requestedStart || 0).getTime() -
          new Date(b.requestedStart || 0).getTime()
      )
    }
    return map
  }, [visibleBookings])

  const dayBookings = dayModal ? visibleByDay.get(dayModal) || [] : []

  const bookingAction = async (id: number, action: "approve" | "reject") => {
    try {
      setBusyId(id)
      const res = await adminPatch("/api/booking-requests", { id, action })
      if (res.data?.success) {
        const taskId = res.data?.data?.taskId || res.data?.data?.task?.id
        setToast(
          action === "approve"
            ? taskId
              ? tx("Converted to job #{{id}}. It now shows on Calendar.", { id: taskId })
              : tx("Request converted to a job")
            : tx("Request rejected — it will not be scheduled")
        )
        await load()
        setSelected((s) => (s?.id === id ? null : s))
      } else {
        setError(res.data?.message || tx("Action failed"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Action failed"))
    } finally {
      setBusyId(null)
    }
  }

  const openDay = (d: Date) => {
    setDayModal(dayKey(d))
    setSelected(null)
  }

  const openBooking = (b: Booking) => {
    const k = bookingDay(b)
    if (k) setDayModal(k)
    setSelected(b)
  }

  const calendarShell = (
      <div
        ref={fsRef}
        className={`overflow-hidden bg-white dark:bg-control-darkCard ${
          fullscreen
            ? "flex h-full min-h-screen flex-col rounded-none border-0 shadow-none"
            : "rounded-2xl border border-slate-200/90 shadow-[0_1px_0_rgba(15,23,42,0.04),0_12px_40px_-24px_rgba(15,23,42,0.35)] dark:border-navy-800"
        }`}
      >
        {/* Toolbar */}
        <div className="relative overflow-hidden border-b border-slate-100 dark:border-navy-800">
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-navy-950/[0.03] via-transparent to-amber-500/[0.06] dark:from-navy-950 dark:to-amber-500/5" />
          <div className="relative flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white p-1 shadow-sm dark:border-navy-700 dark:bg-navy-950">
                <button
                  type="button"
                  onClick={() => (view === "week" ? shiftWeek(-1) : shiftMonth(-1))}
                  className="rounded-lg p-2 text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-navy-900"
                  aria-label={tx("Previous")}
                >
                  <ChevronLeft size={16} />
                </button>
                <h2 className="min-w-[11rem] max-w-[18rem] px-1 text-center text-[15px] font-semibold tracking-tight text-navy-900 dark:text-white">
                  {view === "week" ? weekRangeLabel : monthLabel}
                </h2>
                <button
                  type="button"
                  onClick={() => (view === "week" ? shiftWeek(1) : shiftMonth(1))}
                  className="rounded-lg p-2 text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-navy-900"
                  aria-label={tx("Next")}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  const n = new Date()
                  setYear(n.getFullYear())
                  setMonth(n.getMonth())
                  const a = new Date(n)
                  a.setMonth(a.getMonth() - 1)
                  setWeekAnchor(mondayOf(a))
                }}
                className="rounded-xl border border-slate-200/90 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm hover:bg-slate-50 dark:border-navy-700 dark:bg-navy-950 dark:text-slate-300"
              >{tx("Today")}</button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-xl border border-slate-200/90 bg-white p-1 shadow-sm dark:border-navy-700 dark:bg-navy-950">
                {(
                  [
                    { id: "month" as const, label: tx("Month"), icon: CalendarDays },
                    { id: "week" as const, label: tx("Weekly"), icon: CalendarRange },
                    { id: "grid" as const, label: tx("Grid"), icon: LayoutGrid },
                  ] as const
                ).map((v) => {
                  const Icon = v.icon
                  const active = view === v.id
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setView(v.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? "bg-navy-950 text-amber-300 shadow-sm"
                          : "text-slate-500 hover:text-navy-900 dark:hover:text-white"
                      }`}
                    >
                      <Icon size={13} />
                      {v.label}
                    </button>
                  )
                })}
              </div>

              <div className="flex rounded-xl border border-slate-200/90 bg-white p-1 shadow-sm dark:border-navy-700 dark:bg-navy-950">
                {(
                  [
                    { id: "active", label: tx("Active") },
                    { id: "pending", label: tx("Pending") },
                    { id: "all", label: tx("All") },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilter(f.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      filter === f.id
                        ? "bg-slate-100 text-navy-900 dark:bg-navy-900 dark:text-amber-200"
                        : "text-slate-500 hover:text-navy-900 dark:hover:text-white"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => void toggleBrowserFullscreen()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 text-xs font-semibold text-slate-600 shadow-sm hover:bg-slate-50 dark:border-navy-700 dark:bg-navy-950 dark:text-slate-300"
                title={fullscreen ? tx("Exit fullscreen (Esc)") : tx("Browser fullscreen")}
              >
                {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                {fullscreen ? tx("Exit") : tx("Fullscreen")}
              </button>
            </div>
          </div>

          {/* Advanced filters */}
          <div className="relative flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-2.5 dark:border-navy-800">
            <div className="relative min-w-[12rem] flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={tx("Search guest, email, service…")}
                className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs font-medium outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/15 dark:border-navy-700 dark:bg-navy-950"
              />
            </div>
            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 dark:border-navy-700 dark:bg-navy-950 dark:text-slate-300"
            >
              <option value="all">{tx("All services")}</option>
              {serviceOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex flex-1 justify-center py-20">
            <OpsLoader message={tx("Loading bookings…")} />
          </div>
        ) : view === "month" ? (
          <div className={`p-3 sm:p-5 ${fullscreen ? "flex-1 overflow-auto" : ""}`}>
            <div className="mb-2 grid grid-cols-7 gap-1.5">
              {WEEKDAYS.map((d) => (
                <div
                  key={d}
                  className="px-1 py-1.5 text-center text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400"
                >
                  {tx(d)}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {weeks.flat().map((d) => {
                const k = dayKey(d)
                const inMonth = d.getMonth() === month
                const isToday = sameDay(d, now)
                const list = visibleByDay.get(k) || []
                const visible = list.slice(0, MAX_VISIBLE)
                const more = list.length - visible.length
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => openDay(d)}
                    className={`group relative flex min-h-[7.75rem] flex-col overflow-hidden rounded-2xl border p-1.5 text-left transition sm:min-h-[9rem] sm:p-2 ${
                      inMonth
                        ? "border-slate-200/90 bg-gradient-to-b from-white to-slate-50/80 hover:border-navy-300 hover:shadow-[0_10px_30px_-18px_rgba(15,23,42,0.35)] dark:border-navy-800 dark:from-navy-950 dark:to-navy-950/80 dark:hover:border-amber-500/30"
                        : "border-transparent bg-slate-50/50 opacity-50 dark:bg-navy-950/20"
                    } ${
                      isToday
                        ? "ring-2 ring-navy-900/20 ring-offset-1 dark:ring-amber-500/40 dark:ring-offset-navy-950"
                        : ""
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between">
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                          isToday
                            ? "bg-navy-950 text-amber-300 shadow-sm"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {d.getDate()}
                      </span>
                      {list.length > 0 ? (
                        <span className="rounded-full bg-navy-950/5 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-slate-500 dark:bg-white/5">
                          {list.length}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
                      {visible.map((b) => {
                        const tone = statusTone(b.status)
                        return (
                          <div
                            key={b.id}
                            className={`relative truncate overflow-hidden rounded-lg border pl-2 pr-1.5 py-1 text-[10px] leading-tight ${tone.chip}`}
                            title={`${b.guestName} · ${b.serviceType || tx("Booking")}`}
                          >
                            <span
                              className={`absolute inset-y-0 left-0 w-0.5 bg-gradient-to-b ${tone.bar}`}
                            />
                            <span className="font-semibold">{timeLabel(b.requestedStart)}</span>
                            <span className="mx-0.5 text-current/40">·</span>
                            <span className="truncate">{b.guestName}</span>
                          </div>
                        )
                      })}
                      {more > 0 ? (
                        <span className="mt-auto rounded-lg bg-navy-950 px-1.5 py-1 text-center text-[10px] font-semibold text-amber-300 opacity-90 transition group-hover:opacity-100">
                          See {more} more
                        </span>
                      ) : null}
                    </div>
                  </button>
                )
              })}
            </div>
            {!loading && visibleBookings.length === 0 ? (
              <div className="mt-4">
                <OpsEmpty
                  message={tx("No client requests")}
                  hint={tx("Inbound bookings from your page show up here. They stay off the job calendar until you convert one.")}
                />
              </div>
            ) : null}
          </div>
        ) : view === "week" ? (
          <div className={`p-3 sm:p-5 ${fullscreen ? "flex-1 overflow-auto" : ""}`}>
            <p className="mb-3 text-xs text-slate-500">
              Client requests by week ({weekCards.length} weeks). These are not scheduled jobs —
              convert a request to put it on Calendar.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {weekCards.map((card) => {
                const list: Booking[] = []
                for (let i = 0; i < 7; i++) {
                  const d = new Date(card.start)
                  d.setDate(card.start.getDate() + i)
                  list.push(...(visibleByDay.get(dayKey(d)) || []))
                }
                list.sort(
                  (a, b) =>
                    new Date(a.requestedStart || 0).getTime() -
                    new Date(b.requestedStart || 0).getTime()
                )
                const containsToday =
                  now.getTime() >= card.start.getTime() &&
                  now.getTime() <=
                    new Date(
                      card.end.getFullYear(),
                      card.end.getMonth(),
                      card.end.getDate(),
                      23,
                      59,
                      59
                    ).getTime()
                return (
                  <div
                    key={card.key}
                    className={`flex min-h-[14rem] flex-col overflow-hidden rounded-2xl border ${
                      containsToday
                        ? "border-amber-300/80 bg-gradient-to-b from-amber-50/70 to-white ring-1 ring-amber-400/25 dark:border-amber-700/50 dark:from-amber-950/25 dark:to-navy-950"
                        : "border-slate-200/90 bg-white dark:border-navy-800 dark:bg-navy-950"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2.5 dark:border-navy-800">
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">{tx("Week")}</p>
                        <p className="text-sm font-extrabold text-navy-900 dark:text-white">
                          {card.label}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-bold ${
                          list.length
                            ? "bg-navy-950 text-amber-300"
                            : "bg-slate-100 text-slate-400 dark:bg-navy-900"
                        }`}
                      >
                        {list.length}
                      </span>
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-2.5">
                      {list.length === 0 ? (
                        <p className="my-auto py-6 text-center text-[11px] text-slate-400">{tx("No client requests this week")}</p>
                      ) : (
                        list.map((b) => {
                          const tone = statusTone(b.status)
                          const day = b.requestedStart
                            ? new Date(b.requestedStart).toLocaleDateString(uiDateLocale(), {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                              })
                            : ""
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => openBooking(b)}
                              className={`relative rounded-xl border p-2.5 text-left transition hover:shadow-sm ${tone.chip}`}
                            >
                              <span
                                className={`absolute inset-y-0 left-0 w-0.5 rounded-l-xl bg-gradient-to-b ${tone.bar}`}
                              />
                              <p className="pl-1.5 text-[10px] font-bold opacity-70">{day}</p>
                              <p className="pl-1.5 text-xs font-bold">
                                {timeLabel(b.requestedStart)} · {b.guestName}
                              </p>
                              <p className="truncate pl-1.5 text-[10px] opacity-70">
                                {b.serviceType || tx("Booking")}
                              </p>
                            </button>
                          )
                        })
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <div className={`p-3 sm:p-5 ${fullscreen ? "flex-1 overflow-auto" : ""}`}>
            {visibleBookings.length === 0 ? (
              <OpsEmpty
                message={tx("No client requests")}
                hint={tx("Inbound bookings from your page show up here. They stay off the job calendar until you convert one.")}
              />
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visibleBookings.map((b) => {
                  const tone = statusTone(b.status)
                  const when = b.requestedStart
                    ? new Date(b.requestedStart).toLocaleString(uiDateLocale(), {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—"
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => openBooking(b)}
                      className="group relative overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-br from-white via-white to-slate-50 p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-navy-300 hover:shadow-[0_18px_40px_-24px_rgba(15,23,42,0.45)] dark:border-navy-800 dark:from-navy-950 dark:via-navy-950 dark:to-navy-900 dark:hover:border-amber-500/30"
                    >
                      <div
                        className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${tone.bar}`}
                      />
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-navy-900 dark:text-white">
                            {b.guestName}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            {b.serviceType || tx("Booking")}
                            {b.wantsRecurring ? ` · ${tx("Recurring")}` : ""}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-semibold ${tone.chip}`}
                        >
                          {tone.label}
                        </span>
                      </div>
                      <div className="mt-3 space-y-1.5 text-xs text-slate-500">
                        <p className="flex items-center gap-1.5">
                          <Clock size={12} className="text-slate-400" />
                          {when}
                        </p>
                        <p className="flex items-center gap-1.5 truncate">
                          <MapPin size={12} className="shrink-0 text-slate-400" />
                          <span className="truncate">
                            {b.address || b.property?.address || tx("No address")}
                          </span>
                        </p>
                      </div>
                      <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 opacity-0 transition group-hover:opacity-100">{tx("Open details →")}</p>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
  )
  return (
    <>
      <div className="space-y-5">
        {!fullscreen ? (
          <>
            <OpsPageHeader
              eyebrow={tx("Navigate")}
              title={tx("Bookings")}
              subtitle={tx("Inbound client requests. They stay here until you convert one into a scheduled job on Calendar.")}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <PageConnectedTools scope="bookings" />
                  <OpsRefreshButton onClick={() => void load()} loading={loading} />
                  <OpsPrimaryButton onClick={() => router.push(wsHref("booking-widget"))}>
                    <CalendarHeart size={14} />{tx("Booking page")}</OpsPrimaryButton>
                </div>
              }
            />

            {toast ? <OpsFlash ok text={toast} onClose={() => setToast("")} /> : null}
            {error ? <OpsFlash ok={false} text={error} onClose={() => setError("")} /> : null}

            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <OpsKpi label={tx("In view")} value={stats.total} hint={tx("Client requests")} />
              <OpsKpi label={tx("Pending")} value={stats.pending} hint={tx("Waiting to convert")} />
              <OpsKpi label={tx("Converted")} value={stats.converted} hint={tx("Now on Calendar")} />
              <OpsKpi label={tx("Upcoming")} value={stats.upcoming} hint={tx("Requested start ahead")} />
            </div>
          </>
        ) : null}

        {calendarShell}
      </div>

      {dayModal ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-6"
          role="dialog"
          aria-modal
        >
          <button
            type="button"
            aria-label={tx("Close")}
            className="absolute inset-0 bg-[#061525]/55 backdrop-blur-[2px]"
            onClick={() => {
              setDayModal(null)
              setSelected(null)
            }}
          />
          <div className="relative z-10 flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl dark:border-navy-800 dark:bg-control-darkCard">
            <header className="relative overflow-hidden border-b border-slate-100 px-5 py-4 dark:border-navy-800">
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-navy-950/[0.04] to-amber-500/[0.06]" />
              <div className="relative flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-400">{tx("Client requests")}</p>
                  <h3 className="mt-1 text-lg font-semibold tracking-tight text-navy-900 dark:text-white">
                    {new Date(dayModal + "T12:00:00").toLocaleDateString(uiDateLocale(), {
                      weekday: "long",
                      month: "long",
                      day: "numeric",
                    })}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {dayBookings.length} on this day
                    {upcomingFromDay.length
                      ? ` · ${upcomingFromDay.length} upcoming after`
                      : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDayModal(null)
                    setSelected(null)
                  }}
                  className="rounded-xl p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-navy-900"
                >
                  <X size={18} />
                </button>
              </div>
            </header>

            <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[1.1fr_0.9fr]">
              <div className="min-h-0 overflow-y-auto border-b border-slate-100 p-4 md:border-b-0 md:border-r dark:border-navy-800">
                <SectionTitle>{tx("This day")}</SectionTitle>
                {dayBookings.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-400">{tx("No client requests this day")}</p>
                ) : (
                  <ul className="space-y-2">
                    {dayBookings.map((b) => (
                      <BookingRow
                        key={b.id}
                        booking={b}
                        active={selected?.id === b.id}
                        onSelect={() => setSelected(b)}
                      />
                    ))}
                  </ul>
                )}

                {upcomingFromDay.length > 0 ? (
                  <div className="mt-6">
                    <SectionTitle>{tx("Upcoming")}</SectionTitle>
                    <ul className="space-y-2">
                      {upcomingFromDay.map((b) => (
                        <BookingRow
                          key={b.id}
                          booking={b}
                          active={selected?.id === b.id}
                          onSelect={() => setSelected(b)}
                          showDate
                        />
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>

              <div className="min-h-0 overflow-y-auto bg-gradient-to-b from-slate-50/90 to-white p-4 dark:from-navy-950/50 dark:to-navy-950/20">
                {selected ? (
                  <BookingDetail
                    booking={selected}
                    busy={busyId === selected.id}
                    onApprove={() => void bookingAction(selected.id, "approve")}
                    onReject={() => void bookingAction(selected.id, "reject")}
                    onOpenTask={() => {
                      if (selected.task?.id) {
                        router.push(`${wsHref("jobs")}?task=${selected.task.id}`)
                      }
                    }}
                  />
                ) : (
                  <div className="flex h-full min-h-[220px] flex-col items-center justify-center text-center text-sm text-slate-400">
                    <CalendarHeart size={28} className="mb-3 opacity-40" />{tx("Select a request to convert it into a job, or reject it")}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
      {children}
    </p>
  )
}

function BookingRow({
  booking,
  active,
  onSelect,
  showDate,
}: {
  booking: Booking
  active?: boolean
  onSelect: () => void
  showDate?: boolean
}) {
  const tone = statusTone(booking.status)
  const dateLabel =
    showDate && booking.requestedStart
      ? new Date(booking.requestedStart).toLocaleDateString(uiDateLocale(), {
          month: "short",
          day: "numeric",
        })
      : null

  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className={`w-full overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
          active
            ? "border-navy-900 bg-white shadow-sm dark:border-amber-500/50 dark:bg-navy-900"
            : "border-slate-200 bg-white hover:border-slate-300 dark:border-navy-800 dark:bg-navy-950 dark:hover:border-navy-600"
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-navy-900 dark:text-white">
              {booking.guestName}
            </p>
            <p className="mt-0.5 truncate text-xs text-slate-500">
              {booking.serviceType || tx("Booking")}
              {dateLabel ? ` · ${dateLabel}` : ""}
              {" · "}
              {timeLabel(booking.requestedStart)}
            </p>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-medium ${tone.chip}`}
          >
            {tone.label}
          </span>
        </div>
      </button>
    </li>
  )
}

function BookingDetail({
  booking,
  busy,
  onApprove,
  onReject,
  onOpenTask,
}: {
  booking: Booking
  busy?: boolean
  onApprove: () => void
  onReject: () => void
  onOpenTask: () => void
}) {
  const tx = useTx()
  const tone = statusTone(booking.status)
  const pending = String(booking.status).toLowerCase() === "pending"

  return (
    <div className="space-y-4">
      <div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${tone.chip}`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
          {tone.label}
        </span>
        <h4 className="mt-3 text-lg font-semibold tracking-tight text-navy-900 dark:text-white">
          {booking.guestName}
        </h4>
        <p className="mt-1 text-sm text-slate-500">
          {booking.serviceType || tx("Service booking")}
        </p>
      </div>

      <dl className="space-y-3 text-sm">
        <DetailRow
          icon={Clock}
          label={tx("When")}
          value={`${
            booking.requestedStart
              ? new Date(booking.requestedStart).toLocaleString(uiDateLocale(), {
                  weekday: "short",
                  month: "short",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "—"
          }`}
        />
        <DetailRow
          icon={MapPin}
          label={tx("Address")}
          value={booking.address || booking.property?.address || "—"}
        />
        <DetailRow
          icon={User}
          label={tx("Contact")}
          value={[booking.guestEmail, booking.guestPhone].filter(Boolean).join(" · ") || "—"}
        />
      </dl>

      {booking.notes ? (
        <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-600 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-300">
          {booking.notes}
        </p>
      ) : null}

      {pending ? (
        <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950 dark:border-amber-800/40 dark:bg-amber-950/30 dark:text-amber-100">{tx("Convert this request into a scheduled job. It then shows on Calendar for the team — it is not a job until you do.")}</p>
      ) : booking.task?.id ? (
        <p className="text-xs text-slate-500">{tx("Converted to a job. Open it on Calendar to assign and run the clean.")}</p>
      ) : null}

      <div className="flex flex-wrap gap-2 pt-1">
        {pending ? (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={onApprove}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-navy-950 px-3.5 text-xs font-semibold text-amber-300 hover:bg-navy-900 disabled:opacity-50"
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
              {tx("Convert to job")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onReject}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200"
            >
              <X size={13} />{tx("Reject")}</button>
          </>
        ) : null}
        {booking.task?.id ? (
          <button
            type="button"
            onClick={onOpenTask}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200"
          >
            <ExternalLink size={13} />{tx("Open job")}</button>
        ) : null}
      </div>
    </div>
  )
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ size?: number; className?: string }>
  label: string
  value: string
}) {
  return (
    <div className="flex gap-2.5">
      <Icon size={14} className="mt-0.5 shrink-0 text-slate-400" />
      <div className="min-w-0">
        <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
          {label}
        </p>
        <p className="mt-0.5 text-sm text-navy-900 dark:text-slate-100">{value}</p>
      </div>
    </div>
  )
}
