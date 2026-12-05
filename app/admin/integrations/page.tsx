"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import {
  OpsPageHeader,
  OpsCard,
  OpsRefreshButton,
  OpsFlash,
  OpsPrimaryButton,
  OpsBadge,
  OpsEmpty,
} from "@/components/ops/OpsChrome"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import {
  Calendar,
  Loader2,
  MessageSquare,
  Sheet,
  Sparkles,
  Wallet,
} from "lucide-react"
import SupportAutoReplyStudio from "@/components/ops/SupportAutoReplyStudio"

type CatalogItem = {
  provider: string
  category: string
  name: string
  description: string
  setupSteps?: string[]
  premiumOnly?: boolean
  oauth?: boolean
  oauthAvailable?: boolean
}

type Connection = {
  provider: string
  category: string
  label: string
  status: string
  enabled?: boolean
}

const CATEGORY_META: Record<string, { label: string; blurb: string }> = {
  messaging: {
    label: "Messaging",
    blurb: "Reach clients where they already reply",
  },
  ai: {
    label: "Client AI",
    blurb: "Booking assistant and support auto-replies",
  },
  accounting: {
    label: "Accounting",
    blurb: "Keep invoices in sync with your ledger",
  },
  calendar: {
    label: "Calendars",
    blurb: "Push assignments into your calendar",
  },
}

