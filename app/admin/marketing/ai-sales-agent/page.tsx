"use client"

import { useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import { Bot, Search, Send, Settings, LayoutDashboard } from "lucide-react"
import AutopilotTab from "@/components/sales-agent/AutopilotTab"
import DashboardTab from "@/components/sales-agent/DashboardTab"
import LeadDiscoveryTab from "@/components/sales-agent/LeadDiscoveryTab"
import OutreachTab from "@/components/sales-agent/OutreachTab"
import SetupTab from "@/components/sales-agent/SetupTab"

type TabId = "autopilot" | "overview" | "leads" | "outreach" | "setup"

const TABS: { id: TabId; label: string; icon: any; blurb: string }[] = [
  { id: "autopilot", label: "Autopilot", icon: Bot, blurb: "Offline find + email" },
  { id: "leads", label: "Find leads", icon: Search, blurb: "Search now" },
  { id: "outreach", label: "Outreach", icon: Send, blurb: "Campaigns & inbox" },
  { id: "overview", label: "Stats", icon: LayoutDashboard, blurb: "Results" },
  { id: "setup", label: "Setup", icon: Settings, blurb: "SMTP · AI · cron" },
]

export default function AISalesAgentPage() {
  const [activeTab, setActiveTab] = useState<TabId>("autopilot")

  return (
    <AdminLayout>
      <div className="min-h-full bg-[#F4F5F8]">
        <div className="mx-auto max-w-[1180px] p-4 md:p-6">
          <div className="mb-5">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D98E04]">
              Marketing
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-[#0B1B3B] md:text-[28px]">
              AI Sales Agent
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-[#5B6478]">
              Find cleaning companies, score them, and email from your own stack — while you are
              offline. Built to avoid paid lead tools.
            </p>
          </div>

          {/* Simple primary nav */}
          <div className="mb-6 flex gap-1 overflow-x-auto rounded-2xl border border-[#E3E7F0] bg-white p-1.5 shadow-[0_1px_2px_rgba(11,27,59,0.04)]">
            {TABS.map((tab) => {
              const Icon = tab.icon
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex min-w-[7.5rem] flex-1 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? "bg-[#0B1B3B] text-white shadow-sm"
                      : "text-[#0B1B3B] hover:bg-[#F6F7FB]"
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[#D98E04]" : "text-[#8890A0]"}`} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{tab.label}</span>
                    <span className={`block truncate text-[11px] ${active ? "text-white/55" : "text-[#A6ADBD]"}`}>
                      {tab.blurb}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>

          {activeTab === "autopilot" && <AutopilotTab />}
          {activeTab === "overview" && <DashboardTab />}
          {activeTab === "leads" && <LeadDiscoveryTab />}
          {activeTab === "outreach" && <OutreachTab />}
          {activeTab === "setup" && <SetupTab />}
        </div>
      </div>
    </AdminLayout>
  )
}
