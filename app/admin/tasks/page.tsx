"use client"

import { Suspense, useEffect, useMemo, useState } from "react"
import { useSearchParams, useRouter } from "next/navigation"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsCard,
  OpsKpi,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsSkeleton,
  OpsPagination,
} from "@/components/ops/OpsChrome"
import JobInspectorDrawer, {
  JobStatusBadge,
  JOB_STATUS_CONFIG,
  type JobTask,
  type JobProperty,
  type JobCleaner,
} from "@/components/ops/JobInspectorDrawer"
import SearchableSelect from "@/components/ops/SearchableSelect"
import { JobSourceBadges } from "@/components/ops/JobSourceBadges"
import { PageConnectedTools } from "@/components/ops/IntegrationMarks"
import {
  compareJobsForList,
  jobPriorityBadgeClass,
  jobPriorityCardClass,
  jobPriorityRowClass,
  jobPriorityTone,
} from "@/lib/job-priority"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import { useCompanyRealtimeRefresh, useInterval } from "@/hooks/useOpsRealtime"
import {
  Plus,
  Search,
  LayoutList,
  Grid3X3,
  MapPin,
  Calendar,
  Repeat,
  Trash2,
  Clock,
  User as UserIcon,
  Filter,
  CheckCircle2,
  Pencil,
} from "lucide-react"
import { OpsLoader } from "@/components/ops/OpsLoader"
import {
  InlineStatusSelect,
  InlineScheduleInput,
  InlineAssigneeSelect,
} from "@/components/ops/InlineTableEditors"
import { tx, useTx, uiDateLocale } from "@/i18n/useTx"

const BOARD_COLUMNS = ["PLANNED", "ASSIGNED", "IN_PROGRESS", "SUBMITTED", "APPROVED"]
const PAGE_SIZE = 20

const TASK_STATUS_VALUES = new Set(Object.keys(JOB_STATUS_CONFIG))

function formatSmartDate(dateString?: string) {
  if (!dateString) return tx("Unscheduled")
  const date = new Date(dateString)
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const time = date.toLocaleTimeString(uiDateLocale(), { hour: "2-digit", minute: "2-digit" })
  if (d.getTime() === today.getTime()) return `${tx("Today")} · ${time}`
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  if (d.getTime() === tomorrow.getTime()) return `${tx("Tomorrow")} · ${time}`
  return `${date.toLocaleDateString(uiDateLocale(), { month: "short", day: "numeric" })} · ${time}`
}

