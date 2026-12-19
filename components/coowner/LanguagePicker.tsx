"use client"

import { COOWNER_LANGUAGES } from "@/lib/coowner/languages"

export default function LanguagePicker({
  value,
  onChange,
}: {
  value?: string | null
  onChange: (language: string) => void
}) {
  return (
    <label className="block text-sm font-semibold">
      Language
      <select
        value={value || "en"}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl border px-3 py-2 dark:border-navy-800 dark:bg-navy-950"
      >
        {COOWNER_LANGUAGES.map((item) => (
          <option key={item.code} value={item.code}>
            {item.nativeLabel} · {item.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs font-normal text-slate-500">This agent talks and replies in the language you choose.</span>
    </label>
  )
}
