/**
 * Helpers for tidyflow:// deep links (browser → desktop app).
 */

export const DESKTOP_SCHEME = "tidyflow"

/** True for desktop Mac/Windows/Linux browsers (not phones). */
export function isDesktopOperatingSystem(): boolean {
  if (typeof navigator === "undefined") return false
  const ua = navigator.userAgent || ""
  if (/iPhone|iPad|iPod|Android/i.test(ua) && !/iPad.*Macintosh/i.test(ua)) {
    // iPadOS desktop mode looks like Mac — still treat as mobile if touch-primary
    if (/Mobile/i.test(ua)) return false
  }
  if (/Android|Mobile/i.test(ua) && !/Windows NT|Macintosh|Mac OS X|CrOS/i.test(ua)) {
    return false
  }
  return /Mac|Win|Linux|CrOS/i.test(ua) || /Macintosh|Windows/i.test(navigator.platform || "")
}

export function isMacDesktop(): boolean {
  if (typeof navigator === "undefined") return false
  return /Mac|Macintosh/i.test(navigator.platform || "") || /Mac OS X/i.test(navigator.userAgent || "")
}

export function isWindowsDesktop(): boolean {
  if (typeof navigator === "undefined") return false
  return /Win/i.test(navigator.platform || "") || /Windows/i.test(navigator.userAgent || "")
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

/**
 * Attempt to open the desktop app without navigating the browser away.
 * Returns whether the page likely lost focus (app may have opened).
 */
export function tryOpenDesktopApp(deepLink: string): Promise<{ opened: boolean }> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || typeof document === "undefined") {
      resolve({ opened: false })
      return
    }

    const started = Date.now()
    let settled = false
    const finish = (opened: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVis)
      window.removeEventListener("blur", onBlur)
      resolve({ opened })
    }

    const onVis = () => {
      if (document.hidden) finish(true)
    }
    const onBlur = () => finish(true)

    document.addEventListener("visibilitychange", onVis)
    window.addEventListener("blur", onBlur)

    // Hidden iframe is more reliable than location.href (avoids blank / stuck tab)
    try {
      const iframe = document.createElement("iframe")
      iframe.style.display = "none"
      iframe.src = deepLink
      document.body.appendChild(iframe)
      window.setTimeout(() => {
        try {
          document.body.removeChild(iframe)
        } catch {
          /* ignore */
        }
      }, 2500)
    } catch {
      /* ignore */
    }

    // Also try location as fallback for some browsers
    try {
      const a = document.createElement("a")
      a.href = deepLink
      a.style.display = "none"
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    } catch {
      try {
        window.location.href = deepLink
      } catch {
        /* ignore */
      }
    }

    const timer = window.setTimeout(() => {
      // If we never blurred, protocol likely failed / app not registered
      finish(Date.now() - started > 400 && document.hidden)
    }, 1600)
  })
}

/** Marketing download landing page (you can host Mac/Windows CTAs there later). */
export function getDesktopDownloadUrl(): string {
  if (typeof process !== "undefined" && process.env.NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL) {
    return process.env.NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL
  }
  return "https://tidyflowapp.com/download"
}

/** Mac desktop CTA — defaults to the /download landing page. */
export function getMacDmgUrl(): string {
  return (
    (typeof process !== "undefined" && process.env.NEXT_PUBLIC_DESKTOP_DMG_URL) ||
    getDesktopDownloadUrl()
  )
}

/** Windows desktop CTA — defaults to the /download landing page. */
export function getWindowsExeUrl(): string {
  return (
    (typeof process !== "undefined" && process.env.NEXT_PUBLIC_DESKTOP_EXE_URL) ||
    getDesktopDownloadUrl()
  )
}
