"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  Building2,
  Loader2,
  Save,
  ScrollText,
  X,
  BarChart3,
} from "lucide-react"
import { adminGet, adminPatch, formatDate } from "@/lib/admin-session"
import AddressAutocomplete from "@/components/ops/AddressAutocomplete"
import FieldErrorPopover from "@/components/ops/FieldErrorPopover"
import { OpsField, opsFieldCls, OpsSecondaryButton } from "@/components/ops/OpsForm"
import { OpsKpi, OpsPrimaryButton } from "@/components/ops/OpsChrome"
import { JobStatusBadge } from "@/components/ops/JobInspectorDrawer"
import { tx, useTx } from "@/i18n/useTx"

const PROPERTY_TYPES = [
  { id: "apartment", label: "Apartment / Flat" },
  { id: "house", label: "House" },
  { id: "block", label: "Block" },
  { id: "hmo", label: "HMO" },
] as const

type Tab = "details" | "reporting" | "activity"

type PropertyReport = {
  totalTasks?: number
  completedTasks?: number
  inProgressTasks?: number
  upcomingTasks?: number
  byStatus?: Record<string, number>
}

type PropertyTask = {
  id: number
  title: string
  status: string
  scheduledDate?: string | null
}

const DRAWER_WIDTH_KEY = "tidyflow_property_drawer_width"
const DRAWER_MIN = 360
const DRAWER_MAX_RATIO = 0.92
const DRAWER_DEFAULT_RATIO = 0.46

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

