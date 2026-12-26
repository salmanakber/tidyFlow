"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import axios from "axios"
import { ArrowRight, Check, CheckCircle2, Copy, Link2, Loader2, ShieldCheck, Unplug, X } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { uiDateLocale, useTx } from "@/i18n/useTx"

const PUBLIC_CONNECTOR_URL = "https://api.tidyflowapp.com/mcp"
const ACTIVITY_PREVIEW = 3

type McpAction = { at: string; tool: string; status: string; summary: string }

type McpState = {
  pluginUrl?: string
  connected: boolean
  claudeConnected?: boolean
  chatgptConnected?: boolean
  planAllowed: boolean
  recentActions: McpAction[]
}

const ACTION_LABELS: Record<string, string> = {
  get_overview: "Today’s overview",
  list_jobs: "Jobs",
  get_job: "Job details",
  list_staff: "Staff",
  list_clients: "Customers",
  get_client: "Customer details",
  list_properties: "Properties",
  list_bookings: "Bookings",
  get_booking: "Booking details",
  list_issues: "Issues",
  list_supplies: "Supplies",
  get_revenue_summary: "Revenue",
  search: "Search",
  create_job: "Create job",
  update_job: "Update job",
  assign_cleaner: "Assign cleaner",
  message_cleaner: "Message cleaner",
  update_booking: "Update booking",
  update_issue: "Update issue",
  update_client: "Update customer",
  update_property: "Update property",
  update_supply: "Update supply",
  create_invoice: "Create invoice",
  send_invoice: "Send invoice",
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

function ClaudeLogo({ size = "lg" }: { size?: "lg" | "sm" }) {
  const box = size === "lg" ? "h-14 w-14" : "h-10 w-10"
  return (
    <img
      src="/integrations/claude.png"
      alt=""
      className={`${box} rounded-2xl object-cover shadow-[0_12px_28px_rgba(217,119,87,0.28)]`}
    />
  )
}

function ChatGptLogo({ size = "lg" }: { size?: "lg" | "sm" }) {
  const box = size === "lg" ? "h-14 w-14" : "h-10 w-10"
  const mark = size === "lg" ? "h-9 w-9" : "h-6 w-6"
  return (
    <span className={`flex ${box} items-center justify-center rounded-2xl bg-white shadow-[0_12px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/80`}>
      <img src="/integrations/chatgpt-blossom.png" alt="" className={`${mark} object-contain`} />
    </span>
  )
}

function statusLabel(status: string, translate: (phrase: string) => string) {
  if (status === "awaiting_approval") return translate("Needs you")
  if (status === "executed") return translate("Done")
  return translate("Updated")
}

function formatWhen(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toLocaleString(uiDateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
}

async function copyToClipboard(value: string, input?: HTMLInputElement | null) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    /* fall through to a selectable field copy */
  }
  if (input) {
    input.focus()
    input.select()
    try {
      if (document.execCommand("copy")) return true
    } catch {
      /* try a hidden field next */
    }
  }
  const area = document.createElement("textarea")
  area.value = value
  area.setAttribute("readonly", "")
  area.style.position = "fixed"
  area.style.left = "-9999px"
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand("copy")
  document.body.removeChild(area)
  return ok
}

function ActivityRow({
  row,
  translate,
}: {
  row: McpAction
  translate: (phrase: string) => string
}) {
  return (
    <div className="rounded-2xl border border-slate-100 bg-white px-3.5 py-3 dark:border-navy-800 dark:bg-navy-950">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-bold text-navy-900 dark:text-white">{translate(ACTION_LABELS[row.tool] || "TidyFlow")}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-900">
          {statusLabel(row.status, translate)}
        </span>
      </div>
      <p className="mt-1 text-sm leading-5 text-slate-500">{row.summary}</p>
      {row.at ? <p className="mt-1 text-[11px] text-slate-400">{formatWhen(row.at)}</p> : null}
    </div>
  )
}

