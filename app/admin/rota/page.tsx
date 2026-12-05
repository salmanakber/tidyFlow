"use client"

import { useState, useEffect, useMemo, Suspense, useRef } from "react"
import { useSearchParams } from "next/navigation"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsFlash,
  OpsEmpty,
  OpsKpi,
  OpsRefreshButton,
  OpsPagination,
  OpsSkeleton,
  OpsPrimaryButton,
} from "@/components/ops/OpsChrome"
import CopilotProposePanel from "@/components/ops/CopilotProposePanel"
import { OpsDrawer, OpsSecondaryButton } from "@/components/ops/OpsForm"
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  AlertTriangle,
  GripVertical,
  Users,
  X,
  Sparkles,
  Loader2,
  MapPin,
  Check,
  Lock,
  Unlock,
  Send,
  Download,
  Printer,
  LayoutTemplate,
  Clock,
} from "lucide-react"
import { getCleanerRecommendations } from "@/lib/ops-ai"

const PAGE_SIZE = 10

interface AssigneeUser {
  id: number
  firstName?: string
  lastName?: string
  email: string
}

interface Task {
  id: number
  title: string
  scheduledDate: string
  status: string
  estimatedDurationMinutes?: number | null
  property: { id: number; address: string }
  assignedUser?: AssigneeUser | null
  taskAssignments?: Array<{ userId?: number; user: AssigneeUser }>
}

interface Cleaner {
  id: number
  email: string
  firstName?: string
  lastName?: string
  workload: number
  hoursWorked?: number
  maxWorkingHours?: number | null
  onLeave?: boolean
  availability: Array<{
    dayOfWeek: number
    startTime: string
    endTime: string
    isAvailable: boolean
  }>
}

interface Publication {
  status: "DRAFT" | "PUBLISHED" | "LOCKED" | string
  weekStartDate?: string | null
  publishedAt?: string | null
  note?: string | null
  id?: number | null
}

interface RotaTemplate {
  id: number
  name: string
  description?: string | null
  pattern?: unknown
}

interface RotaData {
  tasks: Task[]
  cleaners: Cleaner[]
  conflicts: Array<{ taskId: number; cleanerId: number; reason: string }>
  publication?: Publication
  workloadStats?: { totalHours?: number }
}

const STATUS_STYLE: Record<string, string> = {
  PLANNED: "bg-blue-50 border-blue-200 text-blue-900",
  ASSIGNED: "bg-violet-50 border-violet-200 text-violet-900",
  IN_PROGRESS: "bg-amber-50 border-amber-300 text-amber-950",
  SUBMITTED: "bg-cyan-50 border-cyan-200 text-cyan-900",
  APPROVED: "bg-emerald-50 border-emerald-200 text-emerald-900",
  COMPLETED: "bg-emerald-50 border-emerald-200 text-emerald-900",
  QA_REVIEW: "bg-pink-50 border-pink-200 text-pink-900",
}

function cleanerName(c: { firstName?: string; lastName?: string; email: string }) {
  const n = [c.firstName, c.lastName].filter(Boolean).join(" ")
  return n || c.email
}

function initials(u: { firstName?: string; lastName?: string; email: string }) {
  const a = (u.firstName?.[0] || "").toUpperCase()
  const b = (u.lastName?.[0] || "").toUpperCase()
  if (a || b) return `${a}${b}` || a || b
  return (u.email?.[0] || "?").toUpperCase()
}

function mondayOf(d: Date) {
  const x = new Date(d)
  const day = x.getDay()
  const diff = day === 0 ? -6 : 1 - day
  x.setDate(x.getDate() + diff)
  x.setHours(0, 0, 0, 0)
  return x
}

function taskAssignees(task: Task): AssigneeUser[] {
  if (Array.isArray(task.taskAssignments) && task.taskAssignments.length > 0) {
    return task.taskAssignments.map((a) => a.user).filter(Boolean)
  }
  return task.assignedUser ? [task.assignedUser] : []
}

function primaryCleanerId(task: Task): number | null {
  const list = taskAssignees(task)
  if (list[0]?.id) return list[0].id
  return task.assignedUser?.id ?? null
}

type SmartProposal = {
  taskId: number
  title: string
  address?: string
  scheduledDate?: string
  cleanerId: number
  cleanerName: string
  reason?: string
  score?: number
}

export default function RotaBuilderPage() {
  return (
    <AdminLayout>
      <Suspense
        fallback={
          <div className="p-6">
            <OpsSkeleton rows={4} cols={4} message="Loading rota…" />
          </div>
        }
      >
        <RotaContent />
      </Suspense>
    </AdminLayout>
  )
}

