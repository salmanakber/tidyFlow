"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, X } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { coownerGet } from "@/lib/coowner/client"
import CoownerChat from "./CoownerChat"
import AgentPortrait from "./AgentPortrait"
import "./coowner.css"
import type { CoownerAgentView } from "./types"
import { isMcpConnectorAgent } from "@/lib/coowner/mcp-agent"
import { useTx } from "@/i18n/useTx"

const PRESENCE_LABEL: Record<string, string> = {
  idle: "Watching your business",
  thinking: "Thinking…",
  acting: "Working on it…",
  waiting: "Needs your decision",
  paused: "Paused",
  listening: "Listening…",
  transcribing: "Working on it…",
  speaking: "Speaking",
}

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
  const { href } = useCompanyWorkspace()
  const [agents, setAgents] = useState<CoownerAgentView[]>([])
  const [agentId, setAgentId] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [presence, setPresence] = useState("idle")
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    void coownerGet<CoownerAgentView[]>("/api/coowner/agents")
      .then((rows) => {
        const active = (rows || []).filter((row) => row.status !== "archived" && !isMcpConnectorAgent(row))
        setAgents(active)
        setAgentId((current) => (current && active.some((row) => row.id === current) ? current : active[0]?.id || null))
      })
      .catch(() => {
        setAgents([])
        setAgentId(null)
      })
      .finally(() => setLoading(false))
  }, [open])

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    const previous = document.body.style.overflow
    document.body.style.overflow = "hidden"
    window.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = previous
      window.removeEventListener("keydown", onKey)
    }
  }, [open, onClose])

  const agent = useMemo(() => agents.find((row) => row.id === agentId) || null, [agents, agentId])

  if (!open) return null
  const palette = agent?.colorPalette || (["#0EA880", "#34D399", "#38BDF8"] as [string, string, string])
  const status = agent?.status === "paused" ? "paused" : presence

  return (
    <>
      <button type="button" className="tfw-dock-scrim" aria-label={tx("Close AI Workforce panel")} onClick={onClose} />
      <aside
        className="tfw tfw-dock"
        role="dialog"
        aria-modal="true"
        aria-label={tx("Agent")}
        data-st={status}
        style={{ ["--tfw-c1" as any]: palette[0], ["--tfw-c2" as any]: palette[1], ["--tfw-c3" as any]: palette[2] }}
      >
        <header className="tfw-dock-head">
          <div className="tfw-dock-portrait">
            {agent ? (
              <AgentPortrait name={agent.name} avatarUrl={agent.avatarUrl} palette={agent.colorPalette} />
            ) : (
              <span>A</span>
            )}
          </div>
          <div className="tfw-dock-who">
            <p>{agent?.name || tx("Agent")}</p>
            <span>{agent ? tx(agent.roleLabel) : tx("Loading your agent…")}</span>
            <em className="tfw-dock-presence">{tx(PRESENCE_LABEL[status] || status)}</em>
          </div>
          <Link href={href("ai-workforce")} className="tfw-dock-icon" aria-label={tx("Open workspace")} title={tx("Open workspace")} onClick={onClose}>
            <ArrowUpRight size={16} />
          </Link>
          <button ref={closeRef} type="button" onClick={onClose} className="tfw-dock-icon" aria-label={tx("Close AI Workforce panel")}>
            <X size={16} />
          </button>
        </header>

        {agents.length > 1 ? (
          <div className="tfw-dock-agents" role="tablist" aria-label={tx("Switch agent")}>
            {agents.map((row) => (
              <button
                key={row.id}
                type="button"
                role="tab"
                aria-selected={row.id === agent?.id}
                className={row.id === agent?.id ? "on" : ""}
                onClick={() => {
                  setAgentId(row.id)
                  setPresence(row.status === "paused" ? "paused" : "idle")
                }}
              >
                <i>
                  <AgentPortrait name={row.name} avatarUrl={row.avatarUrl} palette={row.colorPalette} />
                </i>
                <span>
                  <b>{row.name}</b>
                  <em>{tx(row.roleLabel)}</em>
                </span>
              </button>
            ))}
          </div>
        ) : null}

        <div className="tfw-dock-body">
          {loading ? (
            <div className="tfw-dock-empty">
              <i />
              <p>{tx("Loading your agent…")}</p>
            </div>
          ) : agent ? (
            <CoownerChat
              agent={agent}
              agents={agents}
              compact
              seedPrompt={seedPrompt}
              onPresence={setPresence}
              onSwitchAgent={(id) => {
                if (agents.some((row) => row.id === id)) setAgentId(id)
              }}
            />
          ) : (
            <div className="tfw-dock-empty">
              <p>{tx("Hire an agent from AI Workforce to start chatting.")}</p>
              <Link href={href("ai-workforce")} onClick={onClose}>
                {tx("Open workspace")}
              </Link>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
