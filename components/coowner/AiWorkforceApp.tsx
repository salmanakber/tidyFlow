"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { Activity, CreditCard, MessageCircle, Phone, ShieldCheck, Users, Video, X } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { coownerGet, coownerSend, coownerUpload } from "@/lib/coowner/client"
import { PRESET_COPY } from "@/lib/coowner/capabilities"
import { latestNeedsYou } from "@/lib/coowner/needs-you"
import AgentAvatar from "./AgentAvatar"
import AgentPortrait from "./AgentPortrait"
import CapabilityMatrix, { type MatrixRow } from "./CapabilityMatrix"
import CoownerCall from "./CoownerCall"
import CoownerChat from "./CoownerChat"
import CoownerMeeting from "./CoownerMeeting"
import CoownerAgentEditor from "./CoownerAgentEditor"
import CoownerWizard from "./CoownerWizard"
import LiveMinuteMeter from "./LiveMinuteMeter"
import "./coowner.css"
import type { CoownerAgentView, CoownerStatus } from "./types"
import { isMcpConnectorAgent, mcpConnectorDisplayName } from "@/lib/coowner/mcp-agent"
import { tx, useTx } from "@/i18n/useTx"

function agentLabel(agent: CoownerAgentView) {
  return isMcpConnectorAgent(agent) ? mcpConnectorDisplayName() : agent.name
}
import { localizeAttentionCopy, localizeBriefingNarrative } from "@/i18n/localizeGenerated"

type Tab = "live" | "team" | "meeting" | "setup" | "act" | "usage"
type HistoryRange = "3d" | "week" | "month" | "year"
const WORK_PREVIEW = 4
const MEMORY_PREVIEW = 4
const RUNNING_WORK = ["pending", "planning", "in_progress", "waiting_approval", "waiting_collab", "failed"]

function rangeStart(range: HistoryRange) {
  const start = new Date()
  if (range === "3d") start.setDate(start.getDate() - 3)
  else if (range === "week") start.setDate(start.getDate() - 7)
  else if (range === "month") start.setMonth(start.getMonth() - 1)
  else start.setFullYear(start.getFullYear() - 1)
  return start.toISOString()
}

function formatWhen(value?: string | Date | null) {
  if (!value) return ""
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString()
}

function workTimes(row: any) {
  const history = Array.isArray(row.history) ? row.history : []
  const started = history.find((item: any) => item?.status === "in_progress" || item?.status === "planning")?.at || row.createdAt
  const finished = row.completedAt || (["completed", "failed", "cancelled"].includes(String(row.status)) ? row.updatedAt : null)
  return { started, finished, updated: row.updatedAt }
}

