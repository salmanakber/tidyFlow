"use client"

import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { SUPPORTED_LANGUAGES, changeLanguage, normalizeAppLanguage, type AppLanguage } from "@/i18n"

export default function LoginLanguageMenu() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const current = SUPPORTED_LANGUAGES.find((item) => item.code === normalizeAppLanguage(i18n.language)) || SUPPORTED_LANGUAGES[0]

  useEffect(() => {
    if (!open) return
    const onPointer = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    window.addEventListener("mousedown", onPointer)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("mousedown", onPointer)
      window.removeEventListener("keydown", onKey)
    }
  }, [open])

  async function pick(code: AppLanguage) {
    await changeLanguage(code)
    setOpen(false)
  }

  return (
    <div className={`lang-dropdown${open ? " open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="lang-trigger"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={t("sidebar.selectLanguage")}
        onClick={() => setOpen((value) => !value)}
      >
        <svg className="lang-globe" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
          <path d="M2 12h20" />
        </svg>
        <span>{current.flag}</span>
        <span className="lang-name-text">{current.label}</span>
        <span className="lang-iso">{current.code.toUpperCase()}</span>
        <svg className="chevron" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div className="lang-menu" role="listbox" aria-label={t("sidebar.selectLanguage")}>
        <div className="lang-menu-header">Select language</div>
        {SUPPORTED_LANGUAGES.map((lang) => {
          const active = lang.code === current.code
          return (
            <button
              key={lang.code}
              type="button"
              role="option"
              aria-selected={active}
              className={`lang-option${active ? " active" : ""}`}
              onClick={() => void pick(lang.code)}
            >
              <span className="lang-opt-left">
                <span>{lang.flag}</span> {lang.label}
              </span>
              <span className="lang-opt-right">
                {lang.code.toUpperCase()}
                {active ? <span className="lang-check-dot" /> : null}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
