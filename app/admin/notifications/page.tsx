"use client"

import { useEffect, useMemo, useState } from "react"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import {
  OpsPageHeader,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsTableShell,
  OpsPagination,
  OpsSkeleton,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import { formatDate } from "@/lib/admin-session"
import { Bell, Check, CheckCheck, ExternalLink, Trash2 } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { resolveNotificationHref } from "@/lib/notification-links"
import { tx, useTx } from "@/i18n/useTx"

const PAGE_SIZE = 10

export default function NotificationsPage() {
  const tx = useTx()
  const { href } = useCompanyWorkspace()
  const [items, setItems] = useState<any[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [selected, setSelected] = useState<Set<number>>(new Set())
  const [tab, setTab] = useUrlQueryState("status", "all")
  const [page, setPage] = useState(1)
  const [bulkBusy, setBulkBusy] = useState(false)

  const headers = () => ({
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  })

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const res = await axios.get("/api/notifications", {
        headers: headers(),
        params: { limit: 100 },
      })
      if (res.data.success) {
        const raw = res.data.data
        setItems(Array.isArray(raw) ? raw : raw?.notifications || [])
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load notifications"))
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
  }, [tab])

  const isUnread = (n: any) => !n.readAt && n.status !== "read"

  const filtered = useMemo(() => {
    if (tab === "unread") return items.filter(isUnread)
    if (tab === "read") return items.filter((n) => !isUnread(n))
    return items
  }, [items, tab])

  const pageSlice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const pageIds = pageSlice.map((n) => n.id)
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id))

  const toggleOne = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const togglePage = () => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (allPageSelected) pageIds.forEach((id) => next.delete(id))
      else pageIds.forEach((id) => next.add(id))
      return next
    })
  }

  const markRead = async (id: number) => {
    try {
      await axios.post(`/api/notifications/${id}/read`, {}, { headers: headers() })
      setToast(tx("Marked read"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    }
  }

  const openNotif = async (n: any) => {
    if (isUnread(n)) {
      try {
        await axios.post(`/api/notifications/${n.id}/read`, {}, { headers: headers() })
      } catch {
        /* continue */
      }
    }
    const dest = resolveNotificationHref(n, href)
    if (dest) window.location.href = dest
    else await load()
  }

  const remove = async (id: number) => {
    try {
      await axios.delete(`/api/notifications/${id}`, { headers: headers() })
      setSelected((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      setToast(tx("Deleted"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    }
  }

  const bulkDelete = async () => {
    const ids = Array.from(selected)
    if (ids.length === 0) return
    if (!confirm(`Delete ${ids.length} notification${ids.length === 1 ? "" : "s"}?`)) return
    try {
      setBulkBusy(true)
      const results = await Promise.allSettled(
        ids.map((id) => axios.delete(`/api/notifications/${id}`, { headers: headers() }))
      )
      const failed = results.filter((r) => r.status === "rejected").length
      setSelected(new Set())
      if (failed) setError(tx("{{count}} could not be deleted", { count: failed }))
      else setToast(tx(ids.length === 1 ? "Deleted {{count}} notification" : "Deleted {{count}} notifications", { count: ids.length }))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Bulk delete failed"))
    } finally {
      setBulkBusy(false)
    }
  }

  const markAllRead = async () => {
    const unreadIds = filtered.filter(isUnread).map((n) => n.id)
    if (unreadIds.length === 0) {
      setToast(tx("Nothing unread"))
      return
    }
    try {
      setBulkBusy(true)
      await Promise.allSettled(
        unreadIds.map((id) => axios.post(`/api/notifications/${id}/read`, {}, { headers: headers() }))
      )
      setToast(tx("All marked read"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBulkBusy(false)
    }
  }

  const unread = items.filter(isUnread).length

  return (
    <AdminLayout>
      <div className="space-y-5">
        <OpsPageHeader
          eyebrow={tx("Account")}
          title={tx("Notifications")}
          subtitle={tx("Company alerts, job updates, and system messages")}
          actions={
            <>
              <OpsRefreshButton onClick={load} loading={loading} />
              <OpsPrimaryButton onClick={markAllRead} disabled={bulkBusy || unread === 0}>
                <CheckCheck size={14} />{tx("Mark all read")}</OpsPrimaryButton>
            </>
          }
        />
        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        {selected.size > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/30">
            <p className="text-sm font-semibold text-red-800 dark:text-red-200">
              {selected.size} selected
            </p>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={bulkDelete}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold uppercase text-white disabled:opacity-50"
            >
              <Trash2 size={14} />
              {bulkBusy ? tx("Deleting…") : tx("Bulk delete")}
            </button>
          </div>
        )}

        <OpsTableShell
          title={tx("Inbox")}
          stickyHeader
          badge={
            <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
              {unread} unread
            </span>
          }
          tabs={[
            { id: "all", label: tx("All") },
            { id: "unread", label: tx("Unread") },
            { id: "read", label: tx("Read") },
          ]}
          activeTab={tab}
          onTabChange={setTab}
          footer={<span>{tx("OWNER ALERT FEED · PAGINATED")}</span>}
        >
          {loading ? (
            <OpsSkeleton rows={6} cols={6} />
          ) : filtered.length === 0 ? (
            <OpsEmpty
              message={tab === "unread" ? tx("No unread alerts") : tx("No notifications yet")}
              hint={tx("Job assignments, SOS, and GPS flags will show up here")}
              ctaLabel={tx("Open Live monitor")}
              ctaHref={href("monitor")}
            />
          ) : (
            <>
              <table className="w-full text-left">
                <thead className="border-b border-control-border bg-slate-50 dark:bg-navy-950">
                  <tr>
                    <th className={`${opsTh} w-10`}>
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={togglePage}
                        aria-label={tx("Select page")}
                        className="rounded border-slate-300"
                      />
                    </th>
                    <th className={opsTh}>{tx("Alert")}</th>
                    <th className={opsTh}>{tx("Type")}</th>
                    <th className={opsTh}>{tx("When")}</th>
                    <th className={opsTh}>{tx("Status")}</th>
                    <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                  {pageSlice.map((n) => {
                    const unreadRow = isUnread(n)
                    const dest = resolveNotificationHref(n, href)
                    return (
                      <tr
                        key={n.id}
                        className={unreadRow ? "bg-amber-50/40 dark:bg-amber-950/10" : ""}
                      >
                        <td className={opsTd}>
                          <input
                            type="checkbox"
                            checked={selected.has(n.id)}
                            onChange={() => toggleOne(n.id)}
                            aria-label={`Select ${n.id}`}
                            className="rounded border-slate-300"
                          />
                        </td>
                        <td className={opsTd}>
                          <button
                            type="button"
                            onClick={() => void openNotif(n)}
                            className="flex w-full items-start gap-2 text-left"
                          >
                            <Bell
                              size={14}
                              className={unreadRow ? "mt-0.5 text-amber-600" : "mt-0.5 text-slate-300"}
                            />
                            <div>
                              <p className="font-bold text-navy-900 hover:text-amber-800 dark:text-white dark:hover:text-amber-300">
                                {n.title || n.message?.slice(0, 60) || `Alert #${n.id}`}
                              </p>
                              <p className="mt-0.5 max-w-md text-xs text-slate-500 line-clamp-2">
                                {n.body || n.message || n.content || ""}
                              </p>
                              {dest ? (
                                <p className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-400">{tx("Open related")}<ExternalLink size={10} />
                                </p>
                              ) : null}
                            </div>
                          </button>
                        </td>
                        <td className={`${opsTd} font-mono text-[10px] uppercase text-slate-500`}>
                          {n.type || tx("general")}
                        </td>
                        <td className={`${opsTd} text-xs text-slate-500`}>
                          {formatDate(n.createdAt)}
                        </td>
                        <td className={opsTd}>
                          <OpsBadge status={unreadRow ? "pending" : "read"} />
                        </td>
                        <td className={`${opsTd} text-right`}>
                          <div className="inline-flex gap-1">
                            {dest && (
                              <button
                                type="button"
                                onClick={() => void openNotif(n)}
                                className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-50"
                                title={tx("Open")}
                              >
                                <ExternalLink size={14} />
                              </button>
                            )}
                            {unreadRow && (
                              <button
                                type="button"
                                onClick={() => markRead(n.id)}
                                className="rounded-lg p-1.5 text-emerald-600 hover:bg-emerald-50"
                                title={tx("Mark read")}
                              >
                                <Check size={14} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => remove(n.id)}
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                              title={tx("Delete")}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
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
    </AdminLayout>
  )
}