function csvCell(value: unknown) {
  const text = String(value ?? "")
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function downloadCsv(filename: string, rows: string[][]) {
  const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function sparkPath(values: number[]) {
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  return values
    .map((y, i) => {
      const x = (i / Math.max(values.length - 1, 1)) * 200
      const py = 36 - ((y - min) / (max - min || 1)) * 30
      return `${i ? "L" : "M"}${x.toFixed(1)} ${py.toFixed(1)}`
    })
    .join("")
}

export default function AiWorkforceApp() {
  const tx = useTx()
  const { href: wsHref } = useCompanyWorkspace()
  const searchParams = useSearchParams()
  const joinMeeting = searchParams.get("meeting") === "join"
  const [status, setStatus] = useState<CoownerStatus | null>(null); const [agents, setAgents] = useState<CoownerAgentView[]>([]); const [agentsReady, setAgentsReady] = useState(false); const [agentId, setAgentId] = useState<number | null>(null); const requestedTab = searchParams.get("tab"); const [tab, setTab] = useState<Tab>(
    joinMeeting ? "meeting" : requestedTab === "usage" || searchParams.get("liveMinutes") ? "usage" : requestedTab === "team" || requestedTab === "setup" || requestedTab === "meeting" || requestedTab === "act" ? requestedTab : "live"
  )
  const [presence, setPresence] = useState("idle")
  const [pulse, setPulse] = useState(0)
  const [briefing, setBriefing] = useState<any>(null); const [attention, setAttention] = useState<any[]>([]); const [approvals, setApprovals] = useState<any[]>([]); const [activity, setActivity] = useState<any[]>([]); const [usage, setUsage] = useState<any[]>([]); const [matrix, setMatrix] = useState<MatrixRow[]>([]); const [performance, setPerformance] = useState<any[]>([]); const [work, setWork] = useState<any[]>([]); const [health, setHealth] = useState<any>(null); const [guardrails, setGuardrails] = useState<any>(null); const [memories, setMemories] = useState<any[]>([])
  const [memoryDraft, setMemoryDraft] = useState("")
  const [activityQ, setActivityQ] = useState("")
  const [activityStatus, setActivityStatus] = useState("")
  const [historyRange, setHistoryRange] = useState<HistoryRange>("week")
  const [activitySeenAt, setActivitySeenAt] = useState(0)
  const [listDrawer, setListDrawer] = useState<null | "work" | "memory" | "history">(null)
  const [drawerItems, setDrawerItems] = useState<any[]>([])
  const [drawerPage, setDrawerPage] = useState(1)
  const [drawerTotal, setDrawerTotal] = useState(0)
  const [drawerLoading, setDrawerLoading] = useState(false)
  const [hireOpen, setHireOpen] = useState(false)
  const [editing, setEditing] = useState<CoownerAgentView | null>(null)
  const [handoff, setHandoff] = useState("")
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [calling, setCalling] = useState(false)
  const [mcpConnections, setMcpConnections] = useState({ connected: false, claudeConnected: false, chatgptConnected: false })
  const [needsHistoryOpen, setNeedsHistoryOpen] = useState(false)
  const [needsHistoryFilter, setNeedsHistoryFilter] = useState<"all" | "approvals" | "attention">("all"); const [needsHistoryPage, setNeedsHistoryPage] = useState(1); const [needsHistory, setNeedsHistory] = useState<{ approvals: any[]; attention: any[]; approvalTotal: number; attentionTotal: number }>({
    approvals: [],
    attention: [],
    approvalTotal: 0,
    attentionTotal: 0,
  })

  const workspaceAgents = useMemo(() => agents.filter((item) => !isMcpConnectorAgent(item)), [agents])
  const connectorAgent = useMemo(() => agents.find((item) => isMcpConnectorAgent(item)) || null, [agents])
  const permissionAgents = tab === "setup" && connectorAgent ? [...workspaceAgents, connectorAgent] : workspaceAgents
  const agent = agents.find((item) => item.id === agentId) || workspaceAgents[0] || agents[0]
  const palette = agent?.colorPalette || (["#0EA880", "#34D399", "#38BDF8"] as [string, string, string])

  const load = useCallback(async () => {
    const next = await coownerGet<CoownerStatus>("/api/coowner/status")
    setStatus(next)
    if (!next.enabled) {
      setAgentsReady(true)
      return
    }
    const list = await coownerGet<CoownerAgentView[]>("/api/coowner/agents")
    setAgents(list)
    setAgentsReady(true)
    try {
      const mcp = await coownerGet<{ connected?: boolean; claudeConnected?: boolean; chatgptConnected?: boolean }>("/api/company/mcp")
      setMcpConnections({
        connected: Boolean(mcp.connected),
        claudeConnected: Boolean(mcp.claudeConnected || (mcp.connected && mcp.claudeConnected == null && mcp.chatgptConnected == null)),
        chatgptConnected: Boolean(mcp.chatgptConnected || (mcp.connected && mcp.claudeConnected == null && mcp.chatgptConnected == null)),
      })
    } catch {
      setMcpConnections({ connected: false, claudeConnected: false, chatgptConnected: false })
    }
    const firstWorkspace = list.find((item) => !isMcpConnectorAgent(item))
    setAgentId((current) => current || firstWorkspace?.id || list[0]?.id || null)
  }, [])

  useEffect(() => {
    void load().catch((err) => {
      setError(err.message)
      setAgentsReady(true)
    })
  }, [load])

  useEffect(() => {
    const sessionId = searchParams.get("session_id")
    if (searchParams.get("liveMinutes") !== "success" || !sessionId) return
    void coownerSend("/api/coowner/live-minutes/confirm", "POST", { sessionId })
      .then(() => {
        setToast(tx("Extra live minutes added"))
        return load()
      })
      .catch((err) => setError(err.message))
  }, [load, searchParams])

  useEffect(() => {
    if (!status?.enabled || !agent) return
    void Promise.all([
      coownerGet("/api/coowner/briefing").then(setBriefing).catch(() => null), coownerGet<any[]>("/api/coowner/attention").then(setAttention).catch(() => []),
      coownerGet<any[]>(`/api/coowner/approvals?agentId=${agent.id}`).then(setApprovals).catch(() => []),
      coownerGet<any[]>(`/api/coowner/activity?agentId=${agent.id}`).then(setActivity).catch(() => []),
      coownerGet<any[]>(`/api/coowner/usage?agentId=${agent.id}`).then(setUsage).catch(() => []),
      coownerGet<MatrixRow[]>(`/api/coowner/agents/${agent.id}/permissions`).then(setMatrix).catch(() => []),
      coownerGet<any[]>("/api/coowner/performance").then(setPerformance).catch(() => []),
      coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork).catch(() => []),
      coownerGet("/api/coowner/health").then(setHealth).catch(() => null),
      coownerGet("/api/coowner/settings").then(setGuardrails).catch(() => null), coownerGet<any[]>("/api/coowner/memory").then(setMemories).catch(() => []),
    ])
  }, [status?.enabled, agent?.id])

  useEffect(() => {
    if (!agent?.id) return
    setActivitySeenAt(Number(localStorage.getItem(`tfw-activity-seen-${agent.id}`) || 0))
  }, [agent?.id])

  useEffect(() => {
    if (tab === "setup" || tab === "team") return
    if (agent && isMcpConnectorAgent(agent) && workspaceAgents[0]) setAgentId(workspaceAgents[0].id)
  }, [tab, agent, workspaceAgents])

  useEffect(() => {
    if (!status?.enabled || !agent) return
    const tick = window.setInterval(() => {
      void Promise.all([
        coownerGet<any[]>(`/api/coowner/activity?agentId=${agent.id}`).then(setActivity).catch(() => []),
        coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork).catch(() => []),
        coownerGet("/api/coowner/health").then(setHealth).catch(() => null),
      ])
    }, 12000)
    return () => window.clearInterval(tick)
  }, [status?.enabled, agent?.id])

  useEffect(() => {
    if (tab !== "act" || !agent?.id) return
    const now = Date.now()
    localStorage.setItem(`tfw-activity-seen-${agent.id}`, String(now))
    setActivitySeenAt(now)
  }, [tab, agent?.id, activity.length, work.length])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(""), 2800)
    return () => window.clearTimeout(t)
  }, [toast])

  const summary = briefing?.summary || {}
  const kpis = useMemo(
    () => [
      { label: tx("Jobs today"), value: Number(summary.jobsToday || 0), series: [2, 4, 5, 6, 7, 8, Number(summary.jobsToday || 0)] },
      { label: tx("Completed"), value: Number(summary.completed || 0), series: [1, 2, 3, 4, 5, 6, Number(summary.completed || 0)] },
      { label: tx("Running late"), value: Number(summary.late || 0), series: [0, 1, 0, 1, 2, 1, Number(summary.late || 0)] },
      { label: tx("Unassigned"), value: Number(summary.unassigned || 0), series: [1, 1, 2, 1, 1, 2, Number(summary.unassigned || 0)] },
    ],
    [summary, tx.language]
  )

  if (!status) {
    return <div className="rounded-2xl border border-control-border bg-white p-8 text-sm text-slate-500 dark:border-amber-900/30 dark:bg-control-darkCard">{tx("Loading AI Workforce…")}</div>
  }

  if (!status.enabled) {
    return (
      <div className="rounded-2xl border border-control-border bg-white p-8 dark:border-amber-900/30 dark:bg-control-darkCard">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("AI Workforce")}</p>
        <h1 className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
          {status.planBlocked ? tx("AI Workforce is included with Standard and Premium.") : tx("This workspace is paused for AI Workforce.")}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          {status.planBlocked
            ? tx("This company is on {{plan}}. Upgrade to Standard or Premium to hire AI agents with monthly credits.", { plan: status.planTier || tx("Startup") })
            : tx("A platform admin turned AI Workforce off for this company. Standard and Premium plans include it by default.")}
        </p>
      </div>
    )
  }

  if (!agentsReady) {
    return <div className="rounded-2xl border border-control-border bg-white p-8 text-sm text-slate-500 dark:border-amber-900/30 dark:bg-control-darkCard">{tx("Loading AI Workforce…")}</div>
  }

  if (status.needsSetup || workspaceAgents.length === 0) {
    return <CoownerWizard planCredits={status.planCredits} onHired={() => void load()} />
  }

  if (!agent) return null

  const pendingNeeds = latestNeedsYou(approvals, attention, 3)
  const loadNeedsHistory = async (page = needsHistoryPage, filter = needsHistoryFilter) => {
    const [pastApprovals, pastAttention] = await Promise.all([
      filter === "attention"
        ? Promise.resolve({ items: [], total: 0 })
        : coownerGet<{ items: any[]; total: number }>(`/api/coowner/approvals?agentId=${agent.id}&status=past&page=${page}&pageSize=8`),
      filter === "approvals"
        ? Promise.resolve({ items: [], total: 0 })
        : coownerGet<{ items: any[]; total: number }>(`/api/coowner/attention?status=past&page=${page}&pageSize=8`),
    ])
    setNeedsHistory({
      approvals: pastApprovals.items || [],
      attention: pastAttention.items || [],
      approvalTotal: pastApprovals.total || 0,
      attentionTotal: pastAttention.total || 0,
    })
    setNeedsHistoryPage(page)
    setNeedsHistoryFilter(filter)
  }
  const usageRow = usage[0]
  const runningWork = work.filter((row) => RUNNING_WORK.includes(String(row.status)))
  const unseenActivity = activity.filter((row) => new Date(row.createdAt).getTime() > activitySeenAt).length
  const activityBadge = runningWork.length + (tab === "act" ? 0 : unseenActivity)
  const loadDrawerPage = async (kind: "work" | "memory" | "history", page: number, append = false) => {
    if (!agent) return
    setDrawerLoading(true)
    try {
      const path = kind === "work"
        ? `/api/coowner/work?agentId=${agent.id}&page=${page}&pageSize=12`
        : kind === "history"
          ? `/api/coowner/activity?agentId=${agent.id}&page=${page}&pageSize=12`
          : `/api/coowner/memory?page=${page}&pageSize=12`
      const data = await coownerGet<{ items: any[]; total: number }>(path)
      setDrawerItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []))
      setDrawerTotal(data.total || 0)
      setDrawerPage(page)
    } finally {
      setDrawerLoading(false)
    }
  }
  const openListDrawer = (kind: "work" | "memory" | "history") => {
    setListDrawer(kind)
    setDrawerItems([])
    void loadDrawerPage(kind, 1)
  }
  const exportHistory = async () => {
    if (!agent) return
    const from = rangeStart(historyRange)
    const [workRows, activityRows] = await Promise.all([
      coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}&from=${encodeURIComponent(from)}`),
      coownerGet<any[]>(`/api/coowner/activity?agentId=${agent.id}&from=${encodeURIComponent(from)}`),
    ])
    const rows = [
      ["Type", "Title", "Status", "Started", "Updated", "Completed", "Details"],
      ...workRows.map((row) => {
        const times = workTimes(row)
        return ["Work", row.title, row.displayStatus || row.status, formatWhen(times.started), formatWhen(times.updated), formatWhen(times.finished), row.outcome || row.decisionNote || row.reason || ""]
      }),
      ...activityRows.map((row) => [
        "Activity",
        row.resultSummary || row.toolName,
        row.status,
        formatWhen(row.createdAt),
        formatWhen(row.updatedAt),
        row.status === "executed" ? formatWhen(row.updatedAt || row.createdAt) : "",
        row.reason || "",
      ]),
    ]
    downloadCsv(`${agent.name}-history-${historyRange}.csv`, rows)
  }
  const briefingText = localizeBriefingNarrative(briefing, tx.language)
  const ticker = [
    briefingText,
    ...attention.slice(0, 4).map((item) => localizeAttentionCopy(item).title),
    tx("{{name}} is watching today’s jobs", { name: agent.name }),
  ]
    .filter(Boolean)
    .join("   ·   ")

  return (
    <div
      className={`tfw space-y-5 ${tab === "meeting" ? "tfw-meeting" : ""}`}
      style={{ ["--tfw-c1" as any]: palette[0], ["--tfw-c2" as any]: palette[1], ["--tfw-c3" as any]: palette[2] }}
      onPointerMove={(e) => {
        const card = (e.target as HTMLElement).closest(".tfw-spot") as HTMLElement | null
        if (!card) return
        const rect = card.getBoundingClientRect()
        card.style.setProperty("--mx", `${e.clientX - rect.left}px`)
        card.style.setProperty("--my", `${e.clientY - rect.top}px`)
      }}
    >
      {tab !== "meeting" && (
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("AI Workforce")}</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-navy-900 dark:text-white">{tx("Your team never clocks out.")}</h1>
          <p className="mt-1 text-sm text-slate-500">
            {tx("Talk, hire, and review work in one place.")} {status.planTier || tx("Your plan")} {tx("includes")} {status.maxAgents || 0} {tx("agents and")} {(status.planCredits || 0).toLocaleString()} {tx("credits each.")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="tfw-switch">
            {permissionAgents.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === agent.id ? "on" : ""}
                aria-label={`${agentLabel(item)}, ${tx(item.roleLabel)}`}
                onClick={() => {
                  setHandoff("")
                  setAgentId(item.id)
                }}
                style={{ background: `linear-gradient(135deg, ${item.colorPalette[2]}, ${item.colorPalette[0]})` }}
              >
                {item.avatarUrl ? <img src={item.avatarUrl} alt="" /> : agentLabel(item)[0]}
                <span className="tfw-switch-tip">
                  <b>{agentLabel(item)}</b>
                  <em>{tx(item.roleLabel)}</em>
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setHireOpen(true)}
            disabled={workspaceAgents.length >= (status.maxAgents || 0)}
            className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {tx("+ Hire agent")}
          </button>
        </div>
      </div>
      )}

      {tab !== "meeting" && (
      <div className="tfw-tabs">
        {([
          ["live", "Home", "Talk with your agent", MessageCircle],
          ["team", "Team", "Edit names, roles and photos", Users],
          ["meeting", "Meeting", "Join the team room", Video],
          ["setup", "Permissions", "What they can do alone", ShieldCheck],
          ["act", "Activity", "What they already did", Activity],
          ["usage", "Credits", "This month’s allowance", CreditCard],
        ] as [Tab, string, string, typeof MessageCircle][]).map(([id, label, hint, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={tab === id ? "on" : ""}
          >
            <i>
              <Icon size={16} />
              {id === "act" && activityBadge > 0 ? <span className="tfw-tab-badge">{activityBadge > 9 ? "9+" : activityBadge}</span> : null}
            </i>
            <span>
              <b>{tx(label)}</b>
              <em>{tx(hint)}</em>
            </span>
          </button>
        ))}
      </div>
      )}

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      {tab === "live" && (
        <>
          <section className="tfw-stage" data-st={agent.status === "paused" ? "paused" : presence}>
            <div className="tfw-grid" />
            <div className="tfw-au a1" />
            <div className="tfw-au a2" />
            <div className="tfw-nz" />
            <div className="tfw-core">
              <div className="tfw-orbw overflow-hidden rounded-[28px]">
                <AgentPortrait name={agent.name} avatarUrl={agent.avatarUrl} palette={agent.colorPalette} className="text-7xl" />
              </div>
              <div className="tfw-name">{agent.name}</div>
              <div className="tfw-role">{tx(agent.roleLabel)}</div>
              <div className="tfw-stt">
                {agent.status === "paused" ? tx("Paused") : presence === "waiting" ? tx("Needs your decision") : presence === "thinking" ? tx("Thinking…") : presence === "acting" ? tx("Working on it…") : tx("Watching your business")}
              </div>
              <div className="tfw-line">
                <Phone size={14} />
                {tx("Dedicated line")} · {agent.phoneStatus === "reserved" ? tx("reserved for launch") : tx("launches with calling")}
              </div>
              <div className="tfw-ms">
                <div><b>{agent.stats?.actionsToday || 0}</b><span>{tx("Actions today")}</span></div>
                <div><b>{agent.stats?.awaiting || approvals.length}</b><span>{tx("Awaiting you")}</span></div>
                <div><b>{agent.stats?.budgetPercent || 0}%</b><span>{tx("AI budget")}</span></div>
              </div>
              <button
                type="button"
                className="tfw-call"
                disabled={agent.status === "paused" || Boolean(status.liveMinutes?.exceeded)}
                onClick={() => setCalling(true)}
              >
                {status.liveMinutes?.exceeded ? tx("Live minutes used up") : `${tx("Call")} ${agent.name}`}
              </button>
              {status.liveMinutes?.exceeded ? (
                <button
                  type="button"
                  className="mt-3 text-xs font-bold text-amber-200 underline"
                  onClick={() => setTab("usage")}
                >
                  {tx("Add live minutes on Credits")}
                </button>
              ) : null}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold"
                  onClick={async () => {
                    const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", {
                      status: agent.status === "paused" ? "active" : "paused",
                    })
                    setAgents((prev) => prev.map((item) => (item.id === next.id ? { ...item, ...next } : item)))
                    setToast(next.status === "paused" ? `${next.name} paused` : `${next.name} is back on shift`)
                  }}
                >
                  {agent.status === "paused" ? tx("Resume") : tx("Pause")}
                </button>
              </div>
              <div className="tfw-ticker"><span>{ticker} · {ticker}</span></div>
            </div>
            <CoownerChat
              agent={agent}
              agents={workspaceAgents}
              seedPrompt={handoff || undefined}
              onHandoffConsumed={() => setHandoff("")}
              onPresence={setPresence}
              onPulse={() => setPulse((n) => n + 1)}
              onSwitchAgent={(id) => setAgentId(id)}
            />
          </section>

          <div className="tfw-kpi">
            {kpis.map((kpi) => (
              <div key={kpi.label} className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx(kpi.label)}</p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-navy-900 dark:text-white">{kpi.value}</p>
                <svg className="tfw-spark" viewBox="0 0 200 40" preserveAspectRatio="none">
                  <path className="line" d={sparkPath(kpi.series)} />
                </svg>
              </div>
            ))}
          </div>

          <div className="tfw-tri">
            <div className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
              <div className="flex items-center justify-between gap-3">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("Needs you")} ({pendingNeeds.count})</p>
                <button
                  type="button"
                  className="font-mono text-[11px] font-bold uppercase text-amber-700"
                  onClick={() => {
                    setNeedsHistoryOpen(true)
                    void loadNeedsHistory(1, needsHistoryFilter).catch((err) => setError(err.message))
                  }}
                >
                  {tx("View history")}
                </button>
              </div>
              {pendingNeeds.count === 0 ? (
                <p className="mt-3 text-sm text-slate-500">{tx("Nothing waiting.")} {agent.name} {tx("will flag anything that needs you.")}</p>
              ) : null}
              {pendingNeeds.items.map((item) => {
                if (item.kind === "approval") {
                  const row = approvals.find((entry) => entry.id === item.id)
                  if (!row) return null
                  return (
                    <div key={`a-${row.id}`} className="tfw-need">
                      <span className="tfw-dot" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{row.agent?.name || agent.name} · {tx(String(row.action?.toolName || "").replace(/_/g, " "))}</p>
                        <p className="text-xs text-slate-500">{tx(row.action?.reason || "Waiting for your approval")} · {tx(row.action?.riskTier || "medium")} {tx("risk")}</p>
                        <div className="tfw-approve">
                          <button
                            type="button"
                            className="ok"
                            onClick={async () => {
                              await coownerSend(`/api/coowner/approvals/${row.id}`, "POST", { decision: "approve" })
                              setApprovals((prev) => prev.filter((entry) => entry.id !== row.id))
                              setToast(tx("Approved"))
                            }}
                          >
                            {tx("Approve")}
                          </button>
                          <button
                            type="button"
                            className="no"
                            onClick={async () => {
                              await coownerSend(`/api/coowner/approvals/${row.id}`, "POST", { decision: "decline" })
                              setApprovals((prev) => prev.filter((entry) => entry.id !== row.id))
                              setToast(tx("Declined"))
                            }}
                          >
                            {tx("Decline")}
                          </button>
                        </div>
                      </div>
                    </div>
                  )
                }
                const attentionItem = attention.find((entry) => entry.id === item.id)
                if (!attentionItem) return null
                return (
                  <div key={attentionItem.id} className="tfw-need">
                    <span className="tfw-dot" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{localizeAttentionCopy(attentionItem).title}</p>
                      <p className="text-xs text-slate-500">{localizeAttentionCopy(attentionItem).body}</p>
                    </div>
                    <button
                      type="button"
                      className="font-mono text-[11px] font-bold uppercase text-amber-700"
                      onClick={async () => {
                        await coownerSend(`/api/coowner/attention/${attentionItem.id}`, "POST", { status: "acked" })
                        setAttention((prev) => prev.filter((row) => row.id !== attentionItem.id))
                      }}
                    >
                      {tx("Review")}
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("Today’s briefing")}</p>
              <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
                {briefingText || tx("The morning briefing will appear here after the scheduled run. Opening this page does not regenerate it.")}
              </p>
            </div>
            <div className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("Live ops")}</p>
              <div className="tfw-map mt-3">
                <svg viewBox="0 0 340 190" className="block w-full">
                  <rect width="340" height="190" fill="#0A1822" />
                  <g stroke="#16313f" strokeWidth="1">
                    <path d="M0 50H340M0 110H340M0 160H340M60 0V190M150 0V190M240 0V190M310 0V190" />
                  </g>
                  <circle cx="150" cy="50" r="5" fill="#34D399" />
                  <circle cx="240" cy="110" r="5" fill="#F59E0B" />
                </svg>
              </div>
              <Link href={wsHref("monitor")} className="mt-3 inline-block text-xs font-bold text-amber-700">{tx("Open live monitor →")}</Link>
            </div>
          </div>
        </>
      )}

      {tab === "meeting" && <CoownerMeeting agents={workspaceAgents} autoJoin={joinMeeting} onExit={() => { setTab("live"); void load() }} />}

      {tab === "team" && (
        <div className="tfw-roster">
          {agents.map((item) => (
            <div key={item.id} className="tfw-spot rounded-2xl border border-control-border bg-white p-5 dark:border-amber-900/30 dark:bg-control-darkCard" style={{ ["--k1" as any]: item.colorPalette[0], ["--k3" as any]: item.colorPalette[2] }}>
              {isMcpConnectorAgent(item) ? (
                <div className="flex items-center gap-3">
                  <div className="flex -space-x-2">
                    <img src="/integrations/claude.png" alt="" className="h-12 w-12 rounded-2xl object-cover ring-2 ring-white" />
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white ring-2 ring-white">
                      <img src="/integrations/chatgpt-blossom.png" alt="" className="h-8 w-8 object-contain" />
                    </span>
                  </div>
                  <div>
                    <p className="text-xl font-extrabold text-navy-900 dark:text-white">{agentLabel(item)}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx("Connected assistants")}</p>
                      {mcpConnections.connected ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          {tx("Connected")}
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">{tx("Ready to connect")}</span>
                      )}
                      {mcpConnections.claudeConnected ? <span className="rounded-full bg-[#FBF6F3] px-2 py-0.5 text-[10px] font-bold text-[#B85A3A]">{tx("Claude")}</span> : null}
                      {mcpConnections.chatgptConnected ? <span className="rounded-full bg-[#F3FBF8] px-2 py-0.5 text-[10px] font-bold text-[#0F7A60]">{tx("ChatGPT")}</span> : null}
                    </div>
                  </div>
                </div>
              ) : (
              <div className="flex items-center gap-3">
                <label className="relative cursor-pointer" title={tx("Upload profile photo")}>
                  <AgentAvatar agent={item} />
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ""
                      if (!file) return
                      try {
                        const next = await coownerUpload<CoownerAgentView>(`/api/coowner/agents/${item.id}/avatar`, file)
                        setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                        setToast(tx("{{name}} photo updated", { name: next.name }))
                      } catch (err: any) {
                        setError(err.message || tx("Could not upload photo"))
                      }
                    }}
                  />
                </label>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-950">
                  {item.avatarUrl ? tx("Photo") : tx("Initial")}
                </span>
                <div>
                  <input
                    defaultValue={item.name}
                    aria-label={tx("Agent name")}
                    className="w-40 border-b border-dashed border-transparent bg-transparent text-xl font-extrabold outline-none focus:border-slate-400"
                    onBlur={async (e) => {
                      const name = e.target.value.trim()
                      if (!name || name === item.name) return
                      const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${item.id}`, "PATCH", { name })
                      setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                    }}
                  />
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">{tx(item.roleLabel)}</p>
                </div>
              </div>
              )}
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-navy-950"><b className="block font-mono">{item.stats?.actionsToday || 0}</b><span className="text-[10px] text-slate-400">{tx("Actions today")}</span></div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-navy-950"><b className="block font-mono">{item.stats?.awaiting || 0}</b><span className="text-[10px] text-slate-400">{tx("Awaiting you")}</span></div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-navy-950"><b className="block font-mono">{item.stats?.budgetPercent || 0}%</b><span className="text-[10px] text-slate-400">{tx("AI budget")}</span></div>
              </div>
              <p className="mt-3 inline-flex rounded-full bg-slate-100 px-2 py-1 font-mono text-[10px] font-bold uppercase text-slate-500 dark:bg-navy-950">{tx("{{preset}} authority", { preset: tx(PRESET_COPY[item.authorityPreset]?.title || item.authorityPreset) })}</p>
              {isMcpConnectorAgent(item) ? (
                <div className="mt-3 space-y-3">
                  <p className="text-sm leading-6 text-slate-500">{tx("Claude and ChatGPT follow these access rules. Choose what they can view, what needs your approval, and what can run on its own.")}</p>
                  {mcpConnections.connected ? (
                    <div className="flex flex-wrap gap-2">
                      {mcpConnections.claudeConnected ? (
                        <a href="https://claude.ai" target="_blank" rel="noreferrer" aria-label={tx("Open Claude chat")} className="inline-flex h-9 items-center rounded-xl bg-[#D97757] px-3 text-xs font-bold text-white">{tx("Open chat")}</a>
                      ) : null}
                      {mcpConnections.chatgptConnected ? (
                        <a href="https://chatgpt.com" target="_blank" rel="noreferrer" aria-label={tx("Open ChatGPT chat")} className="inline-flex h-9 items-center rounded-xl bg-[#10A37F] px-3 text-xs font-bold text-white">{tx("Open chat")}</a>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500">
                <Phone size={14} />
                {item.phoneStatus === "reserved" ? tx("Phone line reserved") : tx("Dedicated phone line · coming soon")}
                <button
                  type="button"
                  className="ml-auto font-mono text-[11px] font-bold uppercase text-amber-700"
                  onClick={async () => {
                    const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${item.id}/reserve-phone`, "POST", {
                      reserved: item.phoneStatus !== "reserved",
                    })
                    setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                    setToast(next.phoneStatus === "reserved" ? tx("{{name}}’s phone line is reserved for launch", { name: next.name }) : tx("Reservation removed"))
                  }}
                >
                  {item.phoneStatus === "reserved" ? tx("Reserved ✓") : tx("Reserve")}
                </button>
              </div>
              )}
              <div className="mt-4 flex flex-wrap gap-2">
                {isMcpConnectorAgent(item) ? null : (
                  <>
                <button type="button" className="flex-1 rounded-xl bg-navy-900 px-3 py-2 text-xs font-bold text-white" onClick={() => { setAgentId(item.id); setTab("live") }}>{tx("Open")}</button>
                <button type="button" className="flex-1 rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => setEditing(item)}>{tx("Edit")}</button>
                  </>
                )}
                <button type="button" className="flex-1 rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => { setAgentId(item.id); setTab("setup") }}>{isMcpConnectorAgent(item) ? tx("Access") : tx("Authority")}</button>
                <button
                  type="button"
                  className="flex-1 rounded-xl border px-3 py-2 text-xs font-bold"
                  onClick={async () => {
                    const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${item.id}`, "PATCH", {
                      status: item.status === "paused" ? "active" : "paused",
                    })
                    setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                    setToast(next.status === "paused" ? `${next.name} deactivated` : `${next.name} is active again`)
                  }}
                >
                  {item.status === "paused" ? tx("Activate") : tx("Deactivate")}
                </button>
                {isMcpConnectorAgent(item) ? null : (
                <button
                  type="button"
                  className="flex-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700"
                  onClick={async () => {
                    if (!window.confirm(`Delete ${item.name}? This removes the agent and its chat history.`)) return
                    await coownerSend(`/api/coowner/agents/${item.id}`, "DELETE")
                    setAgents((prev) => prev.filter((row) => row.id !== item.id))
                    if (agentId === item.id) setAgentId(null)
                    setToast(tx("{{name}} deleted", { name: item.name }))
                    void load()
                  }}
                >
                  {tx("Delete")}
                </button>
                )}
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setHireOpen(true)} className="flex min-h-[280px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 text-slate-500 hover:border-amber-600 hover:text-amber-700">
            <span className="text-3xl">+</span>
            <b>{tx("Hire a new agent")}</b>
            <span className="text-xs">{tx("Name it, choose its role and authority")}</span>
          </button>
        </div>
      )}

      {tab === "setup" && (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div>
            <p className="mb-3 font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{agentLabel(agent)} · {tx("Authority")}</p>
            {(["cautious", "balanced", "trusted"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={`tfw-spot mb-3 w-full rounded-2xl border p-4 text-left ${agent.authorityPreset === key ? "border-amber-600" : "border-control-border"} bg-white dark:bg-control-darkCard`}
                onClick={async () => {
                  const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${agent.id}`, "PATCH", { authorityPreset: key })
                  setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                  setMatrix(await coownerGet(`/api/coowner/agents/${agent.id}/permissions`))
                }}
              >
                <p className="font-bold">{tx(PRESET_COPY[key].title)}</p>
                <p className="text-xs text-slate-500">{tx(PRESET_COPY[key].body)}</p>
              </button>
            ))}
            <div className="rounded-2xl bg-[#102839] p-4 text-sm leading-6 text-[#DCE7EE]">
              {agentLabel(agent)} {tx("is on")} <b className="text-amber-400">{tx(PRESET_COPY[agent.authorityPreset]?.title || tx("Custom"))}</b> {tx("authority. High-risk actions always need you.")}
              {guardrails?.pauseReason ? <p className="mt-2 text-amber-200">{guardrails.pauseReason}</p> : null}
            </div>
            {guardrails ? (
              <div className="tfw-guard mt-3">
                <p className="tfw-kicker">{tx("Background team")}</p>
                <p className="tfw-guard-lead">{tx("Agents keep watching when you leave. These switches decide how far they can go.")}</p>
                {[
                  {
                    key: "emergencyPaused",
                    title: tx("Pause the whole AI Workforce"),
                    body: tx("Stop new actions, delegation, and automatic approvals until you resume."),
                    on: Boolean(guardrails.emergencyPaused),
                  },
                  {
                    key: "meetingVoicePaused",
                    title: tx("Pause meeting voice"),
                    body: tx("Keep meetings on the existing cloud voice path."),
                    on: Boolean(guardrails.meetingVoicePaused),
                  },
                  {
                    key: "autonomousEnabled",
                    title: tx("Work while you are away"),
                    body: tx("Let agents pick up scheduled work without waiting for the dashboard."),
                    on: Boolean(guardrails.autonomousEnabled),
                  },
                  {
                    key: "backgroundAiEnabled",
                    title: tx("Look for new problems"),
                    body: tx("Use a short AI review when the routine checks are not enough."),
                    on: Boolean(guardrails.backgroundAiEnabled),
                  },
                  {
                    key: "collaborationPaused",
                    title: tx("Pause agent collaboration"),
                    body: tx("Stop agents asking another department until you resume."),
                    on: Boolean(guardrails.collaborationPaused),
                  },
                  {
                    key: "notifySms",
                    title: tx("Text important alerts"),
                    body: tx("Send an SMS when something needs you and email is not enough."),
                    on: Boolean(guardrails.notifySms),
                  },
                  {
                    key: "notifyEmail",
                    title: tx("Email me"),
                    body: tx("Keep a written trail of approvals, risks, and unfinished work."),
                    on: Boolean(guardrails.notifyEmail),
                  },
                ].map((row) => (
                  <label key={row.key} className={`tfw-switch ${row.on ? "on" : ""}`}>
                    <span>
                      <b>{row.title}</b>
                      <em>{row.body}</em>
                    </span>
                    <input
                      type="checkbox"
                      checked={row.on}
                      onChange={async (e) => {
                        const next = await coownerSend("/api/coowner/settings", "PATCH", { [row.key]: e.target.checked })
                        setGuardrails(next)
                      }}
                    />
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          <div className="rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
            <p className="mb-3 text-sm text-slate-500">{tx("These controls match the tools")} {agentLabel(agent)} {tx("can actually use. Off blocks the work. Ask first creates an approval and lets the agent continue with other tasks. Auto lets")} {agentLabel(agent)} {tx("do routine work. Money, payroll, pricing and deletes always wait for you. You can change this at any time.")}</p>
            <CapabilityMatrix
              rows={matrix}
              onChange={async (key, mode) => {
                const next = matrix.map((row) => (row.key === key ? { ...row, mode } : row))
                setMatrix(next)
                const saved = await coownerSend<MatrixRow[]>(`/api/coowner/agents/${agent.id}/permissions`, "PATCH", {
                  items: [{ capability: key, mode }],
                })
                setMatrix(saved)
                setAgents((prev) => prev.map((row) => (row.id === agent.id ? { ...row, authorityPreset: "custom" } : row)))
              }}
            />
          </div>
        </div>
      )}

      {tab === "act" && (
        <div className="tfw-ops">
          <div className="tfw-ops-grid">
            {performance.map((row) => (
              <article key={row.id} className={`tfw-ops-card ${row.status === "paused" ? "paused" : ""}`}>
                <div className="tfw-ops-card-top">
                  <div>
                    <p className="tfw-kicker">{tx(row.roleLabel)}</p>
                    <h3>{row.name}</h3>
                  </div>
                  <span className="tfw-ops-state">{row.status === "paused" ? tx("Paused") : tx("On duty")}</span>
                </div>
                <p className="tfw-ops-now">{row.status === "paused" ? tx("This agent is paused") : row.currentTask ? row.currentTask.title : tx("Watching the department")}</p>
                <div className="tfw-ops-stats">
                  <div><b>{row.completed}</b><span>{tx("Done")}</span></div>
                  <div><b>{row.verified || 0}</b><span>{tx("Verified")}</span></div>
                  <div><b>{row.failed}</b><span>{tx("Failed")}</span></div>
                </div>
                <p className="tfw-ops-meta">{tx("{{pending}} waiting for you · {{failed}} failed actions · {{unresolved}} unresolved · {{credits}} credits · {{cost}}¢ this month", { pending: row.pendingApprovals, failed: row.failedActions || 0, unresolved: row.unresolved || 0, credits: row.creditsUsed, cost: row.costCents || 0 })}{row.resolved ? ` · ${tx("{{count}} issues closed", { count: row.resolved })}` : ""}</p>
              </article>
            ))}
          </div>
          {health ? (
            <div className="tfw-health">
              <div>
                <p className="tfw-kicker">{tx("Background health")}</p>
                <h3>{health.company?.ok === false || health.failedWork ? "Some work needs a look" : health.pauseReason ? tx("The team is paused") : tx("The team is running")}</h3>
                {health.pauseReason ? <p className="text-sm text-slate-500">{health.pauseReason}</p> : null}
              </div>
              <div className="tfw-health-pills">
                <span><b>{health.openWork || 0}</b> open</span>
                <span><b>{health.failedWork || 0}</b> failed</span>
                <span><b>{health.company?.queued || 0}</b> queued</span>
                <span><b>{health.company?.dead || 0}</b> stopped</span>
              </div>
            </div>
          ) : null}
          {health?.collaborations?.length ? (
            <section className="tfw-panel">
              <div className="tfw-panel-head">
                <p className="tfw-kicker">{tx("Department collaboration")}</p>
                <span>{health.collaborations.length} recent</span>
              </div>
              {health.collaborations.slice(0, 8).map((row: any) => (
                <article key={row.id} className="tfw-work">
                  <div className="tfw-work-top">
                    <b>{row.from} asked {row.to}</b>
                    <em>{row.status}</em>
                  </div>
                  <p>{row.question}</p>
                  {row.response ? <small>{row.response}</small> : null}
                </article>
              ))}
            </section>
          ) : null}
          <div className="tfw-ops-split">
            <section className="tfw-panel tfw-history-card">
              <div className="tfw-panel-head">
                <div>
                  <p className="tfw-kicker">{tx("Current work")}</p>
                  <h3 className="tfw-history-title">{tx("What the team is doing now")}</h3>
                </div>
                <span>{work.length} task{work.length === 1 ? "" : "s"}</span>
              </div>
              {work.length === 0 ? <p className="tfw-empty">{tx("No background tasks yet. The next scan will place real work here.")}</p> : null}
              {work.slice(0, WORK_PREVIEW).map((row) => {
                const times = workTimes(row)
                return (
                <article key={row.id} className="tfw-work">
                  <div className="tfw-work-top">
                    <b>{row.title}</b>
                    <em className={`st-${String(row.status || "").replace(/_/g, "-")}`}>{row.displayStatus || String(row.status || "").replace(/_/g, " ")}</em>
                  </div>
                  <p>{row.decisionNote || row.reason}</p>
                  {row.outcome ? <small>{row.outcome}</small> : null}
                  <small>
                    {tx("Started")} {formatWhen(times.started)}
                    {RUNNING_WORK.includes(String(row.status)) ? ` · ${tx("Running")} ${formatWhen(times.updated)}` : ""}
                    {times.finished ? ` · ${tx("Completed")} ${formatWhen(times.finished)}` : ""}
                  </small>
                  {RUNNING_WORK.includes(String(row.status)) ? (
                    <div className="tfw-work-actions">
                      <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "priority", priority: row.priority === "high" ? "critical" : "high" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>{tx("Raise priority")}</button>
                      {["planning", "in_progress", "waiting_approval", "waiting_collab"].includes(String(row.status)) ? (
                        <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "stop" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>{tx("Stop")}</button>
                      ) : null}
                      <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "takeover", agentId: agent.id }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>{tx("Take over")}</button>
                      {["failed", "waiting_approval", "in_progress"].includes(String(row.status)) ? (
                        <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "resolve" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>{tx("Resolve")}</button>
                      ) : null}
                      <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "cancel" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>{tx("Cancel")}</button>
                    </div>
                  ) : null}
                </article>
                )
              })}
              <button type="button" className="tfw-see-more" onClick={() => openListDrawer("work")}>{tx("Full work history")}</button>
            </section>
            <section className="tfw-panel tfw-history-card">
              <div className="tfw-panel-head">
                <div>
                  <p className="tfw-kicker">{tx("Company memory")}</p>
                  <h3 className="tfw-history-title">{tx("Rules the team remembers")}</h3>
                </div>
                <span>{memories.length} saved</span>
              </div>
              <div className="tfw-memory-add">
                <input
                  value={memoryDraft}
                  onChange={(e) => setMemoryDraft(e.target.value)}
                  placeholder={tx("Example: Do not assign cleaner 12 to property 4")}
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!memoryDraft.trim()) return
                    await coownerSend("/api/coowner/memory", "POST", { content: memoryDraft, kind: "owner_instruction" })
                    setMemoryDraft("")
                    setMemories(await coownerGet("/api/coowner/memory"))
                  }}
                >
                  {tx("Save rule")}
                </button>
              </div>
              {memories.length === 0 ? <p className="tfw-empty">{tx("Owner instructions and lasting decisions will stay here.")}</p> : null}
              {memories.slice(0, MEMORY_PREVIEW).map((row) => (
                <div key={row.id} className="tfw-memory">
                  <p>{row.content}</p>
                  <button
                    type="button"
                    onClick={async () => {
                      await coownerSend("/api/coowner/memory", "PATCH", { id: row.id, delete: true })
                      setMemories((prev) => prev.filter((item) => item.id !== row.id))
                    }}
                  >
                    {tx("Remove")}
                  </button>
                </div>
              ))}
              <button type="button" className="tfw-see-more" onClick={() => openListDrawer("memory")}>{tx("Full memory history")}</button>
            </section>
          </div>
          <section className="tfw-panel tfw-history-card">
            <div className="tfw-panel-head">
              <div>
                <p className="tfw-kicker">{tx("Decision history")}</p>
                <h3 className="tfw-history-title">{tx("Every recorded decision")}</h3>
              </div>
              <span>{agent.name}</span>
            </div>
            <div className="tfw-history-tools">
              <input value={activityQ} onChange={(e) => setActivityQ(e.target.value)} placeholder={tx("Search activity")} />
              <select value={activityStatus} onChange={(e) => setActivityStatus(e.target.value)}>
                <option value="">{tx("All statuses")}</option>
                {["executed", "awaiting_approval", "declined", "failed", "undone"].map((item) => <option key={item}>{item}</option>)}
              </select>
              <select value={historyRange} onChange={(e) => setHistoryRange(e.target.value as HistoryRange)}>
                <option value="3d">{tx("Last 3 days")}</option>
                <option value="week">{tx("Weekly")}</option>
                <option value="month">{tx("Monthly")}</option>
                <option value="year">{tx("Yearly")}</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  const params = new URLSearchParams({ agentId: String(agent.id), from: rangeStart(historyRange) })
                  if (activityQ) params.set("q", activityQ)
                  if (activityStatus) params.set("status", activityStatus)
                  const [nextActivity, nextWork] = await Promise.all([
                    coownerGet<any[]>(`/api/coowner/activity?${params}`),
                    coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}&from=${encodeURIComponent(rangeStart(historyRange))}`),
                  ])
                  setActivity(nextActivity)
                  setWork(nextWork)
                }}
              >
                {tx("Filter")}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => void exportHistory().catch((err) => setError(err.message))}
              >
                {tx("Export")}
              </button>
            </div>
            {activity.length === 0 ? <p className="tfw-empty">{tx("No activity yet.")}</p> : null}
            {activity.slice(0, 5).map((row) => (
              <article key={row.id} className="tfw-log">
                <span className={`tfw-log-status ${row.status}`}>{String(row.status || "").replace(/_/g, " ")}</span>
                <div>
                  <b>{row.agent?.name} · {row.resultSummary || row.toolName}</b>
                  <p>{row.reason || tx("Recorded in the audit log")} · {tx("Started")} {formatWhen(row.createdAt)}{row.status === "executed" || row.status === "failed" || row.status === "undone" ? ` · ${tx("Completed")} ${formatWhen(row.updatedAt || row.createdAt)}` : ` · ${tx("Running")}`}</p>
                </div>
                {row.reversible && row.status === "executed" ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await coownerSend(`/api/coowner/activity/${row.id}/undo`, "POST", {})
                      setActivity(await coownerGet(`/api/coowner/activity?agentId=${agent.id}`))
                      setToast(tx("Action undone"))
                    }}
                  >
                    {tx("Undo")}
                  </button>
                ) : null}
              </article>
            ))}
            <button type="button" className="tfw-see-more" onClick={() => openListDrawer("history")}>{tx("Full decision history")}</button>
          </section>
        </div>
      )}

      {tab === "usage" && (
        <div className="rounded-2xl border border-control-border bg-white p-6 dark:border-amber-900/30 dark:bg-control-darkCard">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("This month’s credits")} · {usageRow?.month}</p>
          <h2 className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">{tx("{{name}} has {{count}} credits left", { name: agent.name, count: Math.max(0, (usageRow?.snapshot?.creditLimit || status.planCredits || 0) - (usageRow?.snapshot?.creditsUsed || 0)).toLocaleString() })}</h2>
          <p className="mt-2 text-sm text-slate-500">
            {tx("{{plan}} includes {{credits}} credits per agent. {{name}} has used {{used}} so far.", { plan: status.planTier || tx("Your plan"), credits: (status.planCredits || usageRow?.snapshot?.creditLimit || 0).toLocaleString(), name: agent.name, used: (usageRow?.snapshot?.creditsUsed || 0).toLocaleString() })}
          </p>
          <div className="tfw-meter mt-4"><i style={{ width: `${Math.min(100, usageRow?.snapshot?.percent || 0)}%` }} /></div>
          <p className="mt-2 text-sm text-slate-500">
            {tx("{{percent}}% used · forecast {{count}} credits by month end.", { percent: Math.round(usageRow?.snapshot?.percent || 0), count: (usageRow?.forecastCredits || 0).toLocaleString() })}
          </p>
          <p className="mt-1 text-xs text-slate-500">{tx("About 100 tokens use 1 credit. Spoken replies count a little more. The forecast uses the days this agent actually worked.")}</p>
          {usageRow?.snapshot?.warning ? <p className="mt-2 text-sm text-amber-700">{tx("You have used 80% of this agent’s allowance.")}</p> : null}
          {usageRow?.snapshot?.exceeded ? <p className="mt-2 text-sm text-rose-600">{tx("Allowance used up. {{name}} is read-only until the month resets.", { name: agent.name })}</p> : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-navy-950"><b className="font-mono text-xl">{usageRow?.callCount || 0}</b><p className="text-xs text-slate-500">{tx("Conversations")}</p></div>
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-navy-950"><b className="font-mono text-xl">{usageRow?.tokensIn || 0}</b><p className="text-xs text-slate-500">{tx("Tokens in")}</p></div>
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-navy-950"><b className="font-mono text-xl">{usageRow?.tokensOut || 0}</b><p className="text-xs text-slate-500">{tx("Tokens out")}</p></div>
          </div>
          <div className="mt-4">
            <LiveMinuteMeter quota={status.liveMinutes} onBought={() => void load()} />
          </div>
          <Link href="/account/billing?tab=plans" className="mt-4 inline-block text-sm font-bold text-amber-700">{tx("See plan credits →")}</Link>
        </div>
      )}

      {hireOpen && (
        <div className="tfw-drawer-scrim" onClick={() => setHireOpen(false)}>
          <aside className="tfw-drawer" onClick={(event) => event.stopPropagation()}>
            <CoownerWizard
              layout="drawer"
              planCredits={status.planCredits}
              onCancel={() => setHireOpen(false)}
              onHired={async () => {
                setHireOpen(false)
                await load()
                setToast(tx("Agent hired"))
              }}
            />
          </aside>
        </div>
      )}
      {editing ? (
        <CoownerAgentEditor
          agent={editing}
          planCredits={status.planCredits}
          onCancel={() => setEditing(null)}
          onPatched={(next) => {
            setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
            setEditing((current) => (current && current.id === next.id ? { ...current, ...next } : current))
          }}
          onSaved={(next) => {
            setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)).filter((row) => row.status !== "archived"))
            setEditing(null)
            setToast(tx("{{name}} updated", { name: next.name }))
            void load()
          }}
          onDeleted={(id, name) => {
            setAgents((prev) => prev.filter((row) => row.id !== id))
            if (agentId === id) setAgentId(null)
            setEditing(null)
            setToast(tx("{{name}} deleted", { name }))
            void load()
          }}
        />
      ) : null}
      {calling && agent && !isMcpConnectorAgent(agent) ? <CoownerCall agent={agent} agents={workspaceAgents} onAgentChange={setAgentId} onClose={() => { setCalling(false); void load() }} /> : null}
      {needsHistoryOpen ? (
        <div className="tfw-needs-scrim" onClick={() => setNeedsHistoryOpen(false)}>
          <aside className="tfw-needs-drawer" role="dialog" aria-modal="true" aria-label={tx("Needs you history")} onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx("Past activity")}</p>
                <h3 className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">{tx("Needs you history")}</h3>
              </div>
              <button type="button" className="rounded-xl border border-control-border p-2" aria-label={tx("Close history")} onClick={() => setNeedsHistoryOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {(["all", "approvals", "attention"] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  className={`rounded-full px-3 py-1 text-xs font-bold ${needsHistoryFilter === filter ? "bg-amber-500 text-white" : "border border-control-border"}`}
                  onClick={() => void loadNeedsHistory(1, filter).catch((err) => setError(err.message))}
                >
                  {filter === "all" ? tx("All") : filter === "approvals" ? tx("Approvals") : tx("Attention")}
                </button>
              ))}
            </div>
            <div className="mt-4 min-h-0 flex-1 overflow-auto">
              {needsHistory.approvals.map((row) => (
                <div key={`pa-${row.id}`} className="tfw-need">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{row.agent?.name || agent.name} · {tx(String(row.action?.toolName || "").replace(/_/g, " ") || "Approval")}</p>
                    <p className="text-xs text-slate-500">{tx(row.status)} · {tx(row.action?.reason || "Past approval")}</p>
                  </div>
                </div>
              ))}
              {needsHistory.attention.map((item) => (
                <div key={`pt-${item.id}`} className="tfw-need">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{localizeAttentionCopy(item).title}</p>
                    <p className="text-xs text-slate-500">{tx(item.status)} · {localizeAttentionCopy(item).body}</p>
                  </div>
                </div>
              ))}
              {!needsHistory.approvals.length && !needsHistory.attention.length ? (
                <p className="mt-3 text-sm text-slate-500">{tx("No past items on this page.")}</p>
              ) : null}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <button type="button" className="rounded-xl border border-control-border px-3 py-2 text-sm font-bold" disabled={needsHistoryPage <= 1} onClick={() => void loadNeedsHistory(needsHistoryPage - 1).catch((err) => setError(err.message))}>{tx("Previous")}</button>
              <span className="text-xs text-slate-500">Page {needsHistoryPage}</span>
              <button
                type="button"
                className="rounded-xl border border-control-border px-3 py-2 text-sm font-bold"
                disabled={needsHistoryPage * 8 >= Math.max(needsHistory.approvalTotal, needsHistory.attentionTotal, 1) && needsHistory.approvals.length + needsHistory.attention.length < 8}
                onClick={() => void loadNeedsHistory(needsHistoryPage + 1).catch((err) => setError(err.message))}
              >
                {tx("Next")}
              </button>
            </div>
          </aside>
        </div>
      ) : null}
      {listDrawer ? (
        <div className="tfw-drawer-scrim" onClick={() => setListDrawer(null)}>
          <aside
            className="tfw-drawer tfw-list-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={listDrawer === "work" ? tx("Current work") : listDrawer === "history" ? tx("Decision history") : tx("Company memory")}
            onClick={(event) => event.stopPropagation()}
            onScroll={(event) => {
              const node = event.currentTarget
              if (drawerLoading || drawerItems.length >= drawerTotal) return
              if (node.scrollTop + node.clientHeight >= node.scrollHeight - 80) {
                void loadDrawerPage(listDrawer, drawerPage + 1, true)
              }
            }}
          >
            <div className="tfw-list-drawer-head">
              <div>
                <p className="tfw-kicker">{listDrawer === "work" ? tx("Current work") : listDrawer === "history" ? tx("Decision history") : tx("Company memory")}</p>
                <h3>{drawerTotal} {listDrawer === "work" ? tx("tasks") : listDrawer === "history" ? tx("decisions") : tx("saved")}</h3>
              </div>
              <button type="button" className="rounded-xl border border-control-border p-2" aria-label={tx("Close")} onClick={() => setListDrawer(null)}>
                <X size={16} />
              </button>
            </div>
            {listDrawer === "history" ? drawerItems.map((row) => (
              <article key={row.id} className="tfw-log">
                <span className={`tfw-log-status ${row.status}`}>{String(row.status || "").replace(/_/g, " ")}</span>
                <div>
                  <b>{row.agent?.name} · {row.resultSummary || row.toolName}</b>
                  <p>{row.reason || tx("Recorded in the audit log")} · {formatWhen(row.createdAt)}</p>
                </div>
              </article>
            )) : listDrawer === "work" ? drawerItems.map((row) => {
              const times = workTimes(row)
              return (
                <article key={row.id} className="tfw-work">
                  <div className="tfw-work-top">
                    <b>{row.title}</b>
                    <em className={`st-${String(row.status || "").replace(/_/g, "-")}`}>{row.displayStatus || String(row.status || "").replace(/_/g, " ")}</em>
                  </div>
                  <p>{row.decisionNote || row.reason}</p>
                  {row.outcome ? <small>{row.outcome}</small> : null}
                  <small>
                    {tx("Started")} {formatWhen(times.started)}
                    {RUNNING_WORK.includes(String(row.status)) ? ` · ${tx("Running")} ${formatWhen(times.updated)}` : ""}
                    {times.finished ? ` · ${tx("Completed")} ${formatWhen(times.finished)}` : ""}
                  </small>
                </article>
              )
            }) : drawerItems.map((row) => (
              <div key={row.id} className="tfw-memory">
                <p>{row.content}</p>
                <small>{formatWhen(row.updatedAt || row.createdAt)}</small>
              </div>
            ))}
            {drawerLoading ? <p className="tfw-empty">{tx("Loading…")}</p> : null}
            {!drawerLoading && drawerItems.length >= drawerTotal && drawerTotal > 0 ? <p className="tfw-empty">{tx("All items loaded")}</p> : null}
          </aside>
        </div>
      ) : null}
      {toast ? <div className="tfw-toast">{toast}</div> : null}
    </div>
  )
}
