"use client"

import type { CoownerAgentView } from "./types"

export default function AgentAvatar({
  agent,
  size = 64,
}: {
  agent: Pick<CoownerAgentView, "name" | "avatarUrl" | "colorPalette">
  size?: number
}) {
  const palette = agent.colorPalette || ["#0EA880", "#34D399", "#38BDF8"]
  return (
    <div
      className="tfw-avatar"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(14, Math.round(size * 0.38)),
        ["--k1" as any]: palette[0],
        ["--k3" as any]: palette[2],
      }}
    >
      {agent.avatarUrl ? <img src={agent.avatarUrl} alt="" /> : agent.name[0]}
    </div>
  )
}
