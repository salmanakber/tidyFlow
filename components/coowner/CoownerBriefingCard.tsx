"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Sparkles } from "lucide-react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { coownerGet } from "@/lib/coowner/client"
import type { CoownerStatus } from "./types"

export default function CoownerBriefingCard() {
  const { href: wsHref, isCompanyWorkspace } = useCompanyWorkspace()
  const [status, setStatus] = useState<CoownerStatus | null>(null)
  const [briefing, setBriefing] = useState<any>(null)
  const [attention, setAttention] = useState<any[]>([])

  useEffect(() => {
    if (!isCompanyWorkspace) return
    void coownerGet<CoownerStatus>("/api/coowner/status")
      .then(async (next) => {
        setStatus(next)
        if (!next.enabled) return
        const [brief, items] = await Promise.all([
          coownerGet("/api/coowner/briefing").catch(() => null),
          coownerGet<any[]>("/api/coowner/attention").catch(() => []),
        ])
        setBriefing(brief)
        setAttention(items)
      })
      .catch(() => setStatus({ enabled: false }))
  }, [isCompanyWorkspace])

  if (!status?.enabled) return null
  const agent = status.agents?.[0]
  const summary = briefing?.summary || {}

  return (
    <section className="overflow-hidden rounded-xl border border-navy-800 bg-[#0D1F2D] text-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Sparkles size={14} className="text-amber-400" />
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300">
            {agent?.name || "AI Workforce"} · briefing
          </p>
        </div>
        <Link href={wsHref("ai-workforce")} className="text-xs font-bold text-amber-300">
          Open command center →
        </Link>
      </div>
      <div className="grid gap-3 p-4 sm:grid-cols-4">
        {[
          ["Jobs today", summary.jobsToday],
          ["Completed", summary.completed],
          ["Late", summary.late],
          ["Needs you", (status.pendingApprovals || 0) + attention.length],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <p className="font-mono text-[10px] uppercase tracking-wider text-slate-400">{label}</p>
            <p className="font-mono text-2xl font-bold">{Number(value || 0)}</p>
          </div>
        ))}
      </div>
      <p className="px-4 pb-3 text-sm leading-6 text-slate-200">
        {briefing?.narrative ||
          (status.needsSetup
            ? "Hire your first AI Workforce agent to start the daily briefing."
            : "Today’s briefing will appear after the scheduled morning run.")}
      </p>
      {attention.slice(0, 3).map((item) => (
        <div key={item.id} className="flex items-center gap-3 border-t border-white/10 px-4 py-2.5">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{item.title}</p>
            <p className="text-xs text-slate-400">{item.body}</p>
          </div>
          <Link href={wsHref("ai-workforce")} className="font-mono text-[11px] font-bold uppercase text-amber-300">
            Review
          </Link>
        </div>
      ))}
    </section>
  )
}
