"use client"

import { avatarLookFor } from "@/lib/coowner/avatar"
import AgentStage from "./AgentStage"
import type { CoownerAgentView } from "./types"

export default function MeetingPerson({
  id,
  name,
  role,
  avatarUrl,
  palette,
  gender,
  speaking,
  host,
  size = "tile",
  avatarType,
  avatarRef,
}: {
  id: string
  name: string
  role?: string
  avatarUrl?: string | null
  palette?: [string, string, string]
  gender?: "male" | "female"
  speaking?: boolean
  host?: boolean
  size?: "tile" | "stage"
  avatarType?: string | null
  avatarRef?: string | null
}) {
  const colors = palette || ["#0EA880", "#34D399", "#38BDF8"]
  const look = avatarLookFor({ avatarType, avatarUrl })
  const usePortrait = !host && look === "stork"
  const agent = {
    id: Number(id) || 0,
    name,
    role: role || "",
    roleLabel: role || "",
    tone: "professional",
    status: "active",
    authorityPreset: "balanced",
    colorPalette: colors,
    phoneStatus: "none",
    monthlyCreditLimit: 0,
    monthlyBudgetCents: 0,
    gender,
    avatarType: look,
    avatarRef,
    avatarUrl,
    starterChips: [],
  } as CoownerAgentView

  return (
    <div className={`tfw-person ${speaking ? "speaking" : ""} ${size === "stage" ? "stage" : ""} ${host ? "host" : ""}`}>
      <div className="tfw-person-ring">
        {usePortrait ? (
          <AgentStage agent={agent} presence="acting" speakTarget={size === "stage" && Boolean(speaking)} />
        ) : avatarUrl ? (
          <img src={avatarUrl} alt="" className="tfw-person-photo" />
        ) : (
          <div className="tfw-person-fallback" style={{ background: `linear-gradient(135deg, ${colors[2]}, ${colors[0]})` }}>
            {(name || "?").slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
      <div className="tfw-person-meta">
        <b>{name}</b>
        <span>{speaking ? "Speaking" : role || (host ? "Host" : "")}</span>
      </div>
    </div>
  )
}
