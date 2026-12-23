"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, Search, X } from "lucide-react"
import { tx } from "@/i18n/useTx"

export type SearchableSelectOption = {
  value: string
  label: string
  subtitle?: string
}

type Props = {
  options: SearchableSelectOption[]
  value: string
  onChange: (value: string) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyMessage?: string
  clearLabel?: string
  allowClear?: boolean
  disabled?: boolean
  required?: boolean
  className?: string
}

/**
 * Searchable single-select for long lists (properties, cleaners, etc.).
 * Matches Job Inspector navy/amber field styling.
 */
export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = tx("Select…"),
  searchPlaceholder = tx("Search…"),
  emptyMessage = tx("No matches"),
  clearLabel = tx("Clear selection"),
  allowClear = false,
  disabled = false,
  required = false,
  className = "",
}: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const rootRef = useRef<HTMLDivElement>(null); const searchRef = useRef<HTMLInputElement>(null)

  const selected = options.find((o) => o.value === value)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.subtitle || "").toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q)
    )
  }, [options, query])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
        setQuery("")
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false)
        setQuery("")
      }
    }
    document.addEventListener("mousedown", onDoc)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDoc)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => searchRef.current?.focus(), 0)
      return () => window.clearTimeout(t)
    }
    setQuery("")
  }, [open])

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      {/* Native required support for form submit */}
      {required ? (
        <input
          tabIndex={-1}
          aria-hidden
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute h-0 w-0 opacity-0"
        />
      ) : null}
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => !disabled && setOpen((v) => !v)}
        className="flex w-full items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left text-sm outline-none transition focus:border-amber-600 focus:ring-2 focus:ring-amber-600/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-100"
      >
        <span className={`min-w-0 flex-1 truncate ${selected ? "text-navy-900 dark:text-white" : "text-slate-400"}`}>
          {selected ? selected.label : placeholder}
        </span>
        {allowClear && value ? (
          <span
            role="button"
            tabIndex={0}
            aria-label={clearLabel}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-navy-800"
            onClick={(e) => {
              e.stopPropagation()
              onChange("")
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                e.stopPropagation()
                onChange("")
              }
            }}
          >
            <X size={14} />
          </span>
        ) : null}
        <ChevronDown
          size={14}
          className={`shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open ? (
        <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-control-border bg-white shadow-xl dark:border-control-darkBorder dark:bg-control-darkCard">
          <div className="border-b border-slate-100 p-2 dark:border-navy-800">
            <div className="relative">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-600/15 dark:border-navy-800 dark:bg-navy-950"
              />
            </div>
          </div>
          <ul role="listbox" className="max-h-60 overflow-y-auto p-1">
            {allowClear ? (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  onClick={() => {
                    onChange("")
                    setOpen(false)
                    setQuery("")
                  }}
                  className={`flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm ${
                    !value
                      ? "bg-amber-50 font-semibold text-amber-800 dark:bg-amber-950/30 dark:text-amber-300"
                      : "text-slate-500 hover:bg-slate-50 dark:hover:bg-navy-900"
                  }`}
                >
                  {clearLabel}
                </button>
              </li>
            ) : null}
            {filtered.length === 0 ? (
              <li className="px-3 py-6 text-center text-sm text-slate-400">{emptyMessage}</li>
            ) : (
              filtered.map((opt) => {
                const isSelected = opt.value === value
                return (
                  <li key={opt.value}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(opt.value)
                        setOpen(false)
                        setQuery("")
                      }}
                      className={`flex w-full items-start gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition ${
                        isSelected
                          ? "bg-amber-50 font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                          : "text-navy-900 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-navy-900"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{opt.label}</span>
                        {opt.subtitle ? (
                          <span className="mt-0.5 block truncate text-[11px] font-normal text-slate-400">
                            {opt.subtitle}
                          </span>
                        ) : null}
                      </span>
                      {isSelected ? <Check size={14} className="mt-0.5 shrink-0 text-amber-600" /> : null}
                    </button>
                  </li>
                )
              })
            )}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
