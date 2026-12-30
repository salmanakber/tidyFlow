"use client"

/**
 * Desktop icon-rail sidebar (Tauri only).
 * Large icons + always-visible labels + web-style badges.
 */
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  LayoutDashboard,
  Calendar,
  Building2,
  Users,
  Contact,
  FileText,
  BarChart3,
  Settings,
  ClipboardList,
  CalendarHeart,
  MessageCircle,
  Crosshair,
  Wallet,
  Puzzle,
  CreditCard,
  Package,
  MoreHorizontal,
  Bell,
  CalendarOff,
  AlertCircle,
  Clock3,
  Megaphone,
  RefreshCcw,
  MapPin,
  CalendarDays,
  Shield,
  Receipt,
  Sparkles,
} from "lucide-react"
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
} from "react"
import axios from "axios"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import { tx, useTx } from "@/i18n/useTx"

/** Keep primary short so labels never get flex-crushed. */
const PRIMARY = [
  { name: "Home", page: "dashboard", icon: LayoutDashboard },
  { name: "AI Agent", page: "ai-workforce", icon: Sparkles },
  { name: "Schedule", page: "calendar", icon: Calendar },
  { name: "Tasks", page: "jobs", icon: ClipboardList },
  { name: "Bookings", page: "bookings", icon: CalendarHeart },
  { name: "Team", page: "team", icon: Users },
  { name: "Clients", page: "clients", icon: Contact },
  { name: "Chat", page: "chat", icon: MessageCircle },
] as const

const MORE = [
  { name: "Live monitor", page: "monitor", icon: Crosshair },
  { name: "Properties", page: "properties", icon: Building2 },
  { name: "Safety & GPS", page: "safety", icon: MapPin },
  { name: "Rota", page: "rota", icon: CalendarDays },
  { name: "Leave", page: "leave", icon: CalendarOff },
  { name: "Issues", page: "issues", icon: AlertCircle },
  { name: "Working hours", page: "working-hours", icon: Clock3 },
  { name: "Supplies", page: "supplies", icon: Package },
  { name: "Announcements", page: "announcements", icon: Megaphone },
  { name: "Recurring jobs", page: "recurring-jobs", icon: RefreshCcw },
  { name: "Invoices", page: "invoices", icon: FileText },
  { name: "Expenses", page: "expenses", icon: Receipt },
  { name: "Payroll", page: "payroll", icon: Wallet },
  { name: "Reports", page: "reporting", icon: BarChart3 },
  { name: "Integrations", page: "integrations", icon: Puzzle },
  { name: "Billing", page: "billing", icon: CreditCard },
  { name: "Compliance", page: "compliance", icon: Shield },
  { name: "Notifications", page: "notifications", icon: Bell },
] as const

type BadgeTone = "amber" | "sky" | "rose"

type NavBadges = {
  bookingsPending: number
  bookingsUpcoming: number
  leavePending: number
  issuesOpen: number
  workingHoursPending: number
  chatUnread: number
  notificationsUnread: number
  unassignedJobs: number
}

const EMPTY_BADGES: NavBadges = {
  bookingsPending: 0,
  bookingsUpcoming: 0,
  leavePending: 0,
  issuesOpen: 0,
  workingHoursPending: 0,
  chatUnread: 0,
  notificationsUnread: 0,
  unassignedJobs: 0,
}

function badgeForPage(
  page: string,
  navBadges: NavBadges
): { count: number; title: string; tone: BadgeTone }[] {
  switch (page) {
    case "bookings":
      return [
        ...(navBadges.bookingsPending > 0
          ? [{ count: navBadges.bookingsPending, title: "Pending bookings", tone: "amber" as const }]
          : []),
        ...(navBadges.bookingsUpcoming > 0
          ? [{ count: navBadges.bookingsUpcoming, title: "Upcoming bookings", tone: "sky" as const }]
          : []),
      ]
    case "leave":
      return navBadges.leavePending > 0
        ? [{ count: navBadges.leavePending, title: "Pending leave", tone: "amber" }]
        : []
    case "issues":
      return navBadges.issuesOpen > 0
        ? [{ count: navBadges.issuesOpen, title: "Open issues", tone: "rose" }]
        : []
    case "working-hours":
      return navBadges.workingHoursPending > 0
        ? [{ count: navBadges.workingHoursPending, title: "Pending hours", tone: "amber" }]
        : []
    case "chat":
      return navBadges.chatUnread > 0
        ? [{ count: navBadges.chatUnread, title: "Unread chat", tone: "rose" }]
        : []
    case "notifications":
      return navBadges.notificationsUnread > 0
        ? [{ count: navBadges.notificationsUnread, title: "Unread alerts", tone: "amber" }]
        : []
    case "jobs":
      return navBadges.unassignedJobs > 0
        ? [{ count: navBadges.unassignedJobs, title: "Unassigned jobs", tone: "amber" }]
        : []
    default:
      return []
  }
}

