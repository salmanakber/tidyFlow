"use client"

/**
 * Tauri desktop bridge — mounts only useful work inside the desktop shell.
 * Browser / mobile: no-op (returns null after a cheap detection).
 *
 * IMPORTANT: Do not import @tauri-apps/* here — VPS Next builds resolve those
 * and fail if the packages are missing. Use lib/tauri-runtime (window globals).
 */
import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { isDesktopApp, markDesktopDocument } from "@/lib/desktop"
import { tauriListen, tauriNotify } from "@/lib/tauri-runtime"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { resolveNotificationHref } from "@/lib/notification-links"
import { useOpsRealtime } from "@/hooks/useOpsRealtime"
import { tx } from "@/i18n/useTx"

const SEEN_KEY = "tidyflow-desktop-notif-seen"

async function sendNativeNotification(input: {
  title: string
  body: string
  href?: string | null
}) {
  try {
    await tauriNotify({
      title: input.title,
      body: input.body,
      extra: input.href ? { href: input.href } : undefined,
    })
  } catch {
    // Not in Tauri / plugin unavailable — ignore
  }
}

export default function DesktopBridge() {
  const router = useRouter()
  const { href: wsHref, companySlug } = useCompanyWorkspace()
  const enabled = typeof window !== "undefined" && isDesktopApp()
  const lastSeen = useRef<number>(0)

  useEffect(() => {
    if (!enabled) return
    markDesktopDocument()
    try {
      lastSeen.current = Number(localStorage.getItem(SEEN_KEY) || 0) || 0
    } catch {
      lastSeen.current = 0
    }

    // Persist last URL so relaunch does not dump users on /login
    const persist = () => {
      try {
        const href = window.location.href
        if (/^https:\/\/(app\.)?tidyflowapp\.com\//i.test(href) && !/\/login\/?(\?|$)/i.test(href)) {
          localStorage.setItem("tidyflow-desktop-last-url", href.split("#")[0])
        }
      } catch {
        /* ignore */
      }
    }
    persist()
    window.addEventListener("popstate", persist)
    window.addEventListener("focus", persist)
    return () => {
      window.removeEventListener("popstate", persist)
      window.removeEventListener("focus", persist)
    }
  }, [enabled])

  // Native menu / deep links (tidyflow://…) → navigate existing routes
  useEffect(() => {
    if (!enabled) return
    let unlistenNav: (() => void) | undefined
    let unlistenLogout: (() => void) | undefined
    let pendingPage: string | null = null

    const go = (payload: { path?: string; page?: string }) => {
      if (payload.path) {
        router.push(payload.path)
        return
      }
      if (payload.page) {
        if (companySlug) {
          router.push(wsHref(payload.page))
        } else {
          pendingPage = payload.page
          try {
            sessionStorage.setItem("tidyflow-desktop-pending-page", payload.page)
          } catch {
            /* ignore */
          }
        }
      }
    }

    const doLogout = () => {
      try {
        localStorage.removeItem("authToken")
        localStorage.removeItem("userData")
        localStorage.removeItem("tidyflow-desktop-last-url")
        sessionStorage.removeItem("authToken")
        sessionStorage.removeItem("userData")
        sessionStorage.removeItem("tidyflow-desktop-pending-page")
      } catch {
        /* ignore */
      }
      window.location.assign("https://app.tidyflowapp.com/login?tf_desktop=1")
    }

    ;(async () => {
      try {
        unlistenNav = await tauriListen<{ path?: string; page?: string }>(
          "tidyflow://navigate",
          (event) => {
            go(event.payload || {})
          }
        )
        unlistenLogout = await tauriListen("tidyflow://logout", () => {
          doLogout()
        })
        if (companySlug) {
          try {
            const queued =
              pendingPage || sessionStorage.getItem("tidyflow-desktop-pending-page")
            if (queued) {
              sessionStorage.removeItem("tidyflow-desktop-pending-page")
              router.push(wsHref(queued))
            }
          } catch {
            /* ignore */
          }
        }
      } catch {
        /* not in Tauri */
      }
    })()

    return () => {
      try {
        unlistenNav?.()
        unlistenLogout?.()
      } catch {
        /* ignore */
      }
    }
  }, [enabled, router, wsHref, companySlug])

  const notifyFromRow = async (n: any) => {
    const id = Number(n?.id || 0)
    if (!id || id <= lastSeen.current) return
    lastSeen.current = Math.max(lastSeen.current, id)
    try {
      localStorage.setItem(SEEN_KEY, String(lastSeen.current))
    } catch {
      /* ignore */
    }
    const title = String(n.title || tx("TidyFlow"))
    const body = String(n.message || n.body || tx("New notification"))
    const link = resolveNotificationHref(n, wsHref)
    await sendNativeNotification({ title, body, href: link })
  }

  useOpsRealtime((eventName, payload) => {
    if (!enabled) return
    if (eventName !== "notification:new") return
    void notifyFromRow(payload)
  }, enabled)

  return null
}
