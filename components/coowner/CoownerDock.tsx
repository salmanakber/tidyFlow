"use client"

import { useEffect, useState } from "react"
import { X } from "lucide-react"
import { coownerGet } from "@/lib/coowner/client"
import CoownerChat from "./CoownerChat"
import AgentAvatar from "./AgentAvatar"
import "./coowner.css"
import type { CoownerAgentView } from "./types"
import { tx, useTx } from "@/i18n/useTx"

export default function CoownerDock({
  open,
  seedPrompt,
  onClose,
}: {
  open: boolean
  seedPrompt?: string
  onClose: () => void
}) {
  const tx = useTx()
  const [agent, setAgent] = useState<CoownerAgentView | null>(null)
  const [loading, setLoading] = useState(false)
  const [presence, setPresence] = useState("idle")
  useEffect(() => {
    if (!open) return
    setLoading(true)
    void coownerGet<CoownerAgentView[]>("/api/coowner/agents")
      .then((rows) => setAgent(rows[0] || null))
      .catch(() => setAgent(null))
      .finally(() => setLoading(false))
  }, [open])

  if (!open) return null
  const palette = agent?.colorPalette || (["#0EA880", "#34D399", "#38BDF8"] as [string, string, string])

  return (
    <aside className="tfw tfw-dock" style={{ ["--tfw-c1" as any]: palette[0], ["--tfw-c2" as any]: palette[1], ["--tfw-c3" as any]: palette[2] }}>
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
        <div className="relative h-12 w-12 overflow-hidden rounded-2xl">
          {agent ? <AgentAvatar agent={agent} size={48} /> : <div className="grid h-full w-full place-items-center bg-white/10 text-sm font-bold">A</div>}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">{agent?.name || tx("AI Workforce")}</p>
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#8FA5B5]">{presence}</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-2 hover:bg-white/10" aria-label={tx("Close AI Workforce panel")}>
          <X size={16} />
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {loading ? (
          <p className="p-4 text-sm text-[#8FA5B5]">{tx("Loading your agent…")}</p>
        ) : agent ? (
          <CoownerChat
            agent={agent}
            compact
            seedPrompt={seedPrompt}
            onPresence={setPresence}
          />
        ) : (
          <p className="p-4 text-sm text-[#8FA5B5]">{tx("Hire an agent from AI Workforce to start chatting.")}</p>
        )}
      </div>
    </aside>
  )
}
