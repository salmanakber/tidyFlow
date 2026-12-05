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
  OpsFilterChips,
  OpsEmpty,
} from "@/components/ops/OpsChrome"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import {
  Building2,
  Calendar,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  MessageSquare,
  Sheet,
  Sparkles,
  Wallet,
  X,
  ShieldCheck,
  AlertTriangle,
} from "lucide-react"
import SupportAutoReplyStudio from "@/components/ops/SupportAutoReplyStudio"

type CatalogItem = {
  provider: string
  category: string
  name: string
  description: string
  fields: Array<{
    key: string
    label: string
    secret?: boolean
    placeholder?: string
    help?: string
  }>
  premiumOnly?: boolean
  setupSteps?: string[]
  docsUrl?: string | null
  webhookPath?: string | null
  webhookUrl?: string | null
  requiresPlatformAi?: boolean
  planGate?: string | null
  planAllowed?: boolean
  oauth?: boolean
  oauthAvailable?: boolean
}

type Connection = {
  provider: string
  category: string
  label: string
  status: string
  enabled?: boolean
  connectedAt?: string | null
  lastSyncAt?: string | null
  lastError?: string | null
  hasSecrets?: boolean
}

type Prerequisites = {
  aiReady: boolean
  aiEnabled: boolean
  hasProviderKeys: boolean
  aiAdminPath: string
  twilioWebhookUrl: string
}

const CATEGORY_META: Record<
  string,
  { label: string; icon: typeof Building2; blurb: string }
> = {
  pms: {
    label: "Property managers",
    icon: Building2,
    blurb: "Import listings and turnovers from your PMS",
  },
  messaging: {
    label: "Messaging",
    icon: MessageSquare,
    blurb: "Reach clients and cleaners where they already reply",
  },
  accounting: {
    label: "Accounting",
    icon: Wallet,
    blurb: "Keep invoices and payroll in sync with your ledger",
  },
  calendar: {
    label: "Calendars",
    icon: Calendar,
    blurb: "Push assignments into Google Calendar or Outlook",
  },
  access: {
    label: "Door & locks",
    icon: KeyRound,
    blurb: "Issue temporary access codes per job",
  },
  ai: {
    label: "Client AI",
    icon: Sparkles,
    blurb: "Booking assistant and support auto-replies",
  },
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="rounded-xl border border-control-border bg-slate-50/90 p-3 dark:border-navy-800 dark:bg-navy-950/50">
      <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
      <div className="flex items-start gap-2">
        <code className="flex-1 break-all font-mono text-[11px] leading-relaxed text-navy-900 dark:text-slate-200">
          {value}
        </code>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            } catch {
              /* ignore */
            }
          }}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-control-border bg-white px-2.5 text-[11px] font-bold text-navy-900 dark:border-navy-700 dark:bg-navy-900 dark:text-white"
        >
          {copied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  )
}

