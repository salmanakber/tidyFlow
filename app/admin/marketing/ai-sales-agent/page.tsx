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
    subtitle: "One place to turn finding + emailing on — follow the checklist",
  },
  leads: {
    title: "Lead list",
    subtitle: "Companies Autopilot (or Find) already saved",
  },
  campaigns: {
    title: "Campaigns",
    subtitle: "Create a blank template campaign, then assign it in Autopilot",
  },
  templates: {
    title: "Templates",
    subtitle: "Write the email copy first — campaigns use these",
  },
  sent: {
    title: "Outbox",
    subtitle: "Queued and sent mail",
  },
  unibox: {
    title: "Replies",
    subtitle: "Inbound replies in one place",
  },
  analytics: {
    title: "Analytics",
    subtitle: "Pipeline and reply stats",
  },
  setup: {
    title: "Keys & SMTP",
    subtitle: "Connect Brevo/Resend and AI keys — only when missing",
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
          {active === "autopilot" && <AutopilotTab onNavigate={setActive} />}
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
