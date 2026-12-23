"use client"

/**
 * Browser-only: invite desktop OS users to open / download TidyFlow Desktop.
 * Hidden inside Tauri and on phones/tablets.
 */
import { useEffect, useMemo, useState } from "react"
import { usePathname } from "next/navigation"
import { Monitor, X, Download, CheckCircle2, AlertCircle } from "lucide-react"
import { isDesktopApp } from "@/lib/desktop"
import {
  buildDesktopOpenLink,
  isDesktopOperatingSystem,
  isMacDesktop,
  isWindowsDesktop,
  getMacDmgUrl,
  getWindowsExeUrl,
  tryOpenDesktopApp,
} from "@/lib/desktop-deep-link"
import { tx, useTx } from "@/i18n/useTx"

const DISMISS_KEY = "tidyflow-open-desktop-dismissed"

export default function OpenInDesktopBanner() {
  const tx = useTx()
  const pathname = usePathname() || "/"
  const [visible, setVisible] = useState(false)
  const [status, setStatus] = useState<"idle" | "opening" | "opened" | "failed">("idle")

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

  const downloadHref = isWindowsDesktop() ? getWindowsExeUrl() : getMacDmgUrl()
  const downloadLabel = isWindowsDesktop()
    ? tx("Download for Windows")
    : isMacDesktop()
      ? tx("Download for Mac") : tx("Download desktop app")

  if (!visible) return null

  const openDesktop = async () => {
    setStatus("opening")
    const result = await tryOpenDesktopApp(deepLink)
    setStatus(result.opened ? "opened" : "failed")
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
    <div className="tf-open-desk" role="region" aria-label={tx("Open in desktop app")}>
      <div className="tf-open-desk__inner">
        <div className="tf-open-desk__brand" aria-hidden>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/logot-transparent.png" alt="" />
        </div>
        <div className="tf-open-desk__copy">
          <p className="tf-open-desk__kicker">{tx("DESKTOP APP")}</p>
          <p className="tf-open-desk__title">{tx("Work faster in TidyFlow Desktop")}</p>
          <p className="tf-open-desk__sub">
            {tx("Native menus, notifications, and a focused workspace — same account as the web.")}
          </p>
          {status === "failed" ? (
            <p className="tf-open-desk__hint tf-open-desk__hint--warn">
              <AlertCircle size={12} /> {tx("App didn’t open — install or reinstall the desktop app, then try again.")}
            </p>
          ) : null}
          {status === "opened" ? (
            <p className="tf-open-desk__hint tf-open-desk__hint--ok">
              <CheckCircle2 size={12} /> {tx("Opening TidyFlow Desktop…")}
            </p>
          ) : null}
        </div>
        <div className="tf-open-desk__actions">
          <button
            type="button"
            className="tf-open-desk__primary"
            onClick={() => void openDesktop()}
            disabled={status === "opening"}
          >
            <Monitor size={14} />
            {status === "opening" ? tx("Opening…") : status === "opened" ? tx("Opened") : tx("Open in Desktop")}
          </button>
          <a className="tf-open-desk__secondary" href={downloadHref}>
            <Download size={14} />
            {downloadLabel}
          </a>
          <button type="button" className="tf-open-desk__close" onClick={dismiss} aria-label={tx("Dismiss")}>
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
  border-bottom: 1px solid rgba(245, 158, 11, 0.35);
  background:
    radial-gradient(520px 80px at 8% 0%, rgba(245,158,11,0.18), transparent 60%),
    linear-gradient(90deg, #041018 0%, #0b1e36 55%, #132a45 100%);
  color: #fff;
}
.tf-open-desk__inner {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 11px 18px;
  max-width: 1400px;
  margin: 0 auto;
}
.tf-open-desk__brand {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  overflow: hidden;
  flex-shrink: 0;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(252,211,77,0.35);
  display: grid;
  place-items: center;
}
.tf-open-desk__brand img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.tf-open-desk__copy { min-width: 0; flex: 1; }
.tf-open-desk__kicker {
  margin: 0;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: #fbbf24;
}
.tf-open-desk__title {
  margin: 2px 0 0;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: -0.02em;
}
.tf-open-desk__sub {
  margin: 2px 0 0;
  font-size: 12px;
  color: rgba(226, 232, 240, 0.78);
  line-height: 1.35;
}
.tf-open-desk__hint {
  margin: 6px 0 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  font-weight: 700;
}
.tf-open-desk__hint--warn { color: #fcd34d; }
.tf-open-desk__hint--ok { color: #86efac; }
.tf-open-desk__actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.tf-open-desk__primary,
.tf-open-desk__secondary {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border-radius: 11px;
  padding: 9px 14px;
  font-size: 12px;
  font-weight: 800;
  text-decoration: none;
  white-space: nowrap;
}
.tf-open-desk__primary {
  border: 0;
  cursor: pointer;
  color: #061525;
  background: linear-gradient(90deg, #fde68a, #f59e0b 55%, #d97706);
  box-shadow: 0 8px 18px rgba(217, 119, 6, 0.28);
}
.tf-open-desk__primary:disabled { opacity: 0.75; cursor: wait; }
.tf-open-desk__secondary {
  color: #e2e8f0;
  border: 1px solid rgba(255,255,255,0.18);
  background: rgba(255,255,255,0.06);
}
.tf-open-desk__secondary:hover {
  border-color: rgba(245,158,11,0.45);
  background: rgba(245,158,11,0.12);
}
.tf-open-desk__close {
  border: 0;
  background: transparent;
  color: #94a3b8;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  cursor: pointer;
}
.tf-open-desk__close:hover { background: rgba(255,255,255,0.08); color: #fff; }
@media (max-width: 860px) {
  .tf-open-desk__sub { display: none; }
  .tf-open-desk__actions { flex-wrap: wrap; justify-content: flex-end; }
}
`
