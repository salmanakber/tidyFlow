"use client"

import { useMemo, useState } from "react"
import AdminLayout from "@/components/AdminLayout"
import {
  SalesAgentShell,
  type SaNavId,
} from "@/components/sales-agent/SalesAgentShell"
import AutopilotTab from "@/components/sales-agent/AutopilotTab"
import DashboardTab from "@/components/sales-agent/DashboardTab"
import LeadDiscoveryTab from "@/components/sales-agent/LeadDiscoveryTab"
import CampaignsTab from "@/components/sales-agent/CampaignsTab"
import TemplatesTab from "@/components/sales-agent/TemplatesTab"
import SentEmailsTab from "@/components/sales-agent/SentEmailsTab"
import RepliesTab from "@/components/sales-agent/RepliesTab"
import SetupTab from "@/components/sales-agent/SetupTab"

const META: Record<SaNavId, { title: string; subtitle: string }> = {
  autopilot: {
    title: "Autopilot agent",
    subtitle: "Find leads, score, and send while you are offline — your SMTP & AI only",
  },
  leads: {
    title: "Lead finder",
    subtitle: "Prospect cleaning companies by market, then enrich with AI",
  },
  campaigns: {
    title: "Campaigns",
    subtitle: "Multi-step sequences with pacing, variants, and skip-if-replied",
  },
  templates: {
    title: "Email templates",
    subtitle: "Reusable copy packs for day 0 / day 2 / day 5 follow-ups",
  },
  sent: {
    title: "Outbox",
    subtitle: "Queued, delayed, and delivered mail — flush stuck sends here",
  },
  unibox: {
    title: "Unibox",
    subtitle: "All replies in one place — like Instantly’s unified inbox",
  },
  analytics: {
    title: "Analytics",
    subtitle: "Sends, opens, replies, and pipeline health",
  },
  setup: {
    title: "Setup",
    subtitle: "SMTP, Places, AI keys, schedules, and danger zone",
  },
}

export default function AISalesAgentPage() {
  const [active, setActive] = useState<SaNavId>("autopilot")
  const meta = useMemo(() => META[active], [active])

  return (
    <AdminLayout>
      <div className="min-h-full bg-[#EEF1F6] p-3 md:p-5">
        <div className="mx-auto max-w-[1400px]">
          <SalesAgentShell
            active={active}
            onNavigate={setActive}
            title={meta.title}
            subtitle={meta.subtitle}
          >
            {active === "autopilot" && <AutopilotTab />}
            {active === "leads" && <LeadDiscoveryTab />}
            {active === "campaigns" && <CampaignsTab />}
            {active === "templates" && <TemplatesTab />}
            {active === "sent" && <SentEmailsTab />}
            {active === "unibox" && <RepliesTab />}
            {active === "analytics" && <DashboardTab />}
            {active === "setup" && <SetupTab />}
          </SalesAgentShell>
        </div>
      </div>
    </AdminLayout>
  )
}
