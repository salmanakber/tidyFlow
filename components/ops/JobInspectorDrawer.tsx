"use client"

/**
 * Job inspector slide-over — matches control-panel reference drawer
 * (navy head, amber accents, dense form).
 */
import React, { useEffect, useState, useRef, useCallback } from "react"
import axios from "axios"
import {
  X,
  ChevronDown,
  Calendar,
  ClipboardList,
  Camera,
  CheckSquare,
  Clock,
  Radio,
  Share2,
  ScrollText,
  Sparkles,
} from "lucide-react"
import { OpsLoader, OpsSpinner } from "@/components/ops/OpsLoader"
import SmartAssignPanel from "@/components/ops/SmartAssignPanel"
import TaskSuggestionsPanel from "@/components/ops/TaskSuggestionsPanel"
import SearchableSelect from "@/components/ops/SearchableSelect"
import LiveMapPanel from "@/components/ops/LiveMapPanel"
import AuditTrailDrawer from "@/components/ops/AuditTrailDrawer"
import TaskProofsPanel from "@/components/ops/TaskProofsPanel"
import { JobSourceBadges } from "@/components/ops/JobSourceBadges"
import {
  fetchLiveCleaners,
  fetchTaskLocationLogs,
  type LiveCleaner,
  type LocationLog,
} from "@/lib/ops-tracking"
import TaskReviewLinkPanel from "@/components/TaskReviewLinkPanel"
import TaskAccessCodeCard from "@/components/ops/TaskAccessCodeCard"
import { useOpsRealtime } from "@/hooks/useOpsRealtime"
import { tx, useTx } from "@/i18n/useTx"

export interface JobTask {
  id: number
  title: string
  description?: string
  status: string
  scheduledDate?: string
  isRecurring?: boolean
  recurringPattern?: string
  googleCalendarEventId?: string | null
  uniqueIdentifier?: string | null
  sheetLinked?: boolean
  sheetUrl?: string | null
  airbnbLinked?: boolean
  vacationCalendarLinked?: boolean
  guestyLinked?: boolean
  property?: { id: number; address: string; clientName?: string | null }
  assignedUser?: {
    id: number
    firstName?: string
    lastName?: string
    email?: string
    profileImage?: string
    salaryType?: string | null
  } | null
  companyId?: number | null
  taskAssignments?: Array<{
    user?: {
      id: number
      firstName?: string
      lastName?: string
      salaryType?: string | null
    } | null
  }>
}

export interface JobProperty {
  id: number
  address: string
  clientName?: string | null
}

export interface JobCleaner {
  id: number
  firstName?: string
  lastName?: string
  email?: string
  role?: string
  isActive?: boolean
}

export const JOB_STATUS_CONFIG: Record<
  string,
  { label: string; color: string; bg: string; border: string }
> = {
  DRAFT: { label: "Draft", color: "text-slate-600", bg: "bg-slate-50", border: "border-slate-200" },
  PLANNED: { label: "Planned", color: "text-blue-700", bg: "bg-blue-50", border: "border-blue-200" },
  ASSIGNED: {
    label: "Assigned",
    color: "text-violet-700",
    bg: "bg-violet-50",
    border: "border-violet-200",
  },
  IN_PROGRESS: {
    label: "In Progress",
    color: "text-amber-800",
    bg: "bg-amber-50",
    border: "border-amber-200",
  },
  SUBMITTED: {
    label: "Submitted",
    color: "text-cyan-700",
    bg: "bg-cyan-50",
    border: "border-cyan-200",
  },
  QA_REVIEW: {
    label: "QA Review",
    color: "text-pink-700",
    bg: "bg-pink-50",
    border: "border-pink-200",
  },
  APPROVED: {
    label: "Approved",
    color: "text-emerald-700",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
  },
  COMPLETED: {
    label: "Completed",
    color: "text-emerald-800",
    bg: "bg-emerald-50",
    border: "border-emerald-200",
  },
  REJECTED: { label: "Rejected", color: "text-red-700", bg: "bg-red-50", border: "border-red-200" },
  ARCHIVED: {
    label: "Archived",
    color: "text-slate-500",
    bg: "bg-slate-50",
    border: "border-slate-200",
  },
}

const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none transition focus:border-amber-600 focus:ring-2 focus:ring-amber-600/15 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-100"