function formatBadge(n: number) {
  return n > 99 ? "99+" : String(n)
}

export default function DesktopAppNav() {
  const tx = useTx()
  const pathname = usePathname() || ""
  const { href: wsHref } = useCompanyWorkspace()
  const [moreOpen, setMoreOpen] = useState(false)
  const [flyoutPos, setFlyoutPos] = useState({ top: 12, left: 120, maxHeight: 480 })
  const [navBadges, setNavBadges] = useState<NavBadges>(EMPTY_BADGES); const moreBtnRef = useRef<HTMLButtonElement>(null); const flyoutRef = useRef<HTMLDivElement>(null)

  const placeFlyout = useCallback(() => {
    const btn = moreBtnRef.current
    if (!btn || typeof window === "undefined") return
    const r = btn.getBoundingClientRect()
    const margin = 12
    const left = Math.min(r.right + 12, window.innerWidth - 280)
    // Room above the More button (More sits near the bottom of the rail)
    const spaceAbove = Math.max(160, r.bottom - margin)
    const spaceBelow = Math.max(120, window.innerHeight - r.top - margin)
    const maxHeight = Math.min(560, Math.max(spaceAbove, spaceBelow) - 4)

    // Prefer anchoring the flyout bottom to the More button bottom (opens upward)
    let top = r.bottom - maxHeight
    if (top < margin) top = margin
    if (top + maxHeight > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - margin - maxHeight)
    }

    setFlyoutPos({ top, left: Math.max(margin, left), maxHeight })
  }, [])

  const isActive = (page: string) => {
    const target = wsHref(page)
    return pathname === target || pathname.startsWith(`${target}/`)
  }

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const token =
          localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
        if (!token) return
        const res = await axios.get("/api/ops/nav-badges", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!cancelled && res.data?.success && res.data?.data) {
          setNavBadges({ ...EMPTY_BADGES, ...res.data.data })
        }
      } catch {
        /* ignore */
      }
    }
    void load()
    const onRealtime = () => {
      void load()
    }
    window.addEventListener("tidyflow:realtime", onRealtime)
    const poll = window.setInterval(() => {
      void load()
    }, 20000)
    return () => {
      cancelled = true
      window.removeEventListener("tidyflow:realtime", onRealtime)
      window.clearInterval(poll)
    }
  }, [pathname])

  const openMore = useCallback(() => {
    setMoreOpen((v) => {
      const next = !v
      if (next) placeFlyout()
      return next
    })
  }, [placeFlyout])

  useEffect(() => {
    if (!moreOpen) return
    placeFlyout()
    // Re-measure after paint in case content height differs
    const raf = window.requestAnimationFrame(() => {
      const el = flyoutRef.current
      const btn = moreBtnRef.current
      if (!el || !btn) return
      const r = btn.getBoundingClientRect()
      const margin = 12
      const rect = el.getBoundingClientRect()
      const h = Math.min(rect.height, window.innerHeight - margin * 2)
      let top = r.bottom - h
      if (top < margin) top = margin
      if (top + h > window.innerHeight - margin) {
        top = Math.max(margin, window.innerHeight - margin - h)
      }
      setFlyoutPos((prev) => ({
        ...prev,
        top,
        maxHeight: Math.min(prev.maxHeight, window.innerHeight - margin * 2),
      }))
    })

    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (flyoutRef.current?.contains(t) || moreBtnRef.current?.contains(t)) return
      setMoreOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false)
    }
    const onResize = () => placeFlyout()
    document.addEventListener("mousedown", onDoc)
    window.addEventListener("keydown", onKey)
    window.addEventListener("resize", onResize)
    return () => {
      window.cancelAnimationFrame(raf)
      document.removeEventListener("mousedown", onDoc)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("resize", onResize)
    }
  }, [moreOpen, placeFlyout])

  const renderItem = (item: {
    name: string
    page: string
    icon: ComponentType<{ size?: number; strokeWidth?: number }>
  }) => {
    const Icon = item.icon
    const active = isActive(item.page)
    const badges = badgeForPage(item.page, navBadges)
    const total = badges.reduce((s, b) => s + b.count, 0)
    const tone = badges[0]?.tone || "amber"
    return (
      <Link
        key={item.page}
        href={wsHref(item.page)}
        title={badges[0]?.title || item.name}
        className={`tf-rail__item${active ? " is-active" : ""}`}
        onClick={() => setMoreOpen(false)}
      >
        <span className="tf-rail__icon">
          <Icon size={22} strokeWidth={active ? 2.4 : 2} />
          {total > 0 ? (
            <span className={`tf-rail__badge tf-rail__badge--${tone}`} aria-label={String(total)}>
              {formatBadge(total)}
            </span>
          ) : null}
        </span>
        <span className="tf-rail__label">{tx(item.name)}</span>
      </Link>
    )
  }

  const moreBadgeTotal = MORE.reduce(
    (s, item) => s + badgeForPage(item.page, navBadges).reduce((a, b) => a + b.count, 0), 0)
  return (
    <aside className="tf-rail" aria-label={tx("Desktop navigation")} data-tidyflow-desktop-nav="1">
      <div className="tf-rail__brand" title={tx("TidyFlow Desktop")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/logot-transparent.png" alt="" />
        <span className="tf-rail__brand-text">{tx("TidyFlow")}</span>
      </div>

      <nav className="tf-rail__nav">{PRIMARY.map(renderItem)}</nav>

      <div className="tf-rail__bottom">
        <button
          ref={moreBtnRef}
          type="button"
          className={`tf-rail__item${moreOpen ? " is-open" : ""}`}
          onClick={openMore}
          title={tx("More pages")}
          aria-expanded={moreOpen}
        >
          <span className="tf-rail__icon">
            <MoreHorizontal size={22} strokeWidth={2} />
            {moreBadgeTotal > 0 ? (
              <span className="tf-rail__badge tf-rail__badge--amber">
                {formatBadge(moreBadgeTotal)}
              </span>
            ) : null}
          </span>
          <span className="tf-rail__label">{tx("More")}</span>
        </button>

        <Link
          href={wsHref("profile")}
          className={`tf-rail__item${isActive("profile") ? " is-active" : ""}`}
          title={tx("Settings")}
          onClick={() => setMoreOpen(false)}
        >
          <span className="tf-rail__icon">
            <Settings size={20} strokeWidth={2} />
          </span>
          <span className="tf-rail__label">{tx("Settings")}</span>
        </Link>
      </div>

      {moreOpen ? (
        <div
          ref={flyoutRef}
          className="tf-rail__flyout"
          style={{
            top: flyoutPos.top,
            left: flyoutPos.left,
            maxHeight: flyoutPos.maxHeight,
          }}
          role="menu"
        >
          <div className="tf-rail__flyout-head">
            <p className="tf-rail__flyout-title">{tx("More pages")}</p>
            <p className="tf-rail__flyout-sub">{tx("Everything else in your workspace")}</p>
          </div>
          <div className="tf-rail__flyout-list">
            {MORE.map((item) => {
              const Icon = item.icon
              const active = isActive(item.page)
              const badges = badgeForPage(item.page, navBadges)
              const total = badges.reduce((s, b) => s + b.count, 0)
              return (
                <Link
                  key={item.page}
                  href={wsHref(item.page)}
                  role="menuitem"
                  className={active ? "is-active" : undefined}
                  onClick={() => setMoreOpen(false)}
                >
                  <span className="tf-rail__flyout-ico">
                    <Icon size={15} />
                  </span>
                  <span className="tf-rail__flyout-name">{tx(item.name)}</span>
                  {total > 0 ? (
                    <span className={`tf-rail__flyout-badge tf-rail__badge--${badges[0].tone}`}>
                      {formatBadge(total)}
                    </span>
                  ) : null}
                </Link>
              )
            })}
          </div>
        </div>
      ) : null}

      <style dangerouslySetInnerHTML={{ __html: RAIL_CSS }} />
    </aside>
  )
}