function assigneeName(t: JobTask) {
  const u = t.assignedUser
  if (!u) return null
  return [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email || null
}

function TasksContent() {
  const tx = useTx()
  const searchParams = useSearchParams()
  const router = useRouter()
  const [tasks, setTasks] = useState<JobTask[]>([]); const [properties, setProperties] = useState<JobProperty[]>([]); const [cleaners, setCleaners] = useState<JobCleaner[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [viewMode, setViewMode] = useState<"list" | "board">("list"); const [drawerOpen, setDrawerOpen] = useState(false); const [selected, setSelected] = useState<JobTask | null>(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useUrlQueryState("status", "all")
  const [propertyFilter, setPropertyFilter] = useState("all")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      const companyId = localStorage.getItem("selectedCompanyId")
      const headers = { Authorization: `Bearer ${token}` }
      const params: Record<string, string | number> = {
        page,
        limit: PAGE_SIZE,
      }
      if (companyId) params.companyId = companyId
      // Server-side status when it is a TaskStatus enum value
      if (statusFilter !== "all" && statusFilter !== "unassigned" && TASK_STATUS_VALUES.has(statusFilter)) {
        params.status = statusFilter
      }
      const [tasksRes, propsRes, usersRes] = await Promise.all([
        axios.get("/api/tasks", { headers, params }),
        axios.get("/api/properties", { headers, params: companyId ? { companyId } : {} }),
        axios.get("/api/users", { headers, params: companyId ? { companyId } : {} }),
      ])
      const list = tasksRes.data?.data?.tasks || tasksRes.data?.data || []
      setTasks(Array.isArray(list) ? list : [])
      const pagination = tasksRes.data?.pagination
      setTotal(
        typeof pagination?.total === "number"
          ? pagination.total
          : Array.isArray(list)
            ? list.length
            : 0
      )
      const props = propsRes.data?.data?.properties || propsRes.data?.data || []
      setProperties(Array.isArray(props) ? props : [])
      const usersRaw = usersRes.data?.data?.users || usersRes.data?.data || []
      const users = Array.isArray(usersRaw) ? usersRaw : []
      setCleaners(
        users.filter(
          (u: JobCleaner) =>
            String(u.role || "").toUpperCase() === "CLEANER" && u.isActive !== false
        )
      )
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load jobs"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter])

  useCompanyRealtimeRefresh(() => {
    void load()
  })
  useInterval(() => {
    void load()
  }, 20000)

  useEffect(() => {
    setPage(1)
  }, [statusFilter])

  const openCreate = () => {
    setSelected(null)
    setDrawerOpen(true)
  }

  useEffect(() => {
    const openFromFlag = () => {
      try {
        if (sessionStorage.getItem("tidyflow_open_create_job") === "1") {
          sessionStorage.removeItem("tidyflow_open_create_job")
          openCreate()
          return true
        }
      } catch {
        /* ignore */
      }
      return false
    }

    const onCreateEvent = () => openCreate()
    window.addEventListener("tidyflow:open-create-job", onCreateEvent)

    const create = searchParams?.get("create")
    const id = searchParams?.get("task") || searchParams?.get("id")
    const smart = searchParams?.get("smart")

    // Prefer create-job deep link / header New Job
    if (create === "1" || openFromFlag()) {
      if (create === "1") openCreate()
      router.replace(window.location.pathname, { scroll: false })
    } else if (smart === "1" && tasks.length) {
      const unassigned = tasks.find((t) => !t.assignedUser)
      if (unassigned) {
        setSelected(unassigned)
        setDrawerOpen(true)
        setStatusFilter("unassigned")
      } else {
        setStatusFilter("unassigned")
      }
      router.replace(window.location.pathname + "?status=unassigned", { scroll: false })
    } else if (id) {
      const found = tasks.find((t) => String(t.id) === id)
      if (found) {
        setSelected(found)
        setDrawerOpen(true)
        router.replace(window.location.pathname, { scroll: false })
      } else if (!loading) {
        // Deep-link from Clients / booking approve — fetch even if not on this page
        const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
        axios
          .get(`/api/tasks/${id}`, { headers: { Authorization: `Bearer ${token}` } })
          .then((res) => {
            const task = res.data?.data?.task || res.data?.data
            if (task?.id) {
              setSelected(task)
              setDrawerOpen(true)
              router.replace(window.location.pathname, { scroll: false })
            }
          })
          .catch(() => {})
      }
    }

    return () => window.removeEventListener("tidyflow:open-create-job", onCreateEvent)
  }, [searchParams, tasks, router, setStatusFilter, loading])

  const stats = useMemo(
    () => ({
      total: tasks.length,
      inProgress: tasks.filter((t) => t.status === "IN_PROGRESS").length,
      pending: tasks.filter((t) => ["PLANNED", "ASSIGNED"].includes(t.status)).length,
      issues: tasks.filter((t) => t.status === "REJECTED").length,
    }),
    [tasks]
  )

  const filtered = tasks.filter((task) => {
    const q = searchTerm.toLowerCase()
    const matchesSearch =
      !q ||
      task.title.toLowerCase().includes(q) ||
      (task.property?.address || "").toLowerCase().includes(q) ||
      String(task.id).includes(q)
    const matchesStatus =
      statusFilter === "all"
        ? true
        : statusFilter === "unassigned"
          ? !task.assignedUser
          : task.status === statusFilter
    const matchesProperty =
      propertyFilter === "all" || String(task.property?.id) === propertyFilter
    return matchesSearch && matchesStatus && matchesProperty
  }).sort(compareJobsForList)

  const openEdit = (t: JobTask) => {
    setSelected(t)
    setDrawerOpen(true)
  }

  const authHeaders = () => {
    const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
    return { Authorization: `Bearer ${token}` }
  }

  const patchTask = async (taskId: number, body: Record<string, unknown>) => {
    const res = await axios.patch(`/api/tasks/${taskId}`, body, { headers: authHeaders() })
    if (!res.data?.success) throw new Error(res.data?.message || tx("Update failed"))
    const updated = res.data?.data?.task || res.data?.data
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t
        if (updated && typeof updated === "object") return { ...t, ...updated }
        return { ...t, ...body } as JobTask
      })
    )
    // Keep assignee object in sync when only id is returned
    if ("assignedUserId" in body) {
      const id = body.assignedUserId as number | null
      const cleaner = id != null ? cleaners.find((c) => c.id === id) : null
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                assignedUserId: id ?? undefined,
                assignedUser: cleaner
                  ? {
                      id: cleaner.id,
                      firstName: cleaner.firstName,
                      lastName: cleaner.lastName,
                      email: cleaner.email,
                    }
                  : null,
                status:
                  id && (t.status === "PLANNED" || t.status === "DRAFT")
                    ? "ASSIGNED"
                    : t.status,
              }
            : t
        )
      )
    }
    setToast(tx("Job updated"))
  }

  const handleDelete = async (taskId: number) => {
    if (!confirm(tx("Delete this job?"))) return
    try {
      await axios.delete(`/api/tasks/${taskId}`, { headers: authHeaders() })
      setTasks((prev) => prev.filter((t) => t.id !== taskId))
      setToast(tx("Job deleted"))
    } catch {
      setError(tx("Failed to delete job"))
    }
  }

  const markApproved = async (task: JobTask) => {
    try {
      await patchTask(task.id, { status: "APPROVED" })
    } catch (e: any) {
      setError(e.message || tx("Could not update status"))
    }
  }

  const scheduleTomorrow = async (task: JobTask) => {
    const base = task.scheduledDate ? new Date(task.scheduledDate) : new Date()
    base.setDate(base.getDate() + 1)
    try {
      await patchTask(task.id, { scheduledDate: base.toISOString() })
    } catch (e: any) {
      setError(e.message || tx("Could not reschedule"))
    }
  }

  const cleanerOptions = cleaners.map((c) => ({
    value: String(c.id),
    label:
      [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || `Cleaner #${c.id}`,
  }))

  return (
    <>
      <div className="space-y-5">
        <OpsPageHeader
          eyebrow={tx("Navigate")}
          title={tx("Jobs")}
          subtitle={tx("Dispatch board · list & kanban")}
          actions={
            <>
              <PageConnectedTools scope="jobs" />
              <OpsRefreshButton onClick={load} loading={loading} />
              <OpsPrimaryButton onClick={openCreate}>
                <Plus size={14} strokeWidth={2.5} />{tx("New job")}</OpsPrimaryButton>
            </>
          }
        />

        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <OpsKpi label={tx("Total jobs")} value={stats.total} />
          <OpsKpi label={tx("In progress")} value={stats.inProgress} />
          <OpsKpi label={tx("Pending")} value={stats.pending} />
          <OpsKpi
            label={tx("Rejected")}
            value={stats.issues}
            hint={stats.issues ? tx("Needs attention") : undefined}
          />
        </div>

        <OpsCard padding={false}>
          <div className="flex flex-col gap-3 border-b border-control-border p-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                size={14}
              />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={tx("Search title, address, or job ID…")}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-amber-600 focus:outline-none dark:border-navy-800 dark:bg-navy-950"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Filter size={14} className="text-slate-400" />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs font-semibold dark:border-navy-800 dark:bg-navy-950"
              >
                <option value="all">{tx("All statuses")}</option>
                <option value="unassigned">{tx("Unassigned")}</option>
                {Object.entries(JOB_STATUS_CONFIG).map(([k, v]) => (
                  <option key={k} value={k}>
                    {tx(v.label)}
                  </option>
                ))}
              </select>
              <div className="w-[200px] max-w-[42vw]">
                <SearchableSelect
                  allowClear
                  clearLabel={tx("All properties")}
                  value={propertyFilter === "all" ? "" : propertyFilter}
                  onChange={(v) => setPropertyFilter(v || "all")}
                  options={properties.map((p) => ({
                    value: String(p.id),
                    label: p.address,
                    subtitle: p.clientName || undefined,
                  }))}
                  placeholder={tx("All properties")}
                  searchPlaceholder={tx("Search properties…")}
                  emptyMessage={tx("No properties match")}
                />
              </div>
              <div className="ml-auto flex rounded-lg bg-slate-100 p-0.5 dark:bg-navy-900">
                <button
                  type="button"
                  onClick={() => setViewMode("list")}
                  className={`rounded-md p-1.5 ${
                    viewMode === "list"
                      ? "bg-white text-amber-700 shadow-sm dark:bg-navy-800"
                      : "text-slate-400"
                  }`}
                >
                  <LayoutList size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("board")}
                  className={`rounded-md p-1.5 ${
                    viewMode === "board"
                      ? "bg-white text-amber-700 shadow-sm dark:bg-navy-800"
                      : "text-slate-400"
                  }`}
                >
                  <Grid3X3 size={16} />
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <OpsSkeleton rows={8} cols={5} />
          ) : viewMode === "list" ? (
            filtered.length === 0 ? (
              <OpsEmpty
                message={tx("No jobs match your filters")}
                ctaLabel={tx("New job")}
                onCta={openCreate}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[920px] text-left text-sm">
                  <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 dark:bg-navy-950">
                    <tr>
                      <th className="min-w-[280px] px-5 py-3">{tx("Job")}</th>
                      <th className="px-5 py-3">{tx("Schedule")}</th>
                      <th className="px-5 py-3">{tx("Assignee")}</th>
                      <th className="px-5 py-3">{tx("Status")}</th>
                      <th className="px-5 py-3 text-right">{tx("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((task) => (
                      <tr
                        key={task.id}
                        className={`group cursor-pointer border-b border-slate-200 last:border-b-0 dark:border-navy-800 ${jobPriorityRowClass(task)}`}
                        onClick={() => openEdit(task)}
                      >
                        <td className="min-w-[280px] px-5 py-3.5">
                          <div className="flex items-center gap-2 font-bold text-navy-900 dark:text-white">
                            <span className="shrink-0 font-mono text-[10px] text-amber-700">
                              #{task.id}
                            </span>
                            <span className="min-w-0 truncate">{task.title}</span>
                            {jobPriorityTone(task) !== "normal" ? (
                              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${jobPriorityBadgeClass(task)}`}>
                                <span className={`h-1.5 w-1.5 rounded-full ${jobPriorityTone(task) === "critical" ? "bg-rose-500" : jobPriorityTone(task) === "high" ? "bg-amber-500" : "bg-sky-500"}`} />
                                {jobPriorityTone(task) === "critical"
                                  ? tx("Needs attention")
                                  : jobPriorityTone(task) === "high"
                                    ? tx("High priority")
                                    : tx("In progress")}
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-1">
                            <JobSourceBadges task={task} compact />
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-xs text-slate-500">
                            <MapPin size={11} />
                            <span className="max-w-[280px] truncate">
                              {task.property?.address || "—"}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <InlineScheduleInput
                            value={task.scheduledDate}
                            onSave={async (iso) => {
                              try {
                                await patchTask(task.id, { scheduledDate: iso })
                              } catch (e: any) {
                                setError(e.message || tx("Could not update schedule"))
                              }
                            }}
                          />
                          <p className="mt-0.5 pl-1 text-[10px] text-slate-400">
                            {formatSmartDate(task.scheduledDate)}
                          </p>
                          {task.isRecurring && (
                            <span className="mt-1 inline-flex items-center gap-1 rounded border border-blue-100 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                              <Repeat size={10} /> {task.recurringPattern || tx("recurring")}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <InlineAssigneeSelect
                            value={
                              task.assignedUser?.id != null
                                ? String(task.assignedUser.id)
                                : ""
                            }
                            options={cleanerOptions}
                            onSave={async (userId) => {
                              try {
                                const assignedUserId = userId ? parseInt(userId, 10) : null
                                await patchTask(task.id, {
                                  assignedUserId,
                                  ...(assignedUserId &&
                                  (task.status === "PLANNED" || task.status === "DRAFT")
                                    ? { status: "ASSIGNED" }
                                    : {}),
                                })
                              } catch (e: any) {
                                setError(e.message || tx("Could not update assignee"))
                              }
                            }}
                          />
                        </td>
                        <td className="px-5 py-3.5">
                          <InlineStatusSelect
                            value={task.status}
                            onSave={async (status) => {
                              try {
                                await patchTask(task.id, { status })
                              } catch (e: any) {
                                setError(e.message || tx("Could not update status"))
                              }
                            }}
                          />
                        </td>
                        <td
                          className="px-5 py-3.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center gap-0.5 opacity-70 transition group-hover:opacity-100">
                            <button
                              type="button"
                              onClick={() => openEdit(task)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-navy-900 dark:hover:bg-navy-800"
                              title={tx("Open details")}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void markApproved(task)}
                              className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                              title={tx("Mark approved")}
                            >
                              <CheckCircle2 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void scheduleTomorrow(task)}
                              className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                              title={tx("Push +1 day")}
                            >
                              <Calendar size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(task.id)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              title={tx("Delete")}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <div className="overflow-x-auto p-4">
              <div className="flex min-w-max gap-4">
                {BOARD_COLUMNS.map((status) => {
                  const columnTasks = filtered.filter((t) => t.status === status).sort(compareJobsForList)
                  const cfg = JOB_STATUS_CONFIG[status]
                  return (
                    <div
                      key={status}
                      className="flex w-72 flex-col rounded-xl border border-control-border bg-slate-50/80 dark:border-control-darkBorder dark:bg-navy-950/40"
                    >
                      <div className="flex items-center justify-between border-b border-control-border px-3 py-2.5 dark:border-navy-800">
                        <span
                          className={`text-[10px] font-bold uppercase tracking-wider ${cfg.color}`}
                        >
                          {tx(cfg.label)}
                        </span>
                        <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500 shadow-sm dark:bg-navy-900">
                          {columnTasks.length}
                        </span>
                      </div>
                      <div className="max-h-[560px] space-y-2 overflow-y-auto p-2.5">
                        {columnTasks.length === 0 ? (
                          <div className="flex h-20 items-center justify-center rounded-lg border border-dashed border-slate-200 text-[11px] text-slate-400 dark:border-navy-800">{tx("Empty")}</div>
                        ) : (
                          columnTasks.map((task) => (
                            <button
                              key={task.id}
                              type="button"
                              onClick={() => openEdit(task)}
                              className={`w-full rounded-lg border p-3 text-left shadow-sm transition hover:border-amber-500 hover:shadow-md ${jobPriorityCardClass(task)}`}
                            >
                              <div className="mb-1 flex items-start justify-between gap-2">
                                <p className="text-sm font-bold leading-snug text-navy-900 dark:text-white">
                                  {task.title}
                                </p>
                                {task.isRecurring && (
                                  <Repeat size={12} className="shrink-0 text-blue-500" />
                                )}
                              </div>
                              {jobPriorityTone(task) !== "normal" ? (
                                <span className={`mb-2 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${jobPriorityBadgeClass(task)}`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${jobPriorityTone(task) === "critical" ? "bg-rose-500" : jobPriorityTone(task) === "high" ? "bg-amber-500" : "bg-sky-500"}`} />
                                  {jobPriorityTone(task) === "critical"
                                    ? tx("Needs attention")
                                    : jobPriorityTone(task) === "high"
                                      ? tx("High priority")
                                      : tx("In progress")}
                                </span>
                              ) : null}
                              <div className="mb-2">
                                <JobSourceBadges task={task} compact />
                              </div>
                              <p className="mb-2 flex items-center gap-1 truncate text-[11px] text-slate-500">
                                <MapPin size={10} /> {task.property?.address || "—"}
                              </p>
                              <div className="flex items-center justify-between border-t border-slate-50 pt-2 dark:border-navy-900">
                                <span className="flex items-center gap-1 text-[10px] text-slate-500">
                                  <Clock size={10} />
                                  {task.scheduledDate
                                    ? new Date(task.scheduledDate).toLocaleDateString(uiDateLocale(), {
                                        month: "short",
                                        day: "numeric",
                                      })
                                    : tx("No date")}
                                </span>
                                {task.assignedUser ? (
                                  <span className="flex items-center gap-1 rounded-full bg-navy-50 py-0.5 pl-0.5 pr-2 text-[10px] font-bold text-navy-800 dark:bg-navy-900 dark:text-amber-400">
                                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-navy-200 text-[8px] dark:bg-navy-700">
                                      {task.assignedUser.firstName?.[0] || "C"}
                                    </span>
                                    {task.assignedUser.firstName}
                                  </span>
                                ) : (
                                  <UserIcon size={12} className="text-slate-300" />
                                )}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          {!loading && total > 0 && (
            <OpsPagination
              page={page}
              pageSize={PAGE_SIZE}
              total={total}
              onPageChange={setPage}
            />
          )}
        </OpsCard>
      </div>

      <JobInspectorDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        task={selected}
        properties={properties}
        cleaners={cleaners}
        onSaved={() => {
          setToast(selected ? tx("Job updated") : tx("Job created"))
          load()
        }}
        onError={(msg) => setError(msg)}
      />
    </>
  )
}

export default function TasksPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Suspense
        fallback={
          <OpsLoader message={tx("Loading tasks…")} size="lg" fullPage />
        }
      >
        <TasksContent />
      </Suspense>
    </AdminLayout>
  )
}
