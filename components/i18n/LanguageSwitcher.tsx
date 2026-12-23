"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, Globe } from "lucide-react"
import { useTranslation } from "react-i18next"
import { SUPPORTED_LANGUAGES, changeLanguage, normalizeAppLanguage, type AppLanguage } from "@/i18n"

export default function LanguageSwitcher({
  compact = false,
}: {
  compact?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState<{
    top?: number
    bottom?: number
    left: number
    maxHeight: number
  }>({
    top: 0,
    left: 0,
    maxHeight: 480,
  })
  const rootRef = useRef<HTMLDivElement>(null); const menuRef = useRef<HTMLDivElement>(null)
  const current = SUPPORTED_LANGUAGES.find((item) => item.code === normalizeAppLanguage(i18n.language)) || SUPPORTED_LANGUAGES[0]

  useEffect(() => {
    if (!open) return
    const place = () => {
      const rect = rootRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = 224
      const gap = 8
      const preferredMax = Math.min(window.innerHeight * 0.8, 480)
      const contentHeight = Math.min(menuRef.current?.scrollHeight || 440, preferredMax)
      const spaceBelow = window.innerHeight - rect.bottom - gap - 8
      const spaceAbove = rect.top - gap - 8
      const openUp = spaceBelow < contentHeight && spaceAbove > spaceBelow
      const maxHeight = Math.max(180, Math.min(contentHeight, preferredMax, openUp ? spaceAbove : spaceBelow))
      const left = Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8)
      if (openUp) {
        setMenuStyle({ bottom: window.innerHeight - rect.top + gap, left, maxHeight })
      } else {
        setMenuStyle({ top: rect.bottom + gap, left, maxHeight })
      }
    }
    place()
    const frame = window.requestAnimationFrame(place)
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    window.addEventListener("mousedown", onPointer)
    window.addEventListener("keydown", onKey)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener("resize", place)
      window.removeEventListener("scroll", place, true)
      window.removeEventListener("mousedown", onPointer)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  async function pick(code: AppLanguage) {
    await changeLanguage(code)
    setOpen(false)
  }

  const menu = open ? (
    <div
      ref={menuRef}
      role="listbox"
      aria-label={t("sidebar.selectLanguage")}
      className="fixed z-[80] w-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-navy-800 dark:bg-navy-950"
      style={{
        top: menuStyle.top,
        bottom: menuStyle.bottom,
        left: menuStyle.left,
        maxHeight: menuStyle.maxHeight,
      }}
    >
      <p className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
        {t("sidebar.selectLanguage")}
      </p>
      {SUPPORTED_LANGUAGES.map((lang) => {
        const active = lang.code === current.code
        return (
          <button
            key={lang.code}
            type="button"
            role="option"
            aria-selected={active}
            onClick={() => void pick(lang.code)}
            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${
              active
                ? "bg-amber-50 font-semibold text-navy-900 dark:bg-amber-950/30 dark:text-white"
                : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-navy-900"
            }`}
          >
            <span className="flex items-center gap-2">
              <span>{lang.flag}</span>
              <span>{lang.label}</span>
            </span>
            {active ? <Check size={14} className="text-amber-600" /> : null}
          </button>
        )
      })}
    </div>
  ) : null

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-300 dark:hover:border-amber-700/50 dark:hover:bg-navy-900"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("sidebar.selectLanguage")}
        title={t("sidebar.selectLanguage")}
      >
        <Globe size={14} className="text-amber-600" />
        <span>{current.flag}</span>
        {compact ? null : <span className="hidden sm:inline">{current.label}</span>}
      </button>
      {menu && typeof document !== "undefined" ? createPortal(menu, document.body) : null}
    </div>
  )
}
