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
import McpIntegrationCard from "@/components/ops/McpIntegrationCard"
import PlanUpgradeLock from "@/components/ops/PlanUpgradeLock"
import { tx, useTx } from "@/i18n/useTx"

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
  platformManaged?: boolean
  fields?: Array<{ key: string; label: string; secret?: boolean; placeholder?: string }>
  setupSteps?: string[]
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
  const tx = useTx()
  if (provider === "xero") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#13B5EA] shadow-[0_10px_28px_rgba(19,181,234,0.35)]">
        <span className="text-xl font-black tracking-tight text-white">{tx("Xero")}</span>
      </div>
    )
  }
  if (provider === "google_calendar") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-[0_10px_28px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/80">
        <svg viewBox="0 0 48 48" className="h-9 w-9" aria-hidden>
          <rect x="6" y="8" width="36" height="34" rx="6" fill="#E8EAED" />
          <rect x="5" y="6" width="36" height="34" rx="6" fill="#FFFFFF" />
          <path
            fill="#1A73E8"
            d="M5 12c0-3.314 2.686-6 6-6h24c3.314 0 6 2.686 6 6v6H5v-6z"
          />
          <rect x="14" y="3" width="3.5" height="8" rx="1.75" fill="#EA4335" />
          <rect x="30.5" y="3" width="3.5" height="8" rx="1.75" fill="#EA4335" />
          <circle cx="15" cy="24" r="2.2" fill="#EA4335" />
          <circle cx="24" cy="24" r="2.2" fill="#FBBC05" />
          <circle cx="33" cy="24" r="2.2" fill="#34A853" />
          <circle cx="15" cy="33" r="2.2" fill="#4285F4" />
          <circle cx="24" cy="33" r="2.2" fill="#EA4335" />
          <circle cx="33" cy="33" r="2.2" fill="#FBBC04" />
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
        <span className="text-[11px] font-black uppercase tracking-wider text-white">{tx("SMS")}</span>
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
        <span className="text-sm font-black text-white">{tx("QB")}</span>
      </div>
    )
  }
  if (provider === "sheets") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F9D58] shadow-[0_10px_28px_rgba(15,157,88,0.3)]">
        <span className="text-sm font-black text-white">{tx("Sheets")}</span>
      </div>
    )
  }
  if (provider === "airbnb") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FF5A5F] shadow-[0_10px_28px_rgba(255,90,95,0.35)]">
        <span className="text-[11px] font-black text-white">Airbnb</span>
      </div>
    )
  }
  if (provider === "guesty") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#4F46E5] shadow-[0_10px_28px_rgba(79,70,229,0.3)]">
        <span className="text-xs font-black text-white">Guesty</span>
      </div>
    )
  }
  if (provider === "gusto") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F45D48] shadow-[0_10px_28px_rgba(244,93,72,0.3)]">
        <span className="text-sm font-black text-white">Gusto</span>
      </div>
    )
  }
  if (provider === "vacation_rental_calendar") {
    return (
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0EA5E9] text-white shadow-[0_10px_28px_rgba(14,165,233,0.3)]">
        <span className="text-[10px] font-black uppercase">iCal</span>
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
  const tx = useTx()
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${
        on
          ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
          : "bg-slate-50 text-slate-500 ring-1 ring-slate-200/80"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-500" : "bg-slate-300"}`} />
      {on ? tx("Connected") : tx("Not connected")}
    </span>
  )
}

