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

const NAV: { id: SaNavId; label: string; hint: string; icon: LucideIcon; group: string }[] = [
  { id: "autopilot", label: "Autopilot", hint: "Agent", icon: Bot, group: "Agent" },
  { id: "leads", label: "Lead finder", hint: "Prospect", icon: Search, group: "Pipeline" },
  { id: "campaigns", label: "Campaigns", hint: "Sequences", icon: Megaphone, group: "Pipeline" },
  { id: "templates", label: "Templates", hint: "Copy", icon: FileText, group: "Pipeline" },
  { id: "sent", label: "Outbox", hint: "Queue", icon: Mail, group: "Inbox" },
  { id: "unibox", label: "Unibox", hint: "Replies", icon: Inbox, group: "Inbox" },
  { id: "analytics", label: "Analytics", hint: "Stats", icon: BarChart3, group: "Insights" },
  { id: "setup", label: "Setup", hint: "Keys", icon: Settings2, group: "System" },
]

export function SalesAgentShell({
  active,
  onNavigate,
  children,
  title,
  subtitle,
  actions,
}: {
  active: SaNavId
  onNavigate: (id: SaNavId) => void
  children: ReactNode
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  const groups = Array.from(new Set(NAV.map((n) => n.group)))

  return (
    <div className="sa-shell relative min-h-[calc(100vh-4rem)] overflow-hidden rounded-2xl border border-[#E4E7EE] bg-[#F7F8FB] shadow-[0_8px_40px_rgba(11,27,59,0.06)]">
      {/* Ambient premium wash */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_420px_at_0%_-10%,rgba(217,142,4,0.08),transparent_55%),radial-gradient(700px_360px_at_100%_0%,rgba(11,27,59,0.06),transparent_50%)]" />

      <div className="relative flex min-h-[calc(100vh-4rem)]">
        {/* Sticky left app rail */}
        <aside className="sticky top-0 z-20 hidden h-[calc(100vh-4rem)] w-[220px] shrink-0 flex-col border-r border-[#E4E7EE] bg-white/90 backdrop-blur-xl lg:flex">
          <div className="border-b border-[#EEF0F5] px-4 py-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#D98E04]">
              Sales Agent
            </p>
            <p className="mt-1 text-sm font-semibold text-[#0B1B3B]">Command center</p>
          </div>
          <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
            {groups.map((group) => (
              <div key={group}>
                <p className="mb-1 px-2 text-[10px] font-bold uppercase tracking-wider text-[#A6ADBD]">
                  {group}
                </p>
                <div className="space-y-0.5">
                  {NAV.filter((n) => n.group === group).map((item) => {
                    const Icon = item.icon
                    const on = active === item.id
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onNavigate(item.id)}
                        className={`group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                          on
                            ? "bg-[#0B1B3B] text-white shadow-[0_6px_18px_rgba(11,27,59,0.28)]"
                            : "text-[#3E4960] hover:bg-[#F3F5F9]"
                        }`}
                      >
                        <span
                          className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                            on ? "bg-white/10 text-[#F0C15A]" : "bg-[#F3F5F9] text-[#6B7388]"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-semibold">{item.label}</span>
                          <span className={`block truncate text-[10px] ${on ? "text-white/50" : "text-[#A6ADBD]"}`}>
                            {item.hint}
                          </span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </nav>
          <div className="border-t border-[#EEF0F5] px-3 py-3">
            <p className="text-[10px] leading-relaxed text-[#8890A0]">
              Built like Instantly / lemlist — find, sequence, unibox — on your SMTP & AI keys.
            </p>
          </div>
        </aside>

        {/* Main column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile nav */}
          <div className="flex gap-1 overflow-x-auto border-b border-[#E4E7EE] bg-white/90 px-2 py-2 backdrop-blur lg:hidden">
            {NAV.map((item) => {
              const Icon = item.icon
              const on = active === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    on ? "bg-[#0B1B3B] text-white" : "bg-[#F3F5F9] text-[#5B6478]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              )
            })}
          </div>

          <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E7EE] bg-white/80 px-4 py-3 backdrop-blur-xl md:px-6">
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold tracking-tight text-[#0B1B3B] md:text-xl">
                {title}
              </h1>
              {subtitle ? (
                <p className="mt-0.5 truncate text-xs text-[#6B7388] md:text-sm">{subtitle}</p>
              ) : null}
            </div>
            {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-4 md:px-5 md:py-5">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** Sticky in-page section rail — jump without long scroll hunting */
export function SaSectionSidebar({
  sections,
  active,
  onSelect,
  children,
}: {
  sections: { id: string; label: string; hint?: string }[]
  active: string
  onSelect: (id: string) => void
  children: ReactNode
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[180px_minmax(0,1fr)] xl:grid-cols-[200px_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-[4.5rem] lg:self-start">
        <div className="rounded-2xl border border-[#E4E7EE] bg-white/90 p-2 shadow-sm backdrop-blur">
          <p className="px-2 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-[#A6ADBD]">
            On this page
          </p>
          <div className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5 lg:overflow-visible">
            {sections.map((s) => {
              const on = active === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelect(s.id)}
                  className={`w-full shrink-0 rounded-xl px-2.5 py-2 text-left transition ${
                    on
                      ? "bg-[#0B1B3B] text-white"
                      : "text-[#4A5568] hover:bg-[#F3F5F9]"
                  }`}
                >
                  <span className="block text-[12px] font-semibold">{s.label}</span>
                  {s.hint ? (
                    <span className={`block text-[10px] ${on ? "text-white/50" : "text-[#A6ADBD]"}`}>
                      {s.hint}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
