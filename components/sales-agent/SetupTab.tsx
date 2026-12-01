"use client"

import { useState } from "react"
import AIConfigTab from "./AIConfigTab"
import SettingsTab from "./SettingsTab"
import LogsTab from "./LogsTab"
import { SaSectionSidebar } from "./SalesAgentShell"

const SECTIONS = [
  { id: "email" as const, label: "Email & find", hint: "SMTP · Places" },
  { id: "ai" as const, label: "AI keys", hint: "Groq · Gemini" },
  { id: "logs" as const, label: "System logs", hint: "Audit" },
]

type SectionId = (typeof SECTIONS)[number]["id"]

export default function SetupTab() {
  const [section, setSection] = useState<SectionId>("email")

  return (
    <SaSectionSidebar
      sections={SECTIONS}
      active={section}
      onSelect={(id) => setSection(id as SectionId)}
    >
      <div className="min-h-[420px]">
        {section === "email" && <SettingsTab />}
        {section === "ai" && <AIConfigTab />}
        {section === "logs" && <LogsTab />}
      </div>
    </SaSectionSidebar>
  )
}
