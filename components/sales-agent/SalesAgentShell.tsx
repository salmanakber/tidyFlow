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

type NavItem = { id: SaNavId; label: string; icon: LucideIcon; group?: "auto" | "manual" | "more" }

const NAV: NavItem[] = [
  { id: "autopilot", label: "Autopilot", icon: Bot, group: "auto" },
  { id: "campaigns", label: "Campaigns", icon: Megaphone, group: "auto" },
  { id: "templates", label: "Templates", icon: FileText, group: "auto" },
  { id: "leads", label: "Manual Find", icon: Search, group: "manual" },
  { id: "sent", label: "Outbox", icon: Mail, group: "more" },
  { id: "unibox", label: "Replies", icon: Inbox, group: "more" },
  { id: "analytics", label: "Analytics", icon: BarChart3, group: "more" },
  { id: "setup", label: "Setup", icon: Settings2, group: "more" },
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
  const renderBtn = (item: NavItem) => {
    const Icon = item.icon
    const on = active === item.id
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onNavigate(item.id)}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
          on
            ? "bg-[#0B1B3B] text-white shadow-sm"
            : "text-[#5B6478] hover:bg-[#F3F5F9] hover:text-[#0B1B3B]"
        }`}
      >
        <Icon className={`h-3.5 w-3.5 ${on ? "text-[#F0C15A]" : ""}`} />
        {item.label}
      </button>
    )
  }

  const auto = NAV.filter((n) => n.group === "auto")
  const manual = NAV.filter((n) => n.group === "manual")
  const more = NAV.filter((n) => n.group === "more")

  return (
    <div
      className={`sa-shell flex min-h-0 flex-col bg-[#F4F5F8] ${
        fullscreen ? "h-full min-h-0" : "min-h-[calc(100vh-5rem)]"
      }`}
    >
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
              title={fullscreen ? "Exit fullscreen" : "Fullscreen"}
            >
              {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              {fullscreen ? "Exit" : "Fullscreen"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="border-b border-[#E3E7F0] bg-white px-1.5 sm:px-2">
        <nav className="flex items-center gap-1 overflow-x-auto py-1.5" aria-label="AI Sales Agent">
          <span className="mr-0.5 hidden shrink-0 px-1 text-[9px] font-bold uppercase tracking-wider text-[#A6ADBD] sm:inline">
            Auto
          </span>
          {auto.map(renderBtn)}
          <span className="mx-1 hidden h-5 w-px shrink-0 bg-[#E3E7F0] sm:block" aria-hidden />
          <span className="mr-0.5 hidden shrink-0 px-1 text-[9px] font-bold uppercase tracking-wider text-[#A6ADBD] sm:inline">
            Manual
          </span>
          {manual.map(renderBtn)}
          <span className="mx-1 hidden h-5 w-px shrink-0 bg-[#E3E7F0] sm:block" aria-hidden />
          {more.map(renderBtn)}
        </nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2 sm:px-3 sm:py-3">{children}</div>
    </div>
  )
}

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

export const SaSectionSidebar = SaSubTabs
