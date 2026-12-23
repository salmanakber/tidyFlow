"use client"

import { useEffect } from "react"
import { I18nextProvider, useTranslation } from "react-i18next"
import i18n, { hydrateStoredLanguage } from "@/i18n"

export default function LanguageProvider({ children }: { children: React.ReactNode }) {
  useTranslation()
  useEffect(() => {
    hydrateStoredLanguage()
  }, [])

  return <I18nextProvider i18n={i18n}>{children}</I18nextProvider>
}
