"use client"

import { useMemo, useState } from "react"
import { Lock, Search } from "lucide-react"
import { tx, useTx } from "@/i18n/useTx"

export type MatrixRow = {
  key: string
  group: string
  label: string
  explanation: string
  highRisk: boolean
  mode: "off" | "ask" | "auto"
}

type PendingChange = {
  key: string
  label: string
  from: MatrixRow["mode"]
  to: MatrixRow["mode"]
  step: 1 | 2
}

export default function CapabilityMatrix({
  rows,
  onChange,
}: {
  rows: MatrixRow[]
  onChange: (key: string, mode: "off" | "ask" | "auto") => void
}) {
  const tx = useTx()
  const [query, setQuery] = useState("")
  const [pending, setPending] = useState<PendingChange | null>(null)
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return rows
    return rows.filter((row) =>
      [row.label, row.explanation, row.group, row.key].some((value) => tx(value).toLowerCase().includes(needle) || value.toLowerCase().includes(needle))
    )
  }, [query, rows, tx])
  const groups = Array.from(new Set(filtered.map((row) => row.group)))

  function requestChange(row: MatrixRow, mode: MatrixRow["mode"]) {
    if (row.mode === mode) return
    if (mode === "off") {
      setPending({ key: row.key, label: row.label, from: row.mode, to: mode, step: 1 })
      return
    }
    if (row.mode === "off") {
      setPending({ key: row.key, label: row.label, from: row.mode, to: mode, step: 1 })
      return
    }
    onChange(row.key, mode)
  }

  function confirmPending() {
    if (!pending) return
    if (pending.to === "off" && pending.step === 1) {
      setPending({ ...pending, step: 2 })
      return
    }
    onChange(pending.key, pending.to)
    setPending(null)
  }

  const turningOff = pending?.to === "off"
  const confirmTitle = !pending
    ? ""
    : turningOff
      ? pending.step === 1
        ? tx("Turn off {{label}}?", { label: tx(pending.label) })
        : tx("Confirm again: turn off {{label}}?", { label: tx(pending.label) })
      : tx("Turn on {{label}}?", { label: tx(pending.label) })
  const confirmBody = !pending
    ? ""
    : turningOff
      ? pending.step === 1
        ? tx("The agent will stop doing this work until you turn it back on.") : tx("This is the second confirmation. After this, the permission stays off.")
      : tx("This turns the permission on as {{mode}}. The agent can then do the requested work, and Ask first still waits for your confirmation.", { mode: pending.to === "auto" ? tx("Auto") : tx("Ask first") })

  return (
    <div className="space-y-5">
      <label className="relative block">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tx("Search permissions")}
          aria-label={tx("Search permissions")}
          className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm text-navy-900 outline-none focus:border-amber-500 dark:border-navy-700 dark:bg-navy-950 dark:text-white"
        />
      </label>
      {query.trim() && filtered.length === 0 ? <p className="text-sm text-slate-500">{tx("No permissions match that search.")}</p> : null}
      {groups.map((group) => (
        <div key={group}>
          <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{tx(group)}</p>
          {filtered
            .filter((row) => row.group === group)
            .map((row) => (
              <div key={row.key} className="flex flex-wrap items-center gap-3 border-t border-slate-200 py-3 dark:border-navy-800">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-navy-900 dark:text-white">{tx(row.label)}</p>
                  <p className="text-xs text-slate-500">{tx(row.explanation)}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <div className="tfw-seg">
                    {(row.highRisk ? (["off", "ask"] as const) : (["off", "ask", "auto"] as const)).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={row.mode === mode ? `on-${mode}` : ""}
                        onClick={() => requestChange(row, mode)}
                      >
                        {mode === "off" ? tx("Off") : mode === "ask" ? tx("Ask first") : tx("Auto")}
                      </button>
                    ))}
                  </div>
                  {row.highRisk ? (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                      <Lock size={12} /> {tx("Always needs your approval")}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
        </div>
      ))}
      {pending ? (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/45 p-4" role="presentation">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={confirmTitle}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-navy-700 dark:bg-navy-950"
          >
            <p className="font-mono text-[10px] font-bold uppercase tracking-[.14em] text-amber-700 dark:text-amber-300">
              {turningOff ? tx("Confirmation {{step}} of 2", { step: pending.step }) : tx("Turn permission on")}
            </p>
            <h3 className="mt-2 text-lg font-semibold text-navy-900 dark:text-white">{confirmTitle}</h3>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{confirmBody}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 dark:border-navy-700 dark:text-slate-200"
                onClick={() => setPending(null)}
              >
                {tx("Cancel")}
              </button>
              <button
                type="button"
                className="rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-navy-950"
                onClick={confirmPending}
              >
                {turningOff ? (pending.step === 1 ? tx("Continue") : tx("Turn off")) : tx("Turn on")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
