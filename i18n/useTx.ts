"use client"

import { useTranslation } from "react-i18next"
import i18n from "@/i18n"
import { LANGUAGE_STORAGE_KEY, normalizeAppLanguage } from "./languages"
import { PHRASE_KEYS } from "./phrase-map"

function interpolate(template: string, vars?: Record<string, string | number>) {
  if (!vars) return template
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, name: string) =>
    vars[name] == null ? "" : String(vars[name])
  )
}

/** Translate an English UI phrase using the catalog key map. */
export function tx(phrase: string, vars?: Record<string, string | number>): string {
  if (!phrase) return phrase
  const key = PHRASE_KEYS[phrase]
  if (!key) return interpolate(phrase, vars)
  const translated = i18n.t(key, { defaultValue: phrase, ...(vars || {}) })
  return typeof translated === "string" ? translated : phrase
}

const DATE_LOCALES: Record<string, string> = {
  en: "en-GB",
  pt: "pt-PT",
  es: "es-ES",
  ar: "ar",
  cn: "zh-CN",
  zh: "zh-CN",
  fr: "fr-FR",
  de: "de-DE",
  pl: "pl-PL",
  no: "nb-NO",
  nb: "nb-NO",
  nn: "nb-NO",
  sv: "sv-SE",
  it: "it-IT",
}

/** BCP 47 locale for dates and times in the current UI language. */
export function uiDateLocale(): string {
  const raw = String(i18n.language || "en").toLowerCase()
  const code = raw.split("-")[0]
  return DATE_LOCALES[code] || DATE_LOCALES[raw] || "en-GB"
}

/** App language code for API/AI requests. Prefers the stored UI language. */
export function uiApiLocale(): string {
  if (typeof window !== "undefined") {
    try {
      const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY)
      if (stored) return normalizeAppLanguage(stored)
    } catch {
      /* ignore */
    }
  }
  return normalizeAppLanguage(i18n.language || "en")
}

/** Subscribe the calling component to language changes, then translate phrases. */
export function useTx() {
  const { i18n: instance } = useTranslation()
  const translate = ((phrase: string, vars?: Record<string, string | number>) => tx(phrase, vars)) as ((
    phrase: string,
    vars?: Record<string, string | number>
  ) => string) & { language: string }
  translate.language = instance.language
  return translate
}
