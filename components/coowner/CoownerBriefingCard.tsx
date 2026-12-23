"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Sparkles, X } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { coownerGet } from "@/lib/coowner/client"
import type { CoownerStatus } from "./types"
import { tx, useTx } from "@/i18n/useTx"
import { localizeAttentionCopy, localizeBriefingNarrative } from "@/i18n/localizeGenerated"

const DISMISS_KEY = "tidyflow-ai-briefing-dismissed"

function briefingFingerprint(status: CoownerStatus | null, attention: any[]) {
  const needs = (status?.pendingApprovals || 0) + attention.length
  const ids = attention.map((item) => item.id).join(",")
  return `${needs}:${ids}`
}

function sidebarOffset() {
  if (typeof window === "undefined") return 16
  if (window.innerWidth < 1024) return 12
  return localStorage.getItem("tidyflow-sidebar-collapsed") === "1" ? 84 : 272
}

export default function CoownerBriefingCard() {
  const tx = useTx()
  const { href: wsHref, isCompanyWorkspace } = useCompanyWorkspace()
  const [status, setStatus] = useState<CoownerStatus | null>(null); const [briefing, setBriefing] = useState<any>(null); const [attention, setAttention] = useState<any[]>([])
  const [open, setOpen] = useState(true)
  const [left, setLeft] = useState(16)
  const [compact, setCompact] = useState(false)

  useEffect(() => {
    if (!isCompanyWorkspace) return
    void coownerGet<CoownerStatus>("/api/coowner/status")
      .then(async (next) => {
        setStatus(next)
        if (!next.enabled) return
        const [brief, items] = await Promise.all([
          coownerGet("/api/coowner/briefing").catch(() => null), coownerGet<any[]>("/api/coowner/attention").catch(() => []),
        ])
        setBriefing(brief)
        setAttention(items || [])
        const fingerprint = briefingFingerprint(next, items || [])
        const stored = localStorage.getItem(DISMISS_KEY)
        setOpen(stored !== fingerprint)
      })
      .catch(() => setStatus({ enabled: false }))
  }, [isCompanyWorkspace])

  useEffect(() => {
    const read = () => {
      setLeft(sidebarOffset())
      setCompact(window.innerWidth < 1024)
    }
    read()
    window.addEventListener("resize", read)
    const timer = window.setInterval(read, 800)
    return () => {
      window.removeEventListener("resize", read)
      window.clearInterval(timer)
    }
  }, [])

  const fingerprint = useMemo(() => briefingFingerprint(status, attention), [status, attention])
  const uniqueAttention = useMemo(() => {
    const seen = new Set<string>()
    return attention.filter((item) => {
      const key = String(item.title || item.id)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }, [attention])

  function hide() {
    localStorage.setItem(DISMISS_KEY, fingerprint)
    setOpen(false)
  }

  if (!status?.enabled) return null
  const agent = status.agents?.[0]
  const summary = briefing?.summary || {}
  const needsYou = (status.pendingApprovals || 0) + uniqueAttention.length

  if (!open) {
    return (
      <button
        type="button"
        aria-label={tx("Show AI notice")}
        onClick={() => setOpen(true)}
        className="fixed z-40 grid h-12 w-12 place-items-center rounded-full border border-amber-300/70 bg-[#0D1F2D] text-amber-300 shadow-[0_12px_30px_rgba(13,31,45,0.35)] transition hover:-translate-y-0.5 hover:border-amber-200"
        style={compact ? { left, bottom: 24 } : { left, top: 168 }}
      >
        <span className="absolute inset-0 rounded-full bg-amber-400/15" />
        <Sparkles size={18} className="relative" />
        {needsYou > 0 ? (
          <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-amber-400 px-1 font-mono text-[10px] font-bold text-navy-950">
            {needsYou}
          </span>
        ) : null}
      </button>
    )
  }

  return (
    <aside
      className="fixed z-40 max-h-[min(72vh,640px)] w-[min(360px,calc(100vw-24px))] overflow-y-auto rounded-2xl border border-amber-300/40 bg-[#0D1F2D] text-white shadow-[0_22px_50px_rgba(13,31,45,0.38)]"
      style={{ left, top: compact ? 72 : 96 }}
      aria-label={tx("AI notice board")}
    >
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-full bg-amber-400/15 text-amber-300">
            <Sparkles size={15} />
          </span>
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300">
              {agent?.name || tx("AI Workforce")} · {tx("notice")}
            </p>
            <p className="text-xs text-slate-300">{tx("Today’s briefing stays here until you act")}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={hide}
          className="rounded-lg px-2 py-1 text-xs font-bold text-slate-300 hover:bg-white/10 hover:text-white"
        >
          {tx("Skip")}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 p-4">
        {[
          ["Jobs today", summary.jobsToday],
          ["Completed", summary.completed],
          ["Late", summary.late],
          ["Needs you", needsYou],
        ].map(([label, value]) => (
          <div key={String(label)} className="rounded-xl bg-white/5 px-3 py-2">
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">{tx(String(label))}</p>
            <p className="font-mono text-xl font-bold">{Number(value || 0)}</p>
          </div>
        ))}
      </div>
      <p className="px-4 pb-3 text-sm leading-6 text-slate-200">
        {localizeBriefingNarrative(briefing, tx.language) ||
          (status.needsSetup
            ? tx("Hire your first AI Workforce agent to start the daily briefing.") : tx("Today’s briefing will appear after the scheduled morning run."))}
      </p>
      {uniqueAttention.slice(0, 3).map((item) => (
        <div key={item.id} className="flex items-center gap-3 border-t border-white/10 px-4 py-2.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{localizeAttentionCopy(item).title}</p>
            <p className="line-clamp-2 text-xs text-slate-400">{localizeAttentionCopy(item).body}</p>
          </div>
          <Link
            href={wsHref("ai-workforce")}
            onClick={hide}
            className="font-mono text-[11px] font-bold uppercase text-amber-300"
          >
            {tx("Review")}
          </Link>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 border-t border-white/10 px-4 py-3">
        <button type="button" onClick={hide} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-300 hover:text-white">
          <X size={12} /> {tx("Hide")}
        </button>
        <Link
          href={wsHref("ai-workforce")}
          onClick={hide}
          className="rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-navy-950"
        >
          {tx("Open command center")}
        </Link>
      </div>
    </aside>
  )
}
