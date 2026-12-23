"use client"

import i18n from "i18next"
import { initReactI18next } from "react-i18next"
import en from "./locales/en.json"
import pt from "./locales/pt.json"
import es from "./locales/es.json"
import ar from "./locales/ar.json"
import cn from "./locales/cn.json"
import fr from "./locales/fr.json"
import de from "./locales/de.json"
import pl from "./locales/pl.json"
import no from "./locales/no.json"
import sv from "./locales/sv.json"
import it from "./locales/it.json"
import {
  LANGUAGE_STORAGE_KEY,
  SUPPORTED_LANGUAGES,
  normalizeAppLanguage,
  type AppLanguage,
} from "./languages"

export { LANGUAGE_STORAGE_KEY, SUPPORTED_LANGUAGES, normalizeAppLanguage }
export type { AppLanguage }

const resources = {
  en: { translation: en },
  pt: { translation: pt },
  es: { translation: es },
  ar: { translation: ar },
  cn: { translation: cn },
  fr: { translation: fr },
  de: { translation: de },
  pl: { translation: pl },
  no: { translation: no },
  sv: { translation: sv },
  it: { translation: it },
}

function readStoredLanguage(): AppLanguage {
  if (typeof window === "undefined") return "en"
  try {
    return normalizeAppLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY))
  } catch {
    return "en"
  }
}

function registerResources() {
  for (const [lng, bundle] of Object.entries(resources)) {
    i18n.addResourceBundle(lng, "translation", bundle.translation, true, true)
  }
}

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources,
    lng: "en",
    fallbackLng: "en",
    supportedLngs: SUPPORTED_LANGUAGES.map((item) => item.code),
    interpolation: { escapeValue: false },
    returnNull: false,
    react: { useSuspense: false },
  })
} else {
  registerResources()
}

export function applyDocumentLanguage(lang: AppLanguage) {
  if (typeof document === "undefined") return
  document.documentElement.lang = lang === "cn" ? "zh" : lang
  document.documentElement.dir = lang === "ar" && i18n.hasResourceBundle("ar", "translation") ? "rtl" : "ltr"
}

export async function changeLanguage(lang: AppLanguage) {
  const next = normalizeAppLanguage(lang)
  await i18n.changeLanguage(next)
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next)
  } catch {
    /* ignore */
  }
  applyDocumentLanguage(next)
}

export function hydrateStoredLanguage() {
  const stored = readStoredLanguage()
  if (i18n.language !== stored) void i18n.changeLanguage(stored)
  applyDocumentLanguage(stored)
  return stored
}

export default i18n
