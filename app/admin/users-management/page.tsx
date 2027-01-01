"use client"

import { useEffect, useMemo, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import {
  adminGet,
  adminPost,
  adminPatch,
  adminDelete,
  formatDate,
} from "@/lib/admin-session"
import { 
  OpsPageHeader,
  OpsKpi,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsTableShell,
  OpsPagination,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import { Plus, Trash2, Loader2, UserPlus } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"
import { IntegrationMark, PageConnectedTools, useConnectedTools } from "@/components/ops/IntegrationMarks"

const PAGE_SIZE = 10
const ROLES = ["OWNER", "MANAGER", "CLEANER"] as const

function asList(data: any): any[] {
  if (Array.isArray(data)) return data
  if (Array.isArray(data?.users)) return data.users
  if (Array.isArray(data?.items)) return data.items
  return []
}

function displayName(u: any) {
  const n = [u?.firstName, u?.lastName].filter(Boolean).join(" ").trim()
  return n || u?.name || u?.email || "—"
}

function statusOf(u: any) {
  if (typeof u?.status === "string") return u.status
  return u?.isActive === false ? "inactive" : "active"
}

export default function UsersManagementPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Content />
    </AdminLayout>
  )
}

function Content() {
  const tx = useTx()
  const connectedTools = useConnectedTools()
  const [items, setItems] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [tab, setTab] = useState("all")
  const [page, setPage] = useState(1)
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "CLEANER",
    password: "",
    salaryType: "hourly" as "hourly" | "monthly" | "per_visit",
    basicSalary: "",
    defaultHourlyRate: "",
    defaultPerVisitRate: "",
  })

  const load = async () => {
    try {
      setLoading(true)
      setError("")
      const res = await adminGet("/api/users")
      if (res.data?.success) {
        const list = asList(res.data.data).filter(
          (u) => ROLES.includes(u.role) || ["OWNER", "MANAGER", "CLEANER"].includes(u.role)
        )
        setItems(list)
      } else {
        setItems([])
        setError(res.data?.message || tx("Failed"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load team"))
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
    const parts = form.name.trim().split(/\s+/)
    const firstName = parts[0] || ""
    const lastName = parts.slice(1).join(" ") || ""
    try {
      setSaving(true)
      const payload: Record<string, unknown> = {
        firstName,
        lastName,
        name: form.name.trim(),
        email: form.email.trim(),
        role: form.role,
        password: form.password,
      }
      if (form.role === "CLEANER") {
        payload.salaryType = form.salaryType
        if (form.salaryType === "monthly" && form.basicSalary) {
          payload.basicSalary = Number(form.basicSalary)
        }
        if (form.salaryType === "hourly" && form.defaultHourlyRate) {
          payload.defaultHourlyRate = Number(form.defaultHourlyRate)
        }
        if (form.salaryType === "per_visit" && form.defaultPerVisitRate) {
          payload.defaultPerVisitRate = Number(form.defaultPerVisitRate)
        }
      }
      const res = await adminPost("/api/users", payload)
      if (res.data?.success) {
        setToast(tx("Team member created"))
        setShowForm(false)
        setForm({
          name: "",
          email: "",
          role: "CLEANER",
          password: "",
          salaryType: "hourly",
          basicSalary: "",
          defaultHourlyRate: "",
          defaultPerVisitRate: "",
        })
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (err: any) {
      setError(err.response?.data?.message || tx("Failed to create user"))
    } finally {
      setSaving(false)
    }
  }

  const setRole = async (id: number, role: string) => {
    try {
      setBusyId(id)
      const res = await adminPatch(`/api/users/${id}`, { role })
      if (res.data?.success) {
        setToast(tx("Role updated"))
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const setPerVisitRate = async (id: number, defaultPerVisitRate: string) => {
    const rate = Number(defaultPerVisitRate)
    if (!Number.isFinite(rate) || rate < 0) {
      setError(tx("Enter a valid per-visit rate"))
      return
    }
    try {
      setBusyId(id)
      const res = await adminPatch(`/api/users/${id}`, { defaultPerVisitRate: rate, salaryType: "per_visit" })
      if (res.data?.success) {
        setToast(tx("Per-visit rate updated"))
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const setSalaryType = async (id: number, salaryType: "hourly" | "monthly" | "per_visit") => {
    try {
      setBusyId(id)
      const res = await adminPatch(`/api/users/${id}`, { salaryType })
      if (res.data?.success) {
        setToast(
          salaryType === "monthly"
            ? tx("Set to fixed salary")
            : salaryType === "per_visit"
              ? tx("Set to per visit")
              : tx("Set to hourly")
        )
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const toggleActive = async (u: any) => {
    try {
      setBusyId(u.id)
      const next = !(u.isActive !== false && statusOf(u) !== "inactive")
      const res = await adminPatch(`/api/users/${u.id}`, { isActive: next })
      if (res.data?.success) {
        setToast(next ? tx("User activated") : tx("User deactivated"))
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (id: number) => {
    if (!confirm(tx("Delete this team member?"))) return
    try {
      setBusyId(id)
      const res = await adminDelete(`/api/users/${id}`)
      if (res.data?.success) {
        setToast(tx("User deleted"))
        await load()
      } else setError(res.data?.message || tx("Failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed"))
    } finally {
      setBusyId(null)
    }
  }

  const safe = Array.isArray(items) ? items : []
  const filtered = useMemo(() => {
    if (tab === "all") return safe
    return safe.filter((u) => u.role === tab)
  }, [safe, tab])

  const pageSlice = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const owners = safe.filter((u) => u.role === "OWNER").length
  const managers = safe.filter((u) => u.role === "MANAGER").length
  const cleaners = safe.filter((u) => u.role === "CLEANER").length

  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Manage")}
        title={tx("Team")}
        subtitle={tx("Owners, managers, and cleaners — invite and manage roles")}
        actions={
          <div className="flex flex-wrap gap-2">
            <PageConnectedTools scope="team" />
            <OpsRefreshButton onClick={load} loading={loading} />
            <OpsPrimaryButton onClick={() => setShowForm(true)}>
              <Plus size={14} />{tx("Invite member")}</OpsPrimaryButton>
          </div>
        }
      />

      {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <OpsKpi label={tx("Total")} value={safe.length} />
        <OpsKpi label={tx("Owners")} value={owners} />
        <OpsKpi label={tx("Managers")} value={managers} />
        <OpsKpi label={tx("Cleaners")} value={cleaners} />
        </div>

      {showForm && (
        <form
          onSubmit={create}
          className="grid grid-cols-1 gap-3 rounded-xl border border-control-border bg-white p-5 dark:border-navy-800 dark:bg-control-darkCard md:grid-cols-4"
        >
          <label className="space-y-1 text-xs font-semibold">{tx("Name")}<input
              required
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label className="space-y-1 text-xs font-semibold">{tx("Email")}<input
              required
              type="email"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </label>
          <label className="space-y-1 text-xs font-semibold">{tx("Role")}<select
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
                    ))}
                  </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">{tx("Password")}<input
              required
              type="password"
              minLength={6}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </label>
          {form.role === "CLEANER" && (
            <>
              <label className="space-y-1 text-xs font-semibold">{tx("Pay type")}<select
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                  value={form.salaryType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      salaryType: e.target.value as "hourly" | "monthly" | "per_visit",
                    })
                  }
                >
                  <option value="hourly">{tx("Hourly (time tracking on)")}</option>
                  <option value="monthly">{tx("Fixed salary (no job timer)")}</option>
                  <option value="per_visit">{tx("Per visit (no job timer)")}</option>
                </select>
              </label>
              {form.salaryType === "monthly" ? (
                <label className="space-y-1 text-xs font-semibold">{tx("Monthly salary")}<input
                    type="number"
                    min="0"
                    step="0.01"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={form.basicSalary}
                    onChange={(e) => setForm({ ...form, basicSalary: e.target.value })}
                    placeholder="e.g. 2500"
                  />
                </label>
              ) : form.salaryType === "per_visit" ? (
                <label className="space-y-1 text-xs font-semibold">{tx("Default per-visit rate")}<input
                    type="number"
                    min="0"
                    step="0.01"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={form.defaultPerVisitRate}
                    onChange={(e) => setForm({ ...form, defaultPerVisitRate: e.target.value })}
                    placeholder="e.g. 35.00"
                  />
                </label>
              ) : (
                <label className="space-y-1 text-xs font-semibold">{tx("Default hourly rate")}<input
                    type="number"
                    min="0"
                    step="0.01"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-navy-800 dark:bg-navy-950"
                    value={form.defaultHourlyRate}
                    onChange={(e) => setForm({ ...form, defaultHourlyRate: e.target.value })}
                    placeholder="e.g. 15.00"
                  />
                </label>
              )}
            </>
          )}
          <div className="flex justify-end gap-2 md:col-span-4">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm font-semibold">{tx("Cancel")}</button>
            <OpsPrimaryButton type="submit" disabled={saving}>
              {saving ? <Loader2 className="animate-spin" size={14} /> : <UserPlus size={14} />}
              {tx("Create")}
            </OpsPrimaryButton>
          </div>
        </form>
      )}

      <OpsTableShell
        title={tx("Team members")}
        badge={
          <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {filtered.length}
          </span>
        }
        tabs={[
          { id: "all", label: tx("All") },
          { id: "OWNER", label: tx("Owners") },
          { id: "MANAGER", label: tx("Managers") },
          { id: "CLEANER", label: tx("Cleaners") },
        ]}
        activeTab={tab}
        onTabChange={setTab}
      >
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">{tx("Loading…")}</div>
        ) : filtered.length === 0 ? (
          <OpsEmpty message={tx("No team members yet")} />
        ) : (
          <>
            <table className="w-full text-left">
              <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                <tr>
                  <th className={opsTh}>{tx("Name")}</th>
                  <th className={opsTh}>{tx("Email")}</th>
                  <th className={opsTh}>{tx("Role")}</th>
                  <th className={opsTh}>{tx("Pay")}</th>
                  <th className={opsTh}>{tx("Status")}</th>
                  <th className={opsTh}>{tx("Joined")}</th>
                  <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                {pageSlice.map((u) => {
                  const st = statusOf(u)
                  const active = st === "active" || st === "ACTIVE"
                  return (
                    <tr key={u.id} className="hover:bg-slate-50/80">
                      <td className={`${opsTd} font-bold text-navy-900 dark:text-white`}>
                        <span className="inline-flex items-center gap-2">
                          {displayName(u)}
                          <IntegrationMark
                            provider="gusto"
                            size="xs"
                            connected={connectedTools.includes("gusto")}
                          />
                        </span>
                      </td>
                      <td className={`${opsTd} font-mono text-xs text-slate-500`}>{u.email}</td>
                      <td className={opsTd}>
                        <select
                          disabled={busyId === u.id}
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold dark:border-navy-800 dark:bg-navy-950"
                          value={u.role}
                          onChange={(e) => setRole(u.id, e.target.value)}
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className={opsTd}>
                        {u.role === "CLEANER" ? (
                          <div className="flex flex-col gap-1">
                            <select
                              disabled={busyId === u.id}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-semibold dark:border-navy-800 dark:bg-navy-950"
                              value={
                                u.salaryType === "monthly"
                                  ? "monthly"
                                  : u.salaryType === "per_visit"
                                    ? "per_visit"
                                    : "hourly"
                              }
                              onChange={(e) =>
                                setSalaryType(u.id, e.target.value as "hourly" | "monthly" | "per_visit")
                              }
                              title={tx("Hourly shows job time tracking; fixed salary and per visit hide it")}
                            >
                              <option value="hourly">{tx("Hourly")}</option>
                              <option value="monthly">{tx("Fixed")}</option>
                              <option value="per_visit">{tx("Per visit")}</option>
                            </select>
                            {u.salaryType === "per_visit" ? (
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                disabled={busyId === u.id}
                                defaultValue={u.defaultPerVisitRate != null ? Number(u.defaultPerVisitRate) : ""}
                                key={`${u.id}-${u.defaultPerVisitRate ?? "none"}`}
                                onBlur={(e) => {
                                  if (e.target.value === "") return
                                  if (Number(e.target.value) === Number(u.defaultPerVisitRate)) return
                                  void setPerVisitRate(u.id, e.target.value)
                                }}
                                placeholder={tx("Rate")}
                                className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-navy-800 dark:bg-navy-950"
                                title={tx("Default per-visit rate")}
                              />
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className={opsTd}>
                        <OpsBadge status={active ? "active" : "inactive"} />
                      </td>
                      <td className={`${opsTd} text-xs text-slate-500`}>{formatDate(u.createdAt)}</td>
                      <td className={`${opsTd} text-right`}>
                        <div className="inline-flex gap-1">
                <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => toggleActive(u)}
                            className="rounded-lg px-2 py-1 text-[10px] font-bold uppercase text-navy-700 hover:bg-navy-50 dark:text-amber-400"
                          >
                            {active ? tx("Deactivate") : tx("Activate")}
                </button>
                <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => remove(u.id)}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                            title={tx("Delete")}
                          >
                            {busyId === u.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Trash2 size={14} />
                  )}
                </button>
              </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <OpsPagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPageChange={setPage} />
          </>
        )}
      </OpsTableShell>
    </div>
  )
}
