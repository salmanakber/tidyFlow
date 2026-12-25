"use client"

import { AlertCircle } from "lucide-react"

export default function FieldErrorPopover({
  message,
  id,
}: {
  message?: string
  id?: string
}) {
  if (!message) return null
  return (
    <div
      id={id}
      role="alert"
      className="pointer-events-none absolute left-0 right-0 top-[calc(100%+6px)] z-30"
    >
      <div className="relative rounded-2xl border border-red-200/90 bg-white px-3.5 py-2.5 shadow-[0_16px_40px_-18px_rgba(185,28,28,0.55)] ring-1 ring-red-100 dark:border-red-900/70 dark:bg-navy-950 dark:ring-red-950">
        <span className="absolute -top-1.5 left-6 h-3 w-3 rotate-45 border-l border-t border-red-200/90 bg-white dark:border-red-900/70 dark:bg-navy-950" />
        <div className="flex items-start gap-2">
          <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-300">
            <AlertCircle size={12} />
          </span>
          <p className="text-[12px] font-semibold leading-snug text-red-700 dark:text-red-200">{message}</p>
        </div>
      </div>
    </div>
  )
}

export const invalidFieldCls =
  "border-red-400 ring-2 ring-red-500/15 focus:border-red-500 focus:ring-red-500/20 dark:border-red-700"
