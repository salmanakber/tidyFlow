"use client"

import { Lock } from "lucide-react"

export type MatrixRow = {
  key: string
  group: string
  label: string
  explanation: string
  highRisk: boolean
  mode: "off" | "ask" | "auto"
}

export default function CapabilityMatrix({
  rows,
  onChange,
}: {
  rows: MatrixRow[]
  onChange: (key: string, mode: "off" | "ask" | "auto") => void
}) {
  const groups = Array.from(new Set(rows.map((row) => row.group)))
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <div key={group}>
          <p className="mb-2 font-mono text-[10px] font-bold uppercase tracking-[.14em] text-slate-400">{group}</p>
          {rows
            .filter((row) => row.group === group)
            .map((row) => (
              <div key={row.key} className="flex flex-wrap items-center gap-3 border-t border-slate-200 py-3 dark:border-navy-800">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-navy-900 dark:text-white">{row.label}</p>
                  <p className="text-xs text-slate-500">{row.explanation}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <div className="tfw-seg">
                    {(row.highRisk ? (["off", "ask"] as const) : (["off", "ask", "auto"] as const)).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={row.mode === mode ? `on-${mode}` : ""}
                        onClick={() => onChange(row.key, mode)}
                      >
                        {mode === "off" ? "Off" : mode === "ask" ? "Ask first" : "Auto"}
                      </button>
                    ))}
                  </div>
                  {row.highRisk ? (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                      <Lock size={12} /> Always needs your approval
                    </span>
                  ) : null}
                </div>
              </div>
            ))}
        </div>
      ))}
    </div>
  )
}
