"use client"

import { useState } from "react"
import AIConfigTab from "./AIConfigTab"
import SettingsTab from "./SettingsTab"
import LogsTab from "./LogsTab"
import { SaSubTabs } from "./SalesAgentShell"

const SECTIONS = [
  { id: "email" as const, label: "Email & find" },
  { id: "ai" as const, label: "AI keys" },
  { id: "logs" as const, label: "Logs" },
]

type SectionId = (typeof SECTIONS)[number]["id"]

export default function SetupTab() {
  const [section, setSection] = useState<SectionId>("email")

  return (
    <SaSubTabs
      sections={SECTIONS}
      active={section}
      onSelect={(id) => setSection(id as SectionId)}
    >
      <div className="min-h-[360px]">
        {section === "email" && <SettingsTab />}
        {section === "ai" && <AIConfigTab />}
        {section === "logs" && <LogsTab />}
      </div>
    </SaSubTabs>
  )
}
