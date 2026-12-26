"use client"

import { useCallback, useEffect, useState } from "react"
import axios from "axios"
import { Copy, Loader2, Unplug } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"

type McpState = {
  url: string
  connected: boolean
  planAllowed: boolean
  writesEnabled: boolean
  permissions: Record<string, string>
  recentActions: Array<{ at: string; tool: string; status: string; summary: string }>
}

function authHeaders() {
  return {
    Authorization: `Bearer ${localStorage.getItem("authToken") || sessionStorage.getItem("authToken")}`,
  }
}

const WRITE_LABELS: Record<string, string> = {
  "scheduling.assign": "Assign cleaner",
  "tasks.write": "Create jobs",
  "jobs.write": "Update jobs",
  "messaging.cleaners": "Message cleaners",
  "bookings.write": "Update bookings",
  "issues.write": "Update issues",
  "clients.write": "Update clients",
  "properties.write": "Update properties",
  "supplies.write": "Update supplies",
  "invoicing.draft": "Create invoices",
  "invoicing.send": "Send invoices",
}

export default function McpIntegrationCard() {
  const translate = useTx()
  const [state, setState] = useState<McpState | null>(null)
  const [error, setError] = useState("")
  const [working, setWorking] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await axios.get("/api/company/mcp", { headers: authHeaders() })
      if (res.data?.success) setState(res.data.data)
    } catch (err: any) {
      setError(err.response?.data?.message || translate("Could not load MCP settings"))
    }
  }, [translate])

  useEffect(() => {
    void load()
  }, [load])

  const [copied, setCopied] = useState(false)

  const copyUrl = async () => {
    if (!state?.url) return
    await navigator.clipboard.writeText(state.url)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  const disconnect = async () => {
    try {
      setWorking(true)
      await axios.delete("/api/company/mcp", { headers: authHeaders() })
      await load()
    } catch (err: any) {
      setError(err.response?.data?.message || translate("Could not disconnect MCP"))
    } finally {
      setWorking(false)
    }
  }

  const setMode = async (capability: string, mode: string) => {
    if (!state) return
    const permissions = { ...state.permissions, [capability]: mode }
    setState({ ...state, permissions })
    await axios.patch("/api/company/mcp", { permissions }, { headers: authHeaders() })
  }

  if (!state && !error) {
    return (
      <div className="flex items-center gap-2 p-5 text-sm text-slate-500">
        <Loader2 size={14} className="animate-spin" />
        {translate("Loading Claude and ChatGPT connection")}
      </div>
    )
  }

  return (
    <div className="space-y-4 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-navy-900 dark:text-white">{translate("Claude and ChatGPT")}</h3>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${state?.connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
              {state?.connected ? translate("Connected") : translate("Not connected")}
            </span>
          </div>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            {translate("Connect a remote MCP client to run this company. Writes default to Ask first and never inherit AI Workforce Auto mode.")}
          </p>
          {!state?.planAllowed ? (
            <p className="mt-2 text-xs font-semibold text-amber-700">{translate("Available on Standard and Premium plans.")}</p>
          ) : null}
          {!state?.writesEnabled ? (
            <p className="mt-2 text-xs font-semibold text-slate-500">{translate("MCP writes are currently turned off.")}</p>
          ) : null}
        </div>
        {state?.connected ? (
          <button
            type="button"
            disabled={working}
            onClick={() => void disconnect()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-rose-200 px-4 text-xs font-bold text-rose-600"
          >
            <Unplug size={14} />
            {translate("Disconnect")}
          </button>
        ) : (
          <button
            type="button"
            disabled={!state?.planAllowed}
            onClick={() => void copyUrl()}
            className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-xs font-bold text-amber-300 disabled:opacity-50"
          >
            {copied ? translate("URL copied") : translate("Connect")}
          </button>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-navy-700 dark:bg-navy-950">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{translate("MCP URL")}</p>
        <div className="mt-1 flex items-center justify-between gap-2">
          <code className="truncate text-xs text-navy-900 dark:text-white">{state?.url || "https://api.tidyflowapp.com/mcp"}</code>
          <button type="button" onClick={() => void copyUrl()} className="inline-flex items-center gap-1 text-xs font-bold text-navy-900 dark:text-amber-300">
            <Copy size={12} />
            {copied ? translate("Copied") : translate("Copy")}
          </button>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          {translate("In Claude or ChatGPT, add this URL and sign in with an owner or manager account.")}
        </p>
      </div>

      {error ? <p className="text-sm font-semibold text-rose-600">{error}</p> : null}

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{translate("Tool permissions")}</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {Object.entries(WRITE_LABELS).map(([capability, label]) => (
            <label key={capability} className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs dark:border-navy-700">
              <span className="font-semibold text-navy-900 dark:text-white">{translate(label)}</span>
              <select
                value={state?.permissions?.[capability] || "ask"}
                onChange={(event) => void setMode(capability, event.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-navy-700 dark:bg-navy-900"
              >
                <option value="off">{tx("Off")}</option>
                <option value="ask">{tx("Ask first")}</option>
                {capability === "invoicing.send" ? null : <option value="auto">{tx("Auto")}</option>}
              </select>
            </label>
          ))}
        </div>
      </div>

      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{translate("Recent actions")}</p>
        <div className="mt-2 space-y-2">
          {(state?.recentActions || []).length === 0 ? (
            <p className="text-xs text-slate-500">{translate("No MCP actions yet.")}</p>
          ) : (
            state?.recentActions.slice(0, 8).map((row, index) => (
              <div key={`${row.at}-${index}`} className="rounded-xl border border-slate-100 px-3 py-2 text-xs dark:border-navy-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-navy-900 dark:text-white">{row.tool}</span>
                  <span className="uppercase tracking-wider text-slate-400">{row.status}</span>
                </div>
                <p className="mt-1 text-slate-500">{row.summary}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
