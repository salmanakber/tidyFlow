/**
 * Helpers for tidyflow:// deep links (browser → desktop app).
 */

export const DESKTOP_SCHEME = "tidyflow"

/** True for desktop Mac/Windows/Linux browsers (not phones). */
export function isDesktopOperatingSystem(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = navigator.userAgent || ""
  if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua)) return false
  return /Mac|Win|Linux|CrOS/i.test(ua) || /Macintosh|Windows/i.test(navigator.platform || "")
}

/**
 * Build a deep link that opens the desktop app on a given path.
 * Example: tidyflow://open?path=%2Facme%2Fdashboard
 */
export function buildDesktopOpenLink(path: string, absoluteUrl?: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`
  const params = new URLSearchParams()
  params.set("path", normalized)
  if (absoluteUrl && /^https?:\/\//i.test(absoluteUrl)) {
    params.set("url", absoluteUrl)
  }
  return `${DESKTOP_SCHEME}://open?${params.toString()}`
}

/** Website download page / CDN for installers (override via env). */
export function getDesktopDownloadUrl(): string {
  if (typeof process !== "undefined" && process.env.NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL) {
    return process.env.NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL
  }
  return "https://tidyflowapp.com/downloads"
}

export function getMacDmgUrl(): string {
  return (
    process.env.NEXT_PUBLIC_DESKTOP_DMG_URL ||
    "https://tidyflowapp.com/downloads/TidyFlow-mac.dmg"
  )
}

export function getWindowsExeUrl(): string {
  return (
    process.env.NEXT_PUBLIC_DESKTOP_EXE_URL ||
    "https://tidyflowapp.com/downloads/TidyFlow-windows-setup.exe"
  )
}
