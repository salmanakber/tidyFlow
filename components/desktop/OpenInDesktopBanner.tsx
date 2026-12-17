"use client"

/**
 * Browser-only: invite desktop OS users to open the current page in TidyFlow Desktop.
 * Hidden inside Tauri and on phones/tablets.
 */
import { useEffect, useMemo, useState } from "react"
import { usePathname } from "next/navigation"
import { Monitor, X, Download } from "lucide-react"
import { isDesktopApp } from "@/lib/desktop"
import {
  buildDesktopOpenLink,
  isDesktopOperatingSystem,
  getDesktopDownloadUrl,
} from "@/lib/desktop-deep-link"

const DISMISS_KEY = "tidyflow-open-desktop-dismissed"

export default function OpenInDesktopBanner() {
  const pathname = usePathname() || "/"
  const [visible, setVisible] = useState(false)
  const [tried, setTried] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return
    if (isDesktopApp()) return
    if (!isDesktopOperatingSystem()) return
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") return
    } catch {
      /* ignore */
    }
    setVisible(true)
  }, [])

  const deepLink = useMemo(() => {
    if (typeof window === "undefined") return buildDesktopOpenLink(pathname)
    return buildDesktopOpenLink(pathname, window.location.href)
  }, [pathname])

  if (!visible) return null

  const openDesktop = () => {
    setTried(true)
    window.location.href = deepLink
  }

  const dismiss = () => {
    setVisible(false)
    try {
      sessionStorage.setItem(DISMISS_KEY, "1")
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="tf-open-desk" role="region" aria-label="Open in desktop app">
      <div className="tf-open-desk__inner">
        <div className="tf-open-desk__mark" aria-hidden>
          <Monitor size={16} />
        </div>
        <div className="tf-open-desk__copy">
          <p className="tf-open-desk__title">Prefer the desktop app?</p>
          <p className="tf-open-desk__sub">
            Open this page in TidyFlow Desktop for menus, native notifications, and a focused workspace.
          </p>
        </div>
        <div className="tf-open-desk__actions">
          <button type="button" className="tf-open-desk__primary" onClick={openDesktop}>
            {tried ? "Trying again…" : "Open in Desktop"}
          </button>
          <a className="tf-open-desk__secondary" href={getDesktopDownloadUrl()} target="_blank" rel="noreferrer">
            <Download size={14} />
            Get app
          </a>
          <button type="button" className="tf-open-desk__close" onClick={dismiss} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      </div>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
    </div>
  )
}

const CSS = `
.tf-open-desk {
  position: sticky;
  top: 0;
  z-index: 45;
  border-bottom: 1px solid rgba(245, 158, 11, 0.28);
  background: linear-gradient(90deg, #061525, #0b1e36 55%, #132a45);
  color: #fff;
}
.tf-open-desk__inner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  max-width: 1400px;
  margin: 0 auto;
}
.tf-open-desk__mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  background: rgba(245, 158, 11, 0.16);
  color: #fbbf24;
  flex-shrink: 0;
}
.tf-open-desk__copy { min-width: 0; flex: 1; }
.tf-open-desk__title {
  margin: 0;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: -0.01em;
}
.tf-open-desk__sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: rgba(226, 232, 240, 0.78);
  line-height: 1.35;
}
.tf-open-desk__actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.tf-open-desk__primary {
  border: 0;
  border-radius: 999px;
  padding: 8px 14px;
  font-size: 12px;
  font-weight: 800;
  cursor: pointer;
  color: #061525;
  background: linear-gradient(90deg, #fbbf24, #f59e0b);
}
.tf-open-desk__secondary {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border-radius: 999px;
  padding: 7px 12px;
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  color: #e2e8f0;
  border: 1px solid rgba(255,255,255,0.16);
  background: rgba(255,255,255,0.06);
}
.tf-open-desk__close {
  border: 0;
  background: transparent;
  color: #94a3b8;
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.tf-open-desk__close:hover { background: rgba(255,255,255,0.08); color: #fff; }
@media (max-width: 720px) {
  .tf-open-desk__inner { flex-wrap: wrap; }
  .tf-open-desk__sub { display: none; }
}
`
