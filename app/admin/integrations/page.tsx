"use client"

import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react"
import Link from "next/link"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import { OpsFlash } from "@/components/ops/OpsChrome"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { ExternalLink, Loader2, Lock } from "lucide-react"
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
  fields?: Array<{ key: string; label: string; secret?: boolean; placeholder?: string; help?: string }>
  setupSteps?: string[]
}

type Connection = {
  provider: string
  status: string
  lastError?: string | null
  lastSyncAt?: string | null
  publicConfig?: Record<string, unknown>
}

type HubCard = {
  id: string
  name: string
  description: string
  cats: string[]
  search: string
  connected: boolean
  pending?: boolean
  group: "core" | "finance" | "rentals"
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

function spotlightMove(event: MouseEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty("--mouse-x", `${event.clientX - rect.left}px`)
  event.currentTarget.style.setProperty("--mouse-y", `${event.clientY - rect.top}px`)
}

function ConnBadge({ on, pending }: { on: boolean; pending?: boolean }) {
  const translate = useTx()
  if (on) {
    return (
      <span className="conn-badge inline-flex items-center gap-1.5 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> {translate("Connected")}
      </span>
    )
  }
  if (pending) {
    return (
      <span className="conn-badge inline-flex items-center gap-1.5 rounded-full border border-amber-500/20 bg-amber-500/10 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" /> {translate("Finish in Zapier")}
      </span>
    )
  }
  return (
    <span className="conn-badge rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:bg-white/[0.06] dark:text-slate-400">
      ● {translate("Not connected")}
    </span>
  )
}

function ProviderMark({ provider }: { provider: string }) {
  const box = "flex h-11 w-11 items-center justify-center rounded-2xl border"
  if (provider === "quickbooks") {
    return (
      <div className={`${box} border-[#2CA01C]/25 bg-[#2CA01C]/12`}>
        <svg className="h-6 w-6 text-[#2CA01C]" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1.2 14.5H9.2c-1.8 0-3.2-1.4-3.2-3.2V10.7c0-1.8 1.4-3.2 3.2-3.2h.8v1.8h-.8c-.8 0-1.4.6-1.4 1.4v2.6c0 .8.6 1.4 1.4 1.4h.2V9.5h1.4v7zm5.2-3.2c0 1.8-1.4 3.2-3.2 3.2h-.8v-1.8h.8c.8 0 1.4-.6 1.4-1.4v-2.6c0-.8-.6-1.4-1.4-1.4h-.2v5.2h-1.4v-7h1.6c1.8 0 3.2 1.4 3.2 3.2v2.6z"/></svg>
      </div>
    )
  }
  if (provider === "sheets") {
    return (
      <div className={`${box} border-[#0F9D58]/25 bg-[#0F9D58]/12`}>
        <svg className="h-6 w-6 text-[#0F9D58]" viewBox="0 0 24 24" fill="currentColor"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
      </div>
    )
  }
  if (provider === "booking_ai" || provider === "support_ai") {
    return (
      <div className={`${box} border-amber-500/25 bg-amber-500/12`}>
        <svg className="h-6 w-6 text-amber-500" viewBox="0 0 24 24" fill="currentColor"><path d="M11 2l1.8 5.2L18 9l-5.2 1.8L11 16l-1.8-5.2L4 9l5.2-1.8L11 2zm7.5 11l1 2.8 2.8 1-2.8 1-1 2.8-1-2.8-2.8-1 2.8-1 1-2.8z"/></svg>
      </div>
    )
  }
  if (provider === "gusto") {
    return (
      <div className={`${box} shrink-0 border-[#F45D48]/25 bg-[#F45D48]/12`}>
        <svg className="h-6 w-6 text-[#F45D48]" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1010 10A10 10 0 0012 2zm1.5 14.2c-2.6 0-4.5-1.8-4.5-4.3s1.9-4.3 4.5-4.3c1.6 0 2.9.6 3.7 1.6l-1.5 1.4c-.5-.6-1.2-1-2.1-1-1.5 0-2.5 1-2.5 2.3s1 2.3 2.5 2.3c1.1 0 1.9-.5 2.2-1.3h-2.3v-1.7h4.3v.8c0 2.6-1.7 4.2-4.3 4.2z"/></svg>
      </div>
    )
  }
  if (provider === "xero") {
    return (
      <div className={`${box} shrink-0 border-[#13B5EA]/25 bg-[#13B5EA]/12`}>
        <svg className="h-6 w-6 text-[#13B5EA]" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1010 10A10 10 0 0012 2zm3.7 13.3l-1.4 1.4L12 14.4l-2.3 2.3-1.4-1.4 2.3-2.3-2.3-2.3 1.4-1.4 2.3 2.3 2.3-2.3 1.4 1.4-2.3 2.3 2.3 2.3z"/></svg>
      </div>
    )
  }
  if (provider === "google_calendar") {
    return (
      <div className={`${box} shrink-0 border-[#4285F4]/25 bg-[#4285F4]/12`}>
        <svg className="h-6 w-6 text-[#4285F4]" viewBox="0 0 24 24" fill="currentColor"><path d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V6a2 2 0 00-2-2zm0 16H5V9h14v11z"/></svg>
      </div>
    )
  }
  if (provider === "guesty") {
    return (
      <div className={`${box} shrink-0 border-[#635BFF]/25 bg-[#635BFF]/12`}>
        <svg className="h-6 w-6 text-[#635BFF]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 10a6 6 0 1 0-1.5 5.5H12v-3h7"/></svg>
      </div>
    )
  }
  if (provider === "airbnb") {
    return (
      <div className={`${box} shrink-0 border-[#FF5A5F]/25 bg-[#FF5A5F]/12`}>
        <svg className="h-6 w-6 text-[#FF5A5F]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3c-1.8 0-3.3 2.7-5.5 7.4C4.9 13.8 4 16 4 17.5A4.2 4.2 0 008.2 21c1.7 0 3-.9 3.8-2.2.8 1.3 2.1 2.2 3.8 2.2A4.2 4.2 0 0020 17.5c0-1.5-.9-3.7-2.5-7.1C15.3 5.7 13.8 3 12 3z"/><circle cx="12" cy="14" r="1.8"/></svg>
      </div>
    )
  }
  if (provider === "vacation_rental_calendar") {
    return (
      <div className={`${box} shrink-0 border-[#00A3FF]/25 bg-[#00A3FF]/12`}>
        <svg className="h-6 w-6 text-[#00A3FF]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M16 2v4M8 2v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></svg>
      </div>
    )
  }
  if (provider === "zapier") {
    return (
      <div className="flex h-11 min-w-[7.5rem] items-center justify-center rounded-xl border border-[#FF4A00]/25 bg-[#FF4A00]/10 px-2.5">
        <img src="/integrations/zapier.svg" alt="Zapier" className="h-6 w-auto" />
      </div>
    )
  }
  if (provider === "whatsapp") {
    return <div className={`${box} border-[#25D366]/25 bg-[#25D366]/12 text-[11px] font-black text-[#128C7E]`}>WA</div>
  }
  if (provider === "twilio_sms") {
    return <div className={`${box} border-[#F22F46]/25 bg-[#F22F46]/12 text-[11px] font-black text-[#F22F46]`}>SMS</div>
  }
  return <div className={`${box} border-slate-200 bg-slate-50 text-slate-500`}>✦</div>
}

export default function IntegrationsPage() {
  const translate = useTx()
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
  const [connectItem, setConnectItem] = useState<CatalogItem | null>(null)
  const [secretDraft, setSecretDraft] = useState<Record<string, string>>({})
  const [connectError, setConnectError] = useState("")
  const [reviewUrl, setReviewUrl] = useState("")
  const [savingReview, setSavingReview] = useState(false)
  const [search, setSearch] = useState("")
  const [activeCat, setActiveCat] = useState("all")
  const [onlyConnected, setOnlyConnected] = useState(false)
  const [zapierInviteUrl, setZapierInviteUrl] = useState("")
  const [refreshSpin, setRefreshSpin] = useState(false)

  const connMap = useMemo(() => {
    const m = new Map<string, Connection>()
    connections.forEach((c) => m.set(c.provider, c))
    return m
  }, [connections])

  const billingHref = wsHref("billing")
  const catalogMap = useMemo(() => {
    const m = new Map<string, CatalogItem>()
    catalog.forEach((item) => m.set(item.provider, item))
    return m
  }, [catalog])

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
        setZapierInviteUrl(String(hub.data.data.oauth?.zapierInviteUrl || ""))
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
    if (params.get("gcal") === "connected" || params.get("xero") === "connected" || params.get("gusto") === "connected") {
      setToast(tx("Connected successfully"))
      window.history.replaceState({}, "", window.location.pathname)
    }
    if (params.get("gcal") === "error" || params.get("xero") === "error" || params.get("gusto") === "error") {
      setError(tx("We couldn’t finish connecting that account. Please try again in a moment."))
      window.history.replaceState({}, "", window.location.pathname)
    }
    const refresh = () => {
      if (document.visibilityState === "visible") void load()
    }
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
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

  const startZapierOnboarding = async () => {
    setSavingProvider("zapier")
    setConnectError("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        { provider: "zapier", action: "connect" },
        { headers: authHeaders() }
      )
      const url = String(res.data?.data?.url || zapierInviteUrl || "")
      if (!res.data?.success || !url) throw new Error(res.data?.message || tx("Could not connect"))
      window.location.href = url
    } catch (e: any) {
      const message = e.response?.data?.message || tx("Could not connect")
      setConnectError(message)
      setError(message)
      setSavingProvider(null)
    }
  }

  const qbConnected = !!(qb?.connected || qb?.isConnected || qb?.realmId || qb?.companyName)
  const sheetsConnected = !!(sheets?.connected || sheets?.connection)
  const supportAiOn = connMap.get("support_ai")?.status === "connected"
  const reviewConnected = !!reviewUrl.trim()

  const connectedCount =
    connections.filter((c) => c.status === "connected").length + (qbConnected ? 1 : 0) + (sheetsConnected ? 1 : 0)

  const cards: HubCard[] = useMemo(() => {
    const list: HubCard[] = [
      {
        id: "quickbooks",
        name: translate("QuickBooks Online"),
        description: translate("Sync invoices and payroll vendors with your QuickBooks company."),
        cats: ["core", "finance"],
        search: "quickbooks online sync invoices payroll vendors standard premium",
        connected: qbConnected,
        group: "core",
      },
      {
        id: "sheets",
        name: translate("Google Sheets"),
        description: translate("Master properties and tasks workbook with on-demand sync."),
        cats: ["core"],
        search: "google sheets master properties tasks workbook on-demand sync",
        connected: sheetsConnected,
        group: "core",
      },
    ]
    const extras: Array<{ id: string; cats: string[]; group: HubCard["group"]; search: string }> = [
      { id: "booking_ai", cats: ["clientai", "core"], group: "core", search: "client ai booking assistant support replies service suggest" },
      { id: "support_ai", cats: ["clientai", "core"], group: "core", search: "client support auto-replies" },
      { id: "whatsapp", cats: ["core"], group: "core", search: "whatsapp messaging" },
      { id: "twilio_sms", cats: ["core"], group: "core", search: "sms text messaging" },
      { id: "zapier", cats: ["core", "finance", "rentals"], group: "core", search: "zapier automation webhooks airbnb gusto" },
      { id: "gusto", cats: ["finance"], group: "finance", search: "gusto payroll contractor pay employee records" },
      { id: "xero", cats: ["finance"], group: "finance", search: "xero accounting ledger sync client invoices payments uk eu" },
      { id: "google_calendar", cats: ["rentals"], group: "rentals", search: "google calendar scheduled jobs added updated removed reschedule cancel" },
      { id: "guesty", cats: ["rentals"], group: "rentals", search: "guesty listings checkout turnover jobs mark" },
      { id: "airbnb", cats: ["rentals"], group: "rentals", search: "airbnb stays listing calendar turnover mark" },
      { id: "vacation_rental_calendar", cats: ["rentals"], group: "rentals", search: "vacation rental calendar ical vrbo booking.com shared occupancy feed" },
    ]
    extras.forEach((extra) => {
      const item = catalogMap.get(extra.id)
      if (!item) return
      list.push({
        id: extra.id,
        name: item.name,
        description: item.description,
        cats: extra.cats,
        search: extra.search,
        connected: connMap.get(extra.id)?.status === "connected",
        pending: extra.id === "zapier" && connMap.get(extra.id)?.status === "pending",
        group: extra.group,
      })
    })
    return list
  }, [catalogMap, connMap, qbConnected, sheetsConnected, translate])

  const visibleCards = cards.filter((card) => {
    const q = search.trim().toLowerCase()
    const txt = `${card.search} ${card.name} ${card.description}`.toLowerCase()
    return (activeCat === "all" || card.cats.includes(activeCat)) && (!onlyConnected || card.connected) && (!q || txt.includes(q))
  })

  const reviewVisible =
    (activeCat === "all" || activeCat === "core") &&
    (!onlyConnected || reviewConnected) &&
    (!search.trim() || "google review requests verified job business profile link".includes(search.trim().toLowerCase()) || reviewUrl.toLowerCase().includes(search.trim().toLowerCase()))

  const counts = {
    all: cards.length + 1,
    core: cards.filter((c) => c.cats.includes("core")).length + 1,
    clientai: cards.filter((c) => c.cats.includes("clientai")).length,
    finance: cards.filter((c) => c.cats.includes("finance")).length,
    rentals: cards.filter((c) => c.cats.includes("rentals")).length,
  }

  const openConnect = (item: CatalogItem) => {
    setConnectItem(item)
    setSecretDraft({})
    setConnectError("")
  }

  const renderActions = (card: HubCard) => {
    const item = catalogMap.get(card.id)
    const busy = savingProvider === card.id || (card.id === "quickbooks" && qbWorking)
    const locked = (item?.planAllowed === false && !card.connected) || (card.id === "quickbooks" && !qbAllowed && !qbConnected)

    if (locked) {
      return <PlanUpgradeLock featureName={card.name} billingHref={billingHref} />
    }

    if (card.id === "quickbooks") {
      return card.connected ? (
        <button type="button" onClick={() => void disconnectQb()} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-500/25 dark:text-rose-400 dark:hover:bg-rose-500/10">
          {translate("Disconnect")}
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => void connectQb()} className="rounded-lg bg-slate-950 px-4 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-950">
          {busy ? <Loader2 size={12} className="animate-spin" /> : translate("Connect QuickBooks")}
        </button>
      )
    }

    if (card.id === "sheets") {
      return (
        <Link href={wsHref("sheets")} className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-3.5 py-1.5 text-[11px] font-bold text-slate-950 shadow-sm transition hover:bg-amber-400">
          {card.connected ? translate("Manage") : translate("Connect")}
          <ExternalLink size={12} />
        </Link>
      )
    }

    if (!item) return null

    if (card.id === "zapier") {
      return card.connected ? (
        <div className="flex gap-2">
          <button type="button" onClick={() => openConnect(item)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:border-white/15 dark:text-slate-200">
            {translate("Manage")}
          </button>
          <button type="button" disabled={busy} onClick={() => void disconnectOauth(item)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:border-rose-500/25 dark:text-rose-400">
            {translate("Disconnect")}
          </button>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => void startZapierOnboarding()} className="rounded-lg bg-slate-950 px-4 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-slate-950">
          {card.pending ? translate("Finish Zapier setup") : translate("Connect Zapier")}
        </button>
      )
    }

    if (item.oauth) {
      if (card.connected) {
        return (
          <button type="button" disabled={busy} onClick={() => void disconnectOauth(item)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:border-rose-500/25 dark:text-rose-400">
            {translate("Disconnect")}
          </button>
        )
      }
      return (
        <button type="button" disabled={busy || item.oauthAvailable === false} onClick={() => void startOauth(item)} className="rounded-lg bg-slate-950 px-4 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-950">
          {card.id === "xero" ? translate("Connect Xero") : card.id === "gusto" ? translate("Connect Gusto") : translate("Connect Google")}
        </button>
      )
    }

    if (item.fields?.length) {
      return card.connected ? (
        <div className="flex gap-2">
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
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-semibold dark:border-white/15"
          >
            {translate("Sync")}
          </button>
          <button type="button" disabled={busy} onClick={() => void toggleFeature(item, false)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-[11px] font-semibold text-rose-600 dark:border-rose-500/25 dark:text-rose-400">
            {translate("Disconnect")}
          </button>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => openConnect(item)} className="rounded-lg bg-slate-950 px-4 py-1.5 text-[11px] font-semibold text-white dark:bg-white dark:text-slate-950">
          {translate("Connect")}
        </button>
      )
    }

    return (
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggleFeature(item, !card.connected)}
        className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold ${card.connected ? "border border-slate-200 text-slate-700 dark:border-white/15 dark:text-slate-200" : "bg-slate-950 text-white dark:bg-white dark:text-slate-950"}`}
      >
        {card.connected ? translate("Turn off") : translate("Turn on")}
      </button>
    )
  }

  const groups = [
    {
      key: "core" as const,
      title: translate("Core tools & Client AI"),
      subtitle: translate("Google Sheets on every plan · QuickBooks on Standard & Premium · Booking help and support replies"),
      show: visibleCards.some((c) => c.group === "core") || reviewVisible,
    },
    {
      key: "finance" as const,
      title: translate("Payroll & Accounting"),
      subtitle: translate("Gusto payroll and contractor pay · Ledger sync for invoices"),
      show: visibleCards.some((c) => c.group === "finance"),
    },
    {
      key: "rentals" as const,
      title: translate("Vacation rentals & Calendars"),
      subtitle: translate("Guesty listings and turnover windows · Google Calendar, Airbnb, and rental feeds"),
      show: visibleCards.some((c) => c.group === "rentals"),
    },
  ]

  return (
    <AdminLayout>
      <div className="mx-auto max-w-[1320px] space-y-7 px-1 py-2 pb-16">
        <section className="premium-card relative overflow-hidden rounded-[24px] border border-slate-200/90 bg-white p-6 dark:border-white/[0.09] dark:bg-[#0C111D] sm:p-8">
          <div className="dot-matrix pointer-events-none absolute inset-0 opacity-70" />
          <div className="pointer-events-none absolute -top-28 right-10 h-96 w-96 rounded-full bg-amber-500/[0.09] blur-[90px] dark:bg-amber-500/[0.08]" />
          <div className="pointer-events-none absolute -bottom-28 left-1/4 h-80 w-80 rounded-full bg-emerald-500/[0.07] blur-[90px] dark:bg-emerald-500/[0.06]" />
          <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 rounded-md border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-700 dark:text-amber-400">
                {translate("Company workspace")}
              </div>
              <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-slate-950 dark:text-white sm:text-[34px]">{translate("Integrations")}</h1>
              <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-400 sm:text-[15px]">
                {translate("Connect the tools your team already uses, including Claude and ChatGPT. Messaging and AI are ready — link accounting and calendars in one click.")}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600 dark:border-white/[0.08] dark:bg-[#121A2B]/90 dark:text-slate-300">
                <svg className="h-4 w-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z"/></svg>
                <span>{translate("Encrypted at rest")}</span>
              </div>
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <span>{translate("{{count}} connected", { count: connectedCount })}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setRefreshSpin(true)
                  void load().finally(() => window.setTimeout(() => setRefreshSpin(false), 550))
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 active:scale-[0.98] dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
              >
                <svg className={`h-3.5 w-3.5 transition-transform duration-500 ${refreshSpin || loading ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99"/></svg>
                {translate("Refresh")}
              </button>
            </div>
          </div>
        </section>

        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        <McpIntegrationCard />

        {supportAiOn ? <SupportAutoReplyStudio /> : null}

        <section className="grid grid-cols-1 items-start gap-6 pt-2 lg:grid-cols-12">
          <aside className="space-y-4 lg:sticky lg:top-6 lg:col-span-3">
            <div className="premium-card space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 dark:border-white/[0.09] dark:bg-[#0C111D]">
              <div className="relative">
                <svg className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"/></svg>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={translate("Search tools...")}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40 dark:border-white/10 dark:bg-[#121A2B] dark:text-white"
                />
              </div>
              <nav className="space-y-1">
                {[
                  { id: "all", label: translate("All Integrations"), count: counts.all },
                  { id: "core", label: translate("Core tools & Reviews"), count: counts.core },
                  { id: "clientai", label: translate("Client AI"), count: counts.clientai },
                  { id: "finance", label: translate("Payroll & Accounting"), count: counts.finance },
                  { id: "rentals", label: translate("Vacation rentals & Calendars"), count: counts.rentals },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveCat(tab.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs transition ${
                      activeCat === tab.id
                        ? "bg-slate-950 font-semibold text-white dark:bg-white dark:text-slate-950"
                        : "font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-white/[0.05]"
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[10px] opacity-75">{tab.count}</span>
                  </button>
                ))}
              </nav>
              <div className="border-t border-slate-100 pt-3 dark:border-white/[0.07]">
                <label className="flex cursor-pointer select-none items-center justify-between">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{translate("Connected only")}</span>
                  <input type="checkbox" className="peer sr-only" checked={onlyConnected} onChange={(e) => setOnlyConnected(e.target.checked)} />
                  <div className="relative h-5 w-9 rounded-full bg-slate-200 transition after:absolute after:left-0.5 after:top-0.5 after:h-4 after:w-4 after:rounded-full after:bg-white after:transition-all peer-checked:bg-emerald-500 peer-checked:after:translate-x-4 dark:bg-[#121A2B]" />
                </label>
              </div>
            </div>
          </aside>

          <div className="space-y-7 lg:col-span-9">
            {loading ? (
              <div className="py-16 text-center text-sm text-slate-400">{translate("Loading integrations…")}</div>
            ) : (
              <>
                {groups.map((group) =>
                  group.show ? (
                    <div key={group.key} className="space-y-3.5">
                      <div className="px-1">
                        <h2 className="text-sm font-bold tracking-tight text-slate-950 dark:text-white">{group.title}</h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{group.subtitle}</p>
                      </div>
                      <div className={`grid grid-cols-1 gap-4 ${group.key === "core" ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
                        {visibleCards.filter((card) => card.group === group.key).map((card) => {
                          const item = catalogMap.get(card.id)
                          const locked = (item?.planAllowed === false && !card.connected) || (card.id === "quickbooks" && !qbAllowed && !qbConnected)
                          const footer =
                            card.id === "quickbooks" ? translate("Standard & Premium")
                              : card.id === "sheets" ? translate("Every plan")
                              : card.id === "booking_ai" || card.id === "support_ai" ? translate("Client AI")
                              : card.id === "gusto" ? translate("Payroll")
                              : card.id === "xero" ? translate("Accounting")
                              : card.id === "google_calendar" ? translate("Two-way sync")
                              : card.id === "airbnb" ? translate("Airbnb mark")
                              : card.id === "vacation_rental_calendar" ? "ICAL"
                              : card.id === "guesty" ? translate("Vacation rentals")
                              : card.id === "zapier" ? translate("Automation")
                              : translate("Core tools")
                          const wide = group.key !== "core"
                          return (
                            <article
                              key={card.id}
                              onMouseMove={spotlightMove}
                              className={`tool-card premium-card spotlight-card flex flex-col justify-between gap-5 rounded-2xl border border-slate-200/90 bg-white p-5 dark:border-white/[0.09] dark:bg-[#0C111D] ${locked ? "opacity-90" : ""}`}
                            >
                              {wide ? (
                                <div className="flex items-start gap-3.5">
                                  <div className="relative">
                                    <ProviderMark provider={card.id} />
                                    {locked ? (
                                      <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-950 text-amber-300 ring-2 ring-white dark:ring-[#0C111D]">
                                        <Lock size={10} strokeWidth={2.5} />
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h3 className="text-sm font-bold text-slate-950 dark:text-white">{translate(card.name)}</h3>
                                      <ConnBadge on={card.connected} pending={card.pending} />
                                    </div>
                                    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">{translate(card.description)}</p>
                                    {connMap.get(card.id)?.lastError ? (
                                      <p className="text-xs font-medium text-rose-600">{connMap.get(card.id)?.lastError}</p>
                                    ) : null}
                                  </div>
                                </div>
                              ) : (
                                <div className="space-y-4">
                                  <div className="flex items-start justify-between">
                                    <div className="relative">
                                      <ProviderMark provider={card.id} />
                                      {locked ? (
                                        <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-950 text-amber-300 ring-2 ring-white dark:ring-[#0C111D]">
                                          <Lock size={10} strokeWidth={2.5} />
                                        </span>
                                      ) : null}
                                    </div>
                                    <ConnBadge on={card.connected} pending={card.pending} />
                                  </div>
                                  <div>
                                    <h3 className="text-sm font-bold text-slate-950 dark:text-white">{translate(card.name)}</h3>
                                    <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{translate(card.description)}</p>
                                  </div>
                                </div>
                              )}
                              <div className="flex items-center justify-between border-t border-slate-100 pt-3 dark:border-white/[0.06]">
                                <span className={`text-[10px] font-semibold text-slate-400 ${card.id === "vacation_rental_calendar" ? "rounded bg-[#00A3FF]/10 px-2 py-0.5 font-mono font-bold text-[#00A3FF]" : card.id === "guesty" ? "rounded bg-[#635BFF]/10 px-2 py-0.5 text-[#635BFF]" : card.id === "airbnb" ? "rounded bg-[#FF5A5F]/10 px-2 py-0.5 text-[#FF5A5F]" : "uppercase tracking-wider"}`}>
                                  {footer}
                                </span>
                                {renderActions(card)}
                              </div>
                            </article>
                          )
                        })}
                      </div>

                      {group.key === "core" && reviewVisible ? (
                        <article onMouseMove={spotlightMove} className="tool-card premium-card spotlight-card rounded-2xl border border-slate-200/90 bg-white p-5 dark:border-white/[0.09] dark:bg-[#0C111D] sm:p-6">
                          <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 dark:border-white/[0.07] sm:flex-row sm:items-center">
                            <div>
                              <div className="flex items-center gap-2.5">
                                <h3 className="text-sm font-bold text-slate-950 dark:text-white">{translate("Google review requests")}</h3>
                                {sheetsConnected ? (
                                  <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{translate("Sheet connected")}</span>
                                ) : null}
                              </div>
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{translate("After a verified job, we send the client your Google review link.")}</p>
                            </div>
                            <div className="flex items-center gap-4 text-[11px] font-semibold">
                              <a href="https://business.google.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-900 hover:underline dark:text-amber-400">{translate("Open Google Business Profile")} ↗</a>
                              <a href="https://support.google.com/business/answer/16816815?hl=en" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-slate-500 hover:underline dark:text-slate-400">{translate("Google’s step-by-step guide")} ↗</a>
                            </div>
                          </div>
                          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
                            {[
                              translate("On a computer, open your Google Business Profile."),
                              translate("Click Read reviews, then Get more reviews."),
                              translate("Copy the review link and paste it below."),
                            ].map((step, index) => (
                              <div key={step} className="rounded-xl border border-slate-200/60 bg-slate-50 p-3.5 dark:border-white/[0.05] dark:bg-[#121A2B]/70">
                                <span className="font-mono text-[10px] font-bold text-amber-600 dark:text-amber-400">STEP {String(index + 1).padStart(2, "0")}</span>
                                <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">{step}</p>
                              </div>
                            ))}
                          </div>
                          <div className="mt-4 flex flex-col items-stretch gap-2.5 sm:flex-row sm:items-center">
                            <input
                              value={reviewUrl}
                              onChange={(e) => setReviewUrl(e.target.value)}
                              placeholder="https://g.page/r/..."
                              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40 dark:border-white/10 dark:bg-[#121A2B] dark:text-white"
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
                              className="rounded-xl bg-slate-950 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-100"
                            >
                              {savingReview ? translate("Saving…") : translate("Save review link")}
                            </button>
                          </div>
                        </article>
                      ) : null}
                    </div>
                  ) : null
                )}

                {visibleCards.length === 0 && !reviewVisible ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-12 text-center dark:border-white/15 dark:bg-[#0C111D]/60">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{translate("No matching integrations found")}</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{translate("Try clearing your search or disabling Connected only.")}</p>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </section>

        {connectItem ? (
          <>
            <div className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-sm" onClick={() => { setConnectItem(null); setConnectError("") }} />
            <aside className="fixed right-0 top-0 z-50 flex h-full w-full max-w-md translate-x-0 flex-col justify-between border-l border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#0C111D]">
              <div className="space-y-5 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="rounded-md bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">{translate("Configuration")}</span>
                  <button type="button" onClick={() => { setConnectItem(null); setConnectError("") }} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white">✕</button>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-950 dark:text-white">{translate(connectItem.name)}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">{translate(connectItem.description)}</p>
                </div>
                {connectError ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">{connectError}</p> : null}
                {(connectItem.setupSteps || []).length ? (
                  <ol className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50 p-4 text-xs text-slate-600 dark:border-white/[0.07] dark:bg-[#121A2B] dark:text-slate-300">
                    {(connectItem.setupSteps || []).map((step, index) => (
                      <li key={step} className="flex gap-2">
                        <span className="font-mono text-[10px] font-bold text-amber-600">{String(index + 1).padStart(2, "0")}</span>
                        <span>{translate(step)}</span>
                      </li>
                    ))}
                  </ol>
                ) : null}
                {connectItem.provider === "zapier" ? (
                  <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50 p-4 dark:border-white/[0.07] dark:bg-[#121A2B]">
                    <div className="flex items-center gap-2">
                      <img src="/integrations/zapier.svg" alt="Zapier" className="h-5 w-auto" />
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{translate("Zapier")}</p>
                    </div>
                    <p className="text-xs text-slate-500">{translate("Accept the invite, create a Zap, choose TidyFlow, then sign in and tap Allow. Zapier stays pending until that Allow step finishes.")}</p>
                    {zapierInviteUrl ? (
                      <a href={zapierInviteUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-slate-900 hover:underline dark:text-amber-400">
                        {translate("Open Zapier")} <ExternalLink size={12} />
                      </a>
                    ) : null}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(connectItem.fields || []).map((field) => (
                      <label key={field.key} className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                        {field.label}
                        <input
                          type={field.secret ? "password" : "text"}
                          value={secretDraft[field.key] || ""}
                          placeholder={field.placeholder}
                          onChange={(e) => setSecretDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-white/10 dark:bg-[#0C111D] dark:text-white"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4 dark:border-white/10">
                <button type="button" className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10" onClick={() => { setConnectItem(null); setConnectError("") }}>{translate("Cancel")}</button>
                {connectItem.provider === "zapier" ? (
                  <button type="button" disabled={savingProvider === "zapier"} className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50" onClick={() => void startZapierOnboarding()}>
                    {translate("Continue to Zapier")}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={savingProvider === connectItem.provider}
                    className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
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
                    {translate("Save and sync")}
                  </button>
                )}
              </div>
            </aside>
          </>
        ) : null}
      </div>
    </AdminLayout>
  )
}
