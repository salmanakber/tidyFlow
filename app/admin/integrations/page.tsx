"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsFlash,
  OpsRefreshButton,
} from "@/components/ops/OpsChrome"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import {
  ExternalLink,
  Loader2,
  Lock,
  PlugZap,
  ShieldCheck,
} from "lucide-react"
import SupportAutoReplyStudio from "@/components/ops/SupportAutoReplyStudio"
import PlanUpgradeLock from "@/components/ops/PlanUpgradeLock"

type CatalogItem = {
  provider: string
  category: string
  name: string
  description: string
  premiumOnly?: boolean
  minPlanTier?: string | null
  planAllowed?: boolean
  oauth?: boolean
  oauthAvailable?: boolean
}

type Connection = {
  provider: string
  status: string
  lastError?: string | null
  lastSyncAt?: string | null
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

function ProviderLogo({ provider }: { provider: string }) {
  if (provider === "xero") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#13B5EA] shadow-[0_10px_28px_rgba(19,181,234,0.35)]">
        <span className="text-xl font-black tracking-tight text-white">Xero</span>
      </div>
    )
  }
  if (provider === "google_calendar") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/80">
        <svg viewBox="0 0 48 48" className="h-8 w-8" aria-hidden>
          <path fill="#4285F4" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#34A853" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#EA4335" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
      </div>
    )
  }
  if (provider === "whatsapp") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#25D366] shadow-[0_10px_28px_rgba(37,211,102,0.35)]">
        <svg viewBox="0 0 24 24" className="h-7 w-7 fill-white" aria-hidden>
          <path d="M12.04 2C6.58 2 2.15 6.4 2.15 11.84c0 1.97.57 3.8 1.56 5.36L2 22l4.98-1.64a9.86 9.86 0 0 0 5.06 1.37h.01c5.46 0 9.89-4.4 9.89-9.84C21.94 6.4 17.5 2 12.04 2zm5.74 13.95c-.24.68-1.4 1.25-1.93 1.33-.5.07-1.12.1-1.81-.11-.42-.13-.95-.31-1.64-.61-2.89-1.25-4.77-4.16-4.92-4.35-.14-.19-1.2-1.6-1.2-3.05 0-1.45.76-2.16 1.03-2.45.27-.29.59-.36.79-.36h.57c.18 0 .43-.07.67.51.24.6.82 2.07.89 2.22.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.6.17.3.76 1.25 1.63 2.03 1.12 1 2.07 1.31 2.37 1.46.3.15.47.12.65-.07.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.5.22.57.34.08.13.08.74-.16 1.42z" />
        </svg>
      </div>
    )
  }
  if (provider === "twilio_sms") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F22F46] shadow-[0_10px_28px_rgba(242,47,70,0.3)]">
        <span className="text-[11px] font-black uppercase tracking-wider text-white">SMS</span>
      </div>
    )
  }
  if (provider === "booking_ai" || provider === "support_ai") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-navy-900 to-navy-700 shadow-[0_10px_28px_rgba(13,27,42,0.35)]">
        <span className="text-lg text-amber-300">✦</span>
      </div>
    )
  }
  if (provider === "quickbooks") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#2CA01C] shadow-[0_10px_28px_rgba(44,160,28,0.35)]">
        <span className="text-sm font-black text-white">QB</span>
      </div>
    )
  }
  if (provider === "sheets") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F9D58] shadow-[0_10px_28px_rgba(15,157,88,0.3)]">
        <span className="text-sm font-black text-white">Sheets</span>
      </div>
    )
  }
  return (
    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-navy-900 text-amber-300">
      <PlugZap size={22} />
    </div>
  )
}

function StatusPill({ on }: { on: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
        on
          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
          : "bg-slate-50 text-slate-500 ring-1 ring-slate-200/80"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-500" : "bg-slate-300"}`} />
      {on ? "Connected" : "Not connected"}
    </span>
  )
}