const RAIL_CSS = `
.tf-rail {
  position: relative;
  flex-shrink: 0;
  width: 108px;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: #e2e8f0;
  background: linear-gradient(180deg, #041018 0%, #0b1e36 52%, #061525 100%);
  border-right: 1px solid rgba(245, 158, 11, 0.32);
  -webkit-app-region: drag;
  user-select: none;
  overflow: hidden;
  z-index: 40;
}
.tf-rail__brand {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 14px 8px 12px;
  border-bottom: 1px solid rgba(255,255,255,0.08);
}
.tf-rail__brand img {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  object-fit: contain;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(252, 211, 77, 0.35);
}
.tf-rail__brand-text {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #fff;
}
.tf-rail__nav {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  -webkit-app-region: no-drag;
  scrollbar-width: thin;
  scrollbar-color: rgba(245,158,11,0.35) transparent;
}
.tf-rail__bottom {
  flex-shrink: 0;
  -webkit-app-region: no-drag;
  padding: 8px;
  border-top: 1px solid rgba(255,255,255,0.08);
  display: flex;
  flex-direction: column;
  gap: 4px;
  background: rgba(0,0,0,0.18);
}
.tf-rail__item {
  flex: 0 0 auto !important;
  flex-shrink: 0 !important;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 6px;
  height: auto;
  min-height: 0;
  padding: 10px 4px 8px;
  border-radius: 14px;
  text-decoration: none;
  color: #e2e8f0;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  width: 100%;
  font: inherit;
  box-sizing: border-box;
}
.tf-rail__item:hover {
  color: #fff;
  background: rgba(255,255,255,0.08);
}
.tf-rail__item.is-active {
  color: #061525;
  background: linear-gradient(180deg, #fde68a, #f59e0b 60%, #d97706);
  border-color: rgba(252, 211, 77, 0.55);
  box-shadow: 0 8px 18px rgba(217, 119, 6, 0.28);
}
.tf-rail__item.is-open {
  color: #fff;
  background: rgba(245,158,11,0.16);
  border-color: rgba(245,158,11,0.35);
}
.tf-rail__icon {
  position: relative;
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 12px;
  background: rgba(255,255,255,0.07);
  flex: 0 0 auto;
}
.tf-rail__item.is-active .tf-rail__icon {
  background: rgba(6, 21, 37, 0.14);
}
.tf-rail__label {
  display: block;
  flex: 0 0 auto;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.01em;
  line-height: 1.2;
  text-align: center;
  width: 100%;
  color: inherit;
  white-space: normal;
  overflow: visible;
  word-break: break-word;
  hyphens: auto;
  max-width: 96px;
  min-height: 13px;
}
.tf-rail__badge {
  position: absolute;
  top: -5px;
  right: -6px;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  line-height: 18px;
  text-align: center;
  color: #fff;
  border: 2px solid #061525;
  box-shadow: 0 4px 10px rgba(0,0,0,0.28);
  z-index: 2;
}
.tf-rail__badge--amber { background: #d97706; }
.tf-rail__badge--sky { background: #0284c7; }
.tf-rail__badge--rose { background: #e11d48; }
.tf-rail__item.is-active .tf-rail__badge {
  border-color: #fbbf24;
  color: #061525;
  background: #fff;
}
.tf-rail__flyout {
  position: fixed;
  z-index: 9999;
  width: 260px;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: linear-gradient(180deg, #0d243f, #071525);
  border: 1px solid rgba(245, 158, 11, 0.45);
  box-shadow: 0 24px 60px rgba(0,0,0,0.5);
  -webkit-app-region: no-drag;
  overflow: hidden;
}
.tf-rail__flyout-head {
  padding: 14px 14px 10px;
  border-bottom: 1px solid rgba(255,255,255,0.08);
  background: rgba(245,158,11,0.08);
}
.tf-rail__flyout-title {
  margin: 0;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #fbbf24;
}
.tf-rail__flyout-sub {
  margin: 4px 0 0;
  font-size: 12px;
  color: rgba(226,232,240,0.7);
}
.tf-rail__flyout-list {
  padding: 8px;
  overflow-y: auto;
  display: grid;
  gap: 2px;
}
.tf-rail__flyout a {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 10px;
  border-radius: 11px;
  color: #e2e8f0;
  text-decoration: none;
  font-size: 13px;
  font-weight: 700;
}
.tf-rail__flyout a:hover,
.tf-rail__flyout a.is-active {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
.tf-rail__flyout-ico {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  background: rgba(255,255,255,0.06);
  flex-shrink: 0;
}
.tf-rail__flyout-name { flex: 1; min-width: 0; }
.tf-rail__flyout-badge {
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  line-height: 20px;
  text-align: center;
  color: #fff;
}
`