export default function McpIntegrationCard() {
  const translate = useTx()
  const { href } = useCompanyWorkspace()
  const copyRef = useRef<HTMLInputElement | null>(null)
  const [state, setState] = useState<McpState | null>(null)
  const [error, setError] = useState("")
  const [working, setWorking] = useState(false)
  const [copied, setCopied] = useState(false)
  const [activityOpen, setActivityOpen] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await axios.get("/api/company/mcp", { headers: authHeaders() })
      if (res.data?.success) setState(res.data.data)
    } catch (err: any) {
      setError(err.response?.data?.message || translate("Could not load Claude and ChatGPT"))
    }
  }, [translate])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!activityOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActivityOpen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [activityOpen])

  const disconnect = async () => {
    try {
      setWorking(true)
      await axios.delete("/api/company/mcp", { headers: authHeaders() })
      await load()
    } catch (err: any) {
      setError(err.response?.data?.message || translate("Could not disconnect"))
    } finally {
      setWorking(false)
    }
  }

  if (!state && !error) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
        <Loader2 size={14} className="animate-spin" />
        {translate("Loading Claude and ChatGPT")}
      </div>
    )
  }

  const accessHref = `${href("ai-workforce")}?tab=team`
  const connectorUrl = state?.pluginUrl || PUBLIC_CONNECTOR_URL
  const unknownAssistants = Boolean(state?.connected && state.claudeConnected == null && state.chatgptConnected == null)
  const claudeConnected = Boolean(state?.claudeConnected || unknownAssistants)
  const chatgptConnected = Boolean(state?.chatgptConnected || unknownAssistants)
  const anyConnected = Boolean(state?.connected || claudeConnected || chatgptConnected)
  const actions = state?.recentActions || []
  const preview = actions.slice(0, ACTIVITY_PREVIEW)

  const copyConnector = async () => {
    copyRef.current?.focus()
    copyRef.current?.select()
    const ok = await copyToClipboard(connectorUrl, copyRef.current)
    if (!ok) {
      setError(translate("Could not copy. Select the connector link and copy it yourself."))
      return
    }
    setError("")
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="overflow-hidden">
      <div className="relative overflow-x-clip overflow-y-hidden bg-gradient-to-br from-[#1b1411] via-[#1f2933] to-[#10241f] px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-[#D97757]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-16 h-44 w-44 rounded-full bg-[#10A37F]/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-3">
              <ClaudeLogo />
              <ChatGptLogo />
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] ${anyConnected ? "bg-emerald-400/15 text-emerald-200" : "bg-white/10 text-white/70"}`}>
                {anyConnected ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" /> : null}
                {anyConnected ? translate("Connected") : translate("Ready to connect")}
              </span>
            </div>
            <h3 className="mt-5 text-2xl font-extrabold tracking-tight sm:text-[28px]">
              {translate("Run your cleaning company from Claude or ChatGPT")}
            </h3>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">
              {translate("Ask about today’s jobs, staff, customers, bookings and invoices in the chat you already use. Sign in with your TidyFlow owner account, then choose what Claude and ChatGPT can do.")}
            </p>
            {!state?.planAllowed ? (
              <p className="mt-3 text-xs font-semibold text-amber-200">{translate("Included with Standard and Premium.")}</p>
            ) : null}
          </div>
          <div className="flex w-full shrink-0 flex-col gap-2 sm:w-[200px]">
            <Link
              href={accessHref}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-white px-5 text-sm font-bold text-navy-900 shadow-[0_10px_24px_rgba(0,0,0,0.18)]"
            >
              {anyConnected ? translate("Manage access") : translate("Choose access")}
              <ArrowRight size={15} />
            </Link>
            {anyConnected && claudeConnected ? (
              <a
                href="https://claude.ai"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 w-full items-center justify-center rounded-full border border-white/20 bg-white/10 px-4 text-sm font-bold text-white"
              >
                {translate("Open Claude")}
              </a>
            ) : null}
            {anyConnected && chatgptConnected ? (
              <a
                href="https://chatgpt.com"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 w-full items-center justify-center rounded-full border border-white/20 bg-white/10 px-4 text-sm font-bold text-white"
              >
                {translate("Open ChatGPT")}
              </a>
            ) : null}
            {anyConnected ? (
              <button
                type="button"
                disabled={working}
                onClick={() => void disconnect()}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 text-sm font-bold text-white"
              >
                <Unplug size={14} />
                {translate("Disconnect")}
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-5 lg:grid-cols-2">
        <article className="rounded-[22px] border border-[#E8D3C8] bg-[#FBF6F3] p-5 dark:border-navy-700 dark:bg-navy-950">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <ClaudeLogo />
              <div>
                <p className="text-base font-extrabold text-navy-900 dark:text-white">{translate("Claude")}</p>
                <p className="text-xs text-slate-500">{translate("Connect TidyFlow, then ask in Claude.")}</p>
              </div>
            </div>
            {claudeConnected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {translate("Connected")}
              </span>
            ) : null}
          </div>
          <ul className="mt-4 space-y-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
            <li className="flex gap-2"><CheckCircle2 size={16} className="mt-1 shrink-0 text-[#D97757]" />{translate("Find TidyFlow in Claude and tap Connect.")}</li>
            <li className="flex gap-2"><CheckCircle2 size={16} className="mt-1 shrink-0 text-[#D97757]" />{translate("Sign in with your TidyFlow account.")}</li>
            <li className="flex gap-2"><CheckCircle2 size={16} className="mt-1 shrink-0 text-[#D97757]" />{translate("Ask about jobs, assign work, or check invoices.")}</li>
          </ul>
          <a
            href="https://claude.ai"
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#D97757] px-4 text-xs font-bold text-white"
          >
            {claudeConnected ? translate("Open chat") : translate("Open Claude")}
          </a>
        </article>

        <article className="rounded-[22px] border border-[#CDE8DF] bg-[#F3FBF8] p-5 dark:border-navy-700 dark:bg-navy-950">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <ChatGptLogo />
              <div>
                <p className="text-base font-extrabold text-navy-900 dark:text-white">{translate("ChatGPT")}</p>
                <p className="text-xs text-slate-500">{translate("Connect TidyFlow, then ask in ChatGPT.")}</p>
              </div>
            </div>
            {chatgptConnected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {translate("Connected")}
              </span>
            ) : null}
          </div>
          <ul className="mt-4 space-y-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
            <li className="flex gap-2"><CheckCircle2 size={16} className="mt-1 shrink-0 text-[#10A37F]" />{translate("Find TidyFlow in ChatGPT and tap Connect.")}</li>
            <li className="flex gap-2"><CheckCircle2 size={16} className="mt-1 shrink-0 text-[#10A37F]" />{translate("Sign in with your TidyFlow account.")}</li>
            <li className="flex gap-2"><CheckCircle2 size={16} className="mt-1 shrink-0 text-[#10A37F]" />{translate("Ask about jobs, assign work, or check invoices.")}</li>
          </ul>
          <a
            href="https://chatgpt.com"
            target="_blank"
            rel="noreferrer"
            className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-[#10A37F] px-4 text-xs font-bold text-white"
          >
            {chatgptConnected ? translate("Open chat") : translate("Open ChatGPT")}
          </a>
        </article>
      </div>

      <div className="border-t border-slate-100 px-5 py-5 dark:border-navy-800">
        <div className="rounded-[22px] border border-slate-200 bg-slate-50/80 p-5 dark:border-navy-700 dark:bg-navy-950">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-navy-900 shadow-sm dark:bg-navy-900 dark:text-amber-300">
              <Link2 size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-navy-900 dark:text-white">{translate("Can’t find the TidyFlow plugin?")}</p>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                {translate("Use this connector link in Claude or ChatGPT, then sign in with your TidyFlow account.")}
              </p>
            </div>
          </div>
          <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-navy-700 dark:bg-navy-900">
            <div className="flex flex-col gap-2 p-2 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl bg-slate-50 px-3 dark:bg-navy-950">
                <Link2 size={14} className="shrink-0 text-slate-400" />
                <input
                  ref={copyRef}
                  readOnly
                  value={connectorUrl}
                  onFocus={(event) => event.currentTarget.select()}
                  aria-label={translate("MCP connector link")}
                  className="h-11 min-w-0 flex-1 bg-transparent text-[13px] font-medium text-navy-900 outline-none dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={() => void copyConnector()}
                className={`inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white ${copied ? "bg-emerald-600" : "bg-navy-900"}`}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {copied ? translate("Copied") : translate("Copy link")}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 border-t border-slate-100 px-5 py-5 dark:border-navy-800 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <div className="rounded-2xl bg-slate-50 p-4 dark:bg-navy-950">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-navy-900 shadow-sm dark:bg-navy-900 dark:text-amber-300">
              <ShieldCheck size={18} />
            </span>
            <div>
              <p className="text-sm font-bold text-navy-900 dark:text-white">{translate("You stay in control")}</p>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                {translate("Claude and ChatGPT follow the same access rules as your AI team. Open Team, choose Claude & ChatGPT, and decide what can be viewed, what needs your approval, and what can run on its own.")}
              </p>
              <Link href={accessHref} className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-navy-900 dark:text-amber-300">
                {translate("Manage access in Team")}
                <ArrowRight size={13} />
              </Link>
            </div>
          </div>
        </div>
        <div>
          <div className="rounded-2xl border border-slate-100 bg-white p-4 dark:border-navy-800 dark:bg-navy-950">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{translate("Recent activity")}</p>
              {actions.length > ACTIVITY_PREVIEW ? (
                <button
                  type="button"
                  onClick={() => setActivityOpen(true)}
                  className="text-xs font-bold text-navy-900 dark:text-amber-300"
                >
                  {translate("Read more")}
                </button>
              ) : null}
            </div>
            <div className="mt-3 space-y-2">
              {preview.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-4 text-xs text-slate-500 dark:bg-navy-900">{translate("Nothing from Claude or ChatGPT yet.")}</p>
              ) : (
                preview.map((row, index) => <ActivityRow key={`${row.at}-${index}`} row={row} translate={translate} />)
              )}
            </div>
          </div>
        </div>
      </div>

      {error ? <p className="px-5 pb-5 text-sm font-semibold text-rose-600">{error}</p> : null}

      {activityOpen ? (
        <>
          <div
            className="fixed inset-0 z-[60] bg-navy-950/50 backdrop-blur-[1px]"
            onClick={() => setActivityOpen(false)}
          />
          <aside
            className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-navy-800 dark:bg-control-darkCard"
            role="dialog"
            aria-modal="true"
            aria-label={translate("Recent activity")}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-navy-800">
              <div>
                <p className="text-sm font-extrabold text-navy-900 dark:text-white">{translate("Recent activity")}</p>
                <p className="text-xs text-slate-500">{translate("Claude and ChatGPT activity")}</p>
              </div>
              <button
                type="button"
                onClick={() => setActivityOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 text-slate-500 dark:border-navy-700"
                aria-label={translate("Close")}
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {actions.map((row, index) => (
                <ActivityRow key={`${row.at}-all-${index}`} row={row} translate={translate} />
              ))}
            </div>
          </aside>
        </>
      ) : null}
    </div>
  )
}
