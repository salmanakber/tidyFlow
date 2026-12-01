"use client"

import type { ReactNode } from "react"
import {
  Bot,
  Search,
  Megaphone,
  Inbox,
  BarChart3,
  Settings2,
  Mail,
  FileText,
  Maximize2,
  Minimize2,
  type LucideIcon,
} from "lucide-react"

export type SaNavId =
  | "autopilot"
  | "leads"
  | "campaigns"
  | "templates"
  | "sent"
  | "unibox"
  | "analytics"
  | "setup"

const NAV: { id: SaNavId; label: string; hint?: string; icon: LucideIcon }[] = [
  { id: "autopilot", label: "Autopilot", hint: "Start here", icon: Bot },
  { id: "templates", label: "Templates", hint: "Email copy", icon: FileText },
  { id: "campaigns", label: "Campaigns", hint: "Assign to Autopilot", icon: Megaphone },
  { id: "leads", label: "Lead list", hint: "See companies", icon: Search },
  { id: "sent", label: "Outbox", hint: "Sent mail", icon: Mail },
  { id: "unibox", label: "Replies", hint: "Inbox", icon: Inbox },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "setup", label: "Keys & SMTP", hint: "Connect", icon: Settings2 },
]

export function SalesAgentShell({
  active,
  onNavigate,
  children,
  title,
  subtitle,
  actions,
  fullscreen,
  onToggleFullscreen,
}: {
  active: SaNavId
  onNavigate: (id: SaNavId) => void
  children: ReactNode
  title: string
  subtitle?: string
  actions?: ReactNode
  fullscreen?: boolean
  onToggleFullscreen?: () => void
}) {
  return (
    <div
      className={`sa-shell flex min-h-0 flex-col bg-[#F4F5F8] ${
        fullscreen ? "h-full min-h-0" : "min-h-[calc(100vh-5rem)]"
      }`}
    >
      {/* Compact header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E7F0] bg-white px-2 py-2 sm:px-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-[#D98E04]">
            AI Sales Agent
          </p>
          <h1 className="truncate text-base font-semibold text-[#0B1B3B] sm:text-lg">{title}</h1>
          {subtitle ? (
            <p className="hidden truncate text-[11px] text-[#6B7388] sm:block">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {actions}
          {onToggleFullscreen ? (
            <button
              type="button"
              onClick={onToggleFullscreen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D8DCE6] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0B1B3B] hover:border-[#D98E04] hover:text-[#D98E04]"
              title={fullscreen ? "Exit fullscreen" : "Fullscreen (hide admin sidebar)"}
            >
              {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              {fullscreen ? "Exit" : "Fullscreen"}
            </button>
          ) : null}
        </div>
      </div>

      {/* Primary top navbar tabs */}
      <div className="border-b border-[#E3E7F0] bg-white px-1.5 sm:px-2">
        <nav className="flex gap-0.5 overflow-x-auto py-1.5" aria-label="AI Sales Agent">
          {NAV.map((item) => {
            const Icon = item.icon
            const on = active === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                title={item.hint}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
                  on
                    ? "bg-[#0B1B3B] text-white shadow-sm"
                    : "text-[#5B6478] hover:bg-[#F3F5F9] hover:text-[#0B1B3B]"
                }`}
              >
                <Icon className={`h-3.5 w-3.5 ${on ? "text-[#F0C15A]" : ""}`} />
                <span className="flex flex-col items-start leading-tight">
                  <span>{item.label}</span>
                  {item.hint && !on ? (
                    <span className="hidden text-[9px] font-medium text-[#A6ADBD] sm:block">{item.hint}</span>
                  ) : null}
                </span>
              </button>
            )
          })}
        </nav>
        <p className="hidden border-t border-[#F0F2F6] px-1 pb-1.5 pt-1 text-[11px] text-[#6B7388] sm:block">
          <span className="font-semibold text-[#0B1B3B]">Easy path:</span> Templates → Campaigns (blank OK) →
          Autopilot (turn Continuous on + Save) → Lead list to review companies. Keys & SMTP only if send/AI fail.
        </p>
      </div>

      {/* Content — tight padding, full width */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3 sm:py-3">{children}</div>
    </div>
  )
}

/** Horizontal sub-tabs (replaces confusing left sub-sidebar) */
export function SaSubTabs({
  sections,
  active,
  onSelect,
  children,
}: {
  sections: { id: string; label: string }[]
  active: string
  onSelect: (id: string) => void
  children: ReactNode
}) {
  return (
    <div className="space-y-2.5">
      <div className="overflow-x-auto rounded-xl border border-[#E3E7F0] bg-white p-1 shadow-sm">
        <div className="flex gap-0.5">
          {sections.map((s) => {
            const on = active === s.id
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelect(s.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
                  on
                    ? "bg-[#0B1B3B] text-white"
                    : "text-[#5B6478] hover:bg-[#F6F7FB] hover:text-[#0B1B3B]"
                }`}
              >
                {s.label}
              </button>
            )
          })}
        </div>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

/** @deprecated use SaSubTabs — kept so old imports keep working */
export const SaSectionSidebar = SaSubTabs
