"use client"

/**
 * Kept for compatibility — main page now routes Campaigns / Templates / Sent / Unibox
 * via the sticky app sidebar (Instantly-style).
 */
import { useState } from "react"
import CampaignsTab from "./CampaignsTab"
import TemplatesTab from "./TemplatesTab"
import SentEmailsTab from "./SentEmailsTab"
import RepliesTab from "./RepliesTab"
import { SaSectionSidebar } from "./SalesAgentShell"

const SECTIONS = [
  { id: "campaigns" as const, label: "Campaigns", hint: "Sequences" },
  { id: "templates" as const, label: "Templates", hint: "Copy packs" },
  { id: "sent" as const, label: "Outbox", hint: "Queued / sent" },
  { id: "replies" as const, label: "Unibox", hint: "Replies" },
]

type SectionId = (typeof SECTIONS)[number]["id"]

export default function OutreachTab() {
  const [section, setSection] = useState<SectionId>("campaigns")

  return (
    <SaSectionSidebar
      sections={SECTIONS}
      active={section}
      onSelect={(id) => setSection(id as SectionId)}
    >
      <div className="min-h-[420px]">
        {section === "campaigns" && <CampaignsTab />}
        {section === "templates" && <TemplatesTab />}
        {section === "sent" && <SentEmailsTab />}
        {section === "replies" && <RepliesTab />}
      </div>
    </SaSectionSidebar>
  )
}
