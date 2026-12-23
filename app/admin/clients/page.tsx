"use client"

import { useCallback, useEffect, useMemo, useState, Suspense, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import AdminLayout from "@/components/AdminLayout"
import { adminGet, adminPost, adminPatch, formatDate } from "@/lib/admin-session"
import { useCurrency } from "@/contexts/CurrencyContext"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { useUrlQueryState } from "@/hooks/useUrlQueryState"
import {
  OpsPageHeader,
  OpsRefreshButton,
  OpsPrimaryButton,
  OpsFlash,
  OpsEmpty,
  OpsBadge,
  OpsKpi,
  OpsTableShell,
  OpsSkeleton,
  opsTh,
  opsTd,
} from "@/components/ops/OpsChrome"
import {
  OpsDrawer,
  OpsSecondaryButton,
  OpsRowAction,
  OpsField,
  opsFieldCls,
} from "@/components/ops/OpsForm"
import { InlineTextSave } from "@/components/ops/InlineTableEditors"
import { completedJobsCount } from "@/lib/client-loyalty"
import {
  ClientAvatarBadge,
  ClientLoyaltyChip,
} from "@/components/ops/ClientAvatarBadge"
import {
  Check,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  UserPlus,
  X,
} from "lucide-react"
import { tx, useTx, uiDateLocale } from "@/i18n/useTx"

type ClientRow = {
  id: number
  name: string
  email?: string | null
  phone?: string | null
  notes?: string | null
  source?: string | null
  isActive?: boolean
  updatedAt?: string
  _count?: { properties?: number; bookingRequests?: number }
  completedJobs?: number
}

type Summary = {
  totalClients: number
  pendingBookings: number
  bookingsThisMonth: number
  legacyPropertyClients?: number
}

type BookingRequest = {
  id: number
  guestName: string
  guestEmail?: string | null
  guestPhone?: string | null
  address?: string | null
  serviceType?: string | null
  notes?: string | null
  status: string
  wantsRecurring?: boolean
  recurringPattern?: string | null
  requestedStart?: string | null
  requestedEnd?: string | null
  createdAt?: string
  client?: { id: number; name: string; email?: string | null } | null
  property?: { id: number; address?: string | null } | null
  task?: { id: number; title?: string; status?: string } | null
}

export default function ClientsPage() {
  const tx = useTx()
  return (
    <AdminLayout>
      <Suspense
        fallback={
          <div className="p-6">
            <OpsSkeleton rows={4} cols={4} message={tx("Loading clients…")} />
          </div>
        }
      >
        <Content />
      </Suspense>
    </AdminLayout>
  )
}

function Content() {
  const tx = useTx()
  const router = useRouter()
  const { href: wsHref } = useCompanyWorkspace()
  const { formatMoney } = useCurrency()
  const [tab, setTab] = useUrlQueryState("tab", "clients")
  const [clients, setClients] = useState<ClientRow[]>([]); const [summary, setSummary] = useState<Summary | null>(null); const [bookings, setBookings] = useState<BookingRequest[]>([])
  const [loading, setLoading] = useState(true)
  const [bookingsLoading, setBookingsLoading] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [approvedTaskId, setApprovedTaskId] = useState<number | null>(null); const [query, setQuery] = useState(""); const [queryDebounced, setQueryDebounced] = useState(""); const [selectedId, setSelectedId] = useState<number | null>(null); const [detail, setDetail] = useState<any>(null); const [detailLoading, setDetailLoading] = useState(false); const [showCreate, setShowCreate] = useState(false); const [saving, setSaving] = useState(false); const [busyId, setBusyId] = useState<number | null>(null)
  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    notes: "",
  })
  const [contactForm, setContactForm] = useState({
    name: "",
    email: "",
    phone: "",
    notes: "",
  })
  const [contactSaving, setContactSaving] = useState(false)

  const openPlannedTask = (taskId: number) => {
    router.push(`${wsHref("jobs")}?task=${taskId}`)
  }

  useEffect(() => {
    const t = setTimeout(() => setQueryDebounced(query.trim()), 280)
    return () => clearTimeout(t)
  }, [query])

  const loadClients = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      const params = queryDebounced ? `?q=${encodeURIComponent(queryDebounced)}` : ""
      const res = await adminGet(`/api/clients${params}`)
      if (res.data?.success) {
        const data = res.data.data
        setClients(Array.isArray(data?.clients) ? data.clients : [])
        setSummary(data?.summary || null)
      } else {
        setClients([])
        setError(res.data?.message || tx("Failed to load clients"))
      }
    } catch (e: any) {
      setClients([])
      setError(e.response?.data?.message || tx("Failed to load clients"))
    } finally {
      setLoading(false)
    }
  }, [queryDebounced])

  const loadBookings = useCallback(async () => {
    try {
      setBookingsLoading(true)
      const [pendingRes, convertedRes] = await Promise.all([
        adminGet("/api/booking-requests?status=pending"),
        adminGet("/api/booking-requests?status=converted"),
      ])
      const pending = Array.isArray(pendingRes.data?.data) ? pendingRes.data.data : []
      const converted = Array.isArray(convertedRes.data?.data)
        ? convertedRes.data.data.slice(0, 40)
        : []
      const seen = new Set<number>()
      const merged: BookingRequest[] = []
      for (const b of [...pending, ...converted]) {
        if (seen.has(b.id)) continue
        seen.add(b.id)
        merged.push(b)
      }
      setBookings(merged)
    } catch {
      setBookings([])
    } finally {
      setBookingsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadClients()
  }, [loadClients])

  useEffect(() => {
    if (tab === "bookings") loadBookings()
  }, [tab, loadBookings])

  useEffect(() => {
    if (!detail) return
    setContactForm({
      name: detail.name || "",
      email: detail.email || "",
      phone: detail.phone || "",
      notes: detail.notes || "",
    })
  }, [detail])

  const openDetail = async (id: number) => {
    setSelectedId(id)
    setDetailLoading(true)
    setDetail(null)
    try {
      const res = await adminGet(`/api/clients?id=${id}`)
      if (res.data?.success) setDetail(res.data.data)
      else setError(res.data?.message || tx("Failed to load client"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load client"))
    } finally {
      setDetailLoading(false)
    }
  }

  const createClient = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      setSaving(true)
      setError("")
      const res = await adminPost("/api/clients", {
        name: form.name.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        notes: form.notes.trim() || undefined,
      })
      if (res.data?.success) {
        setToast(tx("Client created"))
        setShowCreate(false)
        setForm({ name: "", email: "", phone: "", notes: "" })
        await loadClients()
        if (res.data.data?.id) openDetail(res.data.data.id)
      } else setError(res.data?.message || tx("Create failed"))
    } catch (err: any) {
      setError(err.response?.data?.message || tx("Create failed"))
    } finally {
      setSaving(false)
    }
  }

  const bookingAction = async (id: number, action: "approve" | "reject") => {
    try {
      setBusyId(id)
      setError("")
      const res = await adminPatch("/api/booking-requests", { id, action })
      if (res.data?.success) {
        const taskId = Number(res.data?.data?.taskId) || null
        const recurringJobId = Number(res.data?.data?.recurringJobId) || null
        if (action === "approve" && taskId) {
          setApprovedTaskId(taskId)
          setToast(
            recurringJobId
              ? tx("Approved · task #{{taskId}} + recurring series #{{seriesId}}", { taskId, seriesId: recurringJobId })
              : tx("Booking approved · planned task #{{taskId}} created", { taskId })
          )
        } else {
          setToast(action === "approve" ? tx("Booking approved") : tx("Booking rejected"))
        }
        await Promise.all([loadBookings(), loadClients()])
      } else setError(res.data?.message || tx("Action failed"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Action failed"))
    } finally {
      setBusyId(null)
    }
  }

  const patchClientField = async (
    id: number,
    patch: Partial<{ name: string; email: string; phone: string; notes: string }>
  ) => {
    const res = await adminPatch("/api/clients", { id, ...patch })
    if (!res.data?.success) throw new Error(res.data?.message || tx("Update failed"))
    await loadClients()
    if (selectedId === id) await openDetail(id)
  }

  const saveContact = async () => {
    if (!selectedId) return
    try {
      setContactSaving(true)
      await patchClientField(selectedId, {
        name: contactForm.name.trim(),
        email: contactForm.email.trim(),
        phone: contactForm.phone.trim(),
        notes: contactForm.notes.trim(),
      })
      setToast(tx("Client updated"))
    } catch (e: any) {
      setError(e.message || tx("Could not save client"))
    } finally {
      setContactSaving(false)
    }
  }

  const refreshAll = async () => {
    await loadClients()
    if (tab === "bookings") await loadBookings()
    if (selectedId) await openDetail(selectedId)
  }

  const pendingCount =
    summary?.pendingBookings ??
    bookings.filter((b) => String(b.status).toLowerCase() === "pending").length

  const filteredClients = useMemo(() => clients, [clients])
  return (
    <div className="space-y-5">
      <OpsPageHeader
        eyebrow={tx("Manage")}
        title={tx("Clients")}
        subtitle={tx("CRM for property clients and online booking requests")}
        actions={
          <div className="flex flex-wrap gap-2">
            <OpsRefreshButton onClick={refreshAll} loading={loading || bookingsLoading} />
            <OpsPrimaryButton onClick={() => setShowCreate(true)}>
              <Plus size={14} />{tx("Add client")}</OpsPrimaryButton>
          </div>
        }
      />

      {toast && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <OpsFlash ok text={toast} onClose={() => setToast("")} />
          </div>
          {approvedTaskId ? (
            <OpsPrimaryButton onClick={() => openPlannedTask(approvedTaskId)}>
              <ExternalLink size={14} />{tx("Open planned task")}</OpsPrimaryButton>
          ) : null}
        </div>
      )}
      {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <OpsKpi label={tx("Total clients")} value={summary?.totalClients ?? clients.length} />
        <OpsKpi
          label={tx("Pending bookings")}
          value={pendingCount}
          hint={tx("Awaiting approve / reject")}
        />
        <OpsKpi
          label={tx("Bookings this month")}
          value={summary?.bookingsThisMonth ?? "—"}
        />
      </div>

      <OpsTableShell
        title={tab === "bookings" ? tx("Booking inbox") : tx("Client directory")}
        badge={
          <span className="rounded bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
            {tab === "bookings" ? bookings.length : filteredClients.length}
          </span>
        }
        tabs={[
          { id: "clients", label: tx("Clients") },
          { id: "bookings", label: pendingCount ? `${tx("Booking requests")} (${pendingCount})` : tx("Booking requests") },
        ]}
        activeTab={tab === "bookings" ? "bookings" : "clients"}
        onTabChange={(id) => setTab(id === "bookings" ? "bookings" : "clients")}
      >
        {tab !== "bookings" ? (
          <>
            <div className="border-b border-control-border px-4 py-3 dark:border-navy-800">
              <div className="relative max-w-md">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={tx("Search name, email, phone…")}
                  className={`${opsFieldCls} pl-9`}
                />
              </div>
            </div>

            {loading ? (
              <div className="py-12 text-center text-sm text-slate-400">{tx("Loading…")}</div>
            ) : filteredClients.length === 0 ? (
              <OpsEmpty message={tx("No clients yet — add one or approve a booking")} />
            ) : (
              <table className="w-full text-left">
                <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
                  <tr>
                    <th className={opsTh}>{tx("Name / loyalty")}</th>
                    <th className={opsTh}>{tx("Contact")}</th>
                    <th className={opsTh}>{tx("Properties")}</th>
                    <th className={opsTh}>{tx("Bookings")}</th>
                    <th className={opsTh}>{tx("Source")}</th>
                    <th className={`${opsTh} text-right`}>{tx("Updated")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                  {filteredClients.map((c) => {
                    const jobs = c.completedJobs ?? 0
                    return (
                    <tr
                      key={c.id}
                      className="cursor-pointer hover:bg-amber-50/40 dark:hover:bg-navy-900/40"
                      onClick={() => openDetail(c.id)}
                    >
                      <td className={`${opsTd} font-bold text-navy-900 dark:text-white`}>
                        <span className="flex flex-wrap items-center gap-2.5">
                          <ClientAvatarBadge
                            name={c.name}
                            completedJobs={jobs}
                            size="sm"
                          />
                          <span className="min-w-0">
                            <InlineTextSave
                              value={c.name}
                              onSave={async (next) => {
                                await patchClientField(c.id, { name: next })
                                setToast(tx("Name updated"))
                              }}
                            />
                            <span className="mt-1 block">
                              <ClientLoyaltyChip completedJobs={jobs} compact />
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className={`${opsTd} text-sm`}>
                        <div
                          onClick={(e) => e.stopPropagation()}
                        >
                          <InlineTextSave
                            value={c.email || ""}
                            placeholder={tx("Email")}
                            onSave={async (next) => {
                              await patchClientField(c.id, { email: next })
                              setToast(tx("Email updated"))
                            }}
                          />
                        </div>
                        <div
                          className="mt-1 text-xs text-slate-400"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <InlineTextSave
                            value={c.phone || ""}
                            placeholder={tx("Phone")}
                            onSave={async (next) => {
                              await patchClientField(c.id, { phone: next })
                              setToast(tx("Phone updated"))
                            }}
                          />
                        </div>
                      </td>
                      <td className={`${opsTd} font-mono text-xs`}>
                        {c._count?.properties ?? 0}
                      </td>
                      <td className={`${opsTd} font-mono text-xs`}>
                        {c._count?.bookingRequests ?? 0}
                      </td>
                      <td className={opsTd}>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:bg-navy-900 dark:text-slate-300">
                          {c.source || "—"}
                        </span>
                      </td>
                      <td className={`${opsTd} text-right text-xs text-slate-500`}>
                        {formatDate(c.updatedAt)}
                      </td>
                    </tr>
                  )})}
                </tbody>
              </table>
            )}
          </>
        ) : bookingsLoading ? (
          <div className="py-12 text-center text-sm text-slate-400">{tx("Loading…")}</div>
        ) : bookings.length === 0 ? (
          <OpsEmpty message={tx("No booking requests yet")} />
        ) : (
          <table className="w-full text-left">
            <thead className="border-b border-control-border bg-slate-50 dark:border-navy-800 dark:bg-navy-950">
              <tr>
                <th className={opsTh}>{tx("Guest")}</th>
                <th className={opsTh}>{tx("Service")}</th>
                <th className={opsTh}>{tx("When")}</th>
                <th className={opsTh}>{tx("Address")}</th>
                <th className={opsTh}>{tx("Status")}</th>
                <th className={`${opsTh} text-right`}>{tx("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
              {bookings.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/80">
                  <td className={`${opsTd}`}>
                    <p className="font-bold text-navy-900 dark:text-white">{b.guestName}</p>
                    <p className="text-xs text-slate-400">{b.guestEmail || b.guestPhone || "—"}</p>
                  </td>
                  <td className={`${opsTd} text-sm`}>
                    <span>{b.serviceType || "—"}</span>
                    {b.wantsRecurring ? (
                      <span className="mt-1 block text-[10px] font-bold tracking-wide text-amber-700 uppercase dark:text-amber-400">
                        Recurring
                        {b.recurringPattern ? ` · ${b.recurringPattern}` : ""}
                      </span>
                    ) : null}
                  </td>
                  <td className={`${opsTd} text-xs`}>
                    {b.requestedStart
                      ? new Date(b.requestedStart).toLocaleString(uiDateLocale(), {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })
                      : "—"}
                  </td>
                  <td className={`${opsTd} max-w-[200px] truncate text-sm`}>
                    {b.address || b.property?.address || "—"}
                  </td>
                  <td className={opsTd}>
                    <OpsBadge status={b.status} />
                  </td>
                  <td className={`${opsTd} text-right`}>
                    <div className="inline-flex flex-wrap justify-end gap-1">
                      {(b.task?.id ||
                        String(b.status).toLowerCase() === "converted") &&
                      (b.task?.id || (b as any).taskId) ? (
                        <OpsRowAction
                          onClick={() =>
                            openPlannedTask(Number(b.task?.id || (b as any).taskId))
                          }
                        >
                          <ExternalLink size={12} />{tx("Open task")}</OpsRowAction>
                      ) : null}
                      {String(b.status).toLowerCase() === "pending" ? (
                        <>
                          <OpsRowAction
                            tone="emerald"
                            disabled={busyId === b.id}
                            onClick={() => bookingAction(b.id, "approve")}
                          >
                            {busyId === b.id ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : (
                              <Check size={12} />
                            )}
                            {tx("Approve")}
                          </OpsRowAction>
                          <OpsRowAction
                            tone="danger"
                            disabled={busyId === b.id}
                            onClick={() => bookingAction(b.id, "reject")}
                          >
                            <X size={12} />{tx("Reject")}</OpsRowAction>
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </OpsTableShell>

      {/* Create client */}
      <OpsDrawer
        open={showCreate}
        onClose={() => setShowCreate(false)}
        eyebrow={tx("CRM")}
        title={tx("New client")}
        subtitle={tx("Add a client manually to your directory")}
        footer={
          <div className="flex justify-end gap-2">
            <OpsSecondaryButton onClick={() => setShowCreate(false)}>{tx("Cancel")}</OpsSecondaryButton>
            <OpsPrimaryButton
              type="submit"
              disabled={saving || !form.name.trim()}
              onClick={() => {
                const el = document.getElementById("create-client-form") as HTMLFormElement | null
                el?.requestSubmit()
              }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
              {tx("Create")}
            </OpsPrimaryButton>
          </div>
        }
      >
        <form id="create-client-form" onSubmit={createClient} className="space-y-4">
          <OpsField label={tx("Name")} required>
            <input
              required
              className={opsFieldCls}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </OpsField>
          <OpsField label={tx("Email")}>
            <input
              type="email"
              className={opsFieldCls}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </OpsField>
          <OpsField label={tx("Phone")}>
            <input
              className={opsFieldCls}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </OpsField>
          <OpsField label={tx("Notes")}>
            <textarea
              rows={3}
              className={opsFieldCls}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </OpsField>
        </form>
      </OpsDrawer>

      {/* Client detail */}
      <OpsDrawer
        open={selectedId != null}
        onClose={() => {
          setSelectedId(null)
          setDetail(null)
        }}
        eyebrow={tx("Client")}
        title={detail?.name || (detailLoading ? tx("Loading…") : tx("Client"))}
        subtitle={detail?.email || detail?.phone || undefined}
        wide
        tone="quiet"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {detail && !detailLoading ? (
              <OpsPrimaryButton
                disabled={contactSaving}
                onClick={saveContact}
              >
                {contactSaving ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={14} />
                )}
                {tx("Save contact")}
              </OpsPrimaryButton>
            ) : null}
            <OpsSecondaryButton
              onClick={() => {
                setSelectedId(null)
                setDetail(null)
              }}
            >{tx("Close")}</OpsSecondaryButton>
          </div>
        }
      >
        {detailLoading ? (
          <div className="py-10 text-center text-sm text-slate-400">{tx("Loading detail…")}</div>
        ) : !detail ? (
          <OpsEmpty message={tx("Client not found")} />
        ) : (
          <div className="space-y-6">
            {(() => {
              const completed =
                detail.completedJobs ?? completedJobsCount(detail.tasks)
              const jobCount = detail.tasks?.length ?? 0
              return (
                <>
                  <div className="border-b border-slate-100 pb-5 dark:border-navy-800">
                    <div className="flex items-start gap-4">
                      <ClientAvatarBadge
                        name={detail.name}
                        completedJobs={completed}
                        size="lg"
                      />
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-lg font-semibold tracking-tight text-navy-900 dark:text-white">
                            {detail.name}
                          </h3>
                          <ClientLoyaltyChip completedJobs={completed} />
                        </div>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                          {[detail.email, detail.phone].filter(Boolean).join(" · ") ||
                            tx("No contact on file")}
                        </p>
                        <p className="mt-2 text-[11px] text-slate-400">{tx("Reputation from completed jobs — badge upgrades as they return.")}</p>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-slate-200 bg-slate-200 sm:grid-cols-4 dark:border-navy-800 dark:bg-navy-800">
                      <HeroKpi
                        label={tx("Properties")}
                        value={detail._count?.properties ?? detail.properties?.length ?? 0}
                      />
                      <HeroKpi label={tx("Jobs")} value={jobCount} />
                      <HeroKpi label={tx("Completed")} value={completed} />
                      <HeroKpi
                        label={tx("Bookings")}
                        value={
                          detail._count?.bookingRequests ??
                          detail.bookingRequests?.length ??
                          0
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">{tx("Contact")}</p>
                    <OpsField label={tx("Name")} required>
                      <input
                        className={opsFieldCls}
                        value={contactForm.name}
                        onChange={(e) =>
                          setContactForm({ ...contactForm, name: e.target.value })
                        }
                      />
                    </OpsField>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <OpsField label={tx("Email")}>
                        <input
                          type="email"
                          className={opsFieldCls}
                          value={contactForm.email}
                          onChange={(e) =>
                            setContactForm({ ...contactForm, email: e.target.value })
                          }
                        />
                      </OpsField>
                      <OpsField label={tx("Phone")}>
                        <input
                          className={opsFieldCls}
                          value={contactForm.phone}
                          onChange={(e) =>
                            setContactForm({ ...contactForm, phone: e.target.value })
                          }
                        />
                      </OpsField>
                    </div>
                    <OpsField label={tx("Notes")}>
                      <textarea
                        rows={3}
                        className={opsFieldCls}
                        value={contactForm.notes}
                        onChange={(e) =>
                          setContactForm({ ...contactForm, notes: e.target.value })
                        }
                      />
                    </OpsField>
                    <p className="text-xs text-slate-400">
                      Source · {detail.source || "—"}
                    </p>
                  </div>
                </>
              )
            })()}
            <DetailBlock title={tx("Properties")} count={detail.properties?.length}>
              {(detail.properties || []).length === 0 ? (
                <p className="text-xs text-slate-400">{tx("No linked properties")}</p>
              ) : (
                <ul className="space-y-2">
                  {detail.properties.map((p: any) => (
                    <li
                      key={p.id}
                      className="rounded-lg border border-slate-100 px-3 py-2 text-sm dark:border-navy-800"
                    >
                      <p className="font-semibold text-navy-900 dark:text-white">
                        {p.address || p.name || `Property #${p.id}`}
                      </p>
                      <p className="text-xs text-slate-400">
                        {[p.city, p.postcode].filter(Boolean).join(" · ") || "—"}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </DetailBlock>

            <DetailBlock title={tx("Tasks")} count={detail.tasks?.length}>
              {(detail.tasks || []).length === 0 ? (
                <p className="text-xs text-slate-400">{tx("No tasks")}</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase text-slate-400">
                      <th className="pb-2 font-bold">{tx("Job")}</th>
                      <th className="pb-2 font-bold">{tx("Status")}</th>
                      <th className="pb-2 font-bold">{tx("Date")}</th>
                      <th className="pb-2 text-right font-bold">{tx("Amount")}</th>
                      <th className="pb-2 text-right font-bold"> </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                    {detail.tasks.map((t: any) => (
                      <tr key={t.id}>
                        <td className="py-2 font-semibold">{t.title || `#${t.id}`}</td>
                        <td className="py-2">
                          <OpsBadge status={t.status} />
                        </td>
                        <td className="py-2 text-xs text-slate-500">
                          {formatDate(t.scheduledDate)}
                        </td>
                        <td className="py-2 text-right font-mono text-xs">
                          {t.budget != null && t.budget !== ""
                            ? formatMoney(Number(t.budget))
                            : "—"}
                        </td>
                        <td className="py-2 text-right">
                          <OpsRowAction onClick={() => openPlannedTask(Number(t.id))}>
                            <ExternalLink size={12} />{tx("Open")}</OpsRowAction>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </DetailBlock>

            <DetailBlock title={tx("Invoices")} count={detail.invoices?.length}>
              {(detail.invoices || []).length === 0 ? (
                <p className="text-xs text-slate-400">{tx("No invoices")}</p>
              ) : (
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase text-slate-400">
                      <th className="pb-2 font-bold">{tx("Invoice")}</th>
                      <th className="pb-2 font-bold">{tx("Status")}</th>
                      <th className="pb-2 font-bold">{tx("Date")}</th>
                      <th className="pb-2 text-right font-bold">{tx("Total")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-navy-900">
                    {detail.invoices.map((inv: any) => (
                      <tr key={inv.id}>
                        <td className="py-2 font-semibold">
                          {inv.invoiceNumber || `#${inv.id}`}
                        </td>
                        <td className="py-2">
                          <OpsBadge status={inv.status} />
                        </td>
                        <td className="py-2 text-xs text-slate-500">
                          {formatDate(inv.createdAt || inv.issuedAt)}
                        </td>
                        <td className="py-2 text-right font-mono text-xs">
                          {formatMoney(Number(inv.total ?? inv.amount ?? 0))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </DetailBlock>

            <DetailBlock title={tx("Bookings")} count={detail.bookingRequests?.length}>
              {(detail.bookingRequests || []).length === 0 ? (
                <p className="text-xs text-slate-400">{tx("No booking history")}</p>
              ) : (
                <ul className="space-y-2">
                  {detail.bookingRequests.map((b: any) => (
                    <li
                      key={b.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm dark:border-navy-800"
                    >
                      <div>
                        <p className="font-semibold">{b.serviceType || tx("Booking")}</p>
                        <p className="text-xs text-slate-400">
                          {formatDate(b.requestedStart || b.createdAt)}
                        </p>
                      </div>
                      <OpsBadge status={b.status} />
                    </li>
                  ))}
                </ul>
              )}
            </DetailBlock>
          </div>
        )}
      </OpsDrawer>
    </div>
  )
}

function HeroKpi({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="bg-white px-3 py-2.5 dark:bg-navy-950">
      <p className="text-[9px] font-medium uppercase tracking-wider text-slate-400">
        {label}
      </p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-navy-900 dark:text-white">
        {value}
      </p>
    </div>
  )
}

function DetailBlock({
  title,
  count,
  children,
}: {
  title: string
  count?: number
  children: ReactNode
}) {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
          {title}
        </h3>
        {typeof count === "number" ? (
          <span className="rounded-full border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-navy-700">
            {count}
          </span>
        ) : null}
      </div>
      {children}
    </div>
  )
}
