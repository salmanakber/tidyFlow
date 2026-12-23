"use client"

import { useEffect, useMemo, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import {
  adminGet,
  adminPost,
  adminPatch,
  adminDelete,
  formatMoney,
} from "@/lib/admin-session"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import {
  OpsPageHeader,
  OpsCard,
  OpsKpi,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsTableShell,
  OpsPagination,
  OpsSkeleton,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import { Plus, Trash2, Loader2, AlertTriangle, Package, Search } from "lucide-react"
import SupplyPackingListPanel from "@/components/ops/SupplyPackingListPanel"
import { tx, useTx } from "@/i18n/useTx"

function asList(data: any): any[] {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.items)) return data.items
  if (Array.isArray(data?.supplies)) return data.supplies
  return []
}

function forecastText(f: any): string {
  if (!f) return tx("No forecast data")
  if (typeof f === "string") return tx(f)
  if (typeof f.message === "string") return tx(f.message)
  if (typeof f.summary === "string") return tx(f.summary)
  if (typeof f.hint === "string") return tx(f.hint)
  return tx("Forecast available for your plan")
}

const PAGE_SIZE = 10

export default function SuppliesPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Content />
    </AdminLayout>
  )
}

function setTaskIdInUrl(id: number | null) {
  if (typeof window === "undefined") return
  const url = new URL(window.location.href)
  if (id) url.searchParams.set("taskId", String(id))
  else url.searchParams.delete("taskId")
  window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`)
}

function Content() {
  const tx = useTx()
  const [items, setItems] = useState<any[]>([]); const [forecast, setForecast] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useUrlQueryState("status", "all")
  const [page, setPage] = useState(1)
  const [packingTaskId, setPackingTaskId] = useState<number | null>(null); const [packingInput, setPackingInput] = useState(""); const [recentTasks, setRecentTasks] = useState<Array<{ id: number; title: string }>>([])
  const [form, setForm] = useState({
    name: "",
    unit: "pcs",
    currentStock: "0",
    minStock: "5",
    unitCost: "0",
  })

  useEffect(() => {
    if (typeof window === "undefined") return
    const fromUrl = Number(new URLSearchParams(window.location.search).get("taskId") || 0)
    if (fromUrl > 0) {
      setPackingTaskId(fromUrl)
      setPackingInput(String(fromUrl))
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      try {
        const res = await adminGet("/api/tasks", { params: { limit: 12 } }).catch(() => null)
        const raw = res?.data?.data
        const list = Array.isArray(raw) ? raw : Array.isArray(raw?.tasks) ? raw.tasks : []
        setRecentTasks(
          list.slice(0, 12).map((t: any) => ({
            id: Number(t.id),
            title: t.title || t.name || `Task #${t.id}`,
          }))
        )
      } catch {
        setRecentTasks([])
      }
    })()
  }, [])

  const applyPackingTask = (id: number) => {
    setPackingInput(String(id))
    setPackingTaskId(id)
    setTaskIdInUrl(id)
  }

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const [listRes, forecastRes] = await Promise.all([
        adminGet("/api/supplies"),
        adminGet("/api/supplies/forecast").catch(() => null),
      ])
      if (listRes.data?.success) setItems(asList(listRes.data.data))
      else {
        setItems([])
        setError(listRes.data?.message || tx("Failed"))
      }
      if (forecastRes?.data?.success) setForecast(forecastRes.data.data)
      else setForecast(null)
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load supplies"))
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
  }, [tab])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setSaving(true)
      const res = await adminPost("/api/supplies", {
        name: form.name,
        unit: form.unit,
        currentStock: parseFloat(form.currentStock) || 0,
        minStock: parseFloat(form.minStock) || 0,
        unitCost: parseFloat(form.unitCost) || 0,
      })
      if (res.data.success) {
        setToast(tx("Supply item added"))
        setShowForm(false)
        setForm({ name: "", unit: "pcs", currentStock: "0", minStock: "5", unitCost: "0" })
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (err: any) {
      setError(err.response?.data?.message || tx("Failed"))
    } finally {
      setSaving(false)
    }
  }

  const adjustStock = async (id: number, currentStock: number) => {
    try {
      const res = await adminPatch(`/api/supplies/${id}`, { currentStock })
      if (res.data.success) {
        setToast(tx("Stock updated"))
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    }
  }

  const remove = async (id: number) => {
    if (!confirm(tx("Archive this supply item?"))) return
    try {
      const res = await adminDelete(`/api/supplies/${id}`)
      if (res.data.success) {
        setToast(tx("Item archived"))
        await load()
      } else setError(res.data.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    }
  }

  const safeItems = Array.isArray(items) ? items : []
  const isLow = (i: any) => Number(i?.currentStock ?? 0) <= Number(i?.minStock ?? 0)

  const filtered = useMemo(() => {
    if (tab === "low") return safeItems.filter(isLow)
    if (tab === "ok") return safeItems.filter((i) => !isLow(i))
    return safeItems
  }, [safeItems, tab])

  const lowStock = safeItems.filter(isLow).length
  const pageSlice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Manage")}
        title={tx("Supplies")}
        subtitle={tx("Inventory levels, costs, and low-stock alerts")}
        actions={
          <div className="flex gap-2">
            <OpsRefreshButton onClick={load} loading={loading} />
            <OpsPrimaryButton onClick={() => setShowForm(true)}>
              <Plus size={14} />{tx("Add item")}</OpsPrimaryButton>
          </div>
        }
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      {lowStock > 0 && (
        <section className="flex items-center gap-3 rounded-xl border border-navy-800 bg-navy-900 p-4 text-white">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/20 text-amber-400">
            <AlertTriangle size={16} />
          </div>
          <div className="font-mono text-xs">
            <span className="font-bold text-amber-400">{tx("LOW STOCK")}</span>
            <span className="text-slate-400"> · </span>
            <span className="text-slate-200">
              {tx(lowStock === 1 ? "{{count}} item at or below minimum" : "{{count}} items at or below minimum", { count: lowStock })}
            </span>
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <OpsKpi label={tx("Active items")} value={safeItems.length} />
        <OpsKpi label={tx("Low stock")} value={lowStock} hint={lowStock ? tx("Reorder soon") : undefined} />
        <OpsCard className="col-span-2 lg:col-span-1">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Forecast")}</p>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{forecastText(forecast)}</p>
        </OpsCard>
      </div>

      <OpsCard>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{tx("Job packing")}</p>
            <h2 className="mt-0.5 text-sm font-extrabold text-navy-900 dark:text-white">{tx("What to bring for a job")}</h2>
            <p className="mt-1 text-xs text-slate-500">{tx("Pick a task to see predicted supplies — same packing list as mobile.")}</p>
          </div>
          <form
            className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center"
            onSubmit={(e) => {
              e.preventDefault()
              const id = Number(packingInput)
              if (!Number.isFinite(id) || id <= 0) {
                setError(tx("Enter a valid task ID"))
                return
              }
              applyPackingTask(id)
            }}
          >
            <div className="relative min-w-[200px] flex-1">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={packingInput}
                onChange={(e) => setPackingInput(e.target.value)}
                placeholder={tx("Task ID")}
                list="recent-tasks-packing"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-amber-500 dark:border-navy-800 dark:bg-navy-950"
              />
              <datalist id="recent-tasks-packing">
                {recentTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </datalist>
            </div>
            <OpsPrimaryButton type="submit">{tx("Load list")}</OpsPrimaryButton>
          </form>
        </div>
        {recentTasks.length > 0 && !packingTaskId && (
          <div className="mt-3 flex flex-wrap gap-2">
            {recentTasks.slice(0, 6).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => applyPackingTask(t.id)}
                className="rounded-full border border-slate-200 px-3 py-1 text-[11px] font-semibold text-slate-600 hover:border-amber-500 hover:text-amber-700 dark:border-navy-800 dark:text-slate-300"
              >
                #{t.id} · {t.title.length > 28 ? `${t.title.slice(0, 28)}…` : t.title}
              </button>
            ))}
          </div>
        )}
        {packingTaskId ? (
          <div className="mt-4">
            <SupplyPackingListPanel taskId={packingTaskId} onLogged={load} />
          </div>
        ) : null}
      </OpsCard>

      {showForm && (
        <OpsCard>
          <form onSubmit={create} className="grid grid-cols-1 gap-3 md:grid-cols-5">
            {(
              [
                ["name", "Name", "text"],
                ["unit", "Unit", "text"],
                ["currentStock", "Stock", "number"],
                ["minStock", "Min stock", "number"],
                ["unitCost", "Unit cost", "number"],
              ] as const
            ).map(([key, label, type]) => (
              <label key={key} className="space-y-1 text-xs font-semibold">
                {tx(key === "name" ? "Name" : key === "unit" ? "Unit" : key === "currentStock" ? "Stock" : key === "minStock" ? "Min stock" : "Unit cost")}
                <input
                  required={key === "name"}
                  type={type}
                  step={type === "number" ? "0.01" : undefined}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={(form as any)[key]}
                  onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                />
              </label>
            ))}
            <div className="flex justify-end gap-2 md:col-span-5">
              <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm font-semibold">{tx("Cancel")}</button>
              <OpsPrimaryButton type="submit" disabled={saving}>
                {saving && <Loader2 className="animate-spin" size={14} />} {tx("Save")}
              </OpsPrimaryButton>
            </div>
          </form>
        </OpsCard>
      )}

      <OpsTableShell
        title={tx("Supply inventory")}
        stickyHeader
        badge={
          <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {filtered.length}
          </span>
        }
        tabs={[
          { id: "all", label: tx("All") },
          { id: "low", label: tx("Low stock") },
          { id: "ok", label: tx("Healthy") },
        ]}
        activeTab={tab}
        onTabChange={setTab}
      >
        {loading ? (
          <OpsSkeleton rows={6} cols={6} />
        ) : filtered.length === 0 ? (
          <OpsEmpty
            message={tx("No supply items yet")}
            ctaLabel={tx("Add item")}
            onCta={() => setShowForm(true)}
          />
        ) : (
          <>
            <table className="w-full text-left">
              <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                <tr>
                  <th className={opsTh}>{tx("Item")}</th>
                  <th className={opsTh}>{tx("Stock")}</th>
                  <th className={opsTh}>{tx("Min")}</th>
                  <th className={opsTh}>{tx("Unit cost")}</th>
                  <th className={opsTh}>{tx("Status")}</th>
                  <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                {pageSlice.map((item) => {
                  const low = isLow(item)
                  const max = Math.max(Number(item.minStock) * 2 || 1, Number(item.currentStock) || 1)
                  const pct = Math.min(100, (Number(item.currentStock) / max) * 100)
                  return (
                    <tr
                      key={item.id}
                      className={low ? "bg-amber-50/40 dark:bg-amber-950/10" : "hover:bg-slate-50/80"}
                    >
                      <td className={opsTd}>
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy-50 text-navy-700 dark:bg-navy-900 dark:text-amber-400">
                            <Package size={16} />
                          </div>
                          <div>
                            <p className="font-bold text-navy-900 dark:text-white">{item.name}</p>
                            <p className="font-mono text-[10px] text-slate-400">{item.unit || tx("units")}</p>
                          </div>
                        </div>
                      </td>
                      <td className={opsTd}>
                        <input
                          type="number"
                          className="w-24 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-sm dark:border-navy-800 dark:bg-navy-950"
                          defaultValue={item.currentStock}
                          onBlur={(e) => {
                            const v = parseFloat(e.target.value)
                            if (!Number.isNaN(v) && v !== Number(item.currentStock)) {
                              adjustStock(item.id, v)
                            }
                          }}
                        />
                        <div className="mt-1.5 h-1 w-24 overflow-hidden rounded-full bg-slate-100 dark:bg-navy-900">
                          <div
                            className={`h-1 rounded-full ${low ? "bg-amber-600" : "bg-emerald-500"}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className={`${opsTd} font-mono text-xs`}>{item.minStock ?? "—"}</td>
                      <td className={`${opsTd} font-bold`}>{formatMoney(item.unitCost)}</td>
                      <td className={opsTd}>
                        {low ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                            <AlertTriangle size={10} />{tx("Low")}</span>
                        ) : (
                          <span className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-700">{tx("OK")}</span>
                        )}
                      </td>
                      <td className={`${opsTd} text-right`}>
                        <button
                          onClick={() => remove(item.id)}
                          className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                          title={tx("Archive")}
                        >
                          <Trash2 size={14} />
                        </button>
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
  )
}