export function JobStatusBadge({ status }: { status: string }) {
  const tx = useTx()
  const config = JOB_STATUS_CONFIG[status] || JOB_STATUS_CONFIG.DRAFT
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${config.bg} ${config.color} ${config.border}`}
    >
      {tx(config.label)}
    </span>
  )
}

function cleanerLabel(u?: JobCleaner | JobTask["assignedUser"] | null) {
  if (!u) return ""
  const n = [u.firstName, u.lastName].filter(Boolean).join(" ")
  return n || ("email" in u ? u.email : "") || ""
}

type Tab = "details" | "schedule" | "checklist" | "proofs" | "hours" | "gps"

const DRAWER_WIDTH_KEY = "tidyflow_job_drawer_width"
const DRAWER_MIN = 360
const DRAWER_MAX_RATIO = 0.92
const DRAWER_DEFAULT_RATIO = 0.5

function clampDrawerWidth(px: number) {
  if (typeof window === "undefined") return px
  const max = Math.floor(window.innerWidth * DRAWER_MAX_RATIO)
  return Math.max(DRAWER_MIN, Math.min(max, Math.round(px)))
}

function readStoredDrawerWidth() {
  if (typeof window === "undefined") return null
  const raw = Number(localStorage.getItem(DRAWER_WIDTH_KEY))
  if (!Number.isFinite(raw) || raw < DRAWER_MIN) return null
  return clampDrawerWidth(raw)
}

export default function JobInspectorDrawer({
  open,
  onClose,
  task,
  properties,
  cleaners,
  onSaved,
  onError,
}: {
  open: boolean
  onClose: () => void
  task: JobTask | null
  properties: JobProperty[]
  cleaners: JobCleaner[]
  onSaved: () => void
  onError: (msg: string) => void
}) {
  const tx = useTx()
  const [tab, setTab] = useState<Tab>("details"); const [saving, setSaving] = useState(false); const [detailLoading, setDetailLoading] = useState(false); const [photos, setPhotos] = useState<any[]>([]); const [checklists, setChecklists] = useState<any[]>([]); const [timeLogs, setTimeLogs] = useState<any[]>([]); const [locationLogs, setLocationLogs] = useState<LocationLog[]>([]); const [liveForJob, setLiveForJob] = useState<LiveCleaner[]>([])
  const [gpsLoading, setGpsLoading] = useState(false)
  const [shareBusy, setShareBusy] = useState(false)
  const [shareFlash, setShareFlash] = useState("")
  const [auditOpen, setAuditOpen] = useState(false)
  const [showAssignSuggest, setShowAssignSuggest] = useState(false)
  const [showNotesSuggest, setShowNotesSuggest] = useState(false)
  const [pdfFlash, setPdfFlash] = useState("")
  const [pdfRecords, setPdfRecords] = useState<
    Array<{
      id: number
      url: string
      generatedAt?: string
      fileSize?: number | null
      pdfType?: string | null
    }>
  >([]); const [assigneeSalaryTypes, setAssigneeSalaryTypes] = useState<string[]>([]); const [detailCompanyId, setDetailCompanyId] = useState<number | null>(null)
  const [clientFeedbackCount, setClientFeedbackCount] = useState(0)
  const [drawerWidth, setDrawerWidth] = useState(() => {
    if (typeof window === "undefined") return 520
    return readStoredDrawerWidth() || Math.round(window.innerWidth * DRAWER_DEFAULT_RATIO)
  })
  const [isDesktop, setIsDesktop] = useState(false)
  const resizingRef = useRef(false)
  const startXRef = useRef(0)
  const startWidthRef = useRef(0)
  const [form, setForm] = useState({
    title: "",
    description: "",
    propertyId: "",
    assignedUserId: "",
    status: "PLANNED",
    scheduledDate: "",
    isRecurring: false,
    recurringPattern: "weekly",
  })

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 640px)")
    const apply = () => {
      setIsDesktop(mq.matches)
      setDrawerWidth((w) => clampDrawerWidth(w))
    }
    apply()
    mq.addEventListener("change", apply)
    window.addEventListener("resize", apply)
    return () => {
      mq.removeEventListener("change", apply)
      window.removeEventListener("resize", apply)
    }
  }, [])

  const onResizeMove = useCallback((e: MouseEvent | TouchEvent) => {
    if (!resizingRef.current) return
    const clientX = "touches" in e ? e.touches[0]?.clientX : e.clientX
    if (clientX == null) return
    const delta = startXRef.current - clientX
    const next = clampDrawerWidth(startWidthRef.current + delta)
    setDrawerWidth(next)
    e.preventDefault?.()
  }, [])

  const stopResize = useCallback(() => {
    if (!resizingRef.current) return
    resizingRef.current = false
    document.body.style.cursor = ""
    document.body.style.userSelect = ""
    setDrawerWidth((w) => {
      const clamped = clampDrawerWidth(w)
      try {
        localStorage.setItem(DRAWER_WIDTH_KEY, String(clamped))
      } catch {
        /* ignore */
      }
      return clamped
    })
  }, [])

  useEffect(() => {
    window.addEventListener("mousemove", onResizeMove)
    window.addEventListener("mouseup", stopResize)
    window.addEventListener("touchmove", onResizeMove, { passive: false })
    window.addEventListener("touchend", stopResize)
    return () => {
      window.removeEventListener("mousemove", onResizeMove)
      window.removeEventListener("mouseup", stopResize)
      window.removeEventListener("touchmove", onResizeMove)
      window.removeEventListener("touchend", stopResize)
    }
  }, [onResizeMove, stopResize])

  const startResize = (clientX: number) => {
    resizingRef.current = true
    startXRef.current = clientX
    startWidthRef.current = drawerWidth
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
  }

  useEffect(() => {
    if (!open) return
    setTab("details")
    setShowAssignSuggest(false)
    setShowNotesSuggest(false)
    setPdfFlash("")
    setPdfRecords([])
    if (task) {
      setForm({
        title: task.title || "",
        description: task.description || "",
        propertyId: String(task.property?.id || ""),
        assignedUserId: task.assignedUser?.id ? String(task.assignedUser.id) : "",
        status: task.status || "PLANNED",
        scheduledDate: task.scheduledDate
          ? new Date(task.scheduledDate).toISOString().slice(0, 16)
          : "",
        isRecurring: !!task.isRecurring,
        recurringPattern: task.recurringPattern || "weekly",
      })
      ;(async () => {
        try {
          setDetailLoading(true)
          const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
          const headers = { Authorization: `Bearer ${token}` }
          const [detailRes, logsRes] = await Promise.all([
            axios.get(`/api/tasks/${task.id}`, { headers }).catch(() => null),
            axios.get(`/api/tasks/${task.id}/time-logs`, { headers }).catch(() => null),
          ])
          const d = detailRes?.data?.data?.task || detailRes?.data?.data || detailRes?.data
          setPhotos(Array.isArray(d?.photos) ? d.photos : [])
          setPdfRecords(Array.isArray(d?.pdfRecords) ? d.pdfRecords : [])
          setChecklists(Array.isArray(d?.checklists) ? d.checklists : Array.isArray(d?.checklistItems) ? d.checklistItems : [])
          const logs = logsRes?.data?.data?.logs || logsRes?.data?.data || []
          setTimeLogs(Array.isArray(logs) ? logs : [])
          setLocationLogs([])
          setLiveForJob([])
          setDetailCompanyId(d?.companyId != null ? Number(d.companyId) : task.companyId ?? null)
          const salaryTypes: string[] = []
          if (Array.isArray(d?.taskAssignments)) {
            for (const ta of d.taskAssignments) {
              if (ta?.user?.salaryType) salaryTypes.push(String(ta.user.salaryType))
            }
          }
          if (d?.assignedUser?.salaryType) {
            salaryTypes.push(String(d.assignedUser.salaryType))
          }
          if (!salaryTypes.length && task.assignedUser?.salaryType) {
            salaryTypes.push(String(task.assignedUser.salaryType))
          }
          setAssigneeSalaryTypes(salaryTypes)
          setClientFeedbackCount(
            Array.isArray(d?.clientFeedback) ? d.clientFeedback.length : 0
          )
        } finally {
          setDetailLoading(false)
        }
      })()
    } else {
      setPhotos([])
      setPdfRecords([])
      setChecklists([])
      setTimeLogs([])
      setLocationLogs([])
      setLiveForJob([])
      setAssigneeSalaryTypes([])
      setDetailCompanyId(null)
      setClientFeedbackCount(0)
      setForm({
        title: "",
        description: "",
        propertyId: "",
        assignedUserId: "",
        status: "PLANNED",
        scheduledDate: "",
        isRecurring: false,
        recurringPattern: "weekly",
      })
    }
  }, [task, open])

  useEffect(() => {
    if (!open || !task?.id || tab !== "gps") return
    let cancelled = false
    ;(async () => {
      try {
        setGpsLoading(true)
        const [logs, live] = await Promise.all([
          fetchTaskLocationLogs(task.id),
          fetchLiveCleaners(),
        ])
        if (cancelled) return
        setLocationLogs(logs)
        const assignedId = task.assignedUser?.id
        setLiveForJob(
          live.filter(
            (c) =>
              c.taskId === task.id ||
              (assignedId != null && c.userId === assignedId)
          )
        )
      } finally {
        if (!cancelled) setGpsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open, task, tab])

  useOpsRealtime((eventName) => {
    if (!open || !task?.id || tab !== "gps") return
    if (eventName !== "cleaner:location" && eventName !== "task:geofence") return
    void fetchLiveCleaners().then((live) => {
      const assignedId = task.assignedUser?.id
      setLiveForJob(
        live.filter(
          (c) =>
            c.taskId === task.id ||
            (assignedId != null && c.userId === assignedId)
        )
      )
    })
  }, open && tab === "gps")

  const [formError, setFormError] = useState("")

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError("")
    if (!form.title.trim() && !form.propertyId) {
      setFormError(tx("Job title and property are required"))
      return
    }
    if (!form.title.trim()) {
      setFormError(tx("Job title is required"))
      return
    }
    if (!form.propertyId) {
      setFormError(tx("Please select a property"))
      return
    }
    try {
      setSaving(true)
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const payload = {
        title: form.title.trim(),
        description: form.description || undefined,
        propertyId: parseInt(form.propertyId, 10),
        assignedUserId: form.assignedUserId ? parseInt(form.assignedUserId, 10) : null,
        status: form.status,
        scheduledDate: form.scheduledDate
          ? new Date(form.scheduledDate).toISOString()
          : null,
        isRecurring: form.isRecurring,
        recurringPattern: form.isRecurring ? form.recurringPattern : null,
      }
      if (task?.id) {
        await axios.patch(`/api/tasks/${task.id}`, payload, {
          headers: { Authorization: `Bearer ${token}` },
        })
      } else {
        await axios.post("/api/tasks", payload, {
          headers: { Authorization: `Bearer ${token}` },
        })
      }
      onSaved()
      onClose()
    } catch (err: any) {
      const msg = err.response?.data?.message || tx("Could not save job")
      setFormError(msg)
      onError(msg)
    } finally {
      setSaving(false)
    }
  }

  const shareWithClient = async () => {
    if (!task?.id) return
    try {
      setShareBusy(true)
      setShareFlash("")
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const res = await axios.post(
        "/api/share",
        { taskId: task.id },
        { headers: { Authorization: `Bearer ${token}` } }
      )
      const link = res.data?.data?.shareLink as string | undefined
      if (!link) {
        onError(res.data?.message || tx("Could not create share link"))
        return
      }
      try {
        await navigator.clipboard.writeText(link)
        setShareFlash(tx("Share link copied"))
      } catch {
        setShareFlash(link)
        onError(tx("Link created — copy manually:") + " " + link)
      }
    } catch (err: any) {
      onError(err.response?.data?.message || tx("Could not share with client"))
    } finally {
      setShareBusy(false)
      setTimeout(() => setShareFlash(""), 3500)
    }
  }

  const propertyOptions = properties.map((p) => ({
    value: String(p.id),
    label: p.address,
    subtitle: p.clientName || undefined,
  }))
  const cleanerOptions = cleaners.map((u) => ({
    value: String(u.id),
    label: cleanerLabel(u) || `Cleaner #${u.id}`,
    subtitle: u.email || undefined,
  }))
  const headline = task
    ? `#JOB-${task.id} · ${task.property?.address || task.title}`
    : tx("New job dispatch")

  const doneCount = checklists.filter((c) => c.isCompleted || c.completed).length
  const checklistPct = checklists.length
    ? Math.round((doneCount / checklists.length) * 100)
    : 0

  const REVIEW_ELIGIBLE = ["SUBMITTED", "QA_REVIEW", "APPROVED", "COMPLETED", "ARCHIVED"]
  const canShowClientReview =
    !!task &&
    (REVIEW_ELIGIBLE.includes(String(form.status || task.status || "").toUpperCase()) ||
      clientFeedbackCount > 0)
  const canShowPhotoVerify = !!task && photos.length > 0
  // Hide Hours when every assignee is on fixed (monthly) salary — matches mobile cleaner UX
  const allAssigneesFixedSalary =
    assigneeSalaryTypes.length > 0 &&
    assigneeSalaryTypes.every((s) => {
      const st = String(s).toLowerCase()
      return st === "monthly" || st === "per_visit"
    })
  const canShowHours = !!task && !allAssigneesFixedSalary

  useEffect(() => {
    if (tab === "hours" && !canShowHours) setTab("details")
  }, [tab, canShowHours])

  const tabs: { id: Tab; label: string; icon: any; show?: boolean }[] = [
    { id: "details", label: tx("Details"), icon: ClipboardList },
    { id: "schedule", label: tx("Schedule"), icon: Calendar },
    { id: "checklist", label: `${tx("SOP")} (${doneCount}/${checklists.length || 0})`, icon: CheckSquare, show: !!task },
    { id: "proofs", label: `${tx("Proofs")} (${photos.length})`, icon: Camera, show: !!task },
    { id: "hours", label: tx("Hours"), icon: Clock, show: canShowHours },
    { id: "gps", label: tx("Live GPS"), icon: Radio, show: !!task },
  ]

  const gpsPoints = [
    ...liveForJob
      .filter((c) => c.latitude != null && c.longitude != null)
      .map((c) => ({
        id: `live-${c.userId}`,
        lat: Number(c.latitude),
        lng: Number(c.longitude),
        label: c.name || `Cleaner #${c.userId}`,
        sub: [
          c.isLive ? tx("Live now") : tx("Last seen"),
          c.withinGeofence === false ? tx("Off-site") : c.withinGeofence ? tx("On-site") : null,
          c.propertyAddress,
        ]
          .filter(Boolean)
          .join(" · "),
        kind: "cleaner" as const,
        warn: c.withinGeofence === false,
      })),
    ...locationLogs
      .filter((l) => l.latitude != null && l.longitude != null)
      .slice(0, 8)
      .map((l) => ({
        id: `log-${l.id}`,
        lat: Number(l.latitude),
        lng: Number(l.longitude),
        label: l.checkType || tx("GPS ping"),
        sub: l.createdAt || l.recordedAt || undefined,
        kind: "log" as const,
        warn: l.withinGeofence === false,
      })),
  ]

  return (
    <>
      <div
        className={`fixed inset-0 z-[60] bg-navy-950/60 backdrop-blur-[1px] transition-opacity ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        onClick={onClose}
      />
      <aside
        className={`job-inspector-drawer fixed inset-y-0 right-0 z-[70] flex w-full flex-col border-l border-control-border bg-white shadow-2xl transition-transform duration-200 ease-out dark:border-control-darkBorder dark:bg-control-darkCard sm:max-w-[92vw] ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
        style={isDesktop ? { width: drawerWidth } : { width: "100%" }}
      >
        {/* Drag handle — left edge */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={tx("Resize job drawer")}
          title={tx("Drag to resize")}
          className="absolute inset-y-0 left-0 z-20 hidden w-3 cursor-col-resize touch-none sm:block"
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            startResize(e.clientX)
          }}
          onTouchStart={(e) => {
            const x = e.touches[0]?.clientX
            if (x == null) return
            e.stopPropagation()
            startResize(x)
          }}
        >
          <span className="absolute inset-y-0 left-0 w-1 bg-transparent transition group-hover:bg-amber-500/40" />
          <span className="absolute left-0 top-1/2 flex h-12 w-3 -translate-y-1/2 items-center justify-center rounded-r-md border border-l-0 border-control-border bg-slate-100 shadow-sm dark:border-navy-700 dark:bg-navy-900">
            <span className="flex flex-col gap-0.5">
              <span className="h-0.5 w-2.5 rounded-full bg-slate-400" />
              <span className="h-0.5 w-2.5 rounded-full bg-slate-400" />
              <span className="h-0.5 w-2.5 rounded-full bg-slate-400" />
            </span>
          </span>
        </div>

        <div className="flex items-start justify-between border-b border-navy-900 bg-navy-950 p-4 text-white sm:p-5">
          <div className="min-w-0 pr-3">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span className="font-bold uppercase text-amber-500">{tx("Job inspector")}</span>
              <span className="text-slate-500">|</span>
              {task ? (
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-bold text-amber-300">
                  {tx((JOB_STATUS_CONFIG[task.status] || JOB_STATUS_CONFIG.DRAFT).label)}
                </span>
              ) : (
                <span className="font-bold text-emerald-400">{tx("CREATE")}</span>
              )}
            </div>
            <h2 className="mt-0.5 truncate text-base font-extrabold tracking-tight">{headline}</h2>
            {task?.assignedUser && (
              <p className="mt-1 truncate text-xs text-slate-400">
                Assigned · {cleanerLabel(task.assignedUser)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-navy-900 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        {/* Create mode: single form (no Details/Schedule tab split). Edit mode keeps tabs. */}
        {task ? (
          <div className="flex gap-1.5 overflow-x-auto border-b border-control-border bg-slate-100/80 px-2 py-2 sm:gap-2 sm:px-4 dark:border-navy-800 dark:bg-navy-950">
            {tabs
              .filter((t) => t.show !== false)
              .map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
                    tab === t.id
                      ? "bg-amber-600 text-white shadow-sm shadow-amber-600/30"
                      : "bg-white text-slate-500 hover:bg-amber-50 hover:text-amber-800 dark:bg-navy-900 dark:text-slate-400 dark:hover:bg-navy-800 dark:hover:text-amber-300"
                  }`}
                >
                  <t.icon size={12} />
                  {t.label}
                </button>
              ))}
          </div>
        ) : null}

        <form noValidate onSubmit={save} className="flex min-h-0 flex-1 flex-col">
          <div className="@container flex-1 overflow-y-auto text-sm">
            <div className="mx-auto w-full max-w-[56rem] space-y-4 px-3 py-3 sm:px-5 sm:py-5">
            {shareFlash && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                {shareFlash}
              </div>
            )}
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                {formError}
              </div>
            )}
            {(!task || tab === "details") && (
              <div className="grid grid-cols-1 gap-4 @[36rem]:grid-cols-2">
                {task ? <TaskAccessCodeCard taskId={task.id} status={form.status || task.status} /> : null}
                <div className="@[36rem]:col-span-2">
                  <Field label={tx("Job title")} required>
                    <input
                      required
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      placeholder={tx("e.g. End of tenancy clean")}
                      className={fieldCls}
                    />
                  </Field>
                </div>
                <Field label={tx("Property")} required>
                  <SearchableSelect
                    required
                    options={propertyOptions}
                    value={form.propertyId}
                    onChange={(v) => setForm({ ...form, propertyId: v })}
                    placeholder={tx("Search & select property…")}
                    searchPlaceholder={tx("Search address or client…")}
                    emptyMessage={tx("No properties match")}
                  />
                </Field>
                <Field label={tx("Status")}>
                  <div className="relative">
                    <select
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                      className={`${fieldCls} appearance-none pr-9`}
                    >
                      {Object.entries(JOB_STATUS_CONFIG).map(([k, v]) => (
                        <option key={k} value={k}>
                          {tx(v.label)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      size={14}
                      className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                    />
                  </div>
                </Field>
                <div className="space-y-2 @[36rem]:col-span-2">
                  <div className="flex items-end justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Assign cleaner")}</span>
                    <button
                      type="button"
                      onClick={() => setShowAssignSuggest(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-amber-700 dark:text-slate-400 dark:hover:text-amber-400"
                    >
                      <Sparkles size={11} />{tx("Suggest cleaner")}</button>
                  </div>
                  <SearchableSelect
                    allowClear
                    clearLabel="Unassigned"
                    options={cleanerOptions}
                    value={form.assignedUserId}
                    onChange={(v) => setForm({ ...form, assignedUserId: v })}
                    placeholder={tx("Search & select cleaner…")}
                    searchPlaceholder={tx("Search cleaner name or email…")}
                    emptyMessage={tx("No cleaners match")}
                  />
                  <SmartAssignPanel
                    open={showAssignSuggest}
                    onClose={() => setShowAssignSuggest(false)}
                    taskId={task?.id}
                    propertyId={form.propertyId ? parseInt(form.propertyId, 10) : undefined}
                    scheduledDate={
                      form.scheduledDate
                        ? new Date(form.scheduledDate).toISOString()
                        : undefined
                    }
                    selectedUserId={form.assignedUserId}
                    onSelect={(userId) => {
                      setForm((f) => ({
                        ...f,
                        assignedUserId: String(userId),
                        status:
                          f.status === "PLANNED" || f.status === "DRAFT" ? "ASSIGNED" : f.status,
                      }))
                    }}
                  />
                </div>
                <div className="space-y-2 @[36rem]:col-span-2">
                  <div className="flex items-end justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Notes")}</span>
                    <button
                      type="button"
                      onClick={() => setShowNotesSuggest(true)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-amber-700 dark:text-slate-400 dark:hover:text-amber-400"
                    >
                      <Sparkles size={11} />{tx("Suggest from history")}</button>
                  </div>
                  <textarea
                    rows={4}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className={`${fieldCls} resize-none`}
                    placeholder={tx("Access codes, special instructions…")}
                  />
                  <TaskSuggestionsPanel
                    open={showNotesSuggest}
                    onClose={() => setShowNotesSuggest(false)}
                    taskId={task?.id}
                    propertyId={form.propertyId ? parseInt(form.propertyId, 10) : undefined}
                    title={form.title}
                    description={form.description}
                    scheduledDate={
                      form.scheduledDate
                        ? new Date(form.scheduledDate).toISOString()
                        : undefined
                    }
                    onApplyChecklist={(items) => {
                      setForm((f) => ({
                        ...f,
                        description: [
                          f.description?.trim(),
                          "Checklist:",
                          ...items.map((x) => `• ${x}`),
                        ]
                          .filter(Boolean)
                          .join("\n"),
                      }))
                    }}
                  />
                </div>

                {canShowClientReview && task && (
                  <div className="pt-2 @[36rem]:col-span-2">
                    <TaskReviewLinkPanel
                      taskId={task.id}
                      taskStatus={form.status || task.status}
                    />
                  </div>
                )}

                {allAssigneesFixedSalary && (
                  <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 @[36rem]:col-span-2 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-400">{tx("Assigned cleaner(s) are on")}<strong>{tx("fixed salary or per visit")}</strong>{tx("— job time tracking is hidden (same as mobile). Payroll uses monthly salary or the snapshotted per-visit rate.")}</p>
                )}
              </div>
            )}

            {(!task || tab === "schedule") && (
              <div className={`grid grid-cols-1 gap-4 @[36rem]:grid-cols-2 ${!task ? "mt-2 border-t border-dashed border-control-border pt-4 dark:border-navy-800" : ""}`}>
                {!task ? (
                  <div className="@[36rem]:col-span-2">
                    <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{tx("Schedule")}</p>
                    <p className="mb-3 text-xs text-slate-500">{tx("Pick when this job should run. Leave blank to schedule later.")}</p>
                  </div>
                ) : null}
                <Field label={tx("Scheduled date & time")}>
                  <input
                    type="datetime-local"
                    value={form.scheduledDate}
                    onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
                    className={fieldCls}
                  />
                </Field>
                <div className="flex items-end">
                  <label className="flex w-full items-center gap-2 rounded-lg border border-control-border bg-slate-50 px-3 py-3 text-sm dark:border-navy-800 dark:bg-navy-950">
                    <input
                      type="checkbox"
                      checked={form.isRecurring}
                      onChange={(e) => setForm({ ...form, isRecurring: e.target.checked })}
                      className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-600"
                    />
                    <span className="font-semibold text-navy-900 dark:text-white">{tx("Recurring job")}</span>
                  </label>
                </div>
                {form.isRecurring && (
                  <Field label={tx("Pattern")}>
                    <select
                      value={form.recurringPattern}
                      onChange={(e) => setForm({ ...form, recurringPattern: e.target.value })}
                      className={fieldCls}
                    >
                      <option value="daily">{tx("Daily")}</option>
                      <option value="weekly">{tx("Weekly")}</option>
                      <option value="biweekly">{tx("Bi-weekly")}</option>
                      <option value="monthly">{tx("Monthly")}</option>
                    </select>
                  </Field>
                )}
                {task ? (
                  <div className="@[36rem]:col-span-2 space-y-2">
                    <JobSourceBadges task={task} />
                    {task.sheetUrl ? (
                      <a href={task.sheetUrl} target="_blank" rel="noreferrer" className="inline-flex text-xs font-bold text-emerald-700 underline">
                        {tx("Open Google Sheet")}
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}

            {tab === "checklist" && (
              <div className="space-y-3">
                {detailLoading ? (
                  <div className="flex justify-center py-10">
                    <OpsLoader message={tx("Loading…")} size="sm" />
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono dark:border-navy-800 dark:bg-navy-950">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">{tx("SOP progress")}</p>
                        <p className="text-sm font-bold text-navy-900 dark:text-white">
                          {doneCount} / {checklists.length} complete
                        </p>
                      </div>
                      <span className="rounded bg-amber-600 px-2.5 py-1 text-xs font-bold text-white">
                        {checklistPct}%
                      </span>
                    </div>
                    {checklists.length === 0 ? (
                      <p className="py-8 text-center text-sm text-slate-400">{tx("No checklist items yet")}</p>
                    ) : (
                      checklists.map((c) => {
                        const done = !!(c.isCompleted || c.completed)
                        return (
                          <div
                            key={c.id}
                            className={`flex items-center justify-between rounded-lg border p-3 ${
                              done
                                ? "border-slate-200 bg-white dark:border-navy-800"
                                : "border-amber-500/40 bg-amber-50/30"
                            }`}
                          >
                            <span
                              className={`text-sm font-medium ${
                                done ? "text-slate-400 line-through" : "text-navy-900 dark:text-white"
                              }`}
                            >
                              {c.title || c.name || `Item #${c.id}`}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {done ? tx("DONE") : tx("OPEN")}
                            </span>
                          </div>
                        )
                      })
                    )}
                  </>
                )}
              </div>
            )}

            {tab === "proofs" && (
              <div className="space-y-3">
                {pdfFlash ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                    {pdfFlash}
                  </div>
                ) : null}
                {task?.id ? (
                  <TaskProofsPanel
                    taskId={task.id}
                    companyId={detailCompanyId}
                    photos={photos}
                    pdfRecords={pdfRecords}
                    detailLoading={detailLoading}
                    canShowPhotoVerify={canShowPhotoVerify}
                    onPhotosChange={setPhotos}
                    onPdfRecordsChange={setPdfRecords}
                    onError={onError}
                    onFlash={(msg) => {
                      setPdfFlash(msg)
                      setTimeout(() => setPdfFlash(""), 3500)
                    }}
                  />
                ) : (
                  <p className="py-8 text-center text-sm text-slate-400">{tx("Save the job first to upload proofs and generate PDFs.")}</p>
                )}
              </div>
            )}

            {tab === "hours" && canShowHours && (
              <div className="space-y-2">
                {detailLoading ? (
                  <div className="flex justify-center py-10">
                    <OpsLoader message={tx("Loading…")} size="sm" />
                  </div>
                ) : timeLogs.length === 0 ? (
                  <p className="py-8 text-center text-sm text-slate-400">{tx("No time logs yet")}</p>
                ) : (
                  timeLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-lg border border-control-border p-3 dark:border-navy-800"
                    >
                      <div className="flex justify-between text-xs">
                        <span className="font-bold text-navy-900 dark:text-white">
                          {[log.user?.firstName, log.user?.lastName].filter(Boolean).join(" ") ||
                            `Session #${log.id}`}
                        </span>
                        <span className="font-mono text-amber-700">
                          {log.durationMinutes != null
                            ? `${log.durationMinutes} min`
                            : log.hours != null
                              ? `${log.hours}h`
                              : "—"}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[10px] text-slate-400">
                        {log.startedAt || log.startTime
                          ? new Date(log.startedAt || log.startTime).toLocaleString()
                          : ""}
                        {log.endedAt || log.endTime
                          ? ` → ${new Date(log.endedAt || log.endTime).toLocaleString()}`
                          : ""}
                      </p>
                      {(log.startVerificationStatus || log.endVerificationStatus) && (
                        <p className="mt-1 text-[10px] font-semibold text-slate-500">
                          {tx("Start")}: {log.startVerificationStatus === "verified" ? tx("Verified") : log.startVerificationStatus === "location_mismatch" ? tx("Location Mismatch") : tx("Unverified")}
                          {log.endedAt || log.endTime
                            ? ` · ${tx("Stop")}: ${log.endVerificationStatus === "verified" ? tx("Verified") : log.endVerificationStatus === "location_mismatch" ? tx("Location Mismatch") : tx("Unverified")}`
                            : ""}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === "gps" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-lg border border-navy-800 bg-navy-950 px-3 py-2.5 text-white">
                  <div>
                    <p className="font-mono text-[10px] font-bold uppercase text-amber-400">{tx("Live cleaner location")}</p>
                    <p className="text-xs text-slate-400">
                      {liveForJob.filter((c) => c.isLive).length} live · refreshes every 30s
                    </p>
                  </div>
                  {gpsLoading && <OpsSpinner />}
                </div>

                {gpsLoading && gpsPoints.length === 0 ? (
                  <div className="flex justify-center py-10">
                    <OpsLoader message={tx("Loading…")} size="sm" />
                  </div>
                ) : (
                  <LiveMapPanel
                    points={gpsPoints}
                    emptyMessage={tx("No live GPS for this job yet — cleaner must have tracking on")}
                  />
                )}

                <div>
                  <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Location history")}</p>
                  {locationLogs.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-400">{tx("No location logs yet")}</p>
                  ) : (
                    <ul className="space-y-2">
                      {locationLogs.slice(0, 20).map((l) => (
                        <li
                          key={l.id}
                          className="flex items-center justify-between rounded-lg border border-control-border px-3 py-2 dark:border-navy-800"
                        >
                          <div>
                            <p className="text-xs font-bold text-navy-900 dark:text-white">
                              {(l.checkType || tx("ping")).toString().toUpperCase()}
                              {l.withinGeofence === false ? (
                                <span className="ml-1.5 text-red-600">{tx("Off-site")}</span>
                              ) : l.withinGeofence ? (
                                <span className="ml-1.5 text-emerald-600">{tx("On-site")}</span>
                              ) : null}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400">
                              {l.createdAt || l.recordedAt
                                ? new Date(l.createdAt || l.recordedAt || "").toLocaleString()
                                : "—"}
                              {l.distanceFromProperty != null
                                ? ` · ${Math.round(Number(l.distanceFromProperty))}m from property`
                                : ""}
                            </p>
                          </div>
                          {l.latitude != null && l.longitude != null && (
                            <a
                              href={`https://www.google.com/maps?q=${l.latitude},${l.longitude}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] font-bold uppercase text-amber-700"
                            >{tx("Map")}</a>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
            </div>
          </div>

          <div className="border-t border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
            <div className="mx-auto flex w-full max-w-[56rem] flex-wrap items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-5 sm:py-4">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 dark:border-navy-700 dark:text-slate-300"
              >{tx("Close")}</button>
              <div className="flex flex-wrap items-center gap-2">
                {task?.id ? (
                  <button
                    type="button"
                    onClick={() => setAuditOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-navy-700 dark:bg-navy-900 dark:text-slate-200"
                  >
                    <ScrollText size={14} />{tx("Audit")}</button>
                ) : null}
                {task?.id ? (
                  <button
                    type="button"
                    disabled={shareBusy}
                    onClick={shareWithClient}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-600/40 bg-white px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50 dark:border-amber-700 dark:bg-navy-900 dark:text-amber-300"
                  >
                    {shareBusy ? (
                      <OpsSpinner className="border-white/30 border-t-white" />
                    ) : (
                      <Share2 size={14} />
                    )}
                    {tx("Share with client")}
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-1.5 font-mono text-xs font-bold text-white shadow-amber-glow hover:bg-amber-700 disabled:opacity-50"
                >
                  {saving ? <OpsSpinner className="border-amber-100 border-t-white" /> : null}
                  {task ? tx("Save changes") : tx("Create job")}
                </button>
              </div>
            </div>
          </div>
        </form>
      </aside>
      <AuditTrailDrawer
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
        entityType="task"
        entityId={task?.id ? String(task.id) : undefined}
      />
    </>
  )
}

function Field({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: React.ReactNode
}) {
  const tx = useTx()
  return (
    <label className="block space-y-1.5">
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
        {tx(label)}
        {required && <span className="text-amber-600"> *</span>}
      </span>
      {children}
    </label>
  )
}
