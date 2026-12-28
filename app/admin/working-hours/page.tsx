"use client"

import { useEffect, useMemo, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import ProtectedPage from "@/components/ProtectedPage"
import { adminGet, adminPost, adminPatch, formatDate } from "@/lib/admin-session"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import { Check, X, Loader2 } from "lucide-react"
import {
  OpsPageHeader,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsKpi,
  OpsTableShell,
  OpsPagination,
  OpsSkeleton,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import { tx, useTx } from "@/i18n/useTx"

const PAGE_SIZE = 10

type Tab = "hours" | "edits" | "manual"

export default function WorkingHoursPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <ProtectedPage>
        <Content />
      </ProtectedPage>
    </AdminLayout>
  )
}

function Content() {
  const tx = useTx()
  const [tab, setTabRaw] = useUrlQueryState("status", "hours")
  const setTab = (id: string) => setTabRaw(id === "edits" ? "edits" : id === "manual" ? "manual" : "hours")
  const [hours, setHours] = useState<any[]>([]); const [edits, setEdits] = useState<any[]>([]); const [manual, setManual] = useState<any[]>([]); const [audit, setAudit] = useState<any[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [busyId, setBusyId] = useState<number | null>(null)
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [bulkBusy, setBulkBusy] = useState(false)

  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - 30)

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const [hRes, eRes, mRes, aRes] = await Promise.all([
        adminGet("/api/working-hours", {
          params: {
            startDate: start.toISOString().slice(0, 10),
            endDate: end.toISOString().slice(0, 10),
          },
        }),
        adminGet("/api/hours-edit-requests", { params: { status: "pending" } }),
        adminGet("/api/manual-time-entries", { params: { status: "pending" } }),
        adminGet("/api/time-audit"),
      ])
      if (hRes.data.success) {
        const raw = hRes.data.data
        setHours(Array.isArray(raw) ? raw : [])
      } else setHours([])
      if (eRes.data.success) {
        const raw = eRes.data.data
        setEdits(Array.isArray(raw) ? raw : [])
      } else setEdits([])
      if (mRes.data.success) {
        const raw = mRes.data.data
        setManual(Array.isArray(raw) ? raw : [])
      } else setManual([])
      if (aRes.data.success) {
        const raw = aRes.data.data
        setAudit(Array.isArray(raw) ? raw : [])
      } else setAudit([])
      setSelectedIds([])
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load"))
      setHours([])
      setEdits([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    setPage(1)
    setSelectedIds([])
  }, [tab])

  const approveHours = async (id: number, action: "approve" | "reject") => {
    try {
      setBusyId(id)
      const res = await adminPost(`/api/working-hours/${id}/approve`, { action })
      if (res.data.success) {
        setToast(tx(action === "approve" ? "Hours approved" : "Hours rejected"))
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const bulkApproveHours = async (ids: number[], action: "approve" | "reject") => {
    if (!ids.length) return
    try {
      setBulkBusy(true)
      setError("")
      const res = await adminPost("/api/working-hours/bulk-approve", { ids, action })
      if (res.data.success) {
        const count = Array.isArray(res.data.data?.approved) ? res.data.data.approved.length : ids.length
        setToast(
          action === "approve"
            ? tx("{{count}} hour logs approved", { count })
            : tx("{{count}} hour logs rejected", { count })
        )
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBulkBusy(false)
    }
  }

  const reviewManual = async (id: number, action: "approve" | "reject") => {
    try {
      setBusyId(id)
      const res = await adminPatch(`/api/manual-time-entries/${id}`, { action })
      if (res.data.success) {
        setToast(tx(action === "approve" ? "Manual time approved" : "Manual time rejected"))
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const reviewEdit = async (id: number, action: "approve" | "reject") => {
    try {
      setBusyId(id)
      const res = await adminPatch(`/api/hours-edit-requests/${id}`, { action })
      if (res.data.success) {
        setToast(tx(action === "approve" ? "Edit request approved" : "Edit request rejected"))
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const safeHours = Array.isArray(hours) ? hours : []
  const safeEdits = Array.isArray(edits) ? edits : []
  const safeManual = Array.isArray(manual) ? manual : []
  const pendingHourRows = useMemo(
    () => safeHours.filter((h) => h.status === "pending"),
    [safeHours]
  )
  const pendingHours = pendingHourRows.length
  const pendingIds = useMemo(() => pendingHourRows.map((h) => Number(h.id)), [pendingHourRows])
  const allPendingSelected = pendingIds.length > 0 && pendingIds.every((id) => selectedIds.includes(id))
  const activeTab = (tab === "edits" ? "edits" : tab === "manual" ? "manual" : "hours") as Tab
  const activeList = activeTab === "hours" ? safeHours : activeTab === "manual" ? safeManual : safeEdits
  const pageSlice = activeList.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const toggleSelected = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
  }

  const toggleAllPending = () => {
    setSelectedIds(allPendingSelected ? [] : pendingIds)
  }

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Manage")}
        title={tx("Working hours")}
        subtitle={tx("Approve submitted hours, GPS duration edits, and pending manual time")}
        actions={<OpsRefreshButton onClick={load} loading={loading} />}
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      <div className="grid grid-cols-2 gap-3">
        <OpsKpi label={tx("Pending hours")} value={pendingHours} />
        <OpsKpi label={tx("Pending edits")} value={safeEdits.length} />
        <OpsKpi label={tx("Pending manual")} value={safeManual.length} />
      </div>

      <OpsTableShell
        title={activeTab === "hours" ? tx("Hour submissions") : activeTab === "manual" ? tx("Manual time") : tx("Edit requests")}
        stickyHeader
        badge={
          <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {activeList.length}
          </span>
        }
        tabs={[
          { id: "hours", label: tx("Submissions") },
          { id: "edits", label: tx("Edit requests") },
          { id: "manual", label: tx("Manual time") },
        ]}
        activeTab={activeTab}
        onTabChange={setTab}
      >
        {loading ? (
          <OpsSkeleton rows={6} cols={6} />
        ) : activeTab === "hours" ? (
          safeHours.length === 0 ? (
            <OpsEmpty message={tx("No records in the last 30 days")} />
          ) : (
            <>
              {pendingHours > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-control-border bg-amber-50/70 px-4 py-3 dark:border-navy-800 dark:bg-navy-900">
                  <p className="text-xs font-semibold text-navy-900 dark:text-white">
                    {selectedIds.length
                      ? tx("{{count}} selected", { count: selectedIds.length })
                      : tx("{{count}} pending hours ready to review", { count: pendingHours })}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={toggleAllPending}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-navy-900 hover:bg-slate-50 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
                    >
                      {allPendingSelected ? tx("Clear selection") : tx("Select all pending")}
                    </button>
                    <OpsPrimaryButton
                      disabled={bulkBusy || selectedIds.length === 0}
                      onClick={() => bulkApproveHours(selectedIds, "approve")}
                    >
                      {tx("Approve selected")}
                    </OpsPrimaryButton>
                    <button
                      type="button"
                      disabled={bulkBusy || selectedIds.length === 0}
                      onClick={() => bulkApproveHours(selectedIds, "reject")}
                      className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {tx("Reject selected")}
                    </button>
                    <OpsPrimaryButton
                      disabled={bulkBusy || pendingIds.length === 0}
                      onClick={() => bulkApproveHours(pendingIds, "approve")}
                    >
                      {tx("Approve all pending")}
                    </OpsPrimaryButton>
                  </div>
                </div>
              )}
              <table className="w-full text-left">
                <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                  <tr>
                    <th className={opsTh}>
                      <input
                        type="checkbox"
                        checked={allPendingSelected}
                        onChange={toggleAllPending}
                        disabled={!pendingIds.length}
                        aria-label={tx("Select all pending")}
                      />
                    </th>
                    <th className={opsTh}>{tx("Staff")}</th>
                    <th className={opsTh}>{tx("Date")}</th>
                    <th className={opsTh}>{tx("Hours")}</th>
                    <th className={opsTh}>{tx("Notes")}</th>
                    <th className={opsTh}>{tx("Status")}</th>
                    <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                  {pageSlice.map((h: any) => (
                    <tr key={h.id} className="hover:bg-slate-50/80">
                      <td className={opsTd}>
                        {h.status === "pending" ? (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(Number(h.id))}
                            onChange={() => toggleSelected(Number(h.id))}
                            aria-label={tx("Select hours log")}
                          />
                        ) : null}
                      </td>
                      <td className={`${opsTd} font-semibold`}>
                        {[h.user?.firstName, h.user?.lastName].filter(Boolean).join(" ") ||
                          h.user?.email ||
                          `#${h.userId}`}
                      </td>
                      <td className={opsTd}>{formatDate(h.date)}</td>
                      <td className={`${opsTd} font-mono font-bold`}>
                        {Number(h.hours).toFixed(2)}
                      </td>
                      <td className={`${opsTd} max-w-[200px] truncate text-slate-500`}>
                        {h.description || "—"}
                      </td>
                      <td className={opsTd}>
                        <OpsBadge status={h.status} />
                      </td>
                      <td className={`${opsTd} text-right`}>
                        {h.status === "pending" && (
                          <div className="inline-flex gap-1">
                            <IconBtn
                              busy={busyId === h.id}
                              onClick={() => approveHours(h.id, "approve")}
                              ok
                            />
                            <IconBtn
                              busy={busyId === h.id}
                              onClick={() => approveHours(h.id, "reject")}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <OpsPagination
                page={page}
                pageSize={PAGE_SIZE}
                total={safeHours.length}
                onPageChange={setPage}
              />
            </>
          )
        ) : activeTab === "manual" ? (
          safeManual.length === 0 ? (
            <OpsEmpty message={tx("No pending manual time entries")} />
          ) : (
            <>
              <table className="w-full text-left">
                <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                  <tr>
                    <th className={opsTh}>{tx("Job")}</th>
                    <th className={opsTh}>{tx("Requester")}</th>
                    <th className={opsTh}>{tx("Proposed times")}</th>
                    <th className={opsTh}>{tx("Reason")}</th>
                    <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                  {pageSlice.map((e: any) => (
                    <tr key={e.id} className="hover:bg-slate-50/80">
                      <td className={opsTd}>
                        <div className="font-semibold">{e.taskTitle || `Task #${e.taskId}`}</div>
                        <div className="text-xs text-slate-400">{e.propertyAddress}</div>
                      </td>
                      <td className={opsTd}>
                        {[e.requester?.firstName, e.requester?.lastName].filter(Boolean).join(" ") || "—"}
                      </td>
                      <td className={`${opsTd} font-mono text-xs`}>
                        {e.proposedStartedAt ? formatDate(e.proposedStartedAt) : "—"} →{" "}
                        {e.proposedEndedAt ? formatDate(e.proposedEndedAt) : "—"}
                      </td>
                      <td className={`${opsTd} max-w-[180px] truncate text-slate-500`}>{e.reason || "—"}</td>
                      <td className={`${opsTd} text-right`}>
                        <div className="inline-flex gap-1">
                          <IconBtn busy={busyId === e.id} onClick={() => reviewManual(e.id, "approve")} ok />
                          <IconBtn busy={busyId === e.id} onClick={() => reviewManual(e.id, "reject")} />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <OpsPagination
                page={page}
                pageSize={PAGE_SIZE}
                total={safeManual.length}
                onPageChange={setPage}
              />
            </>
          )
        ) : safeEdits.length === 0 ? (
          <OpsEmpty message={tx("No pending duration edit requests")} />
        ) : (
          <>
            <table className="w-full text-left">
              <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                <tr>
                  <th className={opsTh}>{tx("Job")}</th>
                  <th className={opsTh}>{tx("Requester")}</th>
                  <th className={opsTh}>{tx("Current → Proposed")}</th>
                  <th className={opsTh}>{tx("Reason")}</th>
                  <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                {pageSlice.map((e: any) => (
                  <tr key={e.id} className="hover:bg-slate-50/80">
                    <td className={opsTd}>
                      <div className="font-semibold">{e.taskTitle || `Task #${e.taskId}`}</div>
                      <div className="text-xs text-slate-400">{e.propertyAddress}</div>
                    </td>
                    <td className={opsTd}>
                      {[e.requester?.firstName, e.requester?.lastName].filter(Boolean).join(" ") ||
                        "—"}
                    </td>
                    <td className={`${opsTd} font-mono`}>
                      {e.currentDurationMinutes ?? "—"}m →{" "}
                      <span className="font-bold text-amber-700">{e.proposedDurationMinutes}m</span>
                      {e.geoFlagged && (
                        <span className="ml-2 text-[10px] font-bold uppercase text-red-600">{tx("GPS flag")}</span>
                      )}
                    </td>
                    <td className={`${opsTd} max-w-[180px] truncate text-slate-500`}>
                      {e.reason || "—"}
                    </td>
                    <td className={`${opsTd} text-right`}>
                      <div className="inline-flex gap-1">
                        <IconBtn
                          busy={busyId === e.id}
                          onClick={() => reviewEdit(e.id, "approve")}
                          ok
                        />
                        <IconBtn
                          busy={busyId === e.id}
                          onClick={() => reviewEdit(e.id, "reject")}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <OpsPagination
              page={page}
              pageSize={PAGE_SIZE}
              total={safeEdits.length}
              onPageChange={setPage}
            />
          </>
        )}
      </OpsTableShell>

      {audit.length > 0 && (
        <OpsTableShell title={tx("Time audit history")}>
          <table className="w-full text-left">
            <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
              <tr>
                <th className={opsTh}>{tx("When")}</th>
                <th className={opsTh}>{tx("Event")}</th>
                <th className={opsTh}>{tx("Job")}</th>
                <th className={opsTh}>{tx("Actor")}</th>
                <th className={opsTh}>{tx("Original → New")}</th>
                <th className={opsTh}>{tx("Reason")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
              {audit.slice(0, 10).map((row: any) => (
                <tr key={row.id}>
                  <td className={`${opsTd} text-xs`}>{formatDate(row.createdAt)}</td>
                  <td className={opsTd}>{row.eventType}</td>
                  <td className={opsTd}>{row.assignment?.task?.title || "—"}</td>
                  <td className={opsTd}>
                    {[row.actor?.firstName, row.actor?.lastName].filter(Boolean).join(" ") || "—"}
                  </td>
                  <td className={`${opsTd} font-mono text-xs`}>
                    {row.originalDurationMinutes != null || row.newDurationMinutes != null
                      ? `${row.originalDurationMinutes ?? "—"}m → ${row.newDurationMinutes ?? "—"}m`
                      : "—"}
                  </td>
                  <td className={`${opsTd} max-w-[220px] truncate text-slate-500`}>{row.reason || row.reviewNote || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </OpsTableShell>
      )}
    </div>
  )
}

function IconBtn({
  onClick,
  ok,
  busy,
}: {
  onClick: () => void
  ok?: boolean
  busy?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      className={`rounded-lg border p-1.5 ${
        ok
          ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
          : "border-red-200 text-red-600 hover:bg-red-50"
      } disabled:opacity-50`}
    >
      {busy ? (
        <Loader2 size={14} className="animate-spin" />
      ) : ok ? (
        <Check size={14} />
      ) : (
        <X size={14} />
      )}
    </button>
  )
}
