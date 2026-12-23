/** App languages — same list and codes as mobile/src/i18n SUPPORTED_LANGUAGES */
export const SUPPORTED_LANGUAGES = [
  { code: "en", label: "English", flag: "🇬🇧" },
  { code: "pt", label: "Português", flag: "🇵🇹" },
  { code: "es", label: "Español", flag: "🇪🇸" },
  { code: "ar", label: "العربية", flag: "🇸🇦" },
  { code: "cn", label: "中文", flag: "🇨🇳" },
  { code: "fr", label: "Français", flag: "🇫🇷" },
  { code: "de", label: "Deutsch", flag: "🇩🇪" },
  { code: "pl", label: "Polski", flag: "🇵🇱" },
  { code: "no", label: "Norsk", flag: "🇳🇴" },
  { code: "sv", label: "Svenska", flag: "🇸🇪" },
  { code: "it", label: "Italiano", flag: "🇮🇹" },
] as const

export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number]["code"]

export const LANGUAGE_STORAGE_KEY = "tidyflow_ui_language"

export function isAppLanguage(value: unknown): value is AppLanguage {
  return SUPPORTED_LANGUAGES.some((item) => item.code === value)
}

export function normalizeAppLanguage(value: unknown): AppLanguage {
  const raw = String(value || "")
    .trim()
    .toLowerCase()
    .split("-")[0]
  if (raw === "zh") return "cn"
  if (raw === "nb" || raw === "nn") return "no"
  return isAppLanguage(raw) ? raw : "en"
}
