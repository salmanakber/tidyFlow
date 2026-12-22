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

type Tab = "live" | "team" | "meeting" | "setup" | "act" | "usage"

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
  const { href: wsHref } = useCompanyWorkspace()
  const searchParams = useSearchParams()
  const joinMeeting = searchParams.get("meeting") === "join"
  const [status, setStatus] = useState<CoownerStatus | null>(null)
  const [agents, setAgents] = useState<CoownerAgentView[]>([])
  const [agentId, setAgentId] = useState<number | null>(null)
  const requestedTab = searchParams.get("tab")
  const [tab, setTab] = useState<Tab>(
    joinMeeting ? "meeting" : requestedTab === "usage" || searchParams.get("liveMinutes") ? "usage" : "live"
  )
  const [presence, setPresence] = useState("idle")
  const [pulse, setPulse] = useState(0)
  const [briefing, setBriefing] = useState<any>(null)
  const [attention, setAttention] = useState<any[]>([])
  const [approvals, setApprovals] = useState<any[]>([])
  const [activity, setActivity] = useState<any[]>([])
  const [usage, setUsage] = useState<any[]>([])
  const [matrix, setMatrix] = useState<MatrixRow[]>([])
  const [performance, setPerformance] = useState<any[]>([])
  const [work, setWork] = useState<any[]>([])
  const [health, setHealth] = useState<any>(null)
  const [guardrails, setGuardrails] = useState<any>(null)
  const [memories, setMemories] = useState<any[]>([])
  const [memoryDraft, setMemoryDraft] = useState("")
  const [activityQ, setActivityQ] = useState("")
  const [activityStatus, setActivityStatus] = useState("")
  const [hireOpen, setHireOpen] = useState(false)
  const [editing, setEditing] = useState<CoownerAgentView | null>(null)
  const [handoff, setHandoff] = useState("")
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")
  const [calling, setCalling] = useState(false)
  const [needsHistoryOpen, setNeedsHistoryOpen] = useState(false)
  const [needsHistoryFilter, setNeedsHistoryFilter] = useState<"all" | "approvals" | "attention">("all")
  const [needsHistoryPage, setNeedsHistoryPage] = useState(1)
  const [needsHistory, setNeedsHistory] = useState<{ approvals: any[]; attention: any[]; approvalTotal: number; attentionTotal: number }>({
    approvals: [],
    attention: [],
    approvalTotal: 0,
    attentionTotal: 0,
  })

  const agent = agents.find((item) => item.id === agentId) || agents[0]
  const palette = agent?.colorPalette || (["#0EA880", "#34D399", "#38BDF8"] as [string, string, string])

  const load = useCallback(async () => {
    const next = await coownerGet<CoownerStatus>("/api/coowner/status")
    setStatus(next)
    if (!next.enabled) return
    const list = await coownerGet<CoownerAgentView[]>("/api/coowner/agents")
    setAgents(list)
    setAgentId((current) => current || list[0]?.id || null)
  }, [])

  useEffect(() => {
    void load().catch((err) => setError(err.message))
  }, [load])

  useEffect(() => {
    const sessionId = searchParams.get("session_id")
    if (searchParams.get("liveMinutes") !== "success" || !sessionId) return
    void coownerSend("/api/coowner/live-minutes/confirm", "POST", { sessionId })
      .then(() => {
        setToast("Extra live minutes added")
        return load()
      })
      .catch((err) => setError(err.message))
  }, [load, searchParams])

  useEffect(() => {
    if (!status?.enabled || !agent) return
    void Promise.all([
      coownerGet("/api/coowner/briefing").then(setBriefing).catch(() => null),
      coownerGet<any[]>("/api/coowner/attention").then(setAttention).catch(() => []),
      coownerGet<any[]>(`/api/coowner/approvals?agentId=${agent.id}`).then(setApprovals).catch(() => []),
      coownerGet<any[]>(`/api/coowner/activity?agentId=${agent.id}`).then(setActivity).catch(() => []),
      coownerGet<any[]>(`/api/coowner/usage?agentId=${agent.id}`).then(setUsage).catch(() => []),
      coownerGet<MatrixRow[]>(`/api/coowner/agents/${agent.id}/permissions`).then(setMatrix).catch(() => []),
      coownerGet<any[]>("/api/coowner/performance").then(setPerformance).catch(() => []),
      coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork).catch(() => []),
      coownerGet("/api/coowner/health").then(setHealth).catch(() => null),
      coownerGet("/api/coowner/settings").then(setGuardrails).catch(() => null),
      coownerGet<any[]>("/api/coowner/memory").then(setMemories).catch(() => []),
    ])
  }, [status?.enabled, agent?.id])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(""), 2800)
    return () => window.clearTimeout(t)
  }, [toast])

  const summary = briefing?.summary || {}
  const kpis = useMemo(
    () => [
      { label: "Jobs today", value: Number(summary.jobsToday || 0), series: [2, 4, 5, 6, 7, 8, Number(summary.jobsToday || 0)] },
      { label: "Completed", value: Number(summary.completed || 0), series: [1, 2, 3, 4, 5, 6, Number(summary.completed || 0)] },
      { label: "Running late", value: Number(summary.late || 0), series: [0, 1, 0, 1, 2, 1, Number(summary.late || 0)] },
      { label: "Unassigned", value: Number(summary.unassigned || 0), series: [1, 1, 2, 1, 1, 2, Number(summary.unassigned || 0)] },
    ],
    [summary]
  )

  if (!status) {
    return <div className="rounded-2xl border border-control-border bg-white p-8 text-sm text-slate-500 dark:border-amber-900/30 dark:bg-control-darkCard">Loading AI Workforce…</div>
  }

  if (!status.enabled) {
    return (
      <div className="rounded-2xl border border-control-border bg-white p-8 dark:border-amber-900/30 dark:bg-control-darkCard">
        <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">AI Workforce</p>
        <h1 className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">
          {status.planBlocked ? "AI Workforce is included with Standard and Premium." : "This workspace is paused for AI Workforce."}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          {status.planBlocked
            ? `This company is on ${status.planTier || "Startup"}. Upgrade to Standard or Premium to hire AI agents with monthly credits.`
            : "A platform admin turned AI Workforce off for this company. Standard and Premium plans include it by default."}
        </p>
      </div>
    )
  }

  if (status.needsSetup || agents.length === 0) {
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
  const ticker = [
    briefing?.narrative,
    ...attention.slice(0, 4).map((item) => item.title),
    `${agent.name} is watching today’s jobs`,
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
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">AI Workforce</p>
          <h1 className="text-3xl font-extrabold tracking-tight text-navy-900 dark:text-white">Your team never clocks out.</h1>
          <p className="mt-1 text-sm text-slate-500">
            Talk, hire, and review work in one place. {status.planTier || "Your plan"} includes {status.maxAgents || 0} agents and {(status.planCredits || 0).toLocaleString()} credits each.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="tfw-switch">
            {agents.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === agent.id ? "on" : ""}
                aria-label={`${item.name}, ${item.roleLabel}`}
                onClick={() => {
                  setHandoff("")
                  setAgentId(item.id)
                }}
                style={{ background: `linear-gradient(135deg, ${item.colorPalette[2]}, ${item.colorPalette[0]})` }}
              >
                {item.avatarUrl ? <img src={item.avatarUrl} alt="" /> : item.name[0]}
                <span className="tfw-switch-tip">
                  <b>{item.name}</b>
                  <em>{item.roleLabel}</em>
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setHireOpen(true)}
            disabled={agents.length >= (status.maxAgents || 0)}
            className="rounded-xl bg-amber-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            + Hire agent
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
            <i><Icon size={16} /></i>
            <span>
              <b>{label}</b>
              <em>{hint}</em>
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
              <div className="tfw-role">{agent.roleLabel}</div>
              <div className="tfw-stt">
                {agent.status === "paused" ? "Paused" : presence === "waiting" ? "Needs your decision" : presence === "thinking" ? "Thinking…" : presence === "acting" ? "Working on it…" : "Watching your business"}
              </div>
              <div className="tfw-line">
                <Phone size={14} />
                Dedicated line · {agent.phoneStatus === "reserved" ? "reserved for launch" : "launches with calling"}
              </div>
              <div className="tfw-ms">
                <div><b>{agent.stats?.actionsToday || 0}</b><span>Actions today</span></div>
                <div><b>{agent.stats?.awaiting || approvals.length}</b><span>Awaiting you</span></div>
                <div><b>{agent.stats?.budgetPercent || 0}%</b><span>AI budget</span></div>
              </div>
              <button
                type="button"
                className="tfw-call"
                disabled={agent.status === "paused" || Boolean(status.liveMinutes?.exceeded)}
                onClick={() => setCalling(true)}
              >
                {status.liveMinutes?.exceeded ? "Live minutes used up" : `Call ${agent.name}`}
              </button>
              {status.liveMinutes?.exceeded ? (
                <button
                  type="button"
                  className="mt-3 text-xs font-bold text-amber-200 underline"
                  onClick={() => setTab("usage")}
                >
                  Add live minutes on Credits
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
                  {agent.status === "paused" ? "Resume" : "Pause"}
                </button>
              </div>
              <div className="tfw-ticker"><span>{ticker} · {ticker}</span></div>
            </div>
            <CoownerChat
              key={agent.id}
              agent={agent}
              seedPrompt={handoff || undefined}
              onHandoffConsumed={() => setHandoff("")}
              onPresence={setPresence}
              onPulse={() => setPulse((n) => n + 1)}
              onSwitchAgent={(id, prompt) => {
                setHandoff(prompt || "")
                setAgentId(id)
              }}
            />
          </section>

          <div className="tfw-kpi">
            {kpis.map((kpi) => (
              <div key={kpi.label} className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
                <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{kpi.label}</p>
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
                <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Needs you ({pendingNeeds.count})</p>
                <button
                  type="button"
                  className="font-mono text-[11px] font-bold uppercase text-amber-700"
                  onClick={() => {
                    setNeedsHistoryOpen(true)
                    void loadNeedsHistory(1, needsHistoryFilter).catch((err) => setError(err.message))
                  }}
                >
                  View history
                </button>
              </div>
              {pendingNeeds.count === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Nothing waiting. {agent.name} will flag anything that needs you.</p>
              ) : null}
              {pendingNeeds.items.map((item) => {
                if (item.kind === "approval") {
                  const row = approvals.find((entry) => entry.id === item.id)
                  if (!row) return null
                  return (
                    <div key={`a-${row.id}`} className="tfw-need">
                      <span className="tfw-dot" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{row.agent?.name || agent.name} · {row.action?.toolName?.replace(/_/g, " ")}</p>
                        <p className="text-xs text-slate-500">{row.action?.reason || "Waiting for your approval"} · {row.action?.riskTier || "medium"} risk</p>
                        <div className="tfw-approve">
                          <button
                            type="button"
                            className="ok"
                            onClick={async () => {
                              await coownerSend(`/api/coowner/approvals/${row.id}`, "POST", { decision: "approve" })
                              setApprovals((prev) => prev.filter((entry) => entry.id !== row.id))
                              setToast("Approved")
                            }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="no"
                            onClick={async () => {
                              await coownerSend(`/api/coowner/approvals/${row.id}`, "POST", { decision: "decline" })
                              setApprovals((prev) => prev.filter((entry) => entry.id !== row.id))
                              setToast("Declined")
                            }}
                          >
                            Decline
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
                      <p className="text-sm font-semibold">{attentionItem.title}</p>
                      <p className="text-xs text-slate-500">{attentionItem.body}</p>
                    </div>
                    <button
                      type="button"
                      className="font-mono text-[11px] font-bold uppercase text-amber-700"
                      onClick={async () => {
                        await coownerSend(`/api/coowner/attention/${attentionItem.id}`, "POST", { status: "acked" })
                        setAttention((prev) => prev.filter((row) => row.id !== attentionItem.id))
                      }}
                    >
                      Review
                    </button>
                  </div>
                )
              })}
            </div>
            <div className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Today’s briefing</p>
              <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
                {briefing?.narrative || "The morning briefing will appear here after the scheduled run. Opening this page does not regenerate it."}
              </p>
            </div>
            <div className="tfw-spot rounded-2xl border border-control-border bg-white p-4 dark:border-amber-900/30 dark:bg-control-darkCard">
              <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Live ops</p>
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
              <Link href={wsHref("monitor")} className="mt-3 inline-block text-xs font-bold text-amber-700">Open live monitor →</Link>
            </div>
          </div>
        </>
      )}

      {tab === "meeting" && <CoownerMeeting agents={agents} autoJoin={joinMeeting} onExit={() => { setTab("live"); void load() }} />}

      {tab === "team" && (
        <div className="tfw-roster">
          {agents.map((item) => (
            <div key={item.id} className="tfw-spot rounded-2xl border border-control-border bg-white p-5 dark:border-amber-900/30 dark:bg-control-darkCard" style={{ ["--k1" as any]: item.colorPalette[0], ["--k3" as any]: item.colorPalette[2] }}>
              <div className="flex items-center gap-3">
                <label className="relative cursor-pointer" title="Upload profile photo">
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
                        setToast(`${next.name} photo updated`)
                      } catch (err: any) {
                        setError(err.message || "Could not upload photo")
                      }
                    }}
                  />
                </label>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-navy-950">
                  {item.avatarUrl ? "Photo" : "Initial"}
                </span>
                <div>
                  <input
                    defaultValue={item.name}
                    aria-label="Agent name"
                    className="w-40 border-b border-dashed border-transparent bg-transparent text-xl font-extrabold outline-none focus:border-slate-400"
                    onBlur={async (e) => {
                      const name = e.target.value.trim()
                      if (!name || name === item.name) return
                      const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${item.id}`, "PATCH", { name })
                      setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                    }}
                  />
                  <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">{item.roleLabel}</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-navy-950"><b className="block font-mono">{item.stats?.actionsToday || 0}</b><span className="text-[10px] text-slate-400">Actions today</span></div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-navy-950"><b className="block font-mono">{item.stats?.awaiting || 0}</b><span className="text-[10px] text-slate-400">Awaiting you</span></div>
                <div className="rounded-xl bg-slate-50 p-2 dark:bg-navy-950"><b className="block font-mono">{item.stats?.budgetPercent || 0}%</b><span className="text-[10px] text-slate-400">AI budget</span></div>
              </div>
              <p className="mt-3 inline-flex rounded-full bg-slate-100 px-2 py-1 font-mono text-[10px] font-bold uppercase text-slate-500 dark:bg-navy-950">{PRESET_COPY[item.authorityPreset]?.title || item.authorityPreset} authority</p>
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500">
                <Phone size={14} />
                {item.phoneStatus === "reserved" ? "Phone line reserved" : "Dedicated phone line · coming soon"}
                <button
                  type="button"
                  className="ml-auto font-mono text-[11px] font-bold uppercase text-amber-700"
                  onClick={async () => {
                    const next = await coownerSend<CoownerAgentView>(`/api/coowner/agents/${item.id}/reserve-phone`, "POST", {
                      reserved: item.phoneStatus !== "reserved",
                    })
                    setAgents((prev) => prev.map((row) => (row.id === next.id ? { ...row, ...next } : row)))
                    setToast(next.phoneStatus === "reserved" ? `${next.name}’s phone line is reserved for launch` : "Reservation removed")
                  }}
                >
                  {item.phoneStatus === "reserved" ? "Reserved ✓" : "Reserve"}
                </button>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className="flex-1 rounded-xl bg-navy-900 px-3 py-2 text-xs font-bold text-white" onClick={() => { setAgentId(item.id); setTab("live") }}>Open</button>
                <button type="button" className="flex-1 rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => setEditing(item)}>Edit</button>
                <button type="button" className="flex-1 rounded-xl border px-3 py-2 text-xs font-bold" onClick={() => { setAgentId(item.id); setTab("setup") }}>Authority</button>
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
                  {item.status === "paused" ? "Activate" : "Deactivate"}
                </button>
                <button
                  type="button"
                  className="flex-1 rounded-xl border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700"
                  onClick={async () => {
                    if (!window.confirm(`Delete ${item.name}? This removes the agent and its chat history.`)) return
                    await coownerSend(`/api/coowner/agents/${item.id}`, "DELETE")
                    setAgents((prev) => prev.filter((row) => row.id !== item.id))
                    if (agentId === item.id) setAgentId(null)
                    setToast(`${item.name} deleted`)
                    void load()
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
          <button type="button" onClick={() => setHireOpen(true)} className="flex min-h-[280px] flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 text-slate-500 hover:border-amber-600 hover:text-amber-700">
            <span className="text-3xl">+</span>
            <b>Hire a new agent</b>
            <span className="text-xs">Name it, choose its role and authority</span>
          </button>
        </div>
      )}

      {tab === "setup" && (
        <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div>
            <p className="mb-3 font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{agent.name} · Authority</p>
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
                <p className="font-bold">{PRESET_COPY[key].title}</p>
                <p className="text-xs text-slate-500">{PRESET_COPY[key].body}</p>
              </button>
            ))}
            <div className="rounded-2xl bg-[#102839] p-4 text-sm leading-6 text-[#DCE7EE]">
              {agent.name} is on <b className="text-amber-400">{PRESET_COPY[agent.authorityPreset]?.title || "Custom"}</b> authority. High-risk actions always need you.
              {guardrails?.pauseReason ? <p className="mt-2 text-amber-200">{guardrails.pauseReason}</p> : null}
            </div>
            {guardrails ? (
              <div className="tfw-guard mt-3">
                <p className="tfw-kicker">Background team</p>
                <p className="tfw-guard-lead">Agents keep watching when you leave. These switches decide how far they can go.</p>
                {[
                  {
                    key: "emergencyPaused",
                    title: "Pause the whole AI Workforce",
                    body: "Stop new actions, delegation, and automatic approvals until you resume.",
                    on: Boolean(guardrails.emergencyPaused),
                  },
                  {
                    key: "meetingVoicePaused",
                    title: "Pause meeting voice",
                    body: "Keep meetings on the existing cloud voice path.",
                    on: Boolean(guardrails.meetingVoicePaused),
                  },
                  {
                    key: "autonomousEnabled",
                    title: "Work while you are away",
                    body: "Let agents pick up scheduled work without waiting for the dashboard.",
                    on: Boolean(guardrails.autonomousEnabled),
                  },
                  {
                    key: "backgroundAiEnabled",
                    title: "Look for new problems",
                    body: "Use a short AI review when the routine checks are not enough.",
                    on: Boolean(guardrails.backgroundAiEnabled),
                  },
                  {
                    key: "collaborationPaused",
                    title: "Pause agent collaboration",
                    body: "Stop agents asking another department until you resume.",
                    on: Boolean(guardrails.collaborationPaused),
                  },
                  {
                    key: "notifySms",
                    title: "Text important alerts",
                    body: "Send an SMS when something needs you and email is not enough.",
                    on: Boolean(guardrails.notifySms),
                  },
                  {
                    key: "notifyEmail",
                    title: "Email me",
                    body: "Keep a written trail of approvals, risks, and unfinished work.",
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
            <p className="mb-3 text-sm text-slate-500">These controls match the tools {agent.name} can actually use. Off blocks the work. Ask first creates an approval and lets the agent continue with other tasks. Auto lets {agent.name} do routine work. Money, payroll, pricing and deletes always wait for you. You can change this at any time.</p>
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
                    <p className="tfw-kicker">{row.roleLabel}</p>
                    <h3>{row.name}</h3>
                  </div>
                  <span className="tfw-ops-state">{row.status === "paused" ? "Paused" : "On duty"}</span>
                </div>
                <p className="tfw-ops-now">{row.status === "paused" ? "This agent is paused" : row.currentTask ? row.currentTask.title : "Watching the department"}</p>
                <div className="tfw-ops-stats">
                  <div><b>{row.completed}</b><span>Done</span></div>
                  <div><b>{row.verified || 0}</b><span>Verified</span></div>
                  <div><b>{row.failed}</b><span>Failed</span></div>
                </div>
                <p className="tfw-ops-meta">{row.pendingApprovals} waiting for you · {row.failedActions || 0} failed actions · {row.unresolved || 0} unresolved · {row.creditsUsed} credits · {row.costCents || 0}¢ this month{row.resolved ? ` · ${row.resolved} issues closed` : ""}</p>
              </article>
            ))}
          </div>
          {health ? (
            <div className="tfw-health">
              <div>
                <p className="tfw-kicker">Background health</p>
                <h3>{health.company?.ok === false || health.failedWork ? "Some work needs a look" : health.pauseReason ? "The team is paused" : "The team is running"}</h3>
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
                <p className="tfw-kicker">Department collaboration</p>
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
            <section className="tfw-panel">
              <div className="tfw-panel-head">
                <p className="tfw-kicker">Current work</p>
                <span>{work.length} task{work.length === 1 ? "" : "s"}</span>
              </div>
              {work.length === 0 ? <p className="tfw-empty">No background tasks yet. The next scan will place real work here.</p> : null}
              {work.map((row) => (
                <article key={row.id} className="tfw-work">
                  <div className="tfw-work-top">
                    <b>{row.title}</b>
                    <em className={`st-${String(row.status || "").replace(/_/g, "-")}`}>{row.displayStatus || String(row.status || "").replace(/_/g, " ")}</em>
                  </div>
                  <p>{row.decisionNote || row.reason}</p>
                  {row.outcome ? <small>{row.outcome}</small> : null}
                  {["pending", "planning", "in_progress", "waiting_approval", "waiting_collab", "failed"].includes(String(row.status)) ? (
                    <div className="tfw-work-actions">
                      <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "priority", priority: row.priority === "high" ? "critical" : "high" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>Raise priority</button>
                      {["planning", "in_progress", "waiting_approval", "waiting_collab"].includes(String(row.status)) ? (
                        <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "stop" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>Stop</button>
                      ) : null}
                      <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "takeover", agentId: agent.id }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>Take over</button>
                      {["failed", "waiting_approval", "in_progress"].includes(String(row.status)) ? (
                        <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "resolve" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>Resolve</button>
                      ) : null}
                      <button type="button" onClick={() => void coownerSend("/api/coowner/work", "PATCH", { id: row.id, action: "cancel" }).then(() => coownerGet<any[]>(`/api/coowner/work?agentId=${agent.id}`).then(setWork))}>Cancel</button>
                    </div>
                  ) : null}
                </article>
              ))}
            </section>
            <section className="tfw-panel">
              <div className="tfw-panel-head">
                <p className="tfw-kicker">Company memory</p>
                <span>{memories.length} saved</span>
              </div>
              <div className="tfw-memory-add">
                <input
                  value={memoryDraft}
                  onChange={(e) => setMemoryDraft(e.target.value)}
                  placeholder="Example: Do not assign cleaner 12 to property 4"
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
                  Save rule
                </button>
              </div>
              {memories.length === 0 ? <p className="tfw-empty">Owner instructions and lasting decisions will stay here.</p> : null}
              {memories.map((row) => (
                <div key={row.id} className="tfw-memory">
                  <p>{row.content}</p>
                  <button
                    type="button"
                    onClick={async () => {
                      await coownerSend("/api/coowner/memory", "PATCH", { id: row.id, delete: true })
                      setMemories((prev) => prev.filter((item) => item.id !== row.id))
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </section>
          </div>
          <section className="tfw-panel">
            <div className="tfw-panel-head">
              <p className="tfw-kicker">Decision history</p>
              <span>{agent.name}</span>
            </div>
            <div className="tfw-history-tools">
              <input value={activityQ} onChange={(e) => setActivityQ(e.target.value)} placeholder="Search activity" />
              <select value={activityStatus} onChange={(e) => setActivityStatus(e.target.value)}>
                <option value="">All statuses</option>
                {["executed", "awaiting_approval", "declined", "failed", "undone"].map((item) => <option key={item}>{item}</option>)}
              </select>
              <button
                type="button"
                onClick={async () => {
                  const params = new URLSearchParams({ agentId: String(agent.id) })
                  if (activityQ) params.set("q", activityQ)
                  if (activityStatus) params.set("status", activityStatus)
                  setActivity(await coownerGet(`/api/coowner/activity?${params}`))
                }}
              >
                Filter
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => {
                  const blob = new Blob([JSON.stringify(activity, null, 2)], { type: "application/json" })
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement("a")
                  a.href = url
                  a.download = `${agent.name}-activity.json`
                  a.click()
                  URL.revokeObjectURL(url)
                }}
              >
                Export
              </button>
            </div>
            {activity.length === 0 ? <p className="tfw-empty">No activity yet.</p> : null}
            {activity.map((row) => (
              <article key={row.id} className="tfw-log">
                <span className={`tfw-log-status ${row.status}`}>{String(row.status || "").replace(/_/g, " ")}</span>
                <div>
                  <b>{row.agent?.name} · {row.resultSummary || row.toolName}</b>
                  <p>{row.reason || "Recorded in the audit log"} · {new Date(row.createdAt).toLocaleString()}</p>
                </div>
                {row.reversible && row.status === "executed" ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await coownerSend(`/api/coowner/activity/${row.id}/undo`, "POST", {})
                      setActivity(await coownerGet(`/api/coowner/activity?agentId=${agent.id}`))
                      setToast("Action undone")
                    }}
                  >
                    Undo
                  </button>
                ) : null}
              </article>
            ))}
          </section>
        </div>
      )}

      {tab === "usage" && (
        <div className="rounded-2xl border border-control-border bg-white p-6 dark:border-amber-900/30 dark:bg-control-darkCard">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">This month’s credits · {usageRow?.month}</p>
          <h2 className="mt-1 text-2xl font-extrabold text-navy-900 dark:text-white">{agent.name} has {Math.max(0, (usageRow?.snapshot?.creditLimit || status.planCredits || 0) - (usageRow?.snapshot?.creditsUsed || 0)).toLocaleString()} credits left</h2>
          <p className="mt-2 text-sm text-slate-500">
            {status.planTier || "Your plan"} includes {(status.planCredits || usageRow?.snapshot?.creditLimit || 0).toLocaleString()} credits per agent. {agent.name} has used {(usageRow?.snapshot?.creditsUsed || 0).toLocaleString()} so far.
          </p>
          <div className="tfw-meter mt-4"><i style={{ width: `${Math.min(100, usageRow?.snapshot?.percent || 0)}%` }} /></div>
          <p className="mt-2 text-sm text-slate-500">
            {Math.round(usageRow?.snapshot?.percent || 0)}% used · forecast {(usageRow?.forecastCredits || 0).toLocaleString()} credits by month end.
          </p>
          <p className="mt-1 text-xs text-slate-500">About 100 tokens use 1 credit. Spoken replies count a little more. The forecast uses the days this agent actually worked.</p>
          {usageRow?.snapshot?.warning ? <p className="mt-2 text-sm text-amber-700">You have used 80% of this agent’s allowance.</p> : null}
          {usageRow?.snapshot?.exceeded ? <p className="mt-2 text-sm text-rose-600">Allowance used up. {agent.name} is read-only until the month resets.</p> : null}
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-navy-950"><b className="font-mono text-xl">{usageRow?.callCount || 0}</b><p className="text-xs text-slate-500">Conversations</p></div>
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-navy-950"><b className="font-mono text-xl">{usageRow?.tokensIn || 0}</b><p className="text-xs text-slate-500">Tokens in</p></div>
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-navy-950"><b className="font-mono text-xl">{usageRow?.tokensOut || 0}</b><p className="text-xs text-slate-500">Tokens out</p></div>
          </div>
          <div className="mt-4">
            <LiveMinuteMeter quota={status.liveMinutes} onBought={() => void load()} />
          </div>
          <Link href="/account/billing?tab=plans" className="mt-4 inline-block text-sm font-bold text-amber-700">See plan credits →</Link>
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
                setToast("Agent hired")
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
            setToast(`${next.name} updated`)
            void load()
          }}
          onDeleted={(id, name) => {
            setAgents((prev) => prev.filter((row) => row.id !== id))
            if (agentId === id) setAgentId(null)
            setEditing(null)
            setToast(`${name} deleted`)
            void load()
          }}
        />
      ) : null}
      {calling && agent ? <CoownerCall agent={agent} onClose={() => { setCalling(false); void load() }} /> : null}
      {needsHistoryOpen ? (
        <div className="tfw-needs-scrim" onClick={() => setNeedsHistoryOpen(false)}>
          <aside className="tfw-needs-drawer" role="dialog" aria-modal="true" aria-label="Needs you history" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">Past activity</p>
                <h3 className="mt-1 text-xl font-extrabold text-navy-900 dark:text-white">Needs you history</h3>
              </div>
              <button type="button" className="rounded-xl border border-control-border p-2" aria-label="Close history" onClick={() => setNeedsHistoryOpen(false)}>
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
                  {filter === "all" ? "All" : filter === "approvals" ? "Approvals" : "Attention"}
                </button>
              ))}
            </div>
            <div className="mt-4 min-h-0 flex-1 overflow-auto">
              {needsHistory.approvals.map((row) => (
                <div key={`pa-${row.id}`} className="tfw-need">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{row.agent?.name || agent.name} · {row.action?.toolName?.replace(/_/g, " ") || "Approval"}</p>
                    <p className="text-xs text-slate-500">{row.status} · {row.action?.reason || "Past approval"}</p>
                  </div>
                </div>
              ))}
              {needsHistory.attention.map((item) => (
                <div key={`pt-${item.id}`} className="tfw-need">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{item.title}</p>
                    <p className="text-xs text-slate-500">{item.status} · {item.body}</p>
                  </div>
                </div>
              ))}
              {!needsHistory.approvals.length && !needsHistory.attention.length ? (
                <p className="mt-3 text-sm text-slate-500">No past items on this page.</p>
              ) : null}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <button type="button" className="rounded-xl border border-control-border px-3 py-2 text-sm font-bold" disabled={needsHistoryPage <= 1} onClick={() => void loadNeedsHistory(needsHistoryPage - 1).catch((err) => setError(err.message))}>Previous</button>
              <span className="text-xs text-slate-500">Page {needsHistoryPage}</span>
              <button
                type="button"
                className="rounded-xl border border-control-border px-3 py-2 text-sm font-bold"
                disabled={needsHistoryPage * 8 >= Math.max(needsHistory.approvalTotal, needsHistory.attentionTotal, 1) && needsHistory.approvals.length + needsHistory.attention.length < 8}
                onClick={() => void loadNeedsHistory(needsHistoryPage + 1).catch((err) => setError(err.message))}
              >
                Next
              </button>
            </div>
          </aside>
        </div>
      ) : null}
      {toast ? <div className="tfw-toast">{toast}</div> : null}
    </div>
  )
}
