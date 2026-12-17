"use client"

/**
 * Tauri desktop bridge — mounts only useful work inside the desktop shell.
 * Browser / mobile: no-op (returns null after a cheap detection).
 */
import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import axios from "axios"
import { isDesktopApp, markDesktopDocument } from "@/lib/desktop"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { resolveNotificationHref } from "@/lib/notification-links"
import { useOpsRealtime, useInterval } from "@/hooks/useOpsRealtime"

const SEEN_KEY = "tidyflow-desktop-notif-seen"

function authHeaders() {
  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      : null
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function sendNativeNotification(input: {
  title: string
  body: string
  href?: string | null
}) {
  try {
    const { isPermissionGranted, requestPermission, sendNotification } = await import(
      "@tauri-apps/plugin-notification"
    )
    let granted = await isPermissionGranted()
    if (!granted) {
      const perm = await requestPermission()
      granted = perm === "granted"
    }
    if (!granted) return
    sendNotification({
      title: input.title,
      body: input.body,
      // extra fields ignored if unsupported
      ...(input.href ? ({ extra: { href: input.href } } as any) : {}),
    })
  } catch {
    // Plugin not available (browser) — ignore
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
  }, [enabled])

  // Native menu / deep links (tidyflow://…) → navigate existing routes
  useEffect(() => {
    if (!enabled) return
    let unlisten: (() => void) | undefined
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

    ;(async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event")
        unlisten = await listen<{ path?: string; page?: string }>("tidyflow://navigate", (event) => {
          go(event.payload || {})
        })
        // Flush page queued before company slug was ready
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
        unlisten?.()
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
    const title = String(n.title || "TidyFlow")
    const body = String(n.message || n.body || "New notification")
    const link = resolveNotificationHref(n, wsHref)
    await sendNativeNotification({ title, body, href: link })
  }

  // Realtime push while desktop app is open
  useOpsRealtime((eventName, payload) => {
    if (!enabled) return
    if (eventName !== "notification:new") return
    void notifyFromRow(payload)
  }, enabled)

  // Poll fallback (same API as HeaderNotifications)
  useInterval(
    () => {
      if (!enabled) return
      void (async () => {
        try {
          const res = await axios.get("/api/notifications", {
            headers: authHeaders(),
            params: { limit: 5 },
          })
          if (!res.data?.success) return
          const raw = res.data.data
          const items: any[] = Array.isArray(raw) ? raw : raw?.notifications || []
          // Newest first — notify only unread newer than lastSeen
          for (const n of items) {
            const id = Number(n?.id || 0)
            if (!id || id <= lastSeen.current) continue
            if (n.readAt || n.status === "read") {
              lastSeen.current = Math.max(lastSeen.current, id)
              continue
            }
            await notifyFromRow(n)
          }
          try {
            localStorage.setItem(SEEN_KEY, String(lastSeen.current))
          } catch {
            /* ignore */
          }
        } catch {
          /* ignore */
        }
      })()
    },
    45000,
    enabled
  )

  return null
}
