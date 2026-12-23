"use client"

import { useEffect, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import ProtectedPage from "@/components/ProtectedPage"
import { adminGet, adminPost, formatDate } from "@/lib/admin-session"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import {
  OpsPageHeader,
  OpsKpi,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsCard,
  OpsTableShell,
  OpsPagination,
  OpsSkeleton,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import { Check, X, Loader2, Plus } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"

const PAGE_SIZE = 10

export default function LeavePage() {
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
  const [items, setItems] = useState<any[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [busyId, setBusyId] = useState<number | null>(null); const [filter, setFilter] = useUrlQueryState("status", "all"); const [page, setPage] = useState(1); const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({ startDate: "", endDate: "", reason: "" })

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const res = await adminGet("/api/leave")
      if (res.data.success) {
        const raw = res.data.data
        setItems(Array.isArray(raw) ? raw : [])
      } else {
        setItems([])
        setError(res.data.message || tx("Failed"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load leave"))
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  useEffect(() => {
    setPage(1)
    setSelected(new Set())
  }, [filter])

  const decide = async (id: number, approved: boolean) => {
    try {
      setBusyId(id)
      const res = await adminPost(`/api/leave/${id}/approve`, { approved })
      if (res.data.success) {
        setToast(approved ? tx("Leave approved") : tx("Leave rejected"))
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const bulkApprove = async () => {
    const ids = Array.from(selected)
    if (ids.length === 0) return
    try {
      setBulkBusy(true)
      const results = await Promise.allSettled(
        ids.map((id) => adminPost(`/api/leave/${id}/approve`, { approved: true }))
      )
      const failed = results.filter((r) => r.status === "rejected").length
      setSelected(new Set())
      if (failed) setError(tx("{{count}} could not be approved", { count: failed }))
      else setToast(tx(ids.length === 1 ? "Approved {{count}} leave request" : "Approved {{count}} leave requests", { count: ids.length }))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Bulk approve failed"))
    } finally {
      setBulkBusy(false)
    }
  }

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setSaving(true)
      const res = await adminPost("/api/leave", {
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason,
      })
      if (res.data.success) {
        setToast(tx("Leave requested"))
        setShowForm(false)
        setForm({ startDate: "", endDate: "", reason: "" })
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (err: any) {
      setError(err.response?.data?.message || tx("Failed"))
    } finally {
      setSaving(false)
    }
  }

  const safeItems = Array.isArray(items) ? items : []
  const filtered = safeItems.filter((i) => (filter === "all" ? true : i.status === filter))
  const pending = safeItems.filter((i) => i.status === "pending").length
  const pageSlice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const pendingOnPage = pageSlice.filter((i) => i.status === "pending")
  const pendingIds = pendingOnPage.map((i) => i.id as number)
  const allPendingSelected =
    pendingIds.length > 0 && pendingIds.every((id) => selected.has(id))

  const toggleOne = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const togglePagePending = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allPendingSelected) pendingIds.forEach((id) => next.delete(id))
      else pendingIds.forEach((id) => next.add(id))
      return next
    })
  }

  const inputCls =
    "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Manage")}
        title={tx("Leave requests")}
        subtitle={tx("Approve time off for cleaners and staff")}
        actions={
          <div className="flex gap-2">
            <OpsRefreshButton onClick={load} loading={loading} />
            <OpsPrimaryButton onClick={() => setShowForm(true)}>
              <Plus size={14} />{tx("Request leave")}</OpsPrimaryButton>
          </div>
        }
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <OpsKpi label={tx("Pending")} value={pending} />
        <OpsKpi label={tx("Total")} value={safeItems.length} />
      </div>

      {showForm && (
        <OpsCard>
          <form onSubmit={create} className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <label className="space-y-1 text-xs font-semibold">{tx("Start date")}<input
                required
                type="date"
                className={inputCls}
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs font-semibold">{tx("End date")}<input
                required
                type="date"
                className={inputCls}
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              />
            </label>
            <label className="space-y-1 text-xs font-semibold md:col-span-2">{tx("Reason")}<input
                required
                className={inputCls}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder={tx("Reason for leave")}
              />
            </label>
            <div className="flex justify-end gap-2 md:col-span-4">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2 text-sm font-semibold"
              >{tx("Cancel")}</button>
              <OpsPrimaryButton type="submit" disabled={saving}>
                {saving ? <Loader2 className="animate-spin" size={14} /> : null}
                {tx("Submit request")}
              </OpsPrimaryButton>
            </div>
          </form>
        </OpsCard>
      )}

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/30">
          <p className="text-sm font-semibold text-emerald-800 dark:text-emerald-200">
            {selected.size} selected
          </p>
          <button
            type="button"
            disabled={bulkBusy}
            onClick={bulkApprove}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold uppercase text-white disabled:opacity-50"
          >
            {bulkBusy ? tx("Approving…") : tx("Approve selected")}
          </button>
        </div>
      )}

      <OpsTableShell
        title={tx("Leave requests")}
        stickyHeader
        badge={
          <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {filtered.length}
          </span>
        }
        tabs={[
          { id: "all", label: tx("All") },
          { id: "pending", label: tx("Pending") },
          { id: "approved", label: tx("Approved") },
          { id: "rejected", label: tx("Rejected") },
        ]}
        activeTab={filter}
        onTabChange={setFilter}
      >
        {loading ? (
          <OpsSkeleton rows={6} cols={5} />
        ) : filtered.length === 0 ? (
          <OpsEmpty
            message={tx("No leave requests")}
            ctaLabel={tx("Request leave")}
            onCta={() => setShowForm(true)}
          />
        ) : (
          <>
            <table className="w-full text-left">
              <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                <tr>
                  <th className={`${opsTh} w-10`}>
                    <input
                      type="checkbox"
                      checked={allPendingSelected}
                      onChange={togglePagePending}
                      disabled={pendingIds.length === 0}
                      aria-label={tx("Select pending on page")}
                      className="rounded border-slate-300 disabled:opacity-40"
                    />
                  </th>
                  <th className={opsTh}>{tx("Staff")}</th>
                  <th className={opsTh}>{tx("Dates")}</th>
                  <th className={opsTh}>{tx("Reason")}</th>
                  <th className={opsTh}>{tx("Status")}</th>
                  <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                {pageSlice.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className={opsTd}>
                      {item.status === "pending" ? (
                        <input
                          type="checkbox"
                          checked={selected.has(item.id)}
                          onChange={() => toggleOne(item.id)}
                          aria-label={`Select leave ${item.id}`}
                          className="rounded border-slate-300"
                        />
                      ) : null}
                    </td>
                    <td className={`${opsTd} font-semibold text-navy-900 dark:text-white`}>
                      {[item.user?.firstName, item.user?.lastName].filter(Boolean).join(" ") ||
                        "—"}
                    </td>
                    <td className={opsTd}>
                      {formatDate(item.startDate)} → {formatDate(item.endDate)}
                    </td>
                    <td className={`${opsTd} max-w-[240px] truncate text-slate-500`}>
                      {item.reason || "—"}
                    </td>
                    <td className={opsTd}>
                      <OpsBadge status={item.status} />
                    </td>
                    <td className={`${opsTd} text-right`}>
                      {item.status === "pending" && (
                        <div className="inline-flex gap-1">
                          <button
                            disabled={busyId === item.id}
                            onClick={() => decide(item.id, true)}
                            className="rounded-lg border border-emerald-200 p-1.5 text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                          >
                            {busyId === item.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Check size={14} />
                            )}
                          </button>
                          <button
                            disabled={busyId === item.id}
                            onClick={() => decide(item.id, false)}
                            className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <X size={14} />
                          </button>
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
              total={filtered.length}
              onPageChange={setPage}
            />
          </>
        )}
      </OpsTableShell>
    </div>
  )
}