function ProviderMark({ provider }: { provider: string }) {
  if (provider === "xero") {
    return (
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#13B5EA]/12 ring-1 ring-[#13B5EA]/20">
        <svg viewBox="0 0 24 24" className="h-7 w-7" aria-hidden>
          <circle cx="12" cy="12" r="10" fill="#13B5EA" />
          <text
            x="12"
            y="16"
            textAnchor="middle"
            fontSize="11"
            fontWeight="800"
            fill="#fff"
            fontFamily="system-ui,sans-serif"
          >
            X
          </text>
        </svg>
      </div>
    )
  }
  if (provider === "google_calendar") {
    return (
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white ring-1 ring-slate-200">
        <svg viewBox="0 0 48 48" className="h-7 w-7" aria-hidden>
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
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#25D366]/12 text-[#128C7E] ring-1 ring-[#25D366]/25">
        <MessageSquare size={22} />
      </div>
    )
  }
  if (provider === "twilio_sms") {
    return (
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-amber-300 ring-1 ring-navy-800">
        <span className="text-[11px] font-black tracking-tight">SMS</span>
      </div>
    )
  }
  if (provider === "booking_ai" || provider === "support_ai") {
    return (
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-200/80">
        <Sparkles size={22} />
      </div>
    )
  }
  return (
    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
      <Wallet size={20} />
    </div>
  )
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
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

  const connMap = useMemo(() => {
    const m = new Map<string, Connection>()
    connections.forEach((c) => m.set(c.provider, c))
    return m
  }, [connections])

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
      setError("Could not complete connection. Try again.")
      window.history.replaceState({}, "", window.location.pathname)
    }
  }, [load])

  const toggleFeature = async (item: CatalogItem, turnOn: boolean) => {
    setSavingProvider(item.provider)
    setError("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        {
          provider: item.provider,
          action: turnOn ? "enable" : "disable",
        },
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

  const grouped = useMemo(() => {
    return catalog.reduce<Record<string, CatalogItem[]>>((acc, item) => {
      ;(acc[item.category] ||= []).push(item)
      return acc
    }, {})
  }, [catalog])

  const categoryOrder = ["messaging", "ai", "accounting", "calendar"]
  const orderedGroups = categoryOrder
    .filter((c) => grouped[c]?.length)
    .map((c) => [c, grouped[c]] as const)
    .concat(
      Object.entries(grouped)
        .filter(([c]) => !categoryOrder.includes(c))
        .map(([c, items]) => [c, items] as const)
    )

  const enabledCount =
    connections.filter((c) => c.status === "connected").length + (qbConnected ? 1 : 0)

  return (
    <AdminLayout>
      <div className="space-y-6 pb-12">
        <OpsPageHeader
          eyebrow="Company workspace"
          title="Integrations"
          subtitle="Connect your tools in one click. Platform messaging and AI need no API keys from you."
          actions={<OpsRefreshButton onClick={load} loading={loading} />}
        />
        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Connected</p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
              {enabledCount}
            </p>
          </OpsCard>
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Available
            </p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
              {catalog.length + 2}
            </p>
          </OpsCard>
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Accounting
            </p>
            <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
              {qbConnected ? "QuickBooks live" : "QuickBooks off"}
            </p>
          </OpsCard>
        </div>

        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Built-in accounting & sheets
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <OpsCard className="transition hover:border-amber-500/35">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#2CA01C]/10 font-black text-[#2CA01C] ring-1 ring-[#2CA01C]/20">
                    QB
                  </div>
                  <div>
                    <h3 className="font-bold text-navy-900 dark:text-white">QuickBooks Online</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      Connect your QuickBooks company to sync invoices and payroll.
                    </p>
                    <div className="mt-2">
                      <OpsBadge status={qbConnected ? "active" : "inactive"} />
                    </div>
                  </div>
                </div>
                {qbConnected ? (
                  <button
                    type="button"
                    onClick={() => void disconnectQb()}
                    className="h-9 rounded-lg border border-red-200 px-3 text-xs font-bold text-red-600"
                  >
                    Disconnect
                  </button>
                ) : (
                  <OpsPrimaryButton onClick={() => void connectQb()} disabled={qbWorking}>
                    {qbWorking ? <Loader2 size={14} className="animate-spin" /> : null}
                    Connect
                  </OpsPrimaryButton>
                )}
              </div>
            </OpsCard>

            <OpsCard className="transition hover:border-amber-500/35">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70">
                    <Sheet size={22} />
                  </div>
                  <div>
                    <h3 className="font-bold text-navy-900 dark:text-white">Google Sheets</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      Master Properties + Tasks workbook with on-demand sync.
                    </p>
                    <div className="mt-2">
                      <OpsBadge status={sheetsConnected ? "active" : "inactive"} />
                    </div>
                  </div>
                </div>
                <Link
                  href={wsHref("sheets")}
                  className="inline-flex h-9 items-center rounded-lg bg-amber-600 px-3.5 text-xs font-bold text-white hover:bg-amber-700"
                >
                  {sheetsConnected ? "Manage" : "Connect"}
                </Link>
              </div>
            </OpsCard>
          </div>
        </section>

        {supportAiOn ? <SupportAutoReplyStudio /> : null}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading…</div>
        ) : catalog.length === 0 ? (
          <OpsEmpty message="No plan features to manage right now." />
        ) : (
          orderedGroups.map(([cat, items]) => {
            const meta = CATEGORY_META[cat] || { label: cat, blurb: "" }
            const Icon =
              cat === "ai"
                ? Sparkles
                : cat === "calendar"
                  ? Calendar
                  : cat === "accounting"
                    ? Wallet
                    : MessageSquare
            return (
              <section key={cat} className="space-y-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Icon size={16} className="text-amber-600" />
                    <h2 className="text-sm font-bold text-navy-900 dark:text-white">{meta.label}</h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{meta.blurb}</p>
                </div>
                <div className="grid gap-4 lg:grid-cols-2">
                  {items.map((item) => {
                    const conn = connMap.get(item.provider)
                    const on = conn?.status === "connected"
                    const busy = savingProvider === item.provider
                    const isOauth = !!item.oauth
                    return (
                      <OpsCard
                        key={item.provider}
                        className={`transition hover:border-amber-500/35 ${
                          on ? "border-amber-500/40 bg-gradient-to-br from-amber-50/40 to-white dark:from-amber-950/20" : ""
                        }`}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex min-w-0 flex-1 gap-3">
                            <ProviderMark provider={item.provider} />
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-bold text-navy-900 dark:text-white">
                                  {item.name}
                                </h3>
                                {item.premiumOnly ? (
                                  <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                    Premium
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 text-sm leading-relaxed text-slate-500">
                                {item.description}
                              </p>
                              <div className="mt-2">
                                <OpsBadge status={on ? "active" : "inactive"} />
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            {isOauth ? (
                              on ? (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void disconnectOauth(item)}
                                  className="inline-flex h-9 min-w-[96px] items-center justify-center rounded-lg border border-red-200 px-3 text-xs font-bold text-red-600 disabled:opacity-50"
                                >
                                  {busy ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    "Disconnect"
                                  )}
                                </button>
                              ) : (
                                <OpsPrimaryButton
                                  onClick={() => void startOauth(item)}
                                  disabled={busy || item.oauthAvailable === false}
                                >
                                  {busy ? (
                                    <Loader2 size={14} className="animate-spin" />
                                  ) : (
                                    `Connect ${item.provider === "xero" ? "Xero" : "Google"}`
                                  )}
                                </OpsPrimaryButton>
                              )
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void toggleFeature(item, !on)}
                                className={`inline-flex h-9 min-w-[88px] items-center justify-center rounded-lg px-3 text-xs font-bold disabled:opacity-50 ${
                                  on
                                    ? "border border-control-border text-slate-700 dark:border-navy-700 dark:text-slate-200"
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
                      </OpsCard>
                    )
                  })}
                </div>
              </section>
            )
          })
        )}
      </div>
    </AdminLayout>
  )
}