export default function IntegrationsPage() {
  const tx = useTx()
  const { href: wsHref } = useCompanyWorkspace()
  const [catalog, setCatalog] = useState<CatalogItem[]>([]); const [connections, setConnections] = useState<Connection[]>([]); const [qb, setQb] = useState<any>(null); const [sheets, setSheets] = useState<any>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [toast, setToast] = useState(""); const [savingProvider, setSavingProvider] = useState<string | null>(null)
  const [qbWorking, setQbWorking] = useState(false)
  const [qbAllowed, setQbAllowed] = useState(true)
  const [connectItem, setConnectItem] = useState<CatalogItem | null>(null)
  const [secretDraft, setSecretDraft] = useState<Record<string, string>>({})
  const [connectError, setConnectError] = useState("")
  const [reviewUrl, setReviewUrl] = useState("")
  const [savingReview, setSavingReview] = useState(false)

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
      const [hub, qbRes, sheetRes, reviewRes] = await Promise.all([
        axios.get("/api/integrations/connections", { headers: authHeaders() }),
        axios.get("/api/integrations/quickbooks", { headers: authHeaders() }).catch(() => null),
        axios.get("/api/company/google-sheet", { headers: authHeaders() }).catch(() => null),
        axios.get("/api/company/google-review", { headers: authHeaders() }).catch(() => null),
      ])
      if (hub.data?.success) {
        setCatalog(hub.data.data.catalog || [])
        setConnections(hub.data.data.connections || [])
        setQbAllowed(hub.data.data.plan?.quickbooksEnabled !== false)
      } else {
        setError(hub.data?.message || tx("Could not load integrations"))
      }
      if (qbRes?.data?.success) setQb(qbRes.data.data)
      if (sheetRes?.data?.success) setSheets(sheetRes.data.data)
      if (reviewRes?.data?.success) setReviewUrl(reviewRes.data.data.url || "")
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Could not load integrations"))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    const params = new URLSearchParams(window.location.search)
    if (params.get("gcal") === "connected" || params.get("xero") === "connected") {
      setToast(tx("Connected successfully"))
      window.history.replaceState({}, "", window.location.pathname)
    }
    if (params.get("gcal") === "error" || params.get("xero") === "error") {
      setError(tx("We couldn’t finish connecting that account. Please try again in a moment."))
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
      if (!res.data?.success) throw new Error(res.data?.message || tx("Failed"))
      setToast(res.data.message || (turnOn ? tx("Turned on") : tx("Turned off")))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || tx("Failed"))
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
        throw new Error(res.data?.message || tx("Connect unavailable"))
      }
      window.location.href = res.data.data.url
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || tx("Failed to start connect"))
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
      if (!res.data?.success) throw new Error(res.data?.message || tx("Failed"))
      setToast(res.data.message || tx("Disconnected"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || tx("Failed"))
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
      else setError(tx("Connect URL not available"))
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to start QuickBooks connect"))
    } finally {
      setQbWorking(false)
    }
  }

  const disconnectQb = async () => {
    if (!confirm(tx("Disconnect QuickBooks?"))) return
    try {
      await axios.delete("/api/integrations/quickbooks", { headers: authHeaders() })
      setToast(tx("QuickBooks disconnected"))
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Disconnect failed"))
    }
  }

  const qbConnected = !!(qb?.connected || qb?.isConnected || qb?.realmId || qb?.companyName)
  const sheetsConnected = !!(sheets?.connected || sheets?.connection)
  const supportAiOn = connMap.get("support_ai")?.status === "connected"

  const connectedCount =
    connections.filter((c) => c.status === "connected").length + (qbConnected ? 1 : 0)

  const sections = useMemo(() => {
    const order = ["messaging", "ai", "pms", "payroll", "accounting", "calendar"]
    const labels: Record<string, { title: string; subtitle: string }> = {
      messaging: { title: tx("Messaging"), subtitle: tx("Client SMS & WhatsApp on your plan") },
      ai: { title: tx("Client AI"), subtitle: tx("Booking help and support replies") },
      pms: { title: tx("Vacation rentals"), subtitle: tx("Guesty listings and turnover windows") },
      payroll: { title: tx("Payroll"), subtitle: tx("Gusto payroll and contractor pay") },
      accounting: { title: tx("Accounting"), subtitle: tx("Ledger sync for invoices") },
      calendar: { title: tx("Calendars"), subtitle: tx("Google Calendar, Airbnb, and rental feeds") },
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
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.22em] text-amber-300/90">{tx("Company workspace")}</p>
              <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">{tx("Integrations")}</h1>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">{tx("Connect the tools your team already uses, including Claude and ChatGPT plugins. Messaging and AI are ready on the platform — link accounting and calendars in one secure click.")}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold text-white ring-1 ring-white/15">
                  <ShieldCheck size={13} className="text-emerald-300" />{tx("Encrypted at rest")}</span>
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

        <section id="claude-chatgpt" className="space-y-3">
          <div>
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Claude and ChatGPT")}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{tx("Add TidyFlow as a plugin, then sign in with an owner or manager account.")}</p>
          </div>
          <div className="overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.05)] dark:border-navy-800 dark:bg-control-darkCard">
            <McpIntegrationCard />
          </div>
        </section>

        {/* Built-ins */}
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Core tools")}</h2>
            <p className="mt-0.5 text-xs text-slate-500">{tx("Google Sheets on every plan · QuickBooks on Standard & Premium")}</p>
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
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">{tx("QuickBooks Online")}</h3>
                    <StatusPill on={qbConnected} />
                    {!qbAllowed ? (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-800 dark:text-slate-400">{tx("Standard+")}</span>
                    ) : null}
                  </div>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">{tx("Sync invoices and payroll vendors with your QuickBooks company.")}</p>
                </div>
              </div>
              {qbConnected ? (
                <button
                  type="button"
                  onClick={() => void disconnectQb()}
                  className="h-10 rounded-xl border border-rose-200 px-4 text-xs font-bold text-rose-600"
                >{tx("Disconnect")}</button>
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
                  {tx("Connect QuickBooks")}
                </button>
              )}
            </div>

            {/* Sheets */}
            <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4">
                <ProviderLogo provider="sheets" />
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-navy-900 dark:text-white">{tx("Google Sheets")}</h3>
                    <StatusPill on={sheetsConnected} />
                  </div>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">{tx("Master properties and tasks workbook with on-demand sync.")}</p>
                </div>
              </div>
              <Link
                href={wsHref("sheets")}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-navy-950 hover:bg-amber-400"
              >
                {sheetsConnected ? tx("Manage") : tx("Connect")}
                <ExternalLink size={12} />
              </Link>
            </div>
            <div className="space-y-3 border-t border-slate-100 p-5 dark:border-navy-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-navy-900 dark:text-white">{tx("Google review requests")}</h3>
                  <p className="mt-1 max-w-xl text-sm text-slate-500">{tx("After a verified job, we send the client your Google review link.")}</p>
                  <div className="mt-2 max-w-xl rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-navy-700 dark:bg-navy-950">
                    <p className="text-xs font-bold text-navy-900 dark:text-white">{tx("How to get your Google review link")}</p>
                    <ol className="mt-1.5 list-decimal space-y-0.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      <li>{tx("On a computer, open your Google Business Profile.")}</li>
                      <li>{tx("Click Read reviews, then Get more reviews.")}</li>
                      <li>{tx("Copy the review link and paste it below.")}</li>
                    </ol>
                    <div className="mt-2 flex flex-wrap gap-3">
                      <a
                        href="https://business.google.com/"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-navy-900 underline-offset-2 hover:underline dark:text-amber-300"
                      >
                        {tx("Open Google Business Profile")}
                        <ExternalLink size={12} />
                      </a>
                      <a
                        href="https://support.google.com/business/answer/16816815?hl=en"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-bold text-navy-900 underline-offset-2 hover:underline dark:text-amber-300"
                      >
                        {tx("Google’s step-by-step guide")}
                        <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                </div>
                {sheetsConnected ? (
                  <a href={sheets?.connection?.spreadsheetUrl || "#"} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-800">
                    {tx("Sheet connected")}
                  </a>
                ) : null}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={reviewUrl}
                  onChange={(e) => setReviewUrl(e.target.value)}
                  placeholder="https://g.page/r/..."
                  className="h-10 flex-1 rounded-xl border border-slate-200 px-3 text-sm dark:border-navy-700 dark:bg-navy-950"
                />
                <button
                  type="button"
                  disabled={savingReview}
                  onClick={async () => {
                    setSavingReview(true)
                    try {
                      await axios.post("/api/company/google-review", { url: reviewUrl }, { headers: authHeaders() })
                      setToast(tx("Google review link saved"))
                    } catch (e: any) {
                      setError(e.response?.data?.message || tx("Could not save review link"))
                    } finally {
                      setSavingReview(false)
                    }
                  }}
                  className="h-10 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300"
                >
                  {savingReview ? tx("Saving…") : tx("Save review link")}
                </button>
              </div>
            </div>
          </div>
        </section>

        {supportAiOn ? <SupportAutoReplyStudio /> : null}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">{tx("Loading integrations…")}</div>
        ) : sections.length === 0 ? (
          <div className="rounded-[24px] border border-dashed border-slate-200 py-16 text-center text-sm text-slate-400">{tx("No plan features ready to show yet.")}</div>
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
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-800 dark:text-slate-400">{tx("Standard+")}</span>
                              ) : item.premiumOnly ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-800">{tx("Premium")}</span>
                              ) : null}
                            </div>
                            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">
                              {item.description}
                            </p>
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
                          ) : isOauth ? ( on ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void disconnectOauth(item)}
                                className="inline-flex h-10 min-w-[120px] items-center justify-center rounded-xl border border-rose-200 px-4 text-xs font-bold text-rose-600 disabled:opacity-50"
                              >
                                {busy ? <Loader2 size={14} className="animate-spin" /> : "Disconnect"}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy || item.oauthAvailable === false}
                                onClick={() => void startOauth(item)}
                                className="inline-flex h-10 min-w-[140px] items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-50"
                              >
                                {busy ? <Loader2 size={14} className="animate-spin" /> : null}
                                Connect {item.provider === "xero" ? tx("Xero") : tx("Google")}
                              </button>
                            )
                          ) : item.fields?.length ? (
                            <div className="flex flex-wrap gap-2">
                              {on ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={async () => {
                                      setSavingProvider(item.provider)
                                      try {
                                        const res = await axios.post("/api/integrations/connections", { provider: item.provider, action: "sync" }, { headers: authHeaders() })
                                        setToast(res.data?.message || tx("Synced"))
                                        await load()
                                      } catch (e: any) {
                                        setError(e.response?.data?.message || tx("Sync failed"))
                                      } finally {
                                        setSavingProvider(null)
                                      }
                                    }}
                                    className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-200 px-4 text-xs font-bold"
                                  >
                                    {tx("Sync")}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void toggleFeature(item, false)}
                                    className="inline-flex h-10 items-center justify-center rounded-xl border border-rose-200 px-4 text-xs font-bold text-rose-600"
                                  >
                                    {tx("Disconnect")}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setConnectItem(item)
                                    setSecretDraft({})
                                    setConnectError("")
                                  }}
                                  className="inline-flex h-10 min-w-[120px] items-center justify-center rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300"
                                >
                                  {tx("Connect")}
                                </button>
                              )}
                            </div>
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
                                tx("Turn off")
                              ) : (
                                tx("Turn on")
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

        {connectItem ? (
          <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy-950/50 p-4 sm:items-center" onClick={() => { setConnectItem(null); setConnectError("") }}>
            <div className="w-full max-w-lg rounded-[24px] bg-white p-6 shadow-2xl dark:bg-control-darkCard" onClick={(e) => e.stopPropagation()}>
              <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">{tx("Connect")}</p>
              <h3 className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">{connectItem.name}</h3>
              <p className="mt-2 text-sm text-slate-500">{connectItem.description}</p>
              {connectError ? (
                <p className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{connectError}</p>
              ) : null}
              <div className="mt-4 space-y-3">
                {(connectItem.fields || []).map((field) => (
                  <label key={field.key} className="block text-xs font-bold text-slate-600">
                    {field.label}
                    <input
                      type={field.secret ? "password" : "text"}
                      value={secretDraft[field.key] || ""}
                      placeholder={field.placeholder}
                      onChange={(e) => setSecretDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                      className="mt-1 h-10 w-full rounded-xl border border-slate-200 px-3 text-sm font-medium dark:border-navy-700 dark:bg-navy-950"
                    />
                  </label>
                ))}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" className="h-10 rounded-xl border px-4 text-xs font-bold" onClick={() => { setConnectItem(null); setConnectError("") }}>{tx("Cancel")}</button>
                <button
                  type="button"
                  disabled={savingProvider === connectItem.provider}
                  className="h-10 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 disabled:opacity-50"
                  onClick={async () => {
                    setSavingProvider(connectItem.provider)
                    setConnectError("")
                    try {
                      const res = await axios.post(
                        "/api/integrations/connections",
                        { provider: connectItem.provider, action: "connect", secrets: secretDraft },
                        { headers: authHeaders() }
                      )
                      setToast(res.data?.message || tx("Connected"))
                      setConnectItem(null)
                      await load()
                    } catch (e: any) {
                      const message = e.response?.data?.message || tx("Could not connect")
                      setConnectError(message)
                      await load()
                      setError(message)
                    } finally {
                      setSavingProvider(null)
                    }
                  }}
                >
                  {tx("Save and sync")}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </AdminLayout>
  )
}