function RotaContent() {
  const searchParams = useSearchParams()
  const [rotaData, setRotaData] = useState<RotaData | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedWeek, setSelectedWeek] = useState(() =>
    mondayOf(new Date()).toISOString().split("T")[0]
  )
  const [draggedTask, setDraggedTask] = useState<Task | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const [showConflicts, setShowConflicts] = useState(false)
  const [toast, setToast] = useState("")
  const [warningToast, setWarningToast] = useState("")
  const [error, setError] = useState("")
  const [page, setPage] = useState(1)
  const [smartBusy, setSmartBusy] = useState(false)
  const [smartPreview, setSmartPreview] = useState(false)
  const [proposals, setProposals] = useState<SmartProposal[]>([])
  const [applying, setApplying] = useState(false)
  const [pubBusy, setPubBusy] = useState(false)
  const [templates, setTemplates] = useState<RotaTemplate[]>([])
  const [showTemplates, setShowTemplates] = useState(false)
  const [templateName, setTemplateName] = useState("")
  const [templateBusy, setTemplateBusy] = useState(false)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const [selectedCleanerIds, setSelectedCleanerIds] = useState<number[]>([])
  const [assigneeBusy, setAssigneeBusy] = useState(false)

  const weekDates = useMemo(() => {
    const start = new Date(selectedWeek + "T12:00:00")
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      return d
    })
  }, [selectedWeek])

  const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

  const authHeaders = () => {
    const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
    return { Authorization: `Bearer ${token}` }
  }

  const companyParams = () => {
    const selectedCompanyId = localStorage.getItem("selectedCompanyId")
    return selectedCompanyId ? { companyId: selectedCompanyId } : {}
  }

  const weekRange = () => {
    const start = selectedWeek
    const endDate = new Date(selectedWeek + "T12:00:00")
    endDate.setDate(endDate.getDate() + 6)
    return { weekStart: start, weekEnd: endDate.toISOString().split("T")[0] }
  }

  const publicationStatus = (rotaData?.publication?.status || "DRAFT").toUpperCase()
  const isLocked = publicationStatus === "LOCKED"

  const loadRota = async () => {
    try {
      setLoading(true)
      setError("")
      const params = { ...weekRange(), ...companyParams() }
      const [rotaRes, conflictsRes] = await Promise.all([
        axios.get("/api/admin/rota", { headers: authHeaders(), params }),
        axios.get("/api/admin/rota/conflicts", { headers: authHeaders(), params }),
      ])
      if (rotaRes.data.success) {
        const tasks = Array.isArray(rotaRes.data.data?.tasks) ? rotaRes.data.data.tasks : []
        const cleaners = Array.isArray(rotaRes.data.data?.cleaners)
          ? rotaRes.data.data.cleaners
          : []
        const conflicts = Array.isArray(conflictsRes.data?.data?.conflicts)
          ? conflictsRes.data.data.conflicts
          : []
        setRotaData({
          tasks,
          cleaners,
          conflicts,
          publication: rotaRes.data.data?.publication,
          workloadStats: rotaRes.data.data?.workloadStats,
        })
      } else {
        setError(rotaRes.data.message || "Failed to load rota")
      }
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to load rota")
    } finally {
      setLoading(false)
    }
  }

  const loadTemplates = async () => {
    try {
      const res = await axios.get("/api/admin/rota/templates", {
        headers: authHeaders(),
        params: companyParams(),
      })
      if (res.data.success) {
        setTemplates(Array.isArray(res.data.data?.templates) ? res.data.data.templates : [])
      }
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    loadRota()
  }, [selectedWeek])

  useEffect(() => {
    setPage(1)
  }, [selectedWeek])

  const handleAssign = async (
    taskId: number,
    cleanerId: number | null,
    scheduledDate?: string,
    cleanerIds?: number[]
  ) => {
    if (isLocked) {
      setError("This week is locked. Unlock before editing.")
      return
    }
    try {
      const payload: Record<string, unknown> = { taskId }
      if (cleanerIds) {
        payload.cleanerIds = cleanerIds
      } else {
        payload.cleanerId = cleanerId
      }
      if (scheduledDate) payload.scheduledDate = scheduledDate

      const res = await axios.post("/api/admin/rota/assign", payload, {
        headers: authHeaders(),
        params: companyParams(),
      })
      const warnings = res.data?.data?.warnings
      if (Array.isArray(warnings) && warnings.length > 0) {
        setWarningToast(
          warnings
            .slice(0, 3)
            .map((w: any) => w.message || w.type)
            .join(" · ")
        )
      }
      setToast(
        cleanerIds?.length === 0 || cleanerId === null
          ? "Task unassigned"
          : scheduledDate
            ? "Assignment & schedule updated"
            : "Assignment updated"
      )
      await loadRota()
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to assign")
    }
  }

  const smartFillUnassigned = async () => {
    if (isLocked) {
      setError("This week is locked.")
      return
    }
    const unassigned = (Array.isArray(rotaData?.tasks) ? rotaData!.tasks : []).filter(
      (t) => taskAssignees(t).length === 0
    )
    if (unassigned.length === 0) {
      setToast("No unassigned jobs this week")
      return
    }
    try {
      setSmartBusy(true)
      setError("")
      setProposals([])
      setSmartPreview(true)
      const next: SmartProposal[] = []
      for (const task of unassigned.slice(0, 24)) {
        const rec = await getCleanerRecommendations({
          taskId: task.id,
          propertyId: task.property?.id,
          scheduledDate: task.scheduledDate,
        })
        const pick = rec?.recommended
        if (!pick?.userId) continue
        next.push({
          taskId: task.id,
          title: task.title,
          address: task.property?.address,
          scheduledDate: task.scheduledDate,
          cleanerId: pick.userId,
          cleanerName: pick.name,
          reason: pick.reason,
          score: pick.score,
        })
      }
      setProposals(next)
      if (next.length === 0) {
        setToast("AI found no matches for unassigned jobs this week")
      }
    } catch (e: any) {
      setError(e.response?.data?.message || "Smart scheduling failed")
      setSmartPreview(false)
    } finally {
      setSmartBusy(false)
    }
  }

  const applySmartProposals = async () => {
    if (!proposals.length || isLocked) return
    try {
      setApplying(true)
      setError("")
      let filled = 0
      for (const p of proposals) {
        try {
          await axios.post(
            "/api/admin/rota/assign",
            { taskId: p.taskId, cleanerId: p.cleanerId },
            { headers: authHeaders(), params: companyParams() }
          )
          filled += 1
        } catch {
          /* skip */
        }
      }
      setToast(`Applied ${filled} of ${proposals.length} AI assignments`)
      setSmartPreview(false)
      setProposals([])
      await loadRota()
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to apply assignments")
    } finally {
      setApplying(false)
    }
  }

  const removeProposal = (taskId: number) => {
    setProposals((prev) => prev.filter((p) => p.taskId !== taskId))
  }

  const smartAutoRan = useRef(false)

  useEffect(() => {
    if (searchParams.get("smart") !== "1") return
    if (smartAutoRan.current) return
    if (loading || !rotaData || isLocked) return
    const unassigned = (rotaData.tasks || []).filter((t) => taskAssignees(t).length === 0)
    if (unassigned.length === 0) return
    smartAutoRan.current = true
    void smartFillUnassigned()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, loading, rotaData?.tasks?.length])

  const handleCloneWeek = async () => {
    if (isLocked) {
      setError("Unlock this week before cloning into it.")
      return
    }
    if (!confirm("Clone this week’s assignments to the next week?")) return
    try {
      const { weekStart, weekEnd } = weekRange()
      const payload: any = { weekStart, weekEnd, ...companyParams() }
      if (payload.companyId) payload.companyId = parseInt(payload.companyId, 10)
      await axios.post("/api/admin/rota/week-clone", payload, { headers: authHeaders() })
      setToast("Week cloned")
      const next = new Date(selectedWeek + "T12:00:00")
      next.setDate(next.getDate() + 7)
      setSelectedWeek(next.toISOString().split("T")[0])
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to clone week")
    }
  }

  const runPublishAction = async (
    action: "publish" | "unpublish" | "lock" | "unlock",
    ignoreConflicts = false
  ) => {
    try {
      setPubBusy(true)
      setError("")
      const payload: any = {
        weekStart: selectedWeek,
        action,
        ignoreConflicts,
        ...companyParams(),
      }
      if (payload.companyId) payload.companyId = parseInt(payload.companyId, 10)
      await axios.post("/api/admin/rota/publish", payload, { headers: authHeaders() })
      setToast(
        action === "publish"
          ? "Rota published"
          : action === "lock"
            ? "Week locked"
            : action === "unlock"
              ? "Week unlocked"
              : "Back to draft"
      )
      await loadRota()
    } catch (e: any) {
      if (e.response?.status === 409 && action === "publish") {
        const ok = confirm(
          `${e.response?.data?.message || "Conflicts found"}\n\nPublish anyway?`
        )
        if (ok) {
          await runPublishAction("publish", true)
          return
        }
      }
      setError(e.response?.data?.message || "Publish action failed")
    } finally {
      setPubBusy(false)
    }
  }

  const saveTemplate = async () => {
    const name = templateName.trim() || `Week of ${selectedWeek}`
    try {
      setTemplateBusy(true)
      const payload: any = {
        action: "create",
        name,
        weekStart: selectedWeek,
        ...companyParams(),
      }
      if (payload.companyId) payload.companyId = parseInt(payload.companyId, 10)
      await axios.post("/api/admin/rota/templates", payload, { headers: authHeaders() })
      setToast("Template saved")
      setTemplateName("")
      await loadTemplates()
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to save template")
    } finally {
      setTemplateBusy(false)
    }
  }

  const applyTemplate = async (templateId: number) => {
    if (isLocked) {
      setError("Unlock this week before applying a template.")
      return
    }
    if (!confirm("Apply this template to unassigned jobs this week?")) return
    try {
      setTemplateBusy(true)
      const payload: any = {
        action: "apply",
        templateId,
        weekStart: selectedWeek,
        ...companyParams(),
      }
      if (payload.companyId) payload.companyId = parseInt(payload.companyId, 10)
      const res = await axios.post("/api/admin/rota/templates", payload, {
        headers: authHeaders(),
      })
      setToast(`Applied template to ${res.data?.data?.applied ?? 0} jobs`)
      setShowTemplates(false)
      await loadRota()
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to apply template")
    } finally {
      setTemplateBusy(false)
    }
  }

  const deleteTemplate = async (id: number) => {
    try {
      await axios.delete("/api/admin/rota/templates", {
        headers: authHeaders(),
        params: { id, ...companyParams() },
      })
      await loadTemplates()
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to delete template")
    }
  }

  const openExport = (format: "ics" | "print") => {
    const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
    const params = new URLSearchParams({
      weekStart: selectedWeek,
      format,
      ...companyParams(),
    })
    // Open with token in query is insecure — use fetch blob instead for ICS; print opens HTML
    void (async () => {
      try {
        const res = await axios.get(`/api/admin/rota/export?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          responseType: format === "ics" ? "blob" : "text",
        })
        if (format === "ics") {
          const blob = new Blob([res.data], { type: "text/calendar" })
          const url = URL.createObjectURL(blob)
          const a = document.createElement("a")
          a.href = url
          a.download = `rota-${selectedWeek}.ics`
          a.click()
          URL.revokeObjectURL(url)
          setToast("ICS downloaded")
        } else {
          const w = window.open("", "_blank")
          if (w) {
            w.document.write(typeof res.data === "string" ? res.data : String(res.data))
            w.document.close()
          }
        }
      } catch (e: any) {
        setError(e.response?.data?.message || "Export failed")
      }
    })()
  }

  const openAssigneeDrawer = (task: Task) => {
    setEditTask(task)
    setSelectedCleanerIds(taskAssignees(task).map((u) => u.id))
  }

  const saveAssignees = async () => {
    if (!editTask || isLocked) return
    try {
      setAssigneeBusy(true)
      await handleAssign(editTask.id, null, undefined, selectedCleanerIds)
      setEditTask(null)
    } finally {
      setAssigneeBusy(false)
    }
  }

  const dateKey = (d: Date) => d.toISOString().split("T")[0]

  const tasksFor = (cleanerId: number | null, date: Date) => {
    if (!rotaData) return []
    const tasks = Array.isArray(rotaData.tasks) ? rotaData.tasks : []
    const key = dateKey(date)
    return tasks.filter((t) => {
      if (!t.scheduledDate || t.scheduledDate.split("T")[0] !== key) return false
      const assignees = taskAssignees(t)
      if (cleanerId === null) return assignees.length === 0
      // Primary row placement: first assignee / assignedUser
      return primaryCleanerId(t) === cleanerId
    })
  }

  const shiftWeek = (delta: number) => {
    const d = new Date(selectedWeek + "T12:00:00")
    d.setDate(d.getDate() + delta * 7)
    setSelectedWeek(mondayOf(d).toISOString().split("T")[0])
  }

  const safeCleaners = Array.isArray(rotaData?.cleaners) ? rotaData!.cleaners : []
  const safeTasks = Array.isArray(rotaData?.tasks) ? rotaData!.tasks : []
  const safeConflicts = Array.isArray(rotaData?.conflicts) ? rotaData!.conflicts : []

  const stats = useMemo(() => {
    const assigned = safeTasks.filter((t) => taskAssignees(t).length > 0).length
    const totalHours =
      rotaData?.workloadStats?.totalHours ??
      safeCleaners.reduce((s, c) => s + (c.hoursWorked || 0), 0)
    return {
      jobs: safeTasks.length,
      assigned,
      unassigned: safeTasks.length - assigned,
      cleaners: safeCleaners.length,
      totalHours: Math.round(totalHours * 10) / 10,
      conflicts: safeConflicts.length,
    }
  }, [safeTasks, safeCleaners, safeConflicts, rotaData?.workloadStats])

  const cleanerSlice = safeCleaners.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const todayKey = new Date().toISOString().split("T")[0]

  const statusBadge = () => {
    if (publicationStatus === "LOCKED") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
          <Lock size={11} /> Locked
        </span>
      )
    }
    if (publicationStatus === "PUBLISHED") {
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
          <Check size={11} /> Published
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-900 dark:bg-amber-950/50 dark:text-amber-300">
        Draft
      </span>
    )
  }

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow="Enterprise rota"
        title="Schedule & assignments"
        subtitle={`Drag to assign or reschedule · week of ${weekDates[0]?.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
        })} – ${weekDates[6]?.toLocaleDateString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {statusBadge()}
            <button
              onClick={() => shiftWeek(-1)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-control-border bg-white text-slate-600 hover:bg-slate-50 dark:border-control-darkBorder dark:bg-control-darkCard"
            >
              <ChevronLeft size={18} />
            </button>
            <input
              type="date"
              value={selectedWeek}
              onChange={(e) =>
                setSelectedWeek(
                  mondayOf(new Date(e.target.value + "T12:00:00")).toISOString().split("T")[0]
                )
              }
              className="h-9 rounded-lg border border-control-border bg-white px-3 text-sm font-medium dark:border-control-darkBorder dark:bg-control-darkCard"
            />
            <button
              onClick={() => shiftWeek(1)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-control-border bg-white text-slate-600 hover:bg-slate-50 dark:border-control-darkBorder dark:bg-control-darkCard"
            >
              <ChevronRight size={18} />
            </button>
            <button
              onClick={() => setSelectedWeek(mondayOf(new Date()).toISOString().split("T")[0])}
              className="h-9 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:border-amber-600 hover:text-amber-700 dark:bg-control-darkCard"
            >
              This week
            </button>
            <OpsRefreshButton onClick={loadRota} loading={loading} />
          </div>
        }
      />

      <CopilotProposePanel onApplied={loadRota} />

      {/* Lifecycle + tools */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-control-border bg-white px-3 py-2.5 dark:border-control-darkBorder dark:bg-control-darkCard">
        {publicationStatus === "DRAFT" && (
          <button
            type="button"
            disabled={pubBusy}
            onClick={() => runPublishAction("publish")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {pubBusy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            Publish
          </button>
        )}
        {publicationStatus === "PUBLISHED" && (
          <>
            <button
              type="button"
              disabled={pubBusy}
              onClick={() => runPublishAction("lock")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Lock size={14} /> Lock week
            </button>
            <button
              type="button"
              disabled={pubBusy}
              onClick={() => runPublishAction("unpublish")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:bg-navy-950"
            >
              Back to draft
            </button>
          </>
        )}
        {publicationStatus === "LOCKED" && (
          <button
            type="button"
            disabled={pubBusy}
            onClick={() => runPublishAction("unlock")}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            <Unlock size={14} /> Unlock
          </button>
        )}

        <div className="mx-1 h-6 w-px bg-slate-200 dark:bg-navy-800" />

        <button
          type="button"
          onClick={smartFillUnassigned}
          disabled={smartBusy || stats.unassigned === 0 || isLocked}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
        >
          {smartBusy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          Smart fill
        </button>
        <button
          onClick={handleCloneWeek}
          disabled={isLocked}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-xs font-bold text-white hover:bg-navy-800 disabled:opacity-50"
        >
          <Copy size={14} /> Clone week
        </button>
        <button
          type="button"
          onClick={() => {
            setShowTemplates(true)
            void loadTemplates()
          }}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:bg-navy-950"
        >
          <LayoutTemplate size={14} /> Templates
        </button>
        <button
          type="button"
          onClick={() => openExport("ics")}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:bg-navy-950"
        >
          <Download size={14} /> ICS
        </button>
        <button
          type="button"
          onClick={() => openExport("print")}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:bg-navy-950"
        >
          <Printer size={14} /> Print
        </button>
        {safeConflicts.length > 0 && (
          <button
            onClick={() => setShowConflicts(!showConflicts)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-bold text-white"
          >
            <AlertTriangle size={14} /> {safeConflicts.length} conflicts
          </button>
        )}
        {isLocked && (
          <span className="ml-auto text-[11px] font-medium text-slate-500">
            Editing disabled while locked
          </span>
        )}
      </div>

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {warningToast && (
        <OpsFlash ok={false} text={warningToast} onClose={() => setWarningToast("")} />
      )}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <OpsKpi label="Jobs this week" value={stats.jobs} />
        <OpsKpi label="Assigned" value={stats.assigned} />
        <OpsKpi
          label="Unassigned"
          value={stats.unassigned}
          hint={stats.unassigned ? "Needs assignment" : undefined}
        />
        <OpsKpi label="Cleaners" value={stats.cleaners} />
        <OpsKpi label="Hours scheduled" value={stats.totalHours} />
        <OpsKpi label="Conflicts" value={stats.conflicts} />
      </div>

      {showConflicts && safeConflicts.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/30">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-bold text-red-900 dark:text-red-200">
              Scheduling conflicts
            </h3>
            <button
              onClick={() => setShowConflicts(false)}
              className="text-red-400 hover:text-red-600"
            >
              <X size={16} />
            </button>
          </div>
          <ul className="space-y-1 text-sm text-red-800 dark:text-red-300">
            {safeConflicts.map((c, i) => (
              <li key={i} className="font-medium">
                · {c.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-control-border bg-white shadow-sm dark:border-control-darkBorder dark:bg-control-darkCard">
        {loading ? (
          <OpsSkeleton rows={8} cols={8} />
        ) : !rotaData ? (
          <OpsEmpty message="No rota data for this week" />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-control-border bg-navy-950 text-slate-300 dark:border-navy-800">
                    <th className="sticky left-0 z-10 w-52 bg-navy-950 px-4 py-3 text-[10px] font-bold uppercase tracking-wider">
                      <span className="inline-flex items-center gap-1.5">
                        <Users size={12} className="text-amber-500" /> Cleaner
                      </span>
                    </th>
                    {weekDates.map((date, idx) => {
                      const isToday = dateKey(date) === todayKey
                      return (
                        <th
                          key={idx}
                          className={`min-w-[140px] border-l border-navy-800 px-3 py-3 text-center ${
                            isToday ? "bg-amber-600/20" : ""
                          }`}
                        >
                          <div
                            className={`text-[10px] font-bold uppercase tracking-wider ${
                              isToday ? "text-amber-400" : "text-slate-400"
                            }`}
                          >
                            {dayNames[idx]}
                          </div>
                          <div
                            className={`mt-0.5 font-mono text-sm font-bold ${
                              isToday ? "text-amber-300" : "text-white"
                            }`}
                          >
                            {date.toLocaleDateString(undefined, {
                              day: "numeric",
                              month: "short",
                            })}
                          </div>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  {cleanerSlice.map((cleaner, rowIdx) => {
                    const hours = cleaner.hoursWorked || 0
                    const maxH = cleaner.maxWorkingHours || 40
                    const pct = Math.min(100, Math.round((hours / maxH) * 100))
                    return (
                      <tr
                        key={cleaner.id}
                        className={`border-b border-slate-100 dark:border-navy-900 ${
                          rowIdx % 2 === 0
                            ? "bg-white dark:bg-control-darkCard"
                            : "bg-slate-50/80 dark:bg-navy-950/40"
                        }`}
                      >
                        <td className="sticky left-0 z-10 border-r border-slate-100 bg-inherit px-4 py-3 dark:border-navy-900">
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-bold text-navy-900 dark:text-white">
                              {cleanerName(cleaner)}
                            </div>
                            {cleaner.onLeave && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-700">
                                Leave
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                            <Clock size={10} />
                            <span className="font-mono font-bold">
                              {hours}h / {maxH}h
                            </span>
                            <span className="text-slate-400">
                              ·{" "}
                              {
                                safeTasks.filter((t) => primaryCleanerId(t) === cleaner.id)
                                  .length
                              }{" "}
                              jobs
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-navy-800">
                            <div
                              className={`h-full rounded-full ${
                                pct >= 100
                                  ? "bg-red-500"
                                  : pct >= 80
                                    ? "bg-amber-500"
                                    : "bg-emerald-500"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        {weekDates.map((date, dayIdx) => {
                          const cellKey = `${cleaner.id}-${dateKey(date)}`
                          const dayTasks = tasksFor(cleaner.id, date)
                          const isToday = dateKey(date) === todayKey
                          const isDropTarget = dropTarget === cellKey
                          const showDropConflict =
                            isDropTarget &&
                            !!draggedTask &&
                            safeConflicts.some(
                              (c) =>
                                c.cleanerId === cleaner.id &&
                                (c.taskId === draggedTask.id ||
                                  dayTasks.some((t) => t.id === c.taskId))
                            )
                          return (
                            <td
                              key={dayIdx}
                              onDragOver={(e) => {
                                if (isLocked) return
                                e.preventDefault()
                                setDropTarget(cellKey)
                              }}
                              onDragLeave={() => setDropTarget(null)}
                              onDrop={(e) => {
                                e.preventDefault()
                                setDropTarget(null)
                                if (isLocked || !draggedTask) return
                                void handleAssign(
                                  draggedTask.id,
                                  cleaner.id,
                                  dateKey(date) + "T12:00:00.000Z"
                                )
                                setDraggedTask(null)
                              }}
                              className={`min-h-[88px] border-l border-slate-100 p-1.5 align-top dark:border-navy-900 ${
                                isToday ? "bg-amber-50/40 dark:bg-amber-950/10" : ""
                              } ${
                                isDropTarget
                                  ? "bg-amber-100/80 ring-2 ring-inset ring-amber-500 dark:bg-amber-900/30"
                                  : ""
                              }`}
                            >
                              <div className="min-h-[72px] space-y-1.5">
                                {showDropConflict && (
                                  <div className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                                    Conflict risk
                                  </div>
                                )}
                                {dayTasks.map((task) => (
                                  <JobChip
                                    key={task.id}
                                    task={task}
                                    locked={isLocked}
                                    onDragStart={() => !isLocked && setDraggedTask(task)}
                                    onUnassign={() =>
                                      handleAssign(task.id, null, dateKey(date) + "T12:00:00.000Z")
                                    }
                                    onOpen={() => openAssigneeDrawer(task)}
                                  />
                                ))}
                              </div>
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}

                  <tr className="border-t-2 border-amber-200 bg-amber-50/50 dark:border-amber-900 dark:bg-amber-950/20">
                    <td className="sticky left-0 z-10 border-r border-amber-100 bg-amber-50 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/40">
                      <div className="text-sm font-extrabold text-amber-900 dark:text-amber-300">
                        Unassigned
                      </div>
                      <div className="mt-0.5 text-[10px] font-medium text-amber-700/80">
                        Drop here to unassign · drag onto a cleaner
                      </div>
                    </td>
                    {weekDates.map((date, dayIdx) => {
                      const cellKey = `unassigned-${dateKey(date)}`
                      const isDropTarget = dropTarget === cellKey
                      return (
                        <td
                          key={dayIdx}
                          onDragOver={(e) => {
                            if (isLocked) return
                            e.preventDefault()
                            setDropTarget(cellKey)
                          }}
                          onDragLeave={() => setDropTarget(null)}
                          onDrop={(e) => {
                            e.preventDefault()
                            setDropTarget(null)
                            if (isLocked || !draggedTask) return
                            void handleAssign(
                              draggedTask.id,
                              null,
                              dateKey(date) + "T12:00:00.000Z"
                            )
                            setDraggedTask(null)
                          }}
                          className={`min-h-[88px] border-l border-amber-100 p-1.5 align-top dark:border-amber-900/50 ${
                            isDropTarget
                              ? "bg-amber-200/60 ring-2 ring-inset ring-amber-500"
                              : ""
                          }`}
                        >
                          <div className="min-h-[72px] space-y-1.5">
                            {tasksFor(null, date).map((task) => (
                              <JobChip
                                key={task.id}
                                task={task}
                                unassigned
                                locked={isLocked}
                                onDragStart={() => !isLocked && setDraggedTask(task)}
                                onOpen={() => openAssigneeDrawer(task)}
                              />
                            ))}
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                </tbody>
              </table>
            </div>
            <OpsPagination
              page={page}
              pageSize={PAGE_SIZE}
              total={safeCleaners.length}
              onPageChange={setPage}
            />
          </>
        )}
      </div>

      {/* Smart fill drawer */}
      <OpsDrawer
        open={smartPreview}
        onClose={() => {
          if (applying || smartBusy) return
          setSmartPreview(false)
          setProposals([])
        }}
        eyebrow="AI smart fill"
        title="Review proposed assignments"
        subtitle="Nothing is saved until you apply — remove any row you disagree with"
        wide
        footer={
          <>
            <OpsSecondaryButton
              onClick={() => {
                setSmartPreview(false)
                setProposals([])
              }}
              disabled={applying}
            >
              Cancel
            </OpsSecondaryButton>
            <OpsPrimaryButton
              onClick={applySmartProposals}
              disabled={applying || proposals.length === 0 || smartBusy || isLocked}
            >
              {applying ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Check size={14} />
              )}
              Apply {proposals.length} assignment{proposals.length === 1 ? "" : "s"}
            </OpsPrimaryButton>
          </>
        }
      >
        {smartBusy ? (
          <div className="flex flex-col items-center gap-3 py-12">
            <Loader2 size={28} className="animate-spin text-amber-600" />
            <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Ranking cleaners for this week…
            </p>
          </div>
        ) : proposals.length === 0 ? (
          <OpsEmpty message="No AI matches for unassigned jobs this week" />
        ) : (
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {proposals.map((p) => (
              <li
                key={p.taskId}
                className="rounded-xl border border-slate-200 bg-white p-3 dark:border-navy-800 dark:bg-navy-950"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-navy-900 dark:text-white">
                      <span className="mr-1.5 font-mono text-xs text-amber-700">
                        #JOB-{p.taskId}
                      </span>
                      {p.title}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500">
                      <MapPin size={10} />
                      {p.address || "—"}
                    </p>
                    <div className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 dark:bg-amber-950/30">
                      <p className="text-xs font-bold text-amber-900 dark:text-amber-300">
                        → {p.cleanerName}
                        {p.score != null ? (
                          <span className="ml-2 font-mono text-[10px] font-normal text-amber-700/80">
                            score {Math.round(p.score)}
                          </span>
                        ) : null}
                      </p>
                      {p.reason && (
                        <p className="mt-0.5 text-[11px] leading-relaxed text-amber-800/80 dark:text-amber-200/70">
                          {p.reason}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeProposal(p.taskId)}
                    className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Remove from batch"
                  >
                    <X size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </OpsDrawer>

      {/* Templates drawer */}
      <OpsDrawer
        open={showTemplates}
        onClose={() => setShowTemplates(false)}
        eyebrow="Staffing templates"
        title="Save or apply patterns"
        subtitle="Capture this week’s assignments and reuse on future draft weeks"
        wide
        footer={
          <OpsSecondaryButton onClick={() => setShowTemplates(false)}>Close</OpsSecondaryButton>
        }
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-navy-800 dark:bg-navy-950">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Save current week
            </p>
            <div className="flex gap-2">
              <input
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder={`Week of ${selectedWeek}`}
                className="h-9 flex-1 rounded-lg border border-control-border bg-white px-3 text-sm dark:border-control-darkBorder dark:bg-control-darkCard"
              />
              <OpsPrimaryButton onClick={saveTemplate} disabled={templateBusy}>
                {templateBusy ? <Loader2 size={14} className="animate-spin" /> : null}
                Save
              </OpsPrimaryButton>
            </div>
          </div>
          <ul className="space-y-2">
            {templates.length === 0 ? (
              <OpsEmpty message="No templates yet — save this week to create one" />
            ) : (
              templates.map((t) => (
                <li
                  key={t.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-navy-800 dark:bg-navy-950"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-navy-900 dark:text-white">
                      {t.name}
                    </p>
                    {t.description && (
                      <p className="truncate text-[11px] text-slate-500">{t.description}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      disabled={isLocked || templateBusy}
                      onClick={() => applyTemplate(t.id)}
                      className="h-8 rounded-lg bg-amber-600 px-2.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTemplate(t.id)}
                      className="h-8 rounded-lg border border-red-200 px-2.5 text-[11px] font-bold text-red-600 hover:bg-red-50"
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))
            )}
          </ul>
        </div>
      </OpsDrawer>

      {/* Multi-assignee drawer */}
      <OpsDrawer
        open={!!editTask}
        onClose={() => setEditTask(null)}
        eyebrow="Assignees"
        title={editTask ? `#JOB-${editTask.id} ${editTask.title}` : "Assignees"}
        subtitle={editTask?.property?.address || "Select one or more cleaners"}
        footer={
          <>
            <OpsSecondaryButton onClick={() => setEditTask(null)} disabled={assigneeBusy}>
              Cancel
            </OpsSecondaryButton>
            <OpsPrimaryButton onClick={saveAssignees} disabled={assigneeBusy || isLocked}>
              {assigneeBusy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              Save assignees
            </OpsPrimaryButton>
          </>
        }
      >
        <div className="space-y-2">
          {safeCleaners.map((c) => {
            const checked = selectedCleanerIds.includes(c.id)
            return (
              <label
                key={c.id}
                className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 ${
                  checked
                    ? "border-amber-400 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30"
                    : "border-slate-200 bg-white dark:border-navy-800 dark:bg-navy-950"
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isLocked}
                  onChange={() => {
                    setSelectedCleanerIds((prev) =>
                      checked ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                    )
                  }}
                  className="h-4 w-4 rounded border-slate-300 text-amber-600"
                />
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-900 text-[10px] font-bold text-white">
                  {initials(c)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-navy-900 dark:text-white">
                    {cleanerName(c)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-400">
                    {c.hoursWorked ?? 0}h this week
                  </p>
                </div>
              </label>
            )
          })}
          {selectedCleanerIds.length === 0 && (
            <p className="pt-2 text-center text-[11px] text-slate-500">
              No cleaners selected — saving will unassign this job
            </p>
          )}
        </div>
      </OpsDrawer>
    </div>
  )
}

function JobChip({
  task,
  unassigned,
  locked,
  onDragStart,
  onUnassign,
  onOpen,
}: {
  task: Task
  unassigned?: boolean
  locked?: boolean
  onDragStart: () => void
  onUnassign?: () => void
  onOpen?: () => void
}) {
  const style =
    (unassigned
      ? "bg-amber-100 border-amber-300 text-amber-950"
      : STATUS_STYLE[task.status]) || "bg-slate-50 border-slate-200 text-slate-800"

  const assignees = taskAssignees(task)

  return (
    <div
      draggable={!locked}
      onDragStart={onDragStart}
      onClick={() => onOpen?.()}
      className={`group cursor-pointer rounded-lg border px-2 py-1.5 shadow-sm ${
        locked ? "cursor-default opacity-90" : "cursor-grab active:cursor-grabbing"
      } ${style}`}
    >
      <div className="flex items-start gap-1">
        {!locked && (
          <GripVertical size={12} className="mt-0.5 shrink-0 opacity-40 group-hover:opacity-70" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-bold leading-tight">
            {task.property?.address || "No address"}
          </div>
          <div className="mt-0.5 truncate text-[10px] opacity-70">{task.title}</div>
          {assignees.length > 0 && (
            <div className="mt-1 flex -space-x-1.5">
              {assignees.slice(0, 4).map((u) => (
                <span
                  key={u.id}
                  title={cleanerName(u)}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white bg-navy-900 text-[8px] font-bold text-white dark:border-navy-950"
                >
                  {initials(u)}
                </span>
              ))}
              {assignees.length > 4 && (
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-white bg-slate-500 text-[8px] font-bold text-white">
                  +{assignees.length - 4}
                </span>
              )}
            </div>
          )}
          <div className="mt-1 flex items-center justify-between gap-1">
            <span className="font-mono text-[9px] font-bold uppercase opacity-60">
              {task.status?.replace(/_/g, " ")}
            </span>
            {onUnassign && !locked && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onUnassign()
                }}
                className="text-[9px] font-bold uppercase text-red-600 opacity-0 hover:underline group-hover:opacity-100"
              >
                Remove
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