export default function IntegrationsPage() {
  const { href: wsHref } = useCompanyWorkspace()
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [connections, setConnections] = useState<Connection[]>([])
  const [qb, setQb] = useState<any>(null)
  const [sheets, setSheets] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [savingProvider, setSavingProvider] = useState<string | null>(null)
  const [qbWorking, setQbWorking] = useState(false)
  const [qbAllowed, setQbAllowed] = useState(true)

  const connMap = useMemo(() => {
    const m = new Map<string, Connection>()
    connections.forEach((c) => m.set(c.provider, c))
    return m
  }, [connections])

  const billingHref = wsHref("billing")

  const load = useCallback(async () => {
    try {
      setLoading(true)
      setError("")
      const [hub, qbRes, sheetRes] = await Promise.all([
        axios.get("/api/integrations/connections", { headers: authHeaders() }),
        axios.get("/api/integrations/quickbooks", { headers: authHeaders() }).catch(() => null),
        axios.get("/api/company/google-sheet", { headers: authHeaders() }).catch(() => null),
      ])
      if (hub.data?.success) {
        setCatalog(hub.data.data.catalog || [])
        setConnections(hub.data.data.connections || [])
        setQbAllowed(hub.data.data.plan?.quickbooksEnabled !== false)
      } else {
        setError(hub.data?.message || "Could not load integrations")
      }
      if (qbRes?.data?.success) setQb(qbRes.data.data)
      if (sheetRes?.data?.success) setSheets(sheetRes.data.data)
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not load integrations")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const params = new URLSearchParams(window.location.search)
    if (params.get("gcal") === "connected" || params.get("xero") === "connected") {
      setToast("Connected successfully")
      window.history.replaceState({}, "", window.location.pathname)
    }
    if (params.get("gcal") === "error" || params.get("xero") === "error") {
      setError("We couldn’t finish connecting that account. Please try again in a moment.")
      window.history.replaceState({}, "", window.location.pathname)
    }
  }, [load])

  const toggleFeature = async (item: CatalogItem, turnOn: boolean) => {
    setSavingProvider(item.provider)
    setError("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        { provider: item.provider, action: turnOn ? "enable" : "disable" },
        { headers: authHeaders() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || "Failed")
      setToast(res.data.message || (turnOn ? "Turned on" : "Turned off"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Failed")
    } finally {
      setSavingProvider(null)
    }
  }

  const startOauth = async (item: CatalogItem) => {
    setSavingProvider(item.provider)
    setError("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        {
          provider: item.provider,
          action: "oauth_start",
          redirect: `${window.location.origin}${window.location.pathname}`,
        },
        { headers: authHeaders() }
      )
      if (!res.data?.success || !res.data?.data?.url) {
        throw new Error(res.data?.message || "Connect unavailable")
      }
      window.location.href = res.data.data.url
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Failed to start connect")
      setSavingProvider(null)
    }
  }

  const disconnectOauth = async (item: CatalogItem) => {
    if (!confirm(`Disconnect ${item.name}?`)) return
    setSavingProvider(item.provider)
    setError("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        { provider: item.provider, action: "disconnect" },
        { headers: authHeaders() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || "Failed")
      setToast(res.data.message || "Disconnected")
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Failed")
    } finally {
      setSavingProvider(null)
    }
  }

  const syncJobs = async (item: CatalogItem) => {
    setSavingProvider(item.provider)
    setError("")
    setToast("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        { provider: item.provider, action: "sync" },
        { headers: authHeaders() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || "Sync failed")
      setToast(res.data.message || "Jobs synced to Google Calendar")
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Sync failed")
      await load()
    } finally {
      setSavingProvider(null)
    }
  }

  const connectQb = async () => {
    try {
      setQbWorking(true)
      const redirect = `${window.location.origin}${window.location.pathname}`
      const res = await axios.get("/api/integrations/quickbooks/connect", {
        headers: authHeaders(),
        params: { redirect },
      })
      const url =
        res.data?.data?.url ||
        res.data?.url ||
        res.data?.data?.authorizeUrl ||
        res.data?.data?.authUrl
      if (url) window.location.href = url
      else setError("Connect URL not available")
    } catch (e: any) {
      setError(e.response?.data?.message || "Failed to start QuickBooks connect")
    } finally {
      setQbWorking(false)
    }
  }

  const disconnectQb = async () => {
    if (!confirm("Disconnect QuickBooks?")) return
    try {
      await axios.delete("/api/integrations/quickbooks", { headers: authHeaders() })
      setToast("QuickBooks disconnected")
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || "Disconnect failed")
    }
  }

  const qbConnected = !!(qb?.connected || qb?.isConnected || qb?.realmId || qb?.companyName)
  const sheetsConnected = !!(sheets?.connected || sheets?.connection)
  const supportAiOn = connMap.get("support_ai")?.status === "connected"

  const connectedCount =
    connections.filter((c) => c.status === "connected").length + (qbConnected ? 1 : 0)

  const sections = useMemo(() => {
    const order = ["messaging", "ai", "accounting", "calendar"]
    const labels: Record<string, { title: string; subtitle: string }> = {
      messaging: { title: "Messaging", subtitle: "Client SMS & WhatsApp on your plan" },
      ai: { title: "Client AI", subtitle: "Booking help and support replies" },
      accounting: { title: "Accounting", subtitle: "Ledger sync for invoices" },
      calendar: { title: "Calendars", subtitle: "Push jobs to your calendar" },
    }
    const grouped = catalog.reduce<Record<string, CatalogItem[]>>((acc, item) => {
      ;(acc[item.category] ||= []).push(item)
      return acc
    }, {})
    return order
      .filter((k) => grouped[k]?.length)
      .map((k) => ({ key: k, ...labels[k], items: grouped[k] }))
  }, [catalog])

  return (
    <AdminLayout>
      <div className="mx-auto max-w-5xl space-y-8 pb-16">
        {/* Hero */}
        <section className="relative overflow-hidden rounded-[28px] border border-navy-900/10 bg-gradient-to-br from-navy-950 via-navy-900 to-[#132337] px-6 py-8 text-white shadow-[0_30px_80px_rgba(13,27,42,0.28)] sm:px-8 sm:py-10">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-amber-400/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 left-10 h-56 w-56 rounded-full bg-sky-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-xl">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300/90">
                Company workspace
              </p>
              <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">
                Integrations
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Connect the tools your team already uses. Messaging and AI are ready on the
                platform — link accounting and calendars in one secure click.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white ring-1 ring-white/15">
                  <ShieldCheck size={13} className="text-emerald-300" />
                  Encrypted at rest
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white ring-1 ring-white/15">
                  <PlugZap size={13} className="text-amber-300" />
                  {connectedCount} connected
                </span>
              </div>
            </div>
            <OpsRefreshButton onClick={load} loading={loading} />
          </div>
        </section>

        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        {/* Built-ins */}
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">Core tools</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Google Sheets on every plan · QuickBooks on Standard &amp; Premium
            </p>
          </div>
          <div className="overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.05)] dark:border-navy-800 dark:bg-control-darkCard">
            {/* QB */}
            <div
              className={`flex flex-col gap-4 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-navy-800 ${
                !qbAllowed && !qbConnected ? "opacity-90" : ""
              }`}
            >
              <div className="flex items-start gap-4">
                <div className={!qbAllowed && !qbConnected ? "relative" : undefined}>
                  <ProviderLogo provider="quickbooks" />
                  {!qbAllowed && !qbConnected ? (
                    <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900 text-amber-300 ring-2 ring-white dark:ring-control-darkCard">
                      <Lock size={10} strokeWidth={2.5} />
                    </span>
                  ) : null}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">
                      QuickBooks Online
                    </h3>
                    <StatusPill on={qbConnected} />
                    {!qbAllowed ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-800 dark:text-slate-400">
                        Standard+
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">
                    Sync invoices and payroll vendors with your QuickBooks company.
                  </p>
                </div>
              </div>
              {qbConnected ? (
                <button
                  type="button"
                  onClick={() => void disconnectQb()}
                  className="h-10 rounded-xl border border-rose-200 px-4 text-xs font-bold text-rose-600"
                >
                  Disconnect
                </button>
              ) : !qbAllowed ? (
                <PlanUpgradeLock featureName="QuickBooks Online" billingHref={billingHref} />
              ) : (
                <button
                  type="button"
                  disabled={qbWorking}
                  onClick={() => void connectQb()}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-50"
                >
                  {qbWorking ? <Loader2 size={14} className="animate-spin" /> : null}
                  Connect QuickBooks
                </button>
              )}
            </div>

            {/* Sheets */}
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4">
                <ProviderLogo provider="sheets" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">
                      Google Sheets
                    </h3>
                    <StatusPill on={sheetsConnected} />
                  </div>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">
                    Master properties and tasks workbook with on-demand sync.
                  </p>
                </div>
              </div>
              <Link
                href={wsHref("sheets")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-navy-950 hover:bg-amber-400"
              >
                {sheetsConnected ? "Manage" : "Connect"}
                <ExternalLink size={12} />
              </Link>
            </div>
          </div>
        </section>

        {supportAiOn ? <SupportAutoReplyStudio /> : null}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading integrations…</div>
        ) : sections.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-slate-200 py-16 text-center text-sm text-slate-400">
            No plan features ready to show yet.
          </div>
        ) : (
          sections.map((section) => (
            <section key={section.key} className="space-y-3">
              <div>
                <h2 className="text-sm font-bold text-navy-900 dark:text-white">{section.title}</h2>
                <p className="mt-0.5 text-xs text-slate-500">{section.subtitle}</p>
              </div>
              <div className="overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.05)] dark:border-navy-800 dark:bg-control-darkCard">
                {section.items.map((item, idx) => {
                  const conn = connMap.get(item.provider)
                  const on = conn?.status === "connected"
                  const busy = savingProvider === item.provider
                  const isOauth = !!item.oauth
                  const locked = item.planAllowed === false && !on
                  const canSyncJobs = on && item.provider === "google_calendar"
                  return (
                    <div
                      key={item.provider}
                      className={`p-5 ${
                        idx < section.items.length - 1
                          ? "border-b border-slate-100 dark:border-navy-800"
                          : ""
                      } ${on ? "bg-gradient-to-r from-amber-50/40 to-transparent dark:from-amber-950/15" : ""} ${
                        locked ? "bg-slate-50/40 dark:bg-navy-950/20" : ""
                      }`}
                    >
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="flex min-w-0 flex-1 items-start gap-4">
                          <div className={locked ? "relative" : undefined}>
                            <ProviderLogo provider={item.provider} />
                            {locked ? (
                              <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-navy-900 text-amber-300 ring-2 ring-white dark:ring-control-darkCard">
                                <Lock size={10} strokeWidth={2.5} />
                              </span>
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-bold text-navy-900 dark:text-white">
                                {item.name}
                              </h3>
                              <StatusPill on={on} />
                              {locked ? (
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-800 dark:text-slate-400">
                                  Standard+
                                </span>
                              ) : item.premiumOnly ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800">
                                  Premium
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
                              {item.description}
                            </p>
                            {item.provider === "google_calendar" && on ? (
                              <p className="mt-2 text-xs text-slate-500">
                                Scheduled jobs sync to Google Calendar automatically when created or
                                updated. Sync jobs catches up any that were missed.
                              </p>
                            ) : null}
                            {conn?.lastError ? (
                              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-300">
                                {conn.lastError}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:pt-1">
                          {locked ? (
                            <PlanUpgradeLock featureName={item.name} billingHref={billingHref} />
                          ) : isOauth ? (
                            on ? (
                              <>
                                {canSyncJobs ? (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void syncJobs(item)}
                                    className="inline-flex h-10 min-w-[120px] items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-50"
                                  >
                                    {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                                    Sync jobs
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void disconnectOauth(item)}
                                  className="inline-flex h-10 min-w-[120px] items-center justify-center rounded-xl border border-rose-200 px-4 text-xs font-bold text-rose-600 disabled:opacity-50"
                                >
                                  {busy && !canSyncJobs ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    "Disconnect"
                                  )}
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={busy || item.oauthAvailable === false}
                                onClick={() => void startOauth(item)}
                                className="inline-flex h-10 min-w-[140px] items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-50"
                              >
                                {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                                Connect {item.provider === "xero" ? "Xero" : "Google"}
                              </button>
                            )
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void toggleFeature(item, !on)}
                              className={`inline-flex h-10 min-w-[110px] items-center justify-center rounded-xl px-4 text-xs font-bold disabled:opacity-50 ${
                                on
                                  ? "border border-slate-200 text-slate-700 dark:border-navy-700 dark:text-slate-200"
                                  : "bg-navy-900 text-amber-300 hover:bg-navy-800"
                              }`}
                            >
                              {busy ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : on ? (
                                "Turn off"
                              ) : (
                                "Turn on"
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))
        )}
      </div>
    </AdminLayout>
  )
}
