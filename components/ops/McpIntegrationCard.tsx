"use client"

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react"
import Link from "next/link"
import axios from "axios"
import { Loader2 } from "lucide-react"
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

function ClaudeMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg className={`${className} text-[#D97757]`} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 1.5l1.6 6.2 5.4-3.4-3.4 5.4 6.2 1.6-6.2 1.6 3.4 5.4-5.4-3.4-1.6 6.2-1.6-6.2-5.4 3.4 3.4-5.4-6.2-1.6 6.2-1.6-3.4-5.4 5.4 3.4L12 1.5z" />
    </svg>
  )
}

function ChatGptMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg className={`${className} text-[#10A37F]`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 3a4.5 4.5 0 0 1 3.9 2.25l3.1 5.37a4.5 4.5 0 0 1 0 4.5l-3.1 5.37A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-3.9-2.25L5 13.38a4.5 4.5 0 0 1 0-4.5l3.1-5.37A4.5 4.5 0 0 1 12 3z" />
      <path d="M8.5 7.5l7 9M15.5 7.5l-7 9M6.5 12h11" />
    </svg>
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

function spotlightMove(event: MouseEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect()
  event.currentTarget.style.setProperty("--mouse-x", `${event.clientX - rect.left}px`)
  event.currentTarget.style.setProperty("--mouse-y", `${event.clientY - rect.top}px`)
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
    <section className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <h2 className="text-base font-bold tracking-tight text-slate-950 dark:text-white">{translate("Claude and ChatGPT")}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">{translate("Connect TidyFlow, sign in, and run the day from the chat you already use.")}</p>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${anyConnected ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "border-slate-200 bg-slate-100 text-slate-500 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-400"}`}>
          {anyConnected ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> : null}
          {anyConnected ? translate("Connected") : translate("Ready to connect")}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div
          className="premium-card spotlight-card flex flex-col justify-between gap-5 rounded-[24px] border border-slate-200/90 bg-white p-5 dark:border-white/[0.09] dark:bg-[#0C111D] sm:p-6 xl:col-span-8"
          onMouseMove={spotlightMove}
        >
          <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#0B1120] p-5 text-white sm:p-6">
            <div className="pointer-events-none absolute -right-12 -top-12 h-64 w-64 rounded-full bg-gradient-to-br from-[#D97757]/25 via-amber-500/15 to-emerald-500/20 blur-2xl" />
            <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F5E6DC] shadow-md ring-1 ring-white/20">
                  <ClaudeMark />
                </div>
                <div className="h-px w-5 bg-gradient-to-r from-[#D97757] to-[#10A37F]" />
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white shadow-md ring-1 ring-white/20">
                  <ChatGptMark />
                </div>
                <span className={`ml-1 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${anyConnected ? "border-emerald-400/30 bg-emerald-500/20 text-emerald-300" : "border-white/15 bg-white/10 text-white/70"}`}>
                  {anyConnected ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> : null}
                  {anyConnected ? translate("Connected") : translate("Ready to connect")}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href={accessHref} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-950 shadow-sm transition hover:bg-slate-100">
                  {anyConnected ? translate("Manage access") : translate("Choose access")} <span aria-hidden="true">→</span>
                </Link>
                {anyConnected && claudeConnected ? (
                  <a href="https://claude.ai" target="_blank" rel="noreferrer" className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/15">
                    {translate("Open Claude")}
                  </a>
                ) : null}
                {anyConnected && chatgptConnected ? (
                  <a href="https://chatgpt.com" target="_blank" rel="noreferrer" className="rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/15">
                    {translate("Open ChatGPT")}
                  </a>
                ) : null}
                {anyConnected ? (
                  <button type="button" disabled={working} onClick={() => void disconnect()} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/15">
                    {translate("Disconnect")}
                  </button>
                ) : null}
              </div>
            </div>
            <div className="relative mt-5 max-w-2xl">
              <h3 className="text-xl font-bold tracking-tight sm:text-2xl">{translate("Run your cleaning company from Claude or ChatGPT")}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300 sm:text-[13px]">
                {translate("Ask about today’s jobs, staff, customers, bookings and invoices in the chat you already use. Sign in with your TidyFlow owner account, then choose what Claude and ChatGPT can do.")}
              </p>
              {!state?.planAllowed ? (
                <p className="mt-2 text-xs font-semibold text-amber-200">{translate("Included with Standard and Premium.")}</p>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#D97757]/25 bg-gradient-to-b from-[#FFF9F6] to-white p-4 dark:from-[#1A1311] dark:to-[#111520] sm:p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#D97757]/25 bg-[#D97757]/15">
                      <ClaudeMark className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-950 dark:text-white">{translate("Claude")}</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{translate("Connect TidyFlow, then ask in Claude.")}</p>
                    </div>
                  </div>
                  {claudeConnected ? (
                    <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{translate("Connected")}</span>
                  ) : (
                    <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-600 dark:bg-white/10 dark:text-slate-300">{translate("Ready")}</span>
                  )}
                </div>
                <div className="mt-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
                  {["Find TidyFlow in Claude and tap Connect.", "Sign in with your TidyFlow account.", "Ask about jobs, assign work, or check invoices."].map((step, index) => (
                    <div key={step} className="flex items-center gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D97757]/15 font-mono text-[10px] font-bold text-[#D97757]">{String(index + 1).padStart(2, "0")}</span>
                      <span>{translate(step)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <a href="https://claude.ai" target="_blank" rel="noreferrer" className="w-full rounded-xl bg-[#D97757] py-2 text-center text-xs font-semibold text-white shadow-sm transition hover:bg-[#c56546]">
                {claudeConnected ? translate("Open chat") : translate("Open Claude")}
              </a>
            </div>

            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-[#10A37F]/25 bg-gradient-to-b from-[#F2FBF8] to-white p-4 dark:from-[#0E1C19] dark:to-[#111520] sm:p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#10A37F]/25 bg-[#10A37F]/15">
                      <ChatGptMark className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-slate-950 dark:text-white">{translate("ChatGPT")}</h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{translate("Connect TidyFlow, then ask in ChatGPT.")}</p>
                    </div>
                  </div>
                  {chatgptConnected ? (
                    <span className="rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">{translate("Connected")}</span>
                  ) : (
                    <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-600 dark:bg-white/10 dark:text-slate-300">{translate("Ready")}</span>
                  )}
                </div>
                <div className="mt-4 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
                  {["Find TidyFlow in ChatGPT and tap Connect.", "Sign in with your TidyFlow account.", "Ask about jobs, assign work, or check invoices."].map((step, index) => (
                    <div key={step} className="flex items-center gap-2.5">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#10A37F]/15 font-mono text-[10px] font-bold text-[#10A37F]">{String(index + 1).padStart(2, "0")}</span>
                      <span>{translate(step)}</span>
                    </div>
                  ))}
                </div>
              </div>
              <a href="https://chatgpt.com" target="_blank" rel="noreferrer" className="w-full rounded-xl bg-[#10A37F] py-2 text-center text-xs font-semibold text-white shadow-sm transition hover:bg-[#0d8b6c]">
                {chatgptConnected ? translate("Open chat") : translate("Open ChatGPT")}
              </a>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50 p-3.5 dark:border-white/[0.08] dark:bg-[#080C16] sm:flex-row sm:items-center sm:p-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white">{translate("Can’t find the TidyFlow plugin?")}</span>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-700 dark:text-amber-400">MCP</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{translate("Use this connector link in Claude or ChatGPT, then sign in with your TidyFlow account.")}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 pl-3 dark:border-white/10 dark:bg-[#0C111D]">
              <input
                ref={copyRef}
                readOnly
                value={connectorUrl}
                onFocus={(event) => event.currentTarget.select()}
                aria-label={translate("MCP connector link")}
                className="min-w-0 max-w-[220px] flex-1 bg-transparent font-mono text-[11px] text-slate-700 outline-none dark:text-slate-300"
              />
              <button type="button" onClick={() => void copyConnector()} className="rounded-lg bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200">
                {copied ? translate("Copied") : translate("Copy link")}
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-5 xl:col-span-4">
          <div className="premium-card spotlight-card space-y-4 rounded-[24px] border border-slate-200/90 bg-white p-5 dark:border-white/[0.09] dark:bg-[#0C111D]" onMouseMove={spotlightMove}>
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10">
                <svg className="h-4 w-4 text-amber-600 dark:text-amber-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" /></svg>
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-950 dark:text-white">{translate("You stay in control")}</h4>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {translate("Claude and ChatGPT follow the same access rules as your AI team. Open Team, choose Claude & ChatGPT, and decide what can be viewed, what needs your approval, and what can run on its own.")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-lg border border-slate-200/70 bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-600 dark:border-white/[0.06] dark:bg-[#121A2B] dark:text-slate-300">{translate("Read-only views")}</span>
              <span className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">{translate("Approval gates")}</span>
              <span className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">{translate("Autonomous runs")}</span>
            </div>
            <Link href={accessHref} className="inline-flex items-center gap-1 text-xs font-bold text-slate-900 hover:underline dark:text-amber-400">
              {translate("Manage access in Team")} <span aria-hidden="true">→</span>
            </Link>
          </div>

          <div className="premium-card spotlight-card flex flex-1 flex-col justify-between rounded-[24px] border border-slate-200/90 bg-white p-5 dark:border-white/[0.09] dark:bg-[#0C111D]" onMouseMove={spotlightMove}>
            <div>
              <div className="mb-4 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{translate("Recent activity")}</span>
                {actions.length > 0 ? (
                  <button type="button" onClick={() => setActivityOpen(true)} className="text-xs font-semibold text-slate-700 transition hover:text-amber-500 dark:text-slate-300">
                    {translate("Read more")} →
                  </button>
                ) : null}
              </div>
              {preview.length === 0 ? (
                <p className="rounded-xl bg-slate-50 px-3 py-4 text-xs text-slate-500 dark:bg-[#121A2B]">{translate("Nothing from Claude or ChatGPT yet.")}</p>
              ) : (
                <div className="relative space-y-3 pl-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-slate-200 before:content-[''] dark:before:bg-white/10">
                  {preview.map((row, index) => (
                    <div key={`${row.at}-${index}`} className="relative rounded-xl border border-slate-200/60 bg-slate-50/90 p-3 dark:border-white/[0.06] dark:bg-[#121A2B]/60">
                      <span className={`absolute -left-[15px] top-4 h-2 w-2 rounded-full ring-4 ring-white dark:ring-[#0C111D] ${row.status === "awaiting_approval" ? "bg-amber-500" : "bg-emerald-500"}`} />
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">{translate(ACTION_LABELS[row.tool] || "TidyFlow")}</p>
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${row.status === "awaiting_approval" ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"}`}>
                          {statusLabel(row.status, translate)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="truncate pr-2">{row.summary}</span>
                        <span className="shrink-0 font-mono text-[10px]">{formatWhen(row.at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {error ? <p className="px-1 text-sm font-semibold text-rose-600">{error}</p> : null}

      {activityOpen ? (
        <>
          <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-sm" onClick={() => setActivityOpen(false)} />
          <aside className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-white/10 dark:bg-[#0C111D]" role="dialog" aria-modal="true" aria-label={translate("Recent activity")}>
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
              <div>
                <p className="text-sm font-extrabold text-slate-950 dark:text-white">{translate("Recent activity")}</p>
                <p className="text-xs text-slate-500">{translate("Claude and ChatGPT activity")}</p>
              </div>
              <button type="button" onClick={() => setActivityOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white" aria-label={translate("Close")}>
                ✕
              </button>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-5">
              {actions.map((row, index) => (
                <div key={`${row.at}-all-${index}`} className="rounded-xl border border-slate-200/60 bg-slate-50/90 p-3 dark:border-white/[0.06] dark:bg-[#121A2B]/60">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{translate(ACTION_LABELS[row.tool] || "TidyFlow")}</p>
                    <span className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">{statusLabel(row.status, translate)}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{row.summary}</p>
                  <p className="mt-1 font-mono text-[10px] text-slate-400">{formatWhen(row.at)}</p>
                </div>
              ))}
            </div>
          </aside>
        </>
      ) : null}
    </section>
  )
}
