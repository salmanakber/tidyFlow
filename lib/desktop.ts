/**
 * Desktop (Tauri) detection helpers.
 *
 * IMPORTANT: Browser and mobile must behave exactly as before.
 * These helpers return false everywhere except inside the Tauri desktop wrapper.
 */

export type DesktopBridge = {
  platform?: "macos" | "windows" | "linux" | string
  version?: string
  appUrl?: string
  deepLinkScheme?: string
}

declare global {
  interface Window {
    __TIDYFLOW_DESKTOP__?: boolean | DesktopBridge
    __TAURI_INTERNALS__?: unknown
    __TAURI__?: unknown
  }
}

/** True only when running inside the TidyFlow Tauri desktop shell. */
export function isDesktopApp(): boolean {
  if (typeof window === "undefined") return false
  if (window.__TIDYFLOW_DESKTOP__) return true
  if (window.__TAURI_INTERNALS__ || window.__TAURI__) return true
  // Fallback: Tauri injects this class on <html> via init script
  try {
    return document.documentElement.dataset.tidyflowDesktop === "1"
  } catch {
    return false
  }
}

export function getDesktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null
  const v = window.__TIDYFLOW_DESKTOP__
  if (v && typeof v === "object") return v
  if (isDesktopApp()) return { platform: "unknown" }
  return null
}

/** Mark the document for CSS / layout (safe no-op in browser). */
export function markDesktopDocument(): void {
  if (!isDesktopApp()) return
  try {
    document.documentElement.dataset.tidyflowDesktop = "1"
    document.documentElement.classList.add("tidyflow-desktop")
  } catch {
    /* ignore */
  }
}
