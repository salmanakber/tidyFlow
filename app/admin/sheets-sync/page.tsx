"use client"

/**
 * Owner/Manager Google Sheets control center — premium desktop UX
 */
import { useEffect, useMemo, useState } from "react"
import {
  SHEET_REALTIME_EVENTS,
  useCompanyRealtimeRefresh,
  useInterval,
  useOpsRealtime,
} from "@/hooks/useOpsRealtime"
import Link from "next/link"
import axios from "axios"
import AdminLayout from "@/components/AdminLayout"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import {
  CheckCircle2,
  XCircle,
  Copy,
  RefreshCw,
  Unplug,
  Link2,
  Sheet,
  Loader2,
  ExternalLink,
  Sparkles,
  ShieldCheck,
  ArrowRight,
  Zap,
} from "lucide-react"
import { formatDate } from "@/lib/admin-session"
import PlanUpgradeLock from "@/components/ops/PlanUpgradeLock"
import { tx, useTx } from "@/i18n/useTx"
import { IntegrationMark, PageConnectedTools } from "@/components/ops/IntegrationMarks"

function authHeaders() {
  const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
  return { Authorization: `Bearer ${token}` }
}

function companyId() {
  const id = localStorage.getItem("selectedCompanyId")
  return id ? parseInt(id, 10) : null
}

