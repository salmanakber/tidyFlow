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
const SIZE: Record<Size, { box: string; icon: number; radius: string }> = {
  xs: { box: "h-[18px] w-[18px]", icon: 16, radius: "rounded-[5px]" },
  sm: { box: "h-5 w-5", icon: 18, radius: "rounded-md" },
  md: { box: "h-8 w-8", icon: 28, radius: "rounded-lg" },
}

const LOGO_SRC: Record<string, string> = {
  quickbooks: "/integrations/quickbooks.png",
  xero: "/integrations/xero.png",
  gusto: "/integrations/gusto.png",
  google_calendar: "/integrations/google_calendar.png",
  sheets: "/integrations/google_sheets.png",
  airbnb: "/integrations/airbnb.png",
  guesty: "/integrations/guesty.png",
  google_review: "/integrations/google_review.png",
  stripe: "/integrations/stripe.png",
}

export function IntegrationLogo({
  provider,
  size = 14,
}: {
  provider: IntegrationProviderId | string
  size?: number
}) {
  const src = LOGO_SRC[provider]
  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className="rounded-[22%] object-contain"
        style={{ width: size, height: size }}
      />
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
      className={`inline-flex ${dim.box} ${dim.radius} items-center justify-center overflow-hidden bg-white ring-1 ring-slate-200/90 dark:bg-navy-900 dark:ring-navy-700 ${
        connected ? "" : "opacity-40 grayscale"
      }`}
    >
      <IntegrationLogo provider={provider} size={dim.icon} />
    </span>
  )
}

export function ConnectedToolsStack({
  providers,
  connected,
  size = "xs",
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
  const overlap = size === "md" ? "-ml-1.5" : "-ml-1"
  return (
    <span className="inline-flex items-center">
      {visible.map((provider, index) => (
        <span
          key={provider}
          className={`${index === 0 ? "" : overlap} rounded-[5px] ring-1 ring-white dark:ring-navy-950`}
          style={{ zIndex: visible.length - index }}
        >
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
  size = "xs",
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
      className="inline-flex h-8 items-center gap-1.5 px-0.5 text-slate-500 transition hover:text-navy-900 dark:hover:text-white"
    >
      <ConnectedToolsStack providers={providers} connected={connected} size={size} />
      <span className="hidden text-[10px] font-semibold tracking-wide text-slate-500 sm:inline">
        {tx("Connected tools")}
      </span>
    </Link>
  )
}
