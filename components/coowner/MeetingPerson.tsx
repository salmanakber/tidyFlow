"use client"

import AgentPortrait from "./AgentPortrait"

export default function MeetingPerson({
  name,
  role,
  avatarUrl,
  palette,
  speaking,
  host,
  size = "tile",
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

  return (
    <div className={`tfw-person ${speaking ? "speaking" : ""} ${size === "stage" ? "stage" : ""} ${host ? "host" : ""}`}>
      <div className="tfw-person-ring">
        {avatarUrl || !host ? (
          <AgentPortrait name={name} avatarUrl={avatarUrl} palette={colors} />
        ) : (
          <div className="tfw-person-fallback" style={{ background: `linear-gradient(135deg, ${colors[2]}, ${colors[0]})` }}>
            {(name || "?").slice(0, 1).toUpperCase()}
          </div>
        )}
      </div>
      <div className="tfw-person-meta">
        <b>{name}</b>
        <span>{role || (host ? "Host" : "")}</span>
        {speaking ? <em>Speaking</em> : null}
      </div>
    </div>
  )
}