export default function SheetsSyncPage() {
  const tx = useTx()
  const { href: wsHref } = useCompanyWorkspace()
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [connected, setConnected] = useState(false)
  const [connection, setConnection] = useState<any>(null); const [serviceAccountEmail, setServiceAccountEmail] = useState(""); const [configured, setConfigured] = useState(true); const [template, setTemplate] = useState<any>(null)
  const [watchLive, setWatchLive] = useState(false)
  const [planBlocked, setPlanBlocked] = useState(false)
  const [showConnectPopup, setShowConnectPopup] = useState(false)
  const [celebrate, setCelebrate] = useState(false)

  const [sheetUrl, setSheetUrl] = useState("")
  const [verifyData, setVerifyData] = useState<any>(null); const [propertiesTab, setPropertiesTab] = useState(""); const [tasksTab, setTasksTab] = useState(""); const [lastSyncResult, setLastSyncResult] = useState<any>(null)

  const load = async (silent = false) => {
    try {
      if (!silent) setLoading(true)
      setError("")
      try {
        const plan = await axios.get("/api/subscription/status", { headers: authHeaders() })
        const features =
          plan.data?.data?.features ||
          plan.data?.data?.plan?.features ||
          plan.data?.data?.subscription?.features
        if (features && features.googleSheets === false) setPlanBlocked(true)
        else setPlanBlocked(false)
      } catch {
        /* ignore */
      }

      const res = await axios.get("/api/company/google-sheet", { headers: authHeaders() })
      if (res.data?.success) {
        const d = res.data.data
        setConnected(!!d.connected)
        setConnection(d.connection || null)
        setServiceAccountEmail(d.serviceAccountEmail || "")
        setConfigured(d.configured !== false)
        setTemplate(d.template || null)
        setWatchLive(!!d.realtime?.watchLive)
      } else {
        setError(res.data?.message || tx("Failed to load sheet status"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Failed to load Google Sheets status"))
    } finally {
      if (!silent) setLoading(false)
    }
  }

  const { status: liveStatus } = useOpsRealtime((eventName) => {
    if (!eventName || eventName === "realtime" || SHEET_REALTIME_EVENTS.includes(eventName as any)) {
      void load(true)
    }
  }, true)

  useCompanyRealtimeRefresh(() => {
    void load(true)
  })
  useInterval(() => {
    void load(true)
  }, 20000)

  useEffect(() => {
    void load()
  }, [])

  useEffect(() => {
    if (!toast && !error) return
    const t = window.setTimeout(() => {
      setToast("")
      setError("")
    }, 4200)
    return () => window.clearTimeout(t)
  }, [toast, error])

  const tabs = useMemo(() => {
    const sheets = verifyData?.sheets || verifyData?.tabs || []
    return Array.isArray(sheets)
      ? sheets.map((s: any) => (typeof s === "string" ? s : s.title || s.name))
      : []
  }, [verifyData])

  const copyEmail = async () => {
    if (!serviceAccountEmail) return
    try {
      await navigator.clipboard.writeText(serviceAccountEmail)
      setToast(tx("Service account email copied"))
    } catch {
      setError(tx("Could not copy to clipboard"))
    }
  }

  const verify = async () => {
    if (!sheetUrl.trim()) {
      setError(tx("Paste your Google Sheet URL first"))
      return
    }
    try {
      setWorking(true)
      setError("")
      const res = await axios.post(
        "/api/company/google-sheet/verify",
        { sheetUrl: sheetUrl.trim() },
        { headers: authHeaders() }
      )
      if (res.data?.success) {
        const d = res.data.data
        setVerifyData(d)
        setPropertiesTab(d.propertiesTab || template?.propertiesTab || tx("Properties"))
        setTasksTab(d.tasksTab || template?.tasksTab || tx("Tasks"))
        setToast(tx("Sheet verified — choose your tabs"))
      } else {
        setError(res.data?.message || tx("Verification failed"))
      }
    } catch (e: any) {
      setError(
        e.response?.data?.message ||
          tx("Verification failed — share the sheet with the service account")
      )
    } finally {
      setWorking(false)
    }
  }

  const connect = async () => {
    const cid = companyId()
    if (!cid) {
      setError(tx("No company selected"))
      return
    }
    if (!sheetUrl.trim() || !propertiesTab || !tasksTab) {
      setError(tx("Sheet URL, Properties tab, and Tasks tab are required"))
      return
    }
    try {
      setWorking(true)
      setError("")
      const match = sheetUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)
      const spreadsheetId = match?.[1] || verifyData?.spreadsheetId
      const res = await axios.post(
        `/api/companies/${cid}/task-sheet/sync`,
        {
          templateMode: true,
          spreadsheetId,
          sheetUrl: sheetUrl.trim(),
          propertiesTab,
          tasksTab,
        },
        { headers: authHeaders() }
      )
      if (res.data?.success) {
        setLastSyncResult(res.data.data?.importResult || res.data.data)
        setShowConnectPopup(false)
        setCelebrate(true)
        setToast(res.data.message || tx("Master sheet connected"))
        setVerifyData(null)
        await load()
        window.setTimeout(() => setCelebrate(false), 3200)
      } else {
        setError(res.data?.message || tx("Connect failed"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Connect failed"))
    } finally {
      setWorking(false)
    }
  }

  const syncNow = async () => {
    try {
      setWorking(true)
      setError("")
      const cid = companyId()
      let res
      if (cid) {
        res = await axios.post(
          `/api/companies/${cid}/task-sheet/sync`,
          { syncOnly: true },
          { headers: authHeaders() }
        )
      } else {
        res = await axios.post("/api/company/google-sheet/sync", {}, { headers: authHeaders() })
      }
      if (res.data?.success) {
        setLastSyncResult(res.data.data?.importResult || res.data.data)
        setToast(tx("Sync completed"))
        await load()
      } else {
        setError(res.data?.message || tx("Sync failed"))
      }
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Sync failed"))
    } finally {
      setWorking(false)
    }
  }

  const disconnect = async () => {
    if (!confirm(tx("Disconnect this Google Sheet from your company?"))) return
    try {
      setWorking(true)
      await axios.delete("/api/company/google-sheet", { headers: authHeaders() })
      setToast(tx("Google Sheet disconnected"))
      setLastSyncResult(null)
      setConnection(null)
      setConnected(false)
      await load()
    } catch (e: any) {
      setError(e.response?.data?.message || tx("Disconnect failed"))
    } finally {
      setWorking(false)
    }
  }

  const openSheet = () => {
    const url =
      connection?.spreadsheetUrl ||
      connection?.sheetUrl ||
      connection?.googleSheetUrl ||
      sheetUrl ||
      (connection?.spreadsheetId
        ? `https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}/edit`
        : "")
    if (url) window.open(url, "_blank", "noopener,noreferrer")
    else setError(tx("No spreadsheet URL on this connection — reconfigure the sheet link."))
  }

  const beginConnect = () => {
    if (planBlocked) return
    setShowConnectPopup(true)
  }

  const syncMetrics = useMemo(() => {
    if (!lastSyncResult || typeof lastSyncResult !== "object") return []
    return Object.entries(lastSyncResult).filter(([, v]) => v == null || typeof v !== "object")
  }, [lastSyncResult])

  return (
    <AdminLayout>
      <div className="relative mx-auto max-w-5xl space-y-8 pb-16">
        <style>{`
          @keyframes sheetsHeroIn {
            from { opacity: 0; transform: translateY(12px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes sheetsPulse {
            0%, 100% { transform: scale(1); opacity: 0.55; }
            50% { transform: scale(1.08); opacity: 0.85; }
          }
          @keyframes sheetsGrid {
            from { opacity: 0; transform: translateY(8px); }
            to { opacity: 1; transform: translateY(0); }
          }
          @keyframes sheetsCelebrate {
            0% { opacity: 0; transform: scale(0.92) translateY(8px); }
            20% { opacity: 1; transform: scale(1.02) translateY(0); }
            100% { opacity: 0; transform: scale(1) translateY(-6px); }
          }
          @keyframes sheetsShimmer {
            0% { background-position: 0% 50%; }
            100% { background-position: 100% 50%; }
          }
        `}</style>

        {/* Hero */}
        <section
          className="relative overflow-hidden rounded-[28px] border border-emerald-900/10 bg-gradient-to-br from-[#0B3D2E] via-[#0F5C3A] to-[#163A2C] px-6 py-9 text-white shadow-[0_30px_80px_rgba(11,61,46,0.28)] sm:px-8"
          style={{ animation: "sheetsHeroIn 0.45s ease-out" }}
        >
          <div
            className="pointer-events-none absolute -right-10 top-0 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl"
            style={{ animation: "sheetsPulse 5s ease-in-out infinite" }}
          />
          <div className="pointer-events-none absolute -bottom-20 left-8 h-48 w-48 rounded-full bg-lime-300/10 blur-3xl" />
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                "linear-gradient(rgba(255,255,255,.5) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.5) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
            }}
          />

          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-xl">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-100 ring-1 ring-white/15">
                <Sheet size={12} />{tx("Spreadsheet sync")}</p>
              <h1 className="mt-3 flex items-center gap-3 text-3xl font-extrabold tracking-tight sm:text-4xl">
                <IntegrationMark provider="sheets" size="md" connected={connected} />
                {tx("Google Sheets")}
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-emerald-50/80">{tx("Keep properties and jobs in one shared workbook. Changes in TidyFlow and Google Sheets stay aligned in real time across web and mobile.")}</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold ring-1 ring-white/15">
                  <ShieldCheck size={13} className="text-emerald-200" />{tx("Secure service account")}</span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-semibold ring-1 ring-white/15">
                  <Zap size={13} className="text-amber-200" />
                  {connected
                    ? liveStatus === "live"
                      ? tx("Live two-way sync")
                      : tx("Auto-sync on")
                    : tx("Ready to connect")}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <PageConnectedTools scope="sheets" />
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading || working}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-xs font-bold text-white backdrop-blur hover:bg-white/15 disabled:opacity-50"
              >
                {loading ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                {tx("Refresh")}
              </button>
              {connected ? (
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  disabled={working || planBlocked}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-emerald-900 shadow-lg shadow-emerald-950/20 hover:bg-emerald-50 disabled:opacity-50"
                >
                  {working ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  {tx("Sync now")}
                </button>
              ) : planBlocked ? (
                <PlanUpgradeLock featureName="Google Sheets" billingHref={wsHref("billing")} />
              ) : (
                <button
                  type="button"
                  onClick={beginConnect}
                  disabled={!configured}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-amber-400 px-4 text-xs font-bold text-navy-950 shadow-lg shadow-amber-900/20 hover:bg-amber-300 disabled:opacity-50"
                >
                  <Link2 size={14} />{tx("Connect sheet")}</button>
              )}
            </div>
          </div>
        </section>

        {(toast || error) && (
          <div
            className={`rounded-2xl border px-4 py-3 text-sm font-semibold ${
              error
                ? "border-rose-200 bg-rose-50 text-rose-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
            style={{ animation: "sheetsGrid 0.28s ease-out" }}
          >
            {error || toast}
          </div>
        )}

        {celebrate && (
          <div
            className="pointer-events-none fixed inset-x-0 top-20 z-[70] flex justify-center px-4"
            style={{ animation: "sheetsCelebrate 3s ease-out forwards" }}
          >
            <div className="flex items-center gap-3 rounded-2xl border border-emerald-200/80 bg-white/95 px-5 py-3 shadow-[0_20px_60px_rgba(15,23,42,0.18)] backdrop-blur">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                <Sparkles size={18} />
              </span>
              <div>
                <p className="text-sm font-extrabold text-navy-900">{tx("Sheet connected")}</p>
                <p className="text-xs text-slate-500">{tx("Properties & tasks are ready to sync")}</p>
              </div>
            </div>
          </div>
        )}

        {/* KPIs */}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            {
              label: tx("Connection"),
              value: connected ? (liveStatus === "live" ? tx("Live") : tx("Polling")) : tx("Off"),
              hint: connected
                ? watchLive
                  ? tx("Drive watch + live sockets")
                  : tx("Auto-sync running")
                : tx("Not connected"),
              tone: connected ? "text-emerald-700" : "text-slate-500",
            },
            {
              label: tx("Properties tab"),
              value: connection?.propertiesTab || "—",
              hint: tx("Mapped tab"),
              tone: "text-navy-900 dark:text-white",
            },
            {
              label: tx("Tasks tab"),
              value: connection?.tasksTab || "—",
              hint: tx("Mapped tab"),
              tone: "text-navy-900 dark:text-white",
            },
            {
              label: tx("Last sync"),
              value: connection?.lastSyncedAt ? formatDate(connection.lastSyncedAt) : tx("Never"),
              hint: tx("Most recent run"),
              tone: "text-navy-900 dark:text-white",
            },
          ].map((k, i) => (
            <div
              key={k.label}
              className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_12px_40px_rgba(15,23,42,0.04)] dark:border-navy-800 dark:bg-control-darkCard"
              style={{ animation: `sheetsGrid 0.4s ease-out ${i * 0.06}s both` }}
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{k.label}</p>
              <p className={`mt-2 truncate text-lg font-extrabold ${k.tone}`}>{k.value}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">{k.hint}</p>
            </div>
          ))}
        </div>

        {/* Status card */}
        <section
          className="overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.05)] dark:border-navy-800 dark:bg-control-darkCard"
          style={{ animation: "sheetsGrid 0.4s ease-out 0.12s both" }}
        >
          <div className="h-1.5 w-full bg-[linear-gradient(90deg,#34A853,#FBBC05,#EA4335,#4285F4,#34A853)] bg-[length:200%_100%]"
            style={{ animation: "sheetsShimmer 8s linear infinite" }}
          />
          <div className="flex flex-col gap-5 p-6 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F9D58] text-white shadow-[0_12px_28px_rgba(15,157,88,0.35)]">
                <Sheet size={24} />
                <span
                  className={`absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full ring-2 ring-white ${
                    connected ? "bg-emerald-400" : "bg-slate-300"
                  }`}
                />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-navy-900 dark:text-white">{tx("Company master spreadsheet")}</h2>
                <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-slate-500">{tx("Edits in the sheet flow into jobs and properties automatically. You can keep working while the live channel stays on.")}</p>
                {connected ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-100">
                      <span className={`h-2 w-2 rounded-full ${liveStatus === "live" ? "bg-emerald-500" : "bg-amber-400"}`} />
                      {liveStatus === "live" ? tx("Socket live") : tx("Refreshing automatically")}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
                      {watchLive ? tx("Google watch active") : tx("Watch renewing")}
                    </span>
                  </div>
                ) : null}
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-xs font-bold ring-1 ring-slate-200/80 dark:bg-navy-950 dark:ring-navy-800">
                  {connected ? (
                    <>
                      <CheckCircle2 size={14} className="text-emerald-600" />
                      <span className="text-emerald-700">{tx("Connected")}</span>
                    </>
                  ) : (
                    <>
                      <XCircle size={14} className="text-slate-400" />
                      <span className="text-slate-500">{tx("Not connected")}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {connected ? (
                <>
                  <button
                    type="button"
                    onClick={openSheet}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-bold text-navy-900 hover:border-emerald-500 dark:border-navy-700 dark:text-white"
                  >
                    <ExternalLink size={14} />{tx("Open sheet")}</button>
                  <button
                    type="button"
                    onClick={() => {
                      setSheetUrl(
                        connection?.spreadsheetUrl ||
                          connection?.sheetUrl ||
                          (connection?.spreadsheetId
                            ? `https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}/edit`
                            : "")
                      )
                      setShowConnectPopup(true)
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 text-xs font-bold text-navy-900 hover:border-amber-500 dark:border-navy-700 dark:text-white"
                  >
                    <Link2 size={14} />{tx("Reconfigure")}</button>
                  <button
                    type="button"
                    onClick={() => void disconnect()}
                    disabled={working}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 text-xs font-bold text-rose-600 hover:bg-rose-50"
                  >
                    <Unplug size={14} />{tx("Disconnect")}</button>
                </>
              ) : planBlocked ? (
                <PlanUpgradeLock featureName="Google Sheets" billingHref={wsHref("billing")} />
              ) : (
                <button
                  type="button"
                  onClick={beginConnect}
                  disabled={!configured}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-50"
                >
                  <Link2 size={14} />{tx("Connect Google Sheet")}</button>
              )}
            </div>
          </div>

          {serviceAccountEmail ? (
            <div className="border-t border-slate-100 px-6 py-4 dark:border-navy-800">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Share sheet with this service account (Editor)")}</p>
              <div className="mt-2 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-slate-200/80 dark:bg-navy-950 dark:ring-navy-800">
                <code className="flex-1 truncate font-mono text-xs text-navy-900 dark:text-emerald-300">
                  {serviceAccountEmail}
                </code>
                <button
                  type="button"
                  onClick={() => void copyEmail()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold dark:border-navy-700 dark:bg-navy-900"
                >
                  <Copy size={12} />{tx("Copy")}</button>
              </div>
            </div>
          ) : null}
        </section>

        {!configured && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">{tx("Google Sheets isn’t configured on the server yet. Contact TidyFlow support.")}</div>
        )}

        {planBlocked && (
          <section className="overflow-hidden rounded-[24px] border border-amber-200/80 bg-gradient-to-br from-amber-50 to-white p-6 dark:border-amber-900/40 dark:from-amber-950/30 dark:to-control-darkCard">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700">{tx("Plan required")}</p>
                <h3 className="mt-1 text-lg font-extrabold text-navy-900 dark:text-white">{tx("Unlock spreadsheet sync")}</h3>
                <p className="mt-1 max-w-md text-sm text-slate-600 dark:text-slate-400">{tx("Google Sheets sync isn’t on your current plan. Upgrade to connect your workbook.")}</p>
              </div>
              <Link
                href={wsHref("billing")}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-navy-900 px-5 text-xs font-bold text-amber-300 hover:bg-navy-800"
              >{tx("View plans")}<ArrowRight size={14} />
              </Link>
            </div>
          </section>
        )}

        {syncMetrics.length > 0 && (
          <section className="overflow-hidden rounded-[24px] border border-slate-200/90 bg-white shadow-[0_18px_50px_rgba(15,23,42,0.05)] dark:border-navy-800 dark:bg-control-darkCard">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-navy-800">
              <h3 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Last sync result")}</h3>
              <span className="rounded-full bg-navy-950 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">{tx("LIVE")}</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-navy-900">
              {syncMetrics.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between gap-4 px-5 py-3">
                  <span className="font-mono text-[11px] uppercase tracking-wide text-slate-400">
                    {k}
                  </span>
                  <span className="text-sm font-bold text-navy-900 dark:text-white">{String(v)}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {template && (
          <section className="rounded-[24px] border border-dashed border-slate-200 bg-slate-50/60 p-5 dark:border-navy-800 dark:bg-navy-950/40">
            <h3 className="text-sm font-bold text-navy-900 dark:text-white">{tx("Expected template")}</h3>
            <p className="mt-1 text-xs text-slate-500">{tx("Default tabs:")}<strong>{template.propertiesTab || tx("Properties")}</strong> ·{" "}
              <strong>{template.tasksTab || tx("Tasks")}</strong>
            </p>
          </section>
        )}

        {/* Premium connect popup */}
        {showConnectPopup && !planBlocked && (
          <div className="fixed inset-0 z-[75] flex items-end justify-center p-4 sm:items-center">
            <button
              type="button"
              aria-label={tx("Close")}
              className="absolute inset-0 bg-navy-950/45 backdrop-blur-[3px]"
              onClick={() => setShowConnectPopup(false)}
            />
            <div
              className="relative w-full max-w-lg overflow-hidden rounded-[28px] border border-white/15 bg-white shadow-[0_40px_100px_rgba(13,27,42,0.35)] dark:bg-control-darkCard"
              style={{ animation: "sheetsHeroIn 0.28s cubic-bezier(0.16,1,0.3,1)" }}
            >
              <div className="relative overflow-hidden bg-gradient-to-br from-[#0B3D2E] to-[#0F5C3A] px-6 py-5 text-white">
                <div
                  className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-emerald-300/25 blur-2xl"
                  style={{ animation: "sheetsPulse 4s ease-in-out infinite" }}
                />
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-100/90">{tx("Connect")}</p>
                <h3 className="mt-1 text-xl font-extrabold tracking-tight">{tx("Link your workbook")}</h3>
                <p className="mt-1.5 text-sm text-emerald-50/75">{tx("Share → paste URL → verify → pick tabs. Takes about a minute.")}</p>
              </div>

              <div className="space-y-4 p-6">
                {serviceAccountEmail ? (
                  <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/80 dark:bg-navy-950 dark:ring-navy-800">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Step 1 · Share as Editor")}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <code className="flex-1 truncate font-mono text-[11px] text-navy-900 dark:text-emerald-300">
                        {serviceAccountEmail}
                      </code>
                      <button
                        type="button"
                        onClick={() => void copyEmail()}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 dark:border-navy-700 dark:bg-navy-900"
                      >
                        <Copy size={12} />
                      </button>
                    </div>
                  </div>
                ) : null}

                <label className="block space-y-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Step 2 · Sheet URL")}</span>
                  <input
                    value={sheetUrl}
                    onChange={(e) => setSheetUrl(e.target.value)}
                    placeholder="https://docs.google.com/spreadsheets/d/…"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-navy-700 dark:bg-navy-950"
                  />
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void verify()}
                    disabled={working}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 hover:bg-navy-800 disabled:opacity-50"
                  >
                    {working ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                    {tx("Verify sheet")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowConnectPopup(false)}
                    className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-bold text-slate-600 dark:border-navy-700 dark:text-slate-300"
                  >{tx("Cancel")}</button>
                </div>

                {verifyData ? (
                  <div className="space-y-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">{tx("Step 3 · Confirm tabs")}</p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">{tx("Properties")}<select
                          value={propertiesTab}
                          onChange={(e) => setPropertiesTab(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950"
                        >
                          {(tabs.length ? tabs : [propertiesTab || tx("Properties")]).map((t: string) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-semibold text-slate-600 dark:text-slate-300">{tx("Tasks")}<select
                          value={tasksTab}
                          onChange={(e) => setTasksTab(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-navy-700 dark:bg-navy-950"
                        >
                          {(tabs.length ? tabs : [tasksTab || tx("Tasks")]).map((t: string) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <button
                      type="button"
                      onClick={() => void connect()}
                      disabled={working}
                      className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white shadow-[0_12px_30px_rgba(5,150,105,0.35)] hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {working ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}
                      {tx("Save & sync now")}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  )
}