export default function PropertyInspectorDrawer({
  propertyId,
  open,
  onClose,
  onSaved,
}: {
  propertyId: number | null
  open: boolean
  onClose: () => void
  onSaved?: () => void
}) {
  const tx = useTx()
  const [tab, setTab] = useState<Tab>("details"); const [loading, setLoading] = useState(false); const [saving, setSaving] = useState(false); const [error, setError] = useState(""); const [fieldErrors, setFieldErrors] = useState<{ address?: string; propertyType?: string; clientEmail?: string }>({}); const [tasks, setTasks] = useState<PropertyTask[]>([]); const [report, setReport] = useState<PropertyReport | null>(null); const bodyRef = useRef<HTMLDivElement>(null); const addressRef = useRef<HTMLDivElement>(null)
  const [form, setForm] = useState({
    name: "",
    clientName: "",
    address: "",
    postcode: "",
    propertyType: "apartment",
    isActive: true,
    clientEmail: "",
    clientPhone: "",
    notes: "",
    accessCode: "",
    accessNote: "",
    latitude: null as number | null,
    longitude: null as number | null,
  })
  const [accessLoaded, setAccessLoaded] = useState(false)

  const [drawerWidth, setDrawerWidth] = useState(() => {
    if (typeof window === "undefined") return 480
    return readStoredDrawerWidth() || Math.round(window.innerWidth * DRAWER_DEFAULT_RATIO)
  })
  const [isDesktop, setIsDesktop] = useState(false)
  const resizingRef = useRef(false)
  const startXRef = useRef(0)
  const startWidthRef = useRef(0)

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
    setDrawerWidth(clampDrawerWidth(startWidthRef.current + delta))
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

  const load = useCallback(async () => {
    if (!propertyId) return
    setLoading(true)
    setError("")
    try {
      const res = await adminGet(`/api/properties/${propertyId}`)
      const property = res.data?.data?.property
      const rep = res.data?.data?.report as PropertyReport | undefined
      if (!property) throw new Error(res.data?.message || tx("Not found"))
      setTasks(Array.isArray(property.tasks) ? property.tasks : [])
      setReport(rep || null)
      let accessCode = ""
      let accessNote = ""
      let loadedAccess = false
      try {
        const accessRes = await adminGet(`/api/properties/${propertyId}/access-code`)
        if (accessRes.data?.success) {
          accessCode = accessRes.data?.data?.code || ""
          accessNote = accessRes.data?.data?.note || ""
          loadedAccess = true
        }
      } catch {
        loadedAccess = false
      }
      setAccessLoaded(loadedAccess)
      setForm({
        name: property.clientName || property.name || "",
        clientName: property.clientName || "",
        address: property.address || "",
        postcode: property.postcode || "",
        propertyType: property.propertyType || "apartment",
        isActive: property.isActive !== false,
        clientEmail: property.clientEmail || "",
        clientPhone: property.clientPhone || "",
        notes: property.notes || "",
        accessCode,
        accessNote,
        latitude: property.latitude != null ? Number(property.latitude) : null,
        longitude: property.longitude != null ? Number(property.longitude) : null,
      })
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.message || tx("Could not load property"))
    } finally {
      setLoading(false)
    }
  }, [propertyId])

  useEffect(() => {
    if (!open || !propertyId) return
    setTab("details")
    load()
  }, [open, propertyId, load])

  const revealError = (message: string, nextFields: typeof fieldErrors = {}) => {
    setError(message)
    setFieldErrors(nextFields)
    requestAnimationFrame(() => {
      bodyRef.current?.scrollTo({ top: 0, behavior: "smooth" })
      if (nextFields.address) addressRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
    })
  }

  const save = async () => {
    if (!propertyId) return
    setError("")
    const nextFields: typeof fieldErrors = {}
    if (!form.address.trim()) nextFields.address = tx("Address is required")
    if (!form.propertyType) nextFields.propertyType = tx("Please select a property type")
    if (form.clientEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.clientEmail.trim())) {
      nextFields.clientEmail = tx("Enter a valid email address")
    }
    if (Object.keys(nextFields).length) {
      revealError(tx("Please fix the highlighted fields"), nextFields)
      return
    }
    setSaving(true)
    setFieldErrors({})
    try {
      const res = await adminPatch(`/api/properties/${propertyId}`, {
        clientName: form.clientName.trim() || form.name.trim() || null,
        address: form.address.trim(),
        postcode: form.postcode.trim() || null,
        propertyType: form.propertyType,
        isActive: form.isActive,
        clientEmail: form.clientEmail.trim() || null,
        clientPhone: form.clientPhone.trim() || null,
        notes: form.notes.trim() || null,
        latitude: form.latitude,
        longitude: form.longitude,
        ...(accessLoaded
          ? {
              accessCode: form.accessCode.trim() || null,
              accessNote: form.accessNote.trim() || null,
            }
          : {}),
      })
      if (!res.data?.success) throw new Error(res.data?.message || tx("Save failed"))
      onSaved?.()
      await load()
    } catch (e: any) {
      revealError(e?.response?.data?.message || e?.message || tx("Save failed"))
    } finally {
      setSaving(false)
    }
  }

  const headline = form.name || form.address || (propertyId ? `Property #${propertyId}` : "Property")

  const computedReport = useMemo(() => {
    if (report) return report
    const byStatus: Record<string, number> = {}
    for (const t of tasks) {
      const s = String(t.status || tx("DRAFT")).toUpperCase()
      byStatus[s] = (byStatus[s] || 0) + 1
    }
    const totalTasks = tasks.length
    const completedTasks = (byStatus.APPROVED || 0) + (byStatus.COMPLETED || 0)
    const inProgressTasks =
      (byStatus.IN_PROGRESS || 0) +
      (byStatus.SUBMITTED || 0) +
      (byStatus.QA_REVIEW || 0) +
      (byStatus.ASSIGNED || 0)
    const now = Date.now()
    const upcomingTasks = tasks.filter((t) => {
      const s = String(t.status || "").toUpperCase()
      if (!["PLANNED", "DRAFT", "ASSIGNED"].includes(s)) return false
      if (!t.scheduledDate) return s === "PLANNED" || s === "DRAFT"
      return new Date(t.scheduledDate).getTime() >= now
    }).length
    return { totalTasks, completedTasks, inProgressTasks, upcomingTasks, byStatus }
  }, [report, tasks])

  if (!open) return null

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: "details", label: tx("Details"), icon: <Building2 size={13} /> },
    { id: "reporting", label: tx("Reporting"), icon: <BarChart3 size={13} /> },
    { id: "activity", label: tx("Activity"), icon: <ScrollText size={13} /> },
  ]

  return (
    <>
      <div
        className="fixed inset-0 z-[60] bg-navy-950/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden
      />
      <aside
        className="fixed inset-y-0 right-0 z-[70] flex w-full flex-col border-l border-amber-900/25 bg-white shadow-2xl dark:bg-control-darkCard sm:max-w-[92vw]"
        style={isDesktop ? { width: drawerWidth } : { width: "100%" }}
        role="dialog"
        aria-modal
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={tx("Resize property drawer")}
          className="absolute inset-y-0 left-0 z-20 hidden w-3 cursor-col-resize touch-none sm:block"
          onMouseDown={(e) => {
            e.preventDefault()
            startResize(e.clientX)
          }}
          onTouchStart={(e) => {
            const x = e.touches[0]?.clientX
            if (x != null) startResize(x)
          }}
        />

        <header className="flex-shrink-0 border-b border-amber-900/30 bg-navy-950 px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-amber-400">{tx("Property inspector")}</p>
              <h2 className="mt-1 truncate text-lg font-extrabold tracking-tight">{headline}</h2>
              <p className="mt-1 truncate text-xs text-slate-400">{form.address || "—"}</p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-300 transition hover:bg-white/10 hover:text-white"
              aria-label={tx("Close")}
            >
              <X size={18} />
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wide transition ${
                  tab === t.id
                    ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                    : "text-slate-400 hover:bg-white/5 hover:text-slate-200"
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </div>
        </header>

        <div ref={bodyRef} className="flex-1 overflow-y-auto px-5 py-5">
          {error ? (
            <div className="mb-4 rounded-2xl border border-red-200 bg-gradient-to-r from-red-50 to-white px-4 py-3 dark:border-red-900 dark:from-red-950/40 dark:to-navy-950">
              <p className="text-sm font-bold text-red-700 dark:text-red-200">{error}</p>
              <p className="mt-0.5 text-xs text-red-600/80 dark:text-red-300/80">{tx("Check the highlighted fields and try again.")}</p>
            </div>
          ) : null}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-16 text-sm text-slate-400">
              <Loader2 size={16} className="animate-spin text-amber-600" />{tx("Loading property…")}</div>
          ) : tab === "details" ? (
            <div className="space-y-4">
              <OpsField label={tx("Display name")}>
                <input
                  className={opsFieldCls}
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value, clientName: e.target.value }))}
                />
              </OpsField>
              <OpsField label={tx("Client name")} hint={tx("Shown on jobs and invoices")}>
                <input
                  className={opsFieldCls}
                  value={form.clientName}
                  onChange={(e) => setForm((f) => ({ ...f, clientName: e.target.value }))}
                />
              </OpsField>
              <div ref={addressRef} className="relative">
              <OpsField label={tx("Address")} required>
                <AddressAutocomplete
                  error={fieldErrors.address}
                  value={form.address}
                  onChange={(v) => {
                    setForm((f) => ({ ...f, address: v }))
                    if (v.trim()) setFieldErrors((current) => ({ ...current, address: undefined }))
                  }}
                  onResolved={(d) =>
                    setForm((f) => ({
                      ...f,
                      address: d.formattedAddress || f.address,
                      postcode: d.postcode || f.postcode,
                      latitude: d.latitude,
                      longitude: d.longitude,
                    }))
                  }
                />
              </OpsField>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <OpsField label={tx("Postcode")}>
                  <input
                    className={opsFieldCls}
                    value={form.postcode}
                    onChange={(e) => setForm((f) => ({ ...f, postcode: e.target.value }))}
                  />
                </OpsField>
                <div className="relative">
                <OpsField label={tx("Property type")}>
                  <select
                    className={`${opsFieldCls} ${fieldErrors.propertyType ? "border-red-400" : ""}`}
                    value={form.propertyType}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, propertyType: e.target.value }))
                      setFieldErrors((current) => ({ ...current, propertyType: undefined }))
                    }}
                  >
                    {PROPERTY_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {tx(t.label)}
                      </option>
                    ))}
                  </select>
                </OpsField>
                <FieldErrorPopover message={fieldErrors.propertyType} />
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="relative">
                <OpsField label={tx("Client email")}>
                  <input
                    type="email"
                    className={`${opsFieldCls} ${fieldErrors.clientEmail ? "border-red-400" : ""}`}
                    value={form.clientEmail}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, clientEmail: e.target.value }))
                      setFieldErrors((current) => ({ ...current, clientEmail: undefined }))
                    }}
                  />
                </OpsField>
                <FieldErrorPopover message={fieldErrors.clientEmail} />
                </div>
                <OpsField label={tx("Client phone")}>
                  <input
                    className={opsFieldCls}
                    value={form.clientPhone}
                    onChange={(e) => setForm((f) => ({ ...f, clientPhone: e.target.value }))}
                  />
                </OpsField>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-navy-800">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  className="h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span className="text-sm font-semibold text-navy-900 dark:text-white">{tx("Active property")}</span>
              </label>
              <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-500/20 dark:bg-amber-950/20">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-amber-700 dark:text-amber-300">{tx("Door access")}</p>
                <p className="mt-1 text-xs leading-5 text-slate-600 dark:text-slate-300">{tx("Leave the access code blank to remove it. Cleaners only see it on an assigned active or upcoming job.")}</p>
                <div className="mt-3 space-y-3">
                  <OpsField label={tx("Access code")}>
                    <input
                      type="text"
                      autoComplete="off"
                      className={opsFieldCls}
                      placeholder={tx("Optional door or gate code")}
                      value={form.accessCode}
                      onChange={(e) => setForm((f) => ({ ...f, accessCode: e.target.value }))}
                    />
                  </OpsField>
                  <OpsField label={tx("Access note")}>
                    <textarea
                      rows={2}
                      className={`${opsFieldCls} resize-y`}
                      placeholder={tx("Optional key location or entry note")}
                      value={form.accessNote}
                      onChange={(e) => setForm((f) => ({ ...f, accessNote: e.target.value }))}
                    />
                  </OpsField>
                </div>
              </div>
              <OpsField label={tx("Notes")}>
                <textarea
                  rows={4}
                  className={`${opsFieldCls} resize-y`}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                />
              </OpsField>
            </div>
          ) : tab === "reporting" ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <OpsKpi label={tx("Total tasks")} value={computedReport.totalTasks ?? 0} />
                <OpsKpi label={tx("Completed")} value={computedReport.completedTasks ?? 0} />
                <OpsKpi label={tx("In progress")} value={computedReport.inProgressTasks ?? 0} />
                <OpsKpi label={tx("Upcoming")} value={computedReport.upcomingTasks ?? 0} />
              </div>
              {computedReport.byStatus && Object.keys(computedReport.byStatus).length > 0 ? (
                <div>
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Status breakdown")}</p>
                  <ul className="space-y-1.5">
                    {Object.entries(computedReport.byStatus)
                      .sort((a, b) => b[1] - a[1])
                      .map(([status, count]) => (
                        <li
                          key={status}
                          className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 dark:border-navy-800"
                        >
                          <JobStatusBadge status={status} />
                          <span className="font-mono text-xs font-bold text-navy-900 dark:text-white">
                            {count}
                          </span>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : (
                <p className="text-sm text-slate-400">{tx("No task history yet for this property.")}</p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {tasks.length === 0 ? (
                <p className="text-sm text-slate-400">{tx("No recent jobs on this property.")}</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-navy-900">
                  {tasks.map((t) => (
                    <li key={t.id} className="flex items-start justify-between gap-3 py-3">
                      <div>
                        <p className="text-sm font-bold text-navy-900 dark:text-white">
                          {t.title || `Task #${t.id}`}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400">
                          {t.scheduledDate ? formatDate(t.scheduledDate) : "Unscheduled"}
                        </p>
                      </div>
                      <JobStatusBadge status={t.status} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {tab === "details" ? (
          <footer className="flex flex-shrink-0 items-center justify-end gap-2 border-t border-control-border bg-slate-50/90 px-5 py-3.5 dark:border-navy-800 dark:bg-navy-950/80">
            <OpsSecondaryButton onClick={onClose}>{tx("Cancel")}</OpsSecondaryButton>
            <OpsPrimaryButton onClick={save} disabled={saving || loading}>
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              {saving ? tx("Saving…") : tx("Save changes")}
            </OpsPrimaryButton>
          </footer>
        ) : (
          <footer className="flex flex-shrink-0 justify-end border-t border-control-border bg-slate-50/90 px-5 py-3.5 dark:border-navy-800 dark:bg-navy-950/80">
            <OpsSecondaryButton onClick={onClose}>{tx("Close")}</OpsSecondaryButton>
          </footer>
        )}
      </aside>
    </>
  )
}