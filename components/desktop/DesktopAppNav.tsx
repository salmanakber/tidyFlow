"use client"

/**
 * Desktop icon-rail sidebar (Tauri only).
 * Large icons + short labels underneath — not the web text sidebar.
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
} from "lucide-react"
import { useState, type ComponentType } from "react"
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
  { name: "Apps", page: "integrations", icon: Puzzle },
  { name: "Billing", page: "billing", icon: CreditCard },
  { name: "Settings", page: "profile", icon: Settings },
] as const

export default function DesktopAppNav() {
  const pathname = usePathname() || ""
  const { href: wsHref } = useCompanyWorkspace()
  const [moreOpen, setMoreOpen] = useState(false)

  const isActive = (page: string) => {
    const target = wsHref(page)
    return pathname === target || pathname.startsWith(`${target}/`)
  }

  const renderItem = (item: {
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
        className={`tf-rail__item${active ? " is-active" : ""}`}
        onClick={() => setMoreOpen(false)}
      >
        <span className="tf-rail__icon">
          <Icon size={22} strokeWidth={active ? 2.35 : 1.9} />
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

      <nav className="tf-rail__nav">
        {PRIMARY.map(renderItem)}

        <div className="tf-rail__more">
          <button
            type="button"
            className={`tf-rail__item${moreOpen ? " is-open" : ""}`}
            onClick={() => setMoreOpen((v) => !v)}
            title="More"
          >
            <span className="tf-rail__icon">
              <MoreHorizontal size={22} strokeWidth={1.9} />
            </span>
            <span className="tf-rail__label">More</span>
          </button>
          {moreOpen ? (
            <div className="tf-rail__flyout">
              {MORE.map((item) => {
                const Icon = item.icon
                const active = isActive(item.page)
                return (
                  <Link
                    key={item.page}
                    href={wsHref(item.page)}
                    className={active ? "is-active" : undefined}
                    onClick={() => setMoreOpen(false)}
                  >
                    <Icon size={16} />
                    {item.name}
                  </Link>
                )
              })}
            </div>
          ) : null}
        </div>
      </nav>

      <Link href={wsHref("profile")} className="tf-rail__settings" title="Settings">
        <Settings size={20} strokeWidth={1.9} />
        <span>Settings</span>
      </Link>

      <style dangerouslySetInnerHTML={{ __html: RAIL_CSS }} />
    </aside>
  )
}

const RAIL_CSS = `
.tf-rail {
  position: relative;
  flex-shrink: 0;
  width: 92px;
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
  z-index: 30;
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
  padding: 14px 10px 10px;
  border-bottom: 1px solid rgba(255,255,255,0.08);
}
.tf-rail__brand img {
  width: 44px;
  height: 44px;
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
  overflow-x: visible;
  padding: 10px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  -webkit-app-region: no-drag;
  scrollbar-width: none;
}
.tf-rail__nav::-webkit-scrollbar { display: none; }
.tf-rail__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 64px;
  padding: 8px 4px 7px;
  border-radius: 16px;
  text-decoration: none;
  color: #94a3b8;
  border: 1px solid transparent;
  background: transparent;
  cursor: pointer;
  width: 100%;
  font: inherit;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease, transform 0.15s ease;
}
.tf-rail__item:hover {
  color: #f8fafc;
  background: rgba(255,255,255,0.06);
}
.tf-rail__item.is-active {
  color: #061525;
  background: linear-gradient(180deg, #fde68a, #f59e0b 55%, #d97706);
  border-color: rgba(252, 211, 77, 0.5);
  box-shadow: 0 10px 22px rgba(217, 119, 6, 0.32);
}
.tf-rail__item.is-open {
  color: #f8fafc;
  background: rgba(245,158,11,0.12);
  border-color: rgba(245,158,11,0.28);
}
.tf-rail__icon {
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border-radius: 13px;
  background: rgba(255,255,255,0.05);
}
.tf-rail__item.is-active .tf-rail__icon {
  background: rgba(6, 21, 37, 0.14);
}
.tf-rail__label {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.01em;
  line-height: 1.1;
  text-align: center;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tf-rail__more { position: relative; }
.tf-rail__flyout {
  position: absolute;
  left: calc(100% + 10px);
  bottom: 0;
  z-index: 80;
  min-width: 190px;
  padding: 8px;
  border-radius: 14px;
  background: #0b1e36;
  border: 1px solid rgba(245, 158, 11, 0.35);
  box-shadow: 0 18px 40px rgba(0,0,0,0.4);
  display: grid;
  gap: 2px;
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
.tf-rail__settings {
  -webkit-app-region: no-drag;
  margin: 8px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border-radius: 14px;
  color: #94a3b8;
  text-decoration: none;
  border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.04);
  font-size: 10px;
  font-weight: 800;
}
.tf-rail__settings:hover {
  color: #f8fafc;
  border-color: rgba(245,158,11,0.35);
}
`
