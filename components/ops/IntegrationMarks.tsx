"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { adminGet } from "@/lib/admin-session"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { tx } from "@/i18n/useTx"

export type IntegrationProviderId =
  | "quickbooks"
  | "xero"
  | "gusto"
  | "google_calendar"
  | "sheets"
  | "airbnb"
  | "guesty"
  | "vacation_rental_calendar"
  | "zapier"

export type ToolScope =
  | "payroll"
  | "invoices"
  | "calendar"
  | "jobs"
  | "team"
  | "expenses"
  | "invoice-settings"
  | "sheets"
  | "dashboard"
  | "properties"
  | "bookings"

const SCOPE_PROVIDERS: Record<ToolScope, IntegrationProviderId[]> = {
  payroll: ["gusto", "quickbooks"],
  invoices: ["quickbooks", "xero"],
  calendar: ["google_calendar", "airbnb", "guesty", "vacation_rental_calendar"],
  jobs: ["sheets", "google_calendar", "airbnb", "guesty", "vacation_rental_calendar"],
  team: ["gusto"],
  expenses: ["quickbooks", "xero"],
  "invoice-settings": ["quickbooks", "xero"],
  sheets: ["sheets"],
  dashboard: ["gusto", "quickbooks", "xero", "google_calendar", "sheets"],
  properties: ["sheets", "airbnb", "guesty", "vacation_rental_calendar"],
  bookings: ["airbnb", "guesty", "vacation_rental_calendar", "google_calendar"],
}

const PROVIDER_LABEL: Record<IntegrationProviderId, string> = {
  quickbooks: "QuickBooks",
  xero: "Xero",
  gusto: "Gusto",
  google_calendar: "Google Calendar",
  sheets: "Google Sheets",
  airbnb: "Airbnb",
  guesty: "Guesty",
  vacation_rental_calendar: "Vacation rental calendar",
  zapier: "Zapier",
}

type Size = "xs" | "sm" | "md"
const SIZE: Record<Size, { box: string; icon: number }> = {
  xs: { box: "h-8 w-8", icon: 16 },
  sm: { box: "h-9 w-9", icon: 18 },
  md: { box: "h-11 w-11", icon: 22 },
}

export function IntegrationLogo({
  provider,
  size = 14,
}: {
  provider: IntegrationProviderId | string
  size?: number
}) {
  if (provider === "quickbooks") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="10" fill="#2CA01C" />
        <path fill="#fff" d="M10.8 16.5H9.2c-1.8 0-3.2-1.4-3.2-3.2V10.7c0-1.8 1.4-3.2 3.2-3.2h.8v1.8h-.8c-.8 0-1.4.6-1.4 1.4v2.6c0 .8.6 1.4 1.4 1.4h.2V9.5h1.4v7zm5.2-3.2c0 1.8-1.4 3.2-3.2 3.2h-.8v-1.8h.8c.8 0 1.4-.6 1.4-1.4v-2.6c0-.8-.6-1.4-1.4-1.4h-.2v5.2h-1.4v-7h1.6c1.8 0 3.2 1.4 3.2 3.2v2.6z" />
      </svg>
    )
  }
  if (provider === "xero") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="10" fill="#13B5EA" />
        <path fill="#fff" d="M15.7 15.3 14.3 16.7 12 14.4l-2.3 2.3-1.4-1.4 2.3-2.3-2.3-2.3 1.4-1.4 2.3 2.3 2.3-2.3 1.4 1.4-2.3 2.3 2.3 2.3z" />
      </svg>
    )
  }
  if (provider === "gusto") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <circle cx="12" cy="12" r="10" fill="#F45D48" />
        <path fill="#fff" d="M13.5 16.2c-2.6 0-4.5-1.8-4.5-4.3s1.9-4.3 4.5-4.3c1.6 0 2.9.6 3.7 1.6l-1.5 1.4c-.5-.6-1.2-1-2.1-1-1.5 0-2.5 1-2.5 2.3s1 2.3 2.5 2.3c1.1 0 1.9-.5 2.2-1.3h-2.3v-1.7h4.3v.8c0 2.6-1.7 4.2-4.3 4.2z" />
      </svg>
    )
  }
  if (provider === "google_calendar") {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
        <rect x="6" y="8" width="36" height="34" rx="6" fill="#E8EAED" />
        <rect x="5" y="6" width="36" height="34" rx="6" fill="#FFFFFF" />
        <path fill="#1A73E8" d="M5 12c0-3.314 2.686-6 6-6h24c3.314 0 6 2.686 6 6v6H5v-6z" />
        <rect x="14" y="3" width="3.5" height="8" rx="1.75" fill="#EA4335" />
        <rect x="30.5" y="3" width="3.5" height="8" rx="1.75" fill="#EA4335" />
        <circle cx="15" cy="24" r="2.2" fill="#EA4335" />
        <circle cx="24" cy="24" r="2.2" fill="#FBBC05" />
        <circle cx="33" cy="24" r="2.2" fill="#34A853" />
        <circle cx="15" cy="33" r="2.2" fill="#4285F4" />
        <circle cx="24" cy="33" r="2.2" fill="#EA4335" />
        <circle cx="33" cy="33" r="2.2" fill="#FBBC04" />
      </svg>
    )
  }
  if (provider === "sheets") {
    return (
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
        <rect x="8" y="4" width="26" height="40" rx="3" fill="#0F9D58" />
        <path d="M34 4h6a4 4 0 0 1 4 4v6L34 4z" fill="#87CEAC" />
        <rect x="14" y="16" width="14" height="3" rx="1" fill="#fff" />
        <rect x="14" y="22" width="14" height="3" rx="1" fill="#fff" />
        <rect x="14" y="28" width="14" height="3" rx="1" fill="#fff" />
      </svg>
    )
  }
  if (provider === "airbnb") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <path fill="#FF5A5F" d="M12 2.4c.7 0 1.3.4 1.6 1l6.7 12.4c.7 1.3.5 2.8-.5 3.8-.9 1-2.4 1.3-3.7.8L12 18.6l-4.1 1.8c-1.3.5-2.8.2-3.7-.8-1-1-1.2-2.5-.5-3.8L10.4 3.4c.3-.6.9-1 1.6-1zm0 4.3-4.4 8.2c-.2.4-.1.8.2 1.1.3.3.7.4 1.1.2L12 14.6l3.1 1.6c.4.2.8.1 1.1-.2.3-.3.4-.7.2-1.1L12 6.7z" />
      </svg>
    )
  }
  if (provider === "guesty") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <circle cx="12" cy="12" r="10" fill="#635BFF" />
        <path d="M16.5 10.2A5 5 0 1 0 15 15.2H12.2v-2.4H17" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    )
  }
  if (provider === "vacation_rental_calendar") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect x="3" y="5" width="18" height="16" rx="3" fill="#00A3FF" />
        <path d="M8 3v4M16 3v4M3 10h18" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    )
  }
  if (provider === "zapier") {
    return <img src="/integrations/zapier.svg" alt="Zapier" width={Math.round(size * 3.4)} height={size} />
  }
  return (
    <span className="inline-flex items-center justify-center text-[10px] font-black text-slate-500">
      {String(provider).slice(0, 1).toUpperCase()}
    </span>
  )
}

