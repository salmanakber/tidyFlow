"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import axios from "axios"
import { ArrowRight, Check, CheckCircle2, Copy, Loader2, ShieldCheck, Unplug } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { useTx } from "@/i18n/useTx"

const PUBLIC_CONNECTOR_URL = "https://api.tidyflowapp.com/mcp"

type McpState = {
  pluginUrl?: string
  connected: boolean
  planAllowed: boolean
  recentActions: Array<{ at: string; tool: string; status: string; summary: string }>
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

function ClaudeLogo() {
  return (
    <img
      src="/integrations/claude.png"
      alt=""
      className="h-14 w-14 rounded-2xl object-cover shadow-[0_12px_28px_rgba(217,119,87,0.28)]"
    />
  )
}

function ChatGptLogo() {
  return (
    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-[0_12px_28px_rgba(15,23,42,0.12)] ring-1 ring-slate-200/80">
      <img src="/integrations/chatgpt-blossom.png" alt="" className="h-9 w-9 object-contain" />
    </span>
  )
}

async function copyToClipboard(value: string, input?: HTMLInputElement | null) {
  if (input) {
    input.focus()
    input.select()
    try {
      if (document.execCommand("copy")) return true
    } catch {
      /* try the clipboard API next */
    }
  }
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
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
}

export default function McpIntegrationCard() {
  const translate = useTx()
  const { href } = useCompanyWorkspace()
  const [state, setState] = useState<McpState | null>(null)
  const [error, setError] = useState("")
  const [working, setWorking] = useState(false)
  const [copied, setCopied] = useState(false)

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

  const copyConnector = async () => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="MCP connector link"]')
    const ok = await copyToClipboard(connectorUrl, input)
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
      <div className="relative overflow-hidden bg-gradient-to-br from-[#1b1411] via-[#1f2933] to-[#10241f] px-6 py-7 text-white sm:px-8">
        <div className="pointer-events-none absolute -right-10 -top-16 h-48 w-48 rounded-full bg-[#D97757]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 left-16 h-44 w-44 rounded-full bg-[#10A37F]/20 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-center gap-3">
              <ClaudeLogo />
              <ChatGptLogo />
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] ${state?.connected ? "bg-emerald-400/15 text-emerald-200" : "bg-white/10 text-white/70"}`}>
                {state?.connected ? translate("Connected") : translate("Ready to connect")}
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
          <div className="flex flex-wrap gap-2">
            <Link
              href={accessHref}
              className="inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-white px-4 text-xs font-bold text-navy-900"
            >
              {translate("Choose access")}
              <ArrowRight size={14} />
            </Link>
            {state?.connected ? (
              <button
                type="button"
                disabled={working}
                onClick={() => void disconnect()}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/20 px-4 text-xs font-bold text-white"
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
          <div className="flex items-center gap-3">
            <ClaudeLogo />
            <div>
              <p className="text-base font-extrabold text-navy-900 dark:text-white">{translate("Claude")}</p>
              <p className="text-xs text-slate-500">{translate("Connect TidyFlow, then ask in Claude.")}</p>
            </div>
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
            className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-[#D97757] px-4 text-xs font-bold text-white"
          >
            {translate("Open Claude")}
          </a>
        </article>

        <article className="rounded-[22px] border border-[#CDE8DF] bg-[#F3FBF8] p-5 dark:border-navy-700 dark:bg-navy-950">
          <div className="flex items-center gap-3">
            <ChatGptLogo />
            <div>
              <p className="text-base font-extrabold text-navy-900 dark:text-white">{translate("ChatGPT")}</p>
              <p className="text-xs text-slate-500">{translate("Connect TidyFlow, then ask in ChatGPT.")}</p>
            </div>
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
            className="mt-5 inline-flex h-10 items-center justify-center rounded-xl bg-[#10A37F] px-4 text-xs font-bold text-white"
          >
            {translate("Open ChatGPT")}
          </a>
        </article>
      </div>

      <div className="border-t border-slate-100 px-5 py-5 dark:border-navy-800">
        <div className="rounded-[22px] border border-slate-200 bg-white p-5 dark:border-navy-700 dark:bg-navy-950">
          <p className="text-sm font-extrabold text-navy-900 dark:text-white">{translate("Can’t find the TidyFlow plugin?")}</p>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            {translate("Use this MCP connector link in Claude or ChatGPT, then sign in with your TidyFlow account.")}
          </p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              readOnly
              value={connectorUrl}
              onFocus={(event) => event.currentTarget.select()}
              aria-label={translate("MCP connector link")}
              className="h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-navy-900 outline-none dark:border-navy-700 dark:bg-navy-900 dark:text-white"
            />
            <button
              type="button"
              onClick={() => void copyConnector()}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-xs font-bold text-white"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? translate("Copied") : translate("Copy link")}
            </button>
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
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{translate("Recent activity")}</p>
          <div className="mt-2 space-y-2">
            {(state?.recentActions || []).length === 0 ? (
              <p className="text-xs text-slate-500">{translate("Nothing from Claude or ChatGPT yet.")}</p>
            ) : (
              state?.recentActions.slice(0, 6).map((row, index) => (
                <div key={`${row.at}-${index}`} className="rounded-xl border border-slate-100 px-3 py-2 text-xs dark:border-navy-800">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-navy-900 dark:text-white">{translate(ACTION_LABELS[row.tool] || "TidyFlow")}</span>
                    <span className="uppercase tracking-wider text-slate-400">{row.status === "awaiting_approval" ? translate("Needs you") : row.status === "executed" ? translate("Done") : translate("Updated")}</span>
                  </div>
                  <p className="mt-1 text-slate-500">{row.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {error ? <p className="px-5 pb-5 text-sm font-semibold text-rose-600">{error}</p> : null}
    </div>
  )
}