export default function IntegrationsPage() {
  const { href: wsHref, isCompanyWorkspace } = useCompanyWorkspace()
  const [catalog, setCatalog] = useState<CatalogItem[]>([])
  const [connections, setConnections] = useState<Connection[]>([])
  const [prereq, setPrereq] = useState<Prerequisites | null>(null)
  const [qb, setQb] = useState<any>(null)
  const [sheets, setSheets] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [category, setCategory] = useState("all")
  const [active, setActive] = useState<CatalogItem | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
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
        setPrereq(hub.data.data.prerequisites || null)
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
  }, [load])

  const filtered = useMemo(
    () => (category === "all" ? catalog : catalog.filter((c) => c.category === category)),
    [catalog, category]
  )

  const connectedCount =
    connections.filter((c) => c.status === "connected").length +
    (qb?.connected || qb?.isConnected || qb?.realmId ? 1 : 0) +
    (sheets?.connected || sheets?.connection ? 1 : 0)

  const openConnect = (item: CatalogItem) => {
    setActive(item)
    const init: Record<string, string> = {}
    item.fields.forEach((f) => {
      init[f.key] = ""
    })
    setForm(init)
  }

  const saveConnection = async (
    action: "connect" | "disconnect" | "test_sync" | "enable" | "disable" | "oauth_start" | "sync",
    item?: CatalogItem
  ) => {
    const target = item || active
    if (!target) return
    setSaving(true)
    setError("")
    try {
      const res = await axios.post(
        "/api/integrations/connections",
        {
          provider: target.provider,
          action,
          secrets: action === "connect" ? form : undefined,
          redirect:
            action === "oauth_start"
              ? `${window.location.origin}${window.location.pathname}`
              : undefined,
        },
        { headers: authHeaders() }
      )
      if (!res.data?.success) throw new Error(res.data?.message || "Failed")
      if (action === "oauth_start" && res.data?.data?.url) {
        window.location.href = res.data.data.url
        return
      }
      setToast(res.data.message || "Saved")
      if (action === "connect" || action === "disconnect" || action === "enable" || action === "disable") {
        setActive(null)
      }
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || e.message || "Failed")
    } finally {
      setSaving(false)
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
  const twilioConnected = connMap.get("twilio_sms")?.status === "connected"
  const supportAiOn = connMap.get("support_ai")?.status === "connected"

  return (
    <AdminLayout>
      <div className="space-y-6 pb-12">
        <OpsPageHeader
          eyebrow="Company workspace"
          title="Integrations"
          subtitle="Credentials are encrypted at rest. Connect once — cleaners and clients get the live experience."
          actions={<OpsRefreshButton onClick={load} loading={loading} />}
        />
        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        {/* Prerequisites — configuration that must exist before AI / SMS features work */}
        <section className="overflow-hidden rounded-2xl border border-navy-900/10 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white shadow-lg dark:border-amber-900/30">
          <div className="grid gap-0 lg:grid-cols-[1.2fr_1fr]">
            <div className="space-y-4 p-6 sm:p-7">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-amber-400">
                Configuration checklist
              </p>
              <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">
                Keys & webhooks required for live features
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-slate-300">
                PMS, locks, messaging, and calendars use the credentials you enter below. Booking AI,
                Support AI, Copilot, and staffing insights also need platform TidyFlow AI keys.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {isCompanyWorkspace ? (
                  <button
                    type="button"
                    onClick={() => setCategory("ai")}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-500 px-4 text-xs font-bold text-navy-950 hover:bg-amber-400"
                  >
                    <Sparkles size={14} />
                    Enable Client AI features
                  </button>
                ) : (
                  <Link
                    href={prereq?.aiAdminPath || "/admin/ai"}
                    className="inline-flex h-10 items-center gap-2 rounded-lg bg-amber-500 px-4 text-xs font-bold text-navy-950 hover:bg-amber-400"
                  >
                    <Sparkles size={14} />
                    Open TidyFlow AI keys
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setCategory("messaging")}
                  className="inline-flex h-10 items-center gap-2 rounded-lg border border-white/20 bg-white/5 px-4 text-xs font-bold text-white hover:bg-white/10"
                >
                  <MessageSquare size={14} />
                  Configure Twilio / WhatsApp
                </button>
              </div>
            </div>
            <div className="space-y-3 border-t border-white/10 bg-black/20 p-6 sm:p-7 lg:border-l lg:border-t-0">
              <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
                {prereq?.aiReady ? (
                  <ShieldCheck className="mt-0.5 shrink-0 text-emerald-400" size={18} />
                ) : (
                  <AlertTriangle className="mt-0.5 shrink-0 text-amber-400" size={18} />
                )}
                <div>
                  <p className="text-sm font-bold">TidyFlow AI</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-300">
                    {prereq?.aiReady
                      ? "Provider keys detected — Booking AI, Support AI, Copilot, and staffing insights can run."
                      : isCompanyWorkspace
                        ? "Platform AI keys are not ready yet. Ask your TidyFlow admin to add Groq / Google / OpenAI under Platform → TidyFlow AI."
                        : "Add Groq / Google / OpenAI keys under Admin → TidyFlow AI, then enable AI."}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/5 p-3.5">
                {twilioConnected ? (
                  <ShieldCheck className="mt-0.5 shrink-0 text-emerald-400" size={18} />
                ) : (
                  <KeyRound className="mt-0.5 shrink-0 text-slate-400" size={18} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">Twilio inbound webhook</p>
                  <p className="mt-0.5 text-xs text-slate-300">
                    Required for Support AI auto-replies on inbound SMS.
                  </p>
                  {prereq?.twilioWebhookUrl ? (
                    <div className="mt-2">
                      <CopyField label="Webhook URL (HTTP POST)" value={prereq.twilioWebhookUrl} />
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Connected</p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
              {connectedCount}
            </p>
          </OpsCard>
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Catalog</p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
              {catalog.length + 2}
            </p>
          </OpsCard>
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">AI stack</p>
            <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
              {prereq?.aiReady ? "Ready" : "Needs keys"}
            </p>
          </OpsCard>
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Sheets</p>
            <p className="mt-1 text-sm font-bold text-navy-900 dark:text-white">
              {sheetsConnected ? "Live" : "Not connected"}
            </p>
          </OpsCard>
        </div>

        <OpsCard>
          <OpsFilterChips
            value={category}
            onChange={setCategory}
            options={[
              { id: "all", label: "All" },
              { id: "pms", label: "PMS" },
              { id: "messaging", label: "Messaging" },
              { id: "accounting", label: "Accounting" },
              { id: "calendar", label: "Calendar" },
              { id: "access", label: "Locks" },
              { id: "ai", label: "Client AI" },
            ]}
          />
        </OpsCard>

        {(category === "all" || category === "ai") && supportAiOn ? <SupportAutoReplyStudio /> : null}

        {(category === "all" || category === "accounting") && (
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Built-in accounting & sheets
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              <OpsCard>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#2CA01C]/10 font-black text-[#2CA01C]">
                      QB
                    </div>
                    <div>
                      <h3 className="font-bold text-navy-900 dark:text-white">QuickBooks Online</h3>
                      <p className="mt-1 text-sm text-slate-500">
                        OAuth connect — sync payroll vendors and client invoices.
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

              <OpsCard>
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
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
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading catalog…</div>
        ) : filtered.length === 0 ? (
          <OpsEmpty message="No integrations in this category" />
        ) : (
          Object.entries(
            filtered.reduce<Record<string, CatalogItem[]>>((acc, item) => {
              ;(acc[item.category] ||= []).push(item)
              return acc
            }, {})
          ).map(([cat, items]) => {
            const meta = CATEGORY_META[cat] || {
              label: cat,
              icon: Building2,
              blurb: "",
            }
            const Icon = meta.icon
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
                    const connected = conn?.status === "connected"
                    const disabled = conn?.status === "disabled"
                    const configured = connected || disabled || !!conn?.hasSecrets
                    const planBlocked = item.planAllowed === false
                    return (
                      <OpsCard key={item.provider} className="transition hover:border-amber-500/40">
                        <div className="flex flex-col gap-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="font-bold text-navy-900 dark:text-white">{item.name}</h3>
                                {item.premiumOnly ? (
                                  <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                    Premium
                                  </span>
                                ) : null}
                                {planBlocked ? (
                                  <span className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose-700">
                                    Plan locked
                                  </span>
                                ) : null}
                                {item.requiresPlatformAi ? (
                                  <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                                    Needs AI keys
                                  </span>
                                ) : null}
                              </div>
                              <p className="mt-1 text-sm leading-relaxed text-slate-500">
                                {item.description}
                              </p>
                              {planBlocked ? (
                                <p className="mt-2 text-xs text-rose-600">
                                  Not included on your current plan. Enable it under Subscription Plans
                                  (platform) or upgrade.
                                </p>
                              ) : null}
                            </div>
                            <OpsBadge
                              status={
                                connected
                                  ? "active"
                                  : disabled
                                    ? "inactive"
                                    : conn?.status === "error"
                                      ? "failed"
                                      : "inactive"
                              }
                            />
                          </div>
                          {disabled ? (
                            <p className="text-xs font-semibold text-amber-700">
                              Disabled — credentials kept. Enable to resume sending.
                            </p>
                          ) : null}
                          {item.fields.length > 0 ? (
                            <p className="text-[11px] text-slate-400">
                              Requires: {item.fields.map((f) => f.label).join(" · ")}
                            </p>
                          ) : (
                            <p className="text-[11px] text-slate-400">
                              No third-party keys — uses TidyFlow AI configuration
                            </p>
                          )}
                          {conn?.lastError ? (
                            <p className="text-xs text-red-600">{conn.lastError}</p>
                          ) : null}
                          {conn?.lastSyncAt ? (
                            <p className="font-mono text-[10px] text-slate-400">
                              LAST SYNC {new Date(conn.lastSyncAt).toLocaleString()}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={planBlocked && !configured}
                              onClick={() => openConnect(item)}
                              className="inline-flex h-9 items-center rounded-lg bg-navy-900 px-3 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-40"
                            >
                              {configured ? "Manage credentials" : "Configure & connect"}
                            </button>
                            {item.oauth && item.oauthAvailable ? (
                              <button
                                type="button"
                                disabled={planBlocked || saving}
                                onClick={() => void saveConnection("oauth_start", item)}
                                className="inline-flex h-9 items-center rounded-lg border border-control-border px-3 text-xs font-bold text-slate-700 dark:border-navy-700 dark:text-slate-200"
                              >
                                Connect with OAuth
                              </button>
                            ) : null}
                            {configured ? (
                              <button
                                type="button"
                                disabled={planBlocked || saving}
                                onClick={() =>
                                  void saveConnection(connected ? "disable" : "enable", item)
                                }
                                className="inline-flex h-9 items-center rounded-lg border border-control-border px-3 text-xs font-bold text-slate-700 dark:border-navy-700 dark:text-slate-200"
                              >
                                {connected ? "Disable" : "Enable"}
                              </button>
                            ) : null}
                            {item.docsUrl ? (
                              <a
                                href={item.docsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-control-border px-3 text-xs font-bold text-slate-700 dark:border-navy-700 dark:text-slate-200"
                              >
                                <ExternalLink size={12} />
                                Docs
                              </a>
                            ) : null}
                            {configured ? (
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => void saveConnection("sync", item)}
                                className="inline-flex h-9 items-center rounded-lg border border-control-border px-3 text-xs font-bold text-slate-700 dark:border-navy-700 dark:text-slate-200"
                              >
                                Sync / Test
                              </button>
                            ) : null}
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

      {active && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-control-border bg-white shadow-2xl dark:border-amber-900/40 dark:bg-control-darkCard">
            <div className="sticky top-0 z-10 flex items-start justify-between border-b border-control-border bg-white/95 px-5 py-4 backdrop-blur dark:border-navy-800 dark:bg-control-darkCard/95">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-700">
                  {active.category} · configure
                </p>
                <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">{active.name}</h2>
                <p className="mt-1 text-sm text-slate-500">{active.description}</p>
              </div>
              <button type="button" onClick={() => setActive(null)} className="rounded-md p-1 text-slate-400 hover:bg-slate-100">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-5 p-5">
              {active.requiresPlatformAi && !prereq?.aiReady ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
                  {isCompanyWorkspace ? (
                    <>
                      Platform AI keys are not ready yet. Ask your TidyFlow platform admin to configure
                      Groq / Google / OpenAI under <strong>TidyFlow AI</strong> before enabling this in
                      production.
                    </>
                  ) : (
                    <>
                      Platform AI keys are not ready yet. Configure them under{" "}
                      <Link href="/admin/ai" className="font-bold underline">
                        TidyFlow AI
                      </Link>{" "}
                      before enabling this feature in production.
                    </>
                  )}
                </div>
              ) : null}

              {(active.setupSteps || []).length > 0 ? (
                <div className="rounded-xl border border-control-border bg-slate-50/80 p-4 dark:border-navy-800 dark:bg-navy-950/40">
                  <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Setup
                  </p>
                  <ol className="list-decimal space-y-2 pl-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {active.setupSteps!.map((step) => (
                      <li key={step}>{step}</li>
                    ))}
                  </ol>
                  {active.docsUrl ? (
                    <a
                      href={active.docsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 hover:underline"
                    >
                      <ExternalLink size={12} />
                      Provider documentation
                    </a>
                  ) : null}
                </div>
              ) : null}

              {active.webhookUrl ? (
                <CopyField label="Inbound webhook URL" value={active.webhookUrl} />
              ) : null}

              {active.fields.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Enable this for your company. No third-party API keys are stored here — it uses your
                  existing TidyFlow AI configuration.
                </p>
              ) : (
                <div className="space-y-4">
                  {active.fields.map((field) => (
                    <label key={field.key} className="block space-y-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {field.label}
                      </span>
                      <input
                        type={field.secret ? "password" : "text"}
                        value={form[field.key] || ""}
                        placeholder={
                          field.secret && connMap.get(active.provider)?.hasSecrets
                            ? "•••• saved — enter to replace"
                            : field.placeholder || ""
                        }
                        onChange={(e) => setForm((f) => ({ ...f, [field.key]: e.target.value }))}
                        className="h-11 w-full rounded-xl border border-control-border px-3 text-sm outline-none ring-amber-500/30 focus:ring-2 dark:border-navy-700 dark:bg-navy-950"
                        autoComplete="off"
                      />
                      {field.help ? (
                        <span className="block text-[11px] text-slate-400">{field.help}</span>
                      ) : null}
                    </label>
                  ))}
                </div>
              )}

              {active.planAllowed === false ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                  This channel is locked on your current plan. A platform admin can turn on{" "}
                  <strong>{active.planGate === "whatsappEnabled" ? "WhatsApp" : "Twilio SMS"}</strong>{" "}
                  under Subscription Plans, or the company can upgrade.
                </div>
              ) : null}

              <div className="flex flex-wrap gap-2 border-t border-control-border pt-4 dark:border-navy-800">
                {active.oauth && active.oauthAvailable ? (
                  <button
                    type="button"
                    disabled={saving || active.planAllowed === false}
                    onClick={() => void saveConnection("oauth_start")}
                    className="h-11 w-full rounded-xl border border-navy-900 bg-navy-900 text-sm font-bold text-amber-300 disabled:opacity-50"
                  >
                    Connect with OAuth
                  </button>
                ) : null}
                {connMap.get(active.provider)?.status === "connected" ||
                connMap.get(active.provider)?.status === "disabled" ||
                connMap.get(active.provider)?.hasSecrets ? (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void saveConnection("disconnect")}
                      className="h-11 flex-1 rounded-xl border border-red-200 text-sm font-bold text-red-600"
                    >
                      Remove credentials
                    </button>
                    <button
                      type="button"
                      disabled={saving || active.planAllowed === false}
                      onClick={() => void saveConnection("connect")}
                      className="h-11 flex-1 rounded-xl bg-amber-600 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                    >
                      {saving ? "Saving…" : "Update credentials"}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={saving || active.planAllowed === false}
                    onClick={() => void saveConnection("connect")}
                    className="h-11 w-full rounded-xl bg-amber-600 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {saving ? "Connecting…" : active.fields.length ? "Save & connect" : "Enable"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </AdminLayout>
  )
}