export function IntegrationMark({
  provider,
  size = "sm",
  connected = true,
  title,
}: {
  provider: IntegrationProviderId | string
  size?: Size
  connected?: boolean
  title?: string
}) {
  const dim = SIZE[size]
  const label = title || PROVIDER_LABEL[provider as IntegrationProviderId] || String(provider)
  return (
    <span
      title={connected ? label : `${label} · ${tx("Not connected")}`}
      aria-label={label}
      className={`inline-flex ${dim.box} items-center justify-center rounded-full bg-slate-100 shadow-[0_1px_3px_rgba(15,23,42,0.16)] ring-1 ring-slate-200 dark:bg-navy-800 dark:ring-navy-700 ${
        connected ? "" : "opacity-45 grayscale"
      }`}
    >
      <IntegrationLogo provider={provider} size={dim.icon} />
    </span>
  )
}

export function ConnectedToolsStack({
  providers,
  connected,
  size = "sm",
  showDisconnected = true,
}: {
  providers: Array<IntegrationProviderId | string>
  connected: Iterable<string>
  size?: Size
  showDisconnected?: boolean
}) {
  const on = new Set(connected)
  const visible = providers.filter((provider) => showDisconnected || on.has(provider))
  if (!visible.length) return null
  return (
    <span className="inline-flex items-center">
      {visible.map((provider, index) => (
        <span key={provider} className={index === 0 ? "" : "-ml-2.5"} style={{ zIndex: visible.length - index }}>
          <IntegrationMark provider={provider} size={size} connected={on.has(provider)} />
        </span>
      ))}
    </span>
  )
}

type ConnectedSnapshot = {
  connected: string[]
}

let snapshotPromise: Promise<ConnectedSnapshot> | null = null

async function loadConnectedSnapshot(): Promise<ConnectedSnapshot> {
  if (!snapshotPromise) {
    snapshotPromise = (async () => {
      const [hub, qb, sheets] = await Promise.all([
        adminGet("/api/integrations/connections").catch(() => null),
        adminGet("/api/integrations/quickbooks").catch(() => null),
        adminGet("/api/company/google-sheet").catch(() => null),
      ])
      const connected = new Set<string>()
      const rows = hub?.data?.data?.connections
      if (Array.isArray(rows)) {
        rows.forEach((row: { provider?: string; status?: string }) => {
          if (row?.provider && row.status === "connected") connected.add(row.provider)
        })
      }
      if (qb?.data?.data?.connected || qb?.data?.data?.isConnected || qb?.data?.data?.realmId) {
        connected.add("quickbooks")
      }
      if (sheets?.data?.data?.connected || sheets?.data?.data?.connection) {
        connected.add("sheets")
      }
      return { connected: Array.from(connected) }
    })().catch(() => {
      snapshotPromise = null
      return { connected: [] }
    })
  }
  return snapshotPromise
}

export function useConnectedTools() {
  const [connected, setConnected] = useState<string[]>([])
  useEffect(() => {
    let alive = true
    void loadConnectedSnapshot().then((snap) => {
      if (alive) setConnected(snap.connected)
    })
    return () => {
      alive = false
    }
  }, [])
  return connected
}

export function PageConnectedTools({
  scope,
  size = "sm",
}: {
  scope: ToolScope
  size?: Size
}) {
  const connected = useConnectedTools()
  const { href } = useCompanyWorkspace()
  const providers = SCOPE_PROVIDERS[scope]
  return (
    <Link
      href={href("integrations")}
      title={tx("Connected tools")}
      className="inline-flex h-9 items-center gap-2 rounded-xl border border-control-border bg-white px-2.5 dark:border-navy-800 dark:bg-navy-950"
    >
      <ConnectedToolsStack providers={providers} connected={connected} size={size} />
      <span className="hidden text-[10px] font-bold uppercase tracking-wider text-slate-500 sm:inline">
        {tx("Connected tools")}
      </span>
    </Link>
  )
}
