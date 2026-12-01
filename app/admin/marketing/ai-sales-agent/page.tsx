"use client"

import { useEffect, useMemo, useState } from "react"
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
    title: "Autopilot",
    subtitle: "Find, score, and email while offline",
  },
  leads: {
    title: "Lead finder",
    subtitle: "Search markets and enrich leads",
  },
  campaigns: {
    title: "Campaigns",
    subtitle: "Sequences and pacing",
  },
  templates: {
    title: "Templates",
    subtitle: "Copy packs for outreach steps",
  },
  sent: {
    title: "Outbox",
    subtitle: "Queued and sent mail",
  },
  unibox: {
    title: "Unibox",
    subtitle: "All replies in one place",
  },
  analytics: {
    title: "Analytics",
    subtitle: "Pipeline and reply stats",
  },
  setup: {
    title: "Setup",
    subtitle: "SMTP, AI keys, schedules",
  },
}

export default function AISalesAgentPage() {
  const [active, setActive] = useState<SaNavId>("autopilot")
  const [fullscreen, setFullscreen] = useState(false)
  const meta = useMemo(() => META[active], [active])

  useEffect(() => {
    if (!fullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullscreen(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [fullscreen])

  return (
    <AdminLayout
      immersive={fullscreen}
      immersiveTitle="AI Sales Agent"
      onExitImmersive={() => setFullscreen(false)}
    >
      <div className={fullscreen ? "h-full bg-[#F4F5F8]" : "-m-3 min-h-full bg-[#F4F5F8] sm:-m-6"}>
        <SalesAgentShell
          active={active}
          onNavigate={setActive}
          title={meta.title}
          subtitle={meta.subtitle}
          fullscreen={fullscreen}
          onToggleFullscreen={() => setFullscreen((v) => !v)}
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
    </AdminLayout>
  )
}
