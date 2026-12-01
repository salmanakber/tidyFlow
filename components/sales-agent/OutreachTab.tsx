"use client"

import { useState } from "react"
import CampaignsTab from "./CampaignsTab"
import TemplatesTab from "./TemplatesTab"
import SentEmailsTab from "./SentEmailsTab"
import RepliesTab from "./RepliesTab"
import { SaSubTabs } from "./SalesAgentShell"

const SECTIONS = [
  { id: "campaigns" as const, label: "Campaigns" },
  { id: "templates" as const, label: "Templates" },
  { id: "sent" as const, label: "Outbox" },
  { id: "replies" as const, label: "Unibox" },
]

type SectionId = (typeof SECTIONS)[number]["id"]

export default function OutreachTab() {
  const [section, setSection] = useState<SectionId>("campaigns")

  return (
    <SaSubTabs
      sections={SECTIONS}
      active={section}
      onSelect={(id) => setSection(id as SectionId)}
    >
      <div className="min-h-[360px]">
        {section === "campaigns" && <CampaignsTab />}
        {section === "templates" && <TemplatesTab />}
        {section === "sent" && <SentEmailsTab />}
        {section === "replies" && <RepliesTab />}
      </div>
    </SaSubTabs>
  )
}
