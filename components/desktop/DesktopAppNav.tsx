"use client"

/**
 * Desktop icon-rail sidebar (Tauri only).
 * Large icons + labels underneath + web-style badges.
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

const PRIMARY = [
  { name: "Home", page: "dashboard", icon: LayoutDashboard },
  { name: "Schedule", page: "calendar", icon: Calendar },
  { name: "Tasks", page: "jobs", icon: ClipboardList },
  { name: "Bookings", page: "bookings", icon: CalendarHeart },
  { name: "Sites", page: "properties", icon: Building2 },
  { name: "Team", page: "team", icon: Users },
  { name: "Clients", page: "clients", icon: Contact },
  { name: "Chat", page: "chat", icon: MessageCircle },
  { name: "Live", page: "monitor", icon: Crosshair },
] as const

const MORE = [
  { name: "Invoices", page: "invoices", icon: FileText },
  { name: "Payroll", page: "payroll", icon: Wallet },
  { name: "Reports", page: "reporting", icon: BarChart3 },
  { name: "Supplies", page: "supplies", icon: Package },
  { name: "Leave", page: "leave", icon: CalendarOff },
  { name: "Issues", page: "issues", icon: AlertCircle },
  { name: "Hours", page: "working-hours", icon: Clock3 },
  { name: "Apps", page: "integrations", icon: Puzzle },
  { name: "Billing", page: "billing", icon: CreditCard },
  { name: "Alerts", page: "notifications", icon: Bell },
  { name: "Settings", page: "profile", icon: Settings },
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
        ? [{ count: navBadges.chatUnread, title: "Unread chat", tone: "sky" }]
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
  const pathname = usePathname() || ""
  const { href: wsHref } = useCompanyWorkspace()
  const [moreOpen, setMoreOpen] = useState(false)
  const [flyoutPos, setFlyoutPos] = useState({ top: 0, left: 0 })
  const [navBadges, setNavBadges] = useState<NavBadges>(EMPTY_BADGES)
  const moreBtnRef = useRef<HTMLButtonElement>(null)
  const flyoutRef = useRef<HTMLDivElement>(null)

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
    const t = window.setInterval(load, 45000)
    return () => {
      cancelled = true
      window.clearInterval(t)
    }
  }, [pathname])

  const openMore = useCallback(() => {
    const btn = moreBtnRef.current
    if (btn) {
      const r = btn.getBoundingClientRect()
      setFlyoutPos({
        top: Math.max(12, r.top - 8),
        left: r.right + 10,
      })
    }
    setMoreOpen((v) => !v)
  }, [])

  useEffect(() => {
    if (!moreOpen) return
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (flyoutRef.current?.contains(t) || moreBtnRef.current?.contains(t)) return
      setMoreOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false)
    }
    document.addEventListener("mousedown", onDoc)
    window.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDoc)
      window.removeEventListener("keydown", onKey)
    }
  }, [moreOpen])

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
          <Icon size={24} strokeWidth={active ? 2.4 : 2} />
          {total > 0 ? (
            <span className={`tf-rail__badge tf-rail__badge--${tone}`} aria-label={String(total)}>
              {formatBadge(total)}
            </span>
          ) : null}
        </span>
        <span className="tf-rail__label">{item.name}</span>
      </Link>
    )
  }

  return (
    <aside className="tf-rail" aria-label="Desktop navigation" data-tidyflow-desktop-nav="1">
      <div className="tf-rail__glow" aria-hidden />
      <div className="tf-rail__brand" title="TidyFlow Desktop">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/logot-transparent.png" alt="" />
      </div>

      <nav className="tf-rail__nav">{PRIMARY.map(renderItem)}</nav>

      <div className="tf-rail__bottom">
        <button
          ref={moreBtnRef}
          type="button"
          className={`tf-rail__item${moreOpen ? " is-open" : ""}`}
          onClick={openMore}
          title="More pages"
          aria-expanded={moreOpen}
        >
          <span className="tf-rail__icon">
            <MoreHorizontal size={24} strokeWidth={2} />
            {(() => {
              const moreTotal = MORE.reduce(
                (s, item) =>
                  s + badgeForPage(item.page, navBadges).reduce((a, b) => a + b.count, 0),
                0
              )
              return moreTotal > 0 ? (
                <span className="tf-rail__badge tf-rail__badge--amber">{formatBadge(moreTotal)}</span>
              ) : null
            })()}
          </span>
          <span className="tf-rail__label">More</span>
        </button>

        <Link
          href={wsHref("profile")}
          className={`tf-rail__item${isActive("profile") ? " is-active" : ""}`}
          title="Settings"
          onClick={() => setMoreOpen(false)}
        >
          <span className="tf-rail__icon">
            <Settings size={22} strokeWidth={2} />
          </span>
          <span className="tf-rail__label">Settings</span>
        </Link>
      </div>

      {moreOpen ? (
        <div
          ref={flyoutRef}
          className="tf-rail__flyout"
          style={{ top: flyoutPos.top, left: flyoutPos.left }}
          role="menu"
        >
          <p className="tf-rail__flyout-title">More pages</p>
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
                <Icon size={16} />
                <span className="tf-rail__flyout-name">{item.name}</span>
                {total > 0 ? (
                  <span className={`tf-rail__flyout-badge tf-rail__badge--${badges[0].tone}`}>
                    {formatBadge(total)}
                  </span>
                ) : null}
              </Link>
            )
          })}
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
  width: 102px;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  color: #e2e8f0;
  background:
    radial-gradient(280px 160px at 50% 0%, rgba(245, 158, 11, 0.18), transparent 65%),
    linear-gradient(180deg, #041018 0%, #0b1e36 50%, #061525 100%);
  border-right: 1px solid rgba(245, 158, 11, 0.3);
  -webkit-app-region: drag;
  user-select: none;
  overflow: visible;
  z-index: 40;
}
.tf-rail__glow {
  pointer-events: none;
  position: absolute;
  inset: auto 0 0 0;
  height: 120px;
  background: radial-gradient(circle at 50% 100%, rgba(245,158,11,0.12), transparent 70%);
}
.tf-rail__brand {
  display: grid;
  place-items: center;
  padding: 12px 10px 10px;
  border-bottom: 1px solid rgba(255,255,255,0.08);
}
.tf-rail__brand img {
  width: 46px;
  height: 46px;
  border-radius: 14px;
  object-fit: contain;
  background: rgba(255,255,255,0.06);
  border: 1px solid rgba(252, 211, 77, 0.35);
  box-shadow: 0 10px 24px rgba(0,0,0,0.28);
}
.tf-rail__nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 8px 7px 6px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  -webkit-app-region: no-drag;
  scrollbar-width: none;
}
.tf-rail__nav::-webkit-scrollbar { display: none; }
.tf-rail__bottom {
  -webkit-app-region: no-drag;
  padding: 6px 7px 10px;
  border-top: 1px solid rgba(255,255,255,0.08);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tf-rail__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-height: 68px;
  padding: 8px 3px 6px;
  border-radius: 16px;
  text-decoration: none;
  color: #cbd5e1;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  width: 100%;
  font: inherit;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.tf-rail__item:hover {
  color: #fff;
  background: rgba(255,255,255,0.07);
}
.tf-rail__item.is-active {
  color: #061525;
  background: linear-gradient(180deg, #fde68a, #f59e0b 55%, #d97706);
  border-color: rgba(252, 211, 77, 0.5);
  box-shadow: 0 10px 22px rgba(217, 119, 6, 0.32);
}
.tf-rail__item.is-open {
  color: #fff;
  background: rgba(245,158,11,0.14);
  border-color: rgba(245,158,11,0.3);
}
.tf-rail__icon {
  position: relative;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 14px;
  background: rgba(255,255,255,0.06);
  flex-shrink: 0;
}
.tf-rail__item.is-active .tf-rail__icon {
  background: rgba(6, 21, 37, 0.14);
}
.tf-rail__label {
  display: block;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.01em;
  line-height: 1.15;
  text-align: center;
  width: 100%;
  max-width: 94px;
  color: inherit;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tf-rail__badge {
  position: absolute;
  top: -4px;
  right: -5px;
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
  box-shadow: 0 4px 10px rgba(0,0,0,0.25);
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
  min-width: 220px;
  max-height: min(70vh, 520px);
  overflow-y: auto;
  padding: 8px;
  border-radius: 14px;
  background: #0b1e36;
  border: 1px solid rgba(245, 158, 11, 0.4);
  box-shadow: 0 22px 50px rgba(0,0,0,0.45);
  -webkit-app-region: no-drag;
}
.tf-rail__flyout-title {
  margin: 0 8px 6px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #f59e0b;
}
.tf-rail__flyout a {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 11px;
  border-radius: 10px;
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
