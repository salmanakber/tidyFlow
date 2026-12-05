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
  Loader2,
  MessageSquare,
  Sheet,
  Sparkles,
} from "lucide-react"
import SupportAutoReplyStudio from "@/components/ops/SupportAutoReplyStudio"

type CatalogItem = {
  provider: string
  category: string
  name: string
  description: string
  setupSteps?: string[]
  premiumOnly?: boolean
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

  const enabledCount = connections.filter((c) => c.status === "connected").length

  return (
    <AdminLayout>
      <div className="space-y-6 pb-12">
        <OpsPageHeader
          eyebrow="Company workspace"
          title="Integrations"
          subtitle="Turn plan features on or off for your company. Messaging and AI run on the platform — no API keys to enter."
          actions={<OpsRefreshButton onClick={load} loading={loading} />}
        />
        {toast && <OpsFlash ok text={toast} onClose={() => setToast("")} />}
        {error && <OpsFlash ok={false} text={error} onClose={() => setError("")} />}

        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">On</p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
              {enabledCount}
            </p>
          </OpsCard>
          <OpsCard>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Available
            </p>
            <p className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
              {catalog.length}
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
            Accounting & sheets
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

        {supportAiOn ? <SupportAutoReplyStudio /> : null}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-400">Loading…</div>
        ) : catalog.length === 0 ? (
          <OpsEmpty message="No plan features to manage right now." />
        ) : (
          Object.entries(grouped).map(([cat, items]) => {
            const meta = CATEGORY_META[cat] || { label: cat, blurb: "" }
            const Icon = cat === "ai" ? Sparkles : MessageSquare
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
                    return (
                      <OpsCard key={item.provider}>
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-bold text-navy-900 dark:text-white">{item.name}</h3>
                              {item.premiumOnly ? (
                                <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                                  Premium
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-1 text-sm leading-relaxed text-slate-500">
                              {item.description}
                            </p>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-2">
                            <OpsBadge status={on ? "active" : "inactive"} />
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
                              {busy ? <Loader2 size={14} className="animate-spin" /> : on ? "Turn off" : "Turn on"}
                            </button>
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
