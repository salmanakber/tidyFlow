"use client"

import AgentPortrait from "./AgentPortrait"
import { tx } from "@/i18n/useTx"

export default function MeetingPerson({
  name,
  role,
  avatarUrl,
  palette,
  speaking,
  listening,
  status,
  host,
  size = "tile",
  layout = "card",
}: {
  id: string
  name: string
  role?: string
  avatarUrl?: string | null
  palette?: [string, string, string]
  gender?: "male" | "female"
  speaking?: boolean
  listening?: boolean
  status?: string
  host?: boolean
  size?: "tile" | "stage"
  layout?: "card" | "portrait"
  avatarType?: string | null
  avatarRef?: string | null
}) {
  const colors = palette || (host ? ["#1d4e6b", "#F59E0B", "#24556f"] : ["#0EA880", "#34D399", "#38BDF8"])
  const state = speaking ? "Speaking" : listening ? "Listening" : status || tx("Available")

  return (
    <div className={`tfw-person ${speaking ? "speaking" : ""} ${listening ? "listening" : ""} ${size === "stage" ? "stage" : ""} ${layout === "portrait" ? "portrait" : ""} ${host ? "host" : ""}`}>
      <div className="tfw-person-ring">
        <div className="tfw-person-clip">
          {avatarUrl || !host ? (
            <AgentPortrait name={name} avatarUrl={avatarUrl} palette={colors} />
          ) : (
            <div className="tfw-person-fallback" style={{ background: `linear-gradient(160deg, ${colors[2]}, ${colors[0]})` }}>
              {(name || "?").slice(0, 1).toUpperCase()}
            </div>
          )}
        </div>
        {layout === "portrait" ? <i className={`tfw-person-online ${speaking ? "talking" : ""}`} /> : null}
      </div>
      <div className="tfw-person-meta">
        <div>
          <b>{name}</b>
          <span>{role ? tx(role) : host ? tx("Host") : ""}</span>
        </div>
        <em className={speaking ? "talk" : listening ? "listen" : ""}>{state ? tx(state) : ""}</em>
      </div>
      {speaking ? (
        <span className="tfw-speak-bars" aria-hidden="true">
          <i /><i /><i /><i />
        </span>
      ) : null}
    </div>
  )
}
