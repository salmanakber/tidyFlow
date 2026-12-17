/**
 * Desktop (Tauri) detection helpers.
 *
 * IMPORTANT: Browser and mobile must behave exactly as before.
 * These helpers return false everywhere except inside the TidyFlow desktop wrapper.
 */

export type DesktopBridge = {
  platform?: "macos" | "windows" | "linux" | string
  version?: string
  appUrl?: string
  deepLinkScheme?: string
  notify?: (title: string, body: string) => unknown
}

declare global {
  interface Window {
    __TIDYFLOW_DESKTOP__?: boolean | DesktopBridge
    __TAURI_INTERNALS__?: unknown
    __TAURI__?: unknown
  }
}

const FLAG_KEY = "tidyflow-desktop-shell"

function readPersistedDesktopFlag(): boolean {
  try {
    if (sessionStorage.getItem(FLAG_KEY) === "1") return true
    if (localStorage.getItem(FLAG_KEY) === "1") return true
  } catch {
    /* ignore */
  }
  return false
}

function persistDesktopFlag(): void {
  try {
    sessionStorage.setItem(FLAG_KEY, "1")
    localStorage.setItem(FLAG_KEY, "1")
  } catch {
    /* ignore */
  }
}

/** True only when running inside the TidyFlow Tauri desktop shell. */
export function isDesktopApp(): boolean {
  if (typeof window === "undefined") return false

  if (window.__TIDYFLOW_DESKTOP__) {
    persistDesktopFlag()
    return true
  }
  if (window.__TAURI_INTERNALS__ || window.__TAURI__) {
    persistDesktopFlag()
    return true
  }

  try {
    if (document.documentElement.dataset.tidyflowDesktop === "1") {
      persistDesktopFlag()
      return true
    }
    if (document.documentElement.classList.contains("tidyflow-desktop")) {
      persistDesktopFlag()
      return true
    }
  } catch {
    /* ignore */
  }

  // Splash / deep-link handoff: ?tf_desktop=1
  try {
    const params = new URLSearchParams(window.location.search)
    if (params.get("tf_desktop") === "1") {
      persistDesktopFlag()
      return true
    }
  } catch {
    /* ignore */
  }

  if (readPersistedDesktopFlag()) return true

  // Some Tauri builds expose this in the UA string
  try {
    if (/tauri/i.test(navigator.userAgent || "")) {
      persistDesktopFlag()
      return true
    }
  } catch {
    /* ignore */
  }

  return false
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
  persistDesktopFlag()
  try {
    document.documentElement.dataset.tidyflowDesktop = "1"
    document.documentElement.classList.add("tidyflow-desktop")
  } catch {
    /* ignore */
  }
}
