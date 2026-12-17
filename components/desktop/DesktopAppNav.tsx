"use client"

/**
 * Premium desktop sidebar (Tauri only).
 * Routes into existing company workspace pages — does not create new product screens.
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
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react"
import { useEffect, useState, type ComponentType } from "react"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"

const PRIMARY = [
  { name: "Dashboard", page: "dashboard", icon: LayoutDashboard },
  { name: "Schedule", page: "calendar", icon: Calendar },
  { name: "Tasks", page: "jobs", icon: ClipboardList },
  { name: "Bookings", page: "bookings", icon: CalendarHeart },
  { name: "Properties", page: "properties", icon: Building2 },
  { name: "Cleaners", page: "team", icon: Users },
  { name: "Clients", page: "clients", icon: Contact },
  { name: "Chat", page: "chat", icon: MessageCircle },
  { name: "Live monitor", page: "monitor", icon: Crosshair },
] as const

const FINANCE = [
  { name: "Invoices", page: "invoices", icon: FileText },
  { name: "Payroll", page: "payroll", icon: Wallet },
  { name: "Reports", page: "reporting", icon: BarChart3 },
  { name: "Supplies", page: "supplies", icon: Package },
  { name: "Integrations", page: "integrations", icon: Puzzle },
  { name: "Billing", page: "billing", icon: CreditCard },
  { name: "Settings", page: "profile", icon: Settings },
] as const

export default function DesktopAppNav() {
  const pathname = usePathname() || ""
  const { href: wsHref } = useCompanyWorkspace()
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("tidyflow-desktop-sidebar") === "1")
    } catch {
      /* ignore */
    }
  }, [])

  const toggle = () => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem("tidyflow-desktop-sidebar", next ? "1" : "0")
      } catch {
        /* ignore */
      }
      return next
    })
  }

  const isActive = (page: string) => {
    const target = wsHref(page)
    return pathname === target || pathname.startsWith(`${target}/`)
  }

  const renderLink = (item: {
    name: string
    page: string
    icon: ComponentType<{ size?: number; strokeWidth?: number }>
  }) => {
    const Icon = item.icon
    const active = isActive(item.page)
    return (
      <Link
        key={item.page}
        href={wsHref(item.page)}
        title={item.name}
        className={`tf-desk-side__link${active ? " is-active" : ""}`}
      >
        <span className="tf-desk-side__icon">
          <Icon size={16} strokeWidth={active ? 2.4 : 2} />
        </span>
        {!collapsed ? <span className="tf-desk-side__label">{item.name}</span> : null}
        {active && !collapsed ? <span className="tf-desk-side__pip" aria-hidden /> : null}
      </Link>
    )
  }

  return (
    <aside
      className={`tf-desk-side${collapsed ? " is-collapsed" : ""}`}
      aria-label="Desktop navigation"
      data-tidyflow-desktop-nav="1"
    >
      <div className="tf-desk-side__glow" aria-hidden />

      <div className="tf-desk-side__brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/assets/logot-transparent.png" alt="" className="tf-desk-side__logo" />
        {!collapsed ? (
          <div className="tf-desk-side__brand-text">
            <p className="tf-desk-side__kicker">DESKTOP</p>
            <p className="tf-desk-side__title">
              Tidy<span>Flow</span>
            </p>
          </div>
        ) : null}
      </div>

      <nav className="tf-desk-side__nav">
        {!collapsed ? <p className="tf-desk-side__section">Workspace</p> : null}
        {PRIMARY.map(renderLink)}
        {!collapsed ? <p className="tf-desk-side__section">Business</p> : null}
        {FINANCE.map(renderLink)}
      </nav>

      <div className="tf-desk-side__footer">
        <button
          type="button"
          className="tf-desk-side__collapse"
          onClick={toggle}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          {!collapsed ? <span>Collapse</span> : null}
        </button>
      </div>

      <style dangerouslySetInnerHTML={{ __html: DESKTOP_SIDEBAR_CSS }} />
    </aside>
  )
}

const DESKTOP_SIDEBAR_CSS = `
.tf-desk-side {
  position: relative;
  flex-shrink: 0;
  width: 248px;
  height: 100%;
  display: flex;
  flex-direction: column;
  color: #e2e8f0;
  background:
    radial-gradient(420px 220px at 0% 0%, rgba(245, 158, 11, 0.16), transparent 60%),
    linear-gradient(180deg, #061525 0%, #0b1e36 48%, #0a182c 100%);
  border-right: 1px solid rgba(245, 158, 11, 0.28);
  -webkit-app-region: drag;
  user-select: none;
  overflow: hidden;
  transition: width 0.22s ease;
}
.tf-desk-side.is-collapsed { width: 76px; }
.tf-desk-side__glow {
  pointer-events: none;
  position: absolute;
  inset: auto -40% -10% -40%;
  height: 180px;
  background: radial-gradient(circle, rgba(245, 158, 11, 0.12), transparent 70%);
  filter: blur(8px);
}
.tf-desk-side__brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 18px 16px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.tf-desk-side.is-collapsed .tf-desk-side__brand {
  justify-content: center;
  padding-left: 10px;
  padding-right: 10px;
}
.tf-desk-side__logo {
  width: 38px;
  height: 38px;
  border-radius: 11px;
  object-fit: contain;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(252, 211, 77, 0.28);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
}
.tf-desk-side__kicker {
  margin: 0;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.16em;
  color: #f59e0b;
}
.tf-desk-side__title {
  margin: 2px 0 0;
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #fff;
  line-height: 1.1;
}
.tf-desk-side__title span { color: #fbbf24; }
.tf-desk-side__nav {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 10px 16px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  -webkit-app-region: no-drag;
  scrollbar-width: thin;
}
.tf-desk-side__section {
  margin: 12px 10px 6px;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(148, 163, 184, 0.85);
}
.tf-desk-side__link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 12px;
  border-radius: 12px;
  text-decoration: none;
  color: #94a3b8;
  font-size: 13px;
  font-weight: 700;
  border: 1px solid transparent;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.tf-desk-side.is-collapsed .tf-desk-side__link {
  justify-content: center;
  padding: 0;
}
.tf-desk-side__link:hover {
  color: #f8fafc;
  background: rgba(255, 255, 255, 0.06);
}
.tf-desk-side__link.is-active {
  color: #061525;
  background: linear-gradient(90deg, #fbbf24, #f59e0b 55%, #d97706);
  border-color: rgba(252, 211, 77, 0.45);
  box-shadow: 0 10px 24px rgba(217, 119, 6, 0.28);
}
.tf-desk-side__icon {
  width: 28px;
  height: 28px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border-radius: 9px;
  background: rgba(255, 255, 255, 0.04);
}
.tf-desk-side__link.is-active .tf-desk-side__icon {
  background: rgba(6, 21, 37, 0.12);
}
.tf-desk-side__label { min-width: 0; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tf-desk-side__pip {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: #061525;
  opacity: 0.55;
}
.tf-desk-side__footer {
  padding: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  -webkit-app-region: no-drag;
}
.tf-desk-side__collapse {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 38px;
  border-radius: 11px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.04);
  color: #94a3b8;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.tf-desk-side__collapse:hover {
  color: #f8fafc;
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.1);
}
`
