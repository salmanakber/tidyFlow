"use client"

import React, { useEffect, useMemo, useState, useRef, useCallback } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import axios from "axios"
import {
  LayoutDashboard,
  Building2,
  ClipboardList,
  CalendarDays,
  Calendar,
  Users,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  Search,
  ChevronDown,
  Megaphone,
  MapPin,
  Plus,
  Wallet,
  Receipt,
  FileText,
  CalendarOff,
  Package,
  ShieldCheck,
  Sun,
  Moon,
  Puzzle,
  CreditCard,
  Shield,
  Clock3,
  RefreshCcw,
  AlertCircle,
  Sheet,
  CornerDownLeft,
  Bell,
  Sparkles,
  Crosshair,
  Mail,
  PanelLeftClose,
  PanelLeftOpen,
  CalendarHeart,
  Contact,
  MessageCircle,
  FileCog,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { useCompanyWorkspace } from "@/contexts/CompanyWorkspaceContext"
import LanguageSwitcher from "@/components/i18n/LanguageSwitcher"
import { CurrencyProvider } from "@/contexts/CurrencyContext"
import CompanySetupHost from "@/components/account/CompanySetupHost"
import WorkspaceAppFooter from "@/components/WorkspaceAppFooter"
import { OpsStatusLegend } from "@/components/ops/OpsChrome"
import HeaderNotifications from "@/components/ops/HeaderNotifications"
import HeaderChatBadge from "@/components/ops/HeaderChatBadge"
import SubscriptionLock from "@/components/ops/SubscriptionLock"
import PlanLimitBanner from "@/components/ops/PlanLimitBanner"
import OpsCriticalBanner from "@/components/ops/OpsCriticalBanner"
import SosEmergencyOverlay from "@/components/ops/SosEmergencyOverlay"
import OpsOnboardingCard from "@/components/ops/OpsOnboardingCard"
import { OpsLoader } from "@/components/ops/OpsLoader"
import { useOpsRealtime } from "@/hooks/useOpsRealtime"
import { parseOpsCommand, type ParsedCommand } from "@/lib/ops-command-parse"
import { getAiOpsCommands } from "@/lib/ops-ai"
import { isDesktopApp } from "@/lib/desktop"
import DesktopAppNav from "@/components/desktop/DesktopAppNav"
import DesktopBridge from "@/components/desktop/DesktopBridge"
import OpenInDesktopBanner from "@/components/desktop/OpenInDesktopBanner"
import CoownerDock from "@/components/coowner/CoownerDock"
import ProductFeedbackPrompt from "@/components/ProductFeedbackPrompt"
import { coownerGet } from "@/lib/coowner/client"
import type { CoownerStatus } from "@/components/coowner/types"
import { parseCompanyIdFromSlug } from "@/lib/company-slug"
import { tx, useTx } from "@/i18n/useTx"

interface User {
  id: number
  email: string
  firstName?: string
  lastName?: string
  role: string
  companyId?: number
  profileImage?: string
}

type NavItem = {
  name: string
  page: string
  icon: React.ComponentType<{ size?: number; className?: string }>
  group: string
  /** If set, only these roles see the item (mobile Sidebar parity) */
  roles?: string[]
  /** One-line distinction under the label (Bookings vs Calendar) */
  hint?: string
  beta?: boolean
}

/**
 * Owner/Manager company workspace nav.
 * Platform-only (excluded): Company Config, TidyFlow AI platform config.
 * Sheets / Task Sync ARE available to owners (mobile parity + desktop control).
 */
const GROUPS = [
  { id: "navigate", label: "Navigate" },
  { id: "manage", label: "Manage" },
  { id: "finance", label: "Finance & reports" },
  { id: "account", label: "Account" },
] as const

const OWNER_NAV: NavItem[] = [
  // Navigate
  { name: "Home", page: "dashboard", icon: LayoutDashboard, group: "navigate" },
  {
    name: "Agent",
    page: "ai-workforce",
    icon: Sparkles,
    group: "navigate",
    roles: ["OWNER", "COMPANY_ADMIN"],
    hint: "Co-Owner agents",
    beta: true,
  },
  {
    name: "Bookings",
    page: "bookings",
    icon: CalendarHeart,
    group: "navigate",
    hint: "Client requests",
  },
  { name: "Tasks", page: "jobs", icon: ClipboardList, group: "navigate" },
  { name: "Chat", page: "chat", icon: MessageCircle, group: "navigate" },
  { name: "Live monitor", page: "monitor", icon: Crosshair, group: "navigate" },
  {
    name: "Calendar",
    page: "calendar",
    icon: Calendar,
    group: "navigate",
    hint: "Scheduled jobs",
  },
  {
    name: "Task Sync",
    page: "sheets",
    icon: Sheet,
    group: "navigate",
    roles: ["OWNER", "MANAGER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  // Manage — Safety near top (managers)
  { name: "Properties", page: "properties", icon: Building2, group: "manage" },
  { name: "Clients", page: "clients", icon: Contact, group: "manage" },
  { name: "Booking page", page: "booking-widget", icon: CalendarHeart, group: "manage" },
  { name: "Safety & GPS", page: "safety", icon: MapPin, group: "manage" },
  { name: "Rota Builder", page: "rota", icon: CalendarDays, group: "manage" },
  {
    name: "Team",
    page: "team",
    icon: Users,
    group: "manage",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  { name: "Leave Requests", page: "leave", icon: CalendarOff, group: "manage" },
  { name: "Supplies", page: "supplies", icon: Package, group: "manage" },
  {
    name: "Announcements",
    page: "announcements",
    icon: Megaphone,
    group: "manage",
    roles: ["OWNER", "DEVELOPER"],
  },
  { name: "Recurring Jobs", page: "recurring-jobs", icon: RefreshCcw, group: "manage" },
  { name: "Issues", page: "issues", icon: AlertCircle, group: "manage" },
  { name: "Working Hours", page: "working-hours", icon: Clock3, group: "manage" },
  // Finance & reports — Payroll / Integrations / Billing / Analytics: not for MANAGER
  {
    name: "Payroll",
    page: "payroll",
    icon: Wallet,
    group: "finance",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  { name: "Client Invoices", page: "invoices", icon: FileText, group: "finance" },
  {
    name: "Invoice settings",
    page: "invoice-settings",
    icon: FileCog,
    group: "finance",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  { name: "Expenses", page: "expenses", icon: Receipt, group: "finance" },
  {
    name: "Integrations",
    page: "integrations",
    icon: Puzzle,
    group: "finance",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  {
    name: "Billing",
    page: "billing",
    icon: CreditCard,
    group: "finance",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  {
    name: "QA Performance",
    page: "qa",
    icon: ShieldCheck,
    group: "finance",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  { name: "Compliance", page: "compliance", icon: Shield, group: "finance", roles: ["OWNER", "COMPANY_ADMIN", "MANAGER", "DEVELOPER"] },
  {
    name: "Analytics",
    page: "reporting",
    icon: BarChart3,
    group: "finance",
    roles: ["OWNER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  { name: "Notifications", page: "notifications", icon: Bell, group: "account" },
  {
    name: "Digests",
    page: "digests",
    icon: Mail,
    group: "account",
    roles: ["OWNER", "MANAGER", "COMPANY_ADMIN", "DEVELOPER"],
  },
  { name: "Profile", page: "profile", icon: Settings, group: "account" },
]

type CmdEntry =
  | {
      kind: "action"
      id: string
      name: string
      href: string
      icon: NavItem["icon"]
      detail?: string
      keywords?: string
    }
  | {
      kind: "page"
      id: string
      name: string
      href: string
      icon: NavItem["icon"]
      page: string
      detail?: string
      keywords?: string
    }

const PAGE_SEARCH_KEYWORDS: Record<string, string> = {
  "ai-workforce": "ai workforce agents team meeting permissions access claude chatgpt",
  calendar: "google calendar airbnb guesty vacation rental ical",
  sheets: "google sheets task sync spreadsheet",
  payroll: "gusto payroll contractors",
  invoices: "client invoices billing",
  "booking-widget": "booking page public booking",
  integrations: "claude chatgpt google calendar google sheets google reviews gusto airbnb guesty quickbooks xero vacation rental",
  jobs: "tasks jobs assign cleaner",
  monitor: "live map gps",
}

export default function CompanyShell({ children }: { children: React.ReactNode }) {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const pathname = usePathname()
  const { href: wsHref, companySlug } = useCompanyWorkspace()
  const navLabel = (item: NavItem) => t(`web.nav.${item.page}`, { defaultValue: item.name })
  const navHint = (item: NavItem) =>
    item.hint ? t(`web.hint.${item.page}`, { defaultValue: item.hint }) : undefined
  const [user, setUser] = useState<User | null>(null)
  const [companyName, setCompanyName] = useState("")
  const [loading, setLoading] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  // Desktop (Tauri) only — browser/mobile keep the existing sidebar unchanged.
  const [desktopMode, setDesktopMode] = useState(false)
  const [userMenu, setUserMenu] = useState(false)
  const [search, setSearch] = useState("")
  const [darkMode, setDarkMode] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [cmdIndex, setCmdIndex] = useState(0)
  const [aiAsk, setAiAsk] = useState<ParsedCommand[]>([])
  const [aiAskLoading, setAiAskLoading] = useState(false)
  const [aiAskUsed, setAiAskUsed] = useState(false)
  const [navBadges, setNavBadges] = useState({
    bookingsPending: 0,
    bookingsUpcoming: 0,
    leavePending: 0,
    issuesOpen: 0,
    workingHoursPending: 0,
    chatUnread: 0,
    notificationsUnread: 0,
    unassignedJobs: 0,
  })
  const cmdInputRef = useRef<HTMLInputElement>(null); const headerSearchRef = useRef<HTMLInputElement>(null)
  const { status: liveStatus } = useOpsRealtime((eventName, payload) => {
    if (typeof window === "undefined") return
    window.dispatchEvent(
      new CustomEvent("tidyflow:realtime", { detail: { eventName, payload } })
    )
  }, !loading && !!user)
  const [coownerStatus, setCoownerStatus] = useState<CoownerStatus>({ enabled: false })
  const [coownerDockOpen, setCoownerDockOpen] = useState(false)
  const [coownerSeed, setCoownerSeed] = useState("")

  useEffect(() => {
    try {
      setSidebarCollapsed(localStorage.getItem("tidyflow-sidebar-collapsed") === "1")
    } catch {
      /* ignore */
    }
    // Detect Tauri after mount so SSR/browser stay unchanged.
    setDesktopMode(isDesktopApp())
  }, [])

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem("tidyflow-sidebar-collapsed", next ? "1" : "0")
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const openCommandPalette = useCallback(() => {
    setCmdOpen(true)
    setSearch("")
    setCmdIndex(0)
    setAiAsk([])
    setAiAskUsed(false)
    setTimeout(() => cmdInputRef.current?.focus(), 30)
  }, [])

  const closeCommandPalette = useCallback(() => {
    setCmdOpen(false)
    setSearch("")
    setCmdIndex(0)
    setAiAsk([])
    setAiAskUsed(false)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        if (cmdOpen) closeCommandPalette()
        else openCommandPalette()
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j" && coownerStatus.enabled) {
        e.preventDefault()
        setCoownerDockOpen((open) => !open)
        return
      }
      if (e.key === "Escape" && cmdOpen) {
        e.preventDefault()
        closeCommandPalette()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [cmdOpen, openCommandPalette, closeCommandPalette, coownerStatus.enabled])

  useEffect(() => {
    const preferDark = localStorage.getItem("tidyflow-theme") === "dark"
    setDarkMode(preferDark)
    document.documentElement.classList.toggle("dark", preferDark)
    document.documentElement.classList.toggle("light", !preferDark)
  }, [])

  useEffect(() => {
    ;(async () => {
      try {
        const token =
          localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
        if (!token) {
          router.replace("/login")
          return
        }
        const res = await axios.get("/api/auth/me", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.data?.success) {
          router.replace("/login")
          return
        }
        const role = String(res.data.data.user?.role || "").toUpperCase()
        if (role === "SUPER_ADMIN" || role === "ADMIN_UNIQUE") {
          router.replace("/admin/control-center")
          return
        }
        if (!["OWNER", "MANAGER", "COMPANY_ADMIN", "DEVELOPER"].includes(role)) {
          router.replace("/login")
          return
        }
        if (res.data.data?.needsPlan) {
          // Managers inherit the owner's plan — they cannot manage billing
          if (role === "MANAGER") {
            localStorage.removeItem("authToken")
            sessionStorage.removeItem("authToken")
            window.location.href =
              "/login?error=subscription&message=" +
              encodeURIComponent(
                "Your company plan is inactive. Ask the account owner to renew before managers can sign in."
              )
            return
          }
          try {
            localStorage.setItem("customerAuthToken", token)
            localStorage.setItem(
              "customerUserData",
              JSON.stringify(res.data.data.user || {})
            )
          } catch {
            /* ignore */
          }
          window.location.href = "/account/billing?tab=plans&from=app"
          return
        }
        setUser(res.data.data.user)
        setCompanyName(res.data.data.company?.name || "")
        const roleUpper = String(res.data.data.user?.role || "").toUpperCase()
        if (roleUpper === "OWNER" || roleUpper === "COMPANY_ADMIN") {
          const workspaceCompanyId =
            parseCompanyIdFromSlug(companySlug || "") ||
            Number(res.data.data.user?.companyId || res.data.data.company?.id || 0) ||
            null
          if (workspaceCompanyId) {
            localStorage.setItem("selectedCompanyId", String(workspaceCompanyId))
          }
          const loadStatus = async () => {
            const status = await coownerGet<CoownerStatus>("/api/coowner/status", workspaceCompanyId)
            setCoownerStatus(status || { enabled: false })
          }
          try {
            await loadStatus()
          } catch {
            try {
              await new Promise((resolve) => window.setTimeout(resolve, 400))
              await loadStatus()
            } catch {
              setCoownerStatus({ enabled: false })
            }
          }
        }
      } catch {
        router.replace("/login")
      } finally {
        setLoading(false)
      }
    })()
  }, [router])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    const loadBadges = async () => {
      try {
        const token = localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
        if (!token) return
        const res = await axios.get("/api/ops/nav-badges", {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (cancelled || !res.data?.success) return
        const d = res.data.data || {}
        setNavBadges({
          bookingsPending: Number(d.bookingsPending || 0),
          bookingsUpcoming: Number(d.bookingsUpcoming || 0),
          leavePending: Number(d.leavePending || 0),
          issuesOpen: Number(d.issuesOpen || 0),
          workingHoursPending: Number(d.workingHoursPending || 0),
          chatUnread: Number(d.chatUnread || 0),
          notificationsUnread: Number(d.notificationsUnread || 0),
          unassignedJobs: Number(d.unassignedJobs || 0),
        })
      } catch {
        /* ignore */
      }
    }
    void loadBadges()
    const onRealtime = () => {
      void loadBadges()
    }
    window.addEventListener("tidyflow:realtime", onRealtime)
    const poll = window.setInterval(() => {
      void loadBadges()
    }, 20000)
    return () => {
      cancelled = true
      window.removeEventListener("tidyflow:realtime", onRealtime)
      window.clearInterval(poll)
    }
  }, [user, pathname])

  const badgeForPage = (page: string): { count: number; title: string; tone: "amber" | "sky" | "rose" }[] => {
    switch (page) {
      case "bookings":
        return [
          ...(navBadges.bookingsPending > 0
            ? [{ count: navBadges.bookingsPending, title: tx("Pending bookings"), tone: "amber" as const }]
            : []),
          ...(navBadges.bookingsUpcoming > 0
            ? [{ count: navBadges.bookingsUpcoming, title: tx("Upcoming bookings"), tone: "sky" as const }]
            : []),
        ]
      case "leave":
        return navBadges.leavePending > 0
          ? [{ count: navBadges.leavePending, title: tx("Pending leave requests"), tone: "amber" }]
          : []
      case "issues":
        return navBadges.issuesOpen > 0
          ? [{ count: navBadges.issuesOpen, title: tx("Open issues"), tone: "rose" }]
          : []
      case "working-hours":
        return navBadges.workingHoursPending > 0
          ? [{ count: navBadges.workingHoursPending, title: tx("Pending hours approvals"), tone: "amber" }]
          : []
      case "ai-workforce":
        return (coownerStatus.pendingApprovals || 0) > 0
          ? [{ count: coownerStatus.pendingApprovals || 0, title: tx("Pending AI Workforce approvals"), tone: "amber" }]
          : []
      case "chat":
        return navBadges.chatUnread > 0
          ? [{ count: navBadges.chatUnread, title: tx("Unread chat"), tone: "rose" }]
          : []
      case "notifications":
        return navBadges.notificationsUnread > 0
          ? [{ count: navBadges.notificationsUnread, title: tx("Unread notifications"), tone: "amber" }]
          : []
      case "jobs":
        return navBadges.unassignedJobs > 0
          ? [{ count: navBadges.unassignedJobs, title: tx("Unassigned jobs"), tone: "amber" }]
          : []
      default:
        return []
    }
  }

  const openCreateJob = () => {
    const jobsPath = wsHref("jobs")
    try {
      sessionStorage.setItem("tidyflow_open_create_job", "1")
    } catch {
      /* ignore */
    }
    if (pathname === jobsPath || pathname?.startsWith(jobsPath + "/")) {
      window.dispatchEvent(new CustomEvent("tidyflow:open-create-job"))
      return
    }
    router.push(`${jobsPath}?create=1`)
  }

  const navigation = useMemo(() => {
    if (!user) return []
    const role = String(user.role || "").toUpperCase()
    return OWNER_NAV.filter((item) => {
      if (item.roles && !item.roles.includes(role)) return false
      if (item.page === "ai-workforce" && !coownerStatus.enabled) return false
      return true
    })
  }, [user, coownerStatus.enabled])

  const actionCommands = useMemo((): CmdEntry[] => {
    const workforceAsk =
      coownerStatus.enabled && search.trim().length >= 3
        ? [
            {
              kind: "action" as const,
              id: "ask-ai-workforce",
              name: tx("Ask AI Workforce: {{query}}", { query: search.trim() }),
              href: "coowner:ask",
              icon: Sparkles,
              detail: tx("Opens the AI Workforce panel and sends this question"),
            },
          ]
        : []
    return [
      ...workforceAsk,
      {
        kind: "action",
        id: "smart-assign",
        name: tx("Smart assign / AI recommend"),
        href: `${wsHref("jobs")}?smart=1`,
        icon: Sparkles,
      },
      {
        kind: "action",
        id: "live-map",
        name: tx("Open live map / GPS"),
        href: wsHref("monitor"),
        icon: Crosshair,
      },
      {
        kind: "action",
        id: "unassigned",
        name: tx("Today unassigned"),
        href: `${wsHref("jobs")}?status=unassigned`,
        icon: Crosshair,
      },
      {
        kind: "action",
        id: "create-job",
        name: tx("Create job"),
        href: `${wsHref("jobs")}?create=1`,
        icon: Plus,
      },
      {
        kind: "action",
        id: "draft-invoices",
        name: tx("Draft client invoices (ready to bill)"),
        href: `${wsHref("invoices")}?create=1`,
        icon: FileText,
      },
      {
        kind: "action",
        id: "smart-fill-rota",
        name: tx("Rota AI smart fill"),
        href: `${wsHref("rota")}?smart=1`,
        icon: CalendarDays,
      },
      {
        kind: "action",
        id: "send-digest",
        name: tx("Send digest"),
        href: wsHref("digests"),
        icon: Mail,
      },
    ]
  }, [wsHref, coownerStatus.enabled, search, i18n.language])

  const pageCommands = useMemo((): CmdEntry[] => {
    return navigation.map((item) => ({
      kind: "page" as const,
      id: `page-${item.page}`,
      name: navLabel(item),
      href: wsHref(item.page),
      icon: item.icon,
      page: item.page,
      keywords: PAGE_SEARCH_KEYWORDS[item.page],
    }))
  }, [navigation, wsHref, t])

  const featureCommands = useMemo((): CmdEntry[] => {
    const items: CmdEntry[] = [
      { kind: "page", id: "feature-claude", name: tx("Claude"), href: `${wsHref("integrations")}#claude-chatgpt`, icon: Sparkles, page: "integrations", keywords: "claude anthropic chatgpt" },
      { kind: "page", id: "feature-chatgpt", name: tx("ChatGPT"), href: `${wsHref("integrations")}#claude-chatgpt`, icon: Sparkles, page: "integrations", keywords: "chatgpt openai claude" },
      { kind: "page", id: "feature-google-calendar", name: tx("Google Calendar"), href: wsHref("integrations"), icon: Calendar, page: "integrations", keywords: "google calendar" },
      { kind: "page", id: "feature-google-sheets", name: tx("Google Sheets"), href: wsHref("sheets"), icon: Sheet, page: "sheets", keywords: "google sheets task sync" },
      { kind: "page", id: "feature-google-reviews", name: tx("Google review requests"), href: wsHref("integrations"), icon: Puzzle, page: "integrations", keywords: "google reviews review link" },
      { kind: "page", id: "feature-airbnb", name: tx("Airbnb calendar"), href: wsHref("integrations"), icon: Calendar, page: "integrations", keywords: "airbnb ical vacation rental" },
      { kind: "page", id: "feature-guesty", name: tx("Guesty"), href: wsHref("integrations"), icon: Building2, page: "integrations", keywords: "guesty vacation rental listings" },
      { kind: "page", id: "feature-vacation-calendar", name: tx("Vacation rental calendar"), href: wsHref("calendar"), icon: CalendarDays, page: "calendar", keywords: "vacation rental calendar airbnb guesty" },
      { kind: "page", id: "feature-gusto", name: tx("Gusto payroll"), href: wsHref("payroll"), icon: Wallet, page: "payroll", keywords: "gusto payroll contractors" },
      { kind: "page", id: "feature-quickbooks", name: tx("QuickBooks"), href: wsHref("integrations"), icon: Puzzle, page: "integrations", keywords: "quickbooks accounting" },
      { kind: "page", id: "feature-xero", name: tx("Xero"), href: wsHref("integrations"), icon: Puzzle, page: "integrations", keywords: "xero accounting" },
      { kind: "page", id: "feature-ai-team", name: tx("AI Workforce Team"), href: `${wsHref("ai-workforce")}?tab=team`, icon: Users, page: "ai-workforce", keywords: "ai team claude chatgpt access" },
      { kind: "page", id: "feature-ai-permissions", name: tx("AI Workforce permissions"), href: `${wsHref("ai-workforce")}?tab=setup`, icon: ShieldCheck, page: "ai-workforce", keywords: "permissions ask first auto access" },
      { kind: "page", id: "feature-ai-meeting", name: tx("AI Workforce meeting"), href: `${wsHref("ai-workforce")}?tab=meeting`, icon: MessageCircle, page: "ai-workforce", keywords: "meeting room agents" },
      { kind: "page", id: "feature-booking-page", name: tx("Booking page"), href: wsHref("booking-widget"), icon: CalendarHeart, page: "booking-widget", keywords: "booking widget public page" },
      { kind: "page", id: "feature-invoices", name: tx("Client invoices"), href: wsHref("invoices"), icon: FileText, page: "invoices", keywords: "invoices billing" },
    ]
    const pages = new Set(navigation.map((item) => item.page))
    return items.filter((item) => item.kind === "page" && pages.has(item.page))
  }, [navigation, wsHref, i18n.language])

  const cmdEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    const match = (name: string, keywords?: string) =>
      !q || name.toLowerCase().includes(q) || Boolean(keywords && keywords.toLowerCase().includes(q))
    const rules: ParsedCommand[] = q.length >= 2 ? parseOpsCommand(search, wsHref) : []
    // Prefer AI config results when available; otherwise rule parser
    const ask = aiAsk.length > 0 ? aiAsk : rules
    return {
      ask,
      actions: actionCommands.filter((a) => match(a.name, a.keywords)),
      pages: [...(q ? featureCommands : []), ...pageCommands].filter((p) => match(p.name, p.keywords)),
      aiAskUsed,
      aiAskLoading,
    }
  }, [actionCommands, featureCommands, pageCommands, search, wsHref, aiAsk, aiAskUsed, aiAskLoading])

  // Debounced call into /api/ai/ops-command (getAIConfig → aiChat)
  useEffect(() => {
    if (!cmdOpen) return
    const q = search.trim()
    if (q.length < 3) {
      setAiAsk([])
      setAiAskUsed(false)
      setAiAskLoading(false)
      return
    }
    let cancelled = false
    setAiAskLoading(true)
    const t = setTimeout(() => {
      void getAiOpsCommands(q).then((res) => {
        if (cancelled) return
        setAiAskLoading(false)
        if (!res.aiGenerated || !res.commands.length) {
          setAiAsk([])
          setAiAskUsed(false)
          return
        }
        setAiAskUsed(true)
        setAiAsk(
          res.commands.map((c) => ({
            id: `ai-${c.id}`,
            label: c.label,
            href: `${wsHref(c.hrefKey)}${c.query ? `?${c.query}` : ""}`,
            detail: c.detail,
            confidence: "high" as const,
          }))
        )
      })
    }, 380)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [search, cmdOpen, wsHref])

  const flatCmd = useMemo(() => {
    const askAs: CmdEntry[] = cmdEntries.ask.map((a) => ({
      kind: "action" as const,
      id: a.id,
      name: a.label,
      href: a.href,
      icon: Sparkles,
      detail: a.detail,
    }))
    return [...askAs, ...cmdEntries.actions, ...cmdEntries.pages]
  }, [cmdEntries])

  useEffect(() => {
    setCmdIndex(0)
  }, [search])

  const jumpToHref = (href: string) => {
    closeCommandPalette()
    if (href === "coowner:ask") {
      setCoownerSeed(search.trim())
      setCoownerDockOpen(true)
      return
    }
    if (href.includes("/jobs") && href.includes("create=1")) {
      openCreateJob()
      return
    }
    router.push(href)
  }

  const onCmdKeyDown = (e: React.KeyboardEvent) => {
    if (!flatCmd.length) return
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setCmdIndex((i) => (i + 1) % flatCmd.length)
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setCmdIndex((i) => (i - 1 + flatCmd.length) % flatCmd.length)
    } else if (e.key === "Enter") {
      e.preventDefault()
      const item = flatCmd[cmdIndex]
      if (item) jumpToHref(item.href)
    }
  }

  const grouped = GROUPS.map((g) => ({
    ...g,
    items: navigation.filter((i) => i.group === g.id),
  })).filter((g) => g.items.length > 0)

  const logout = async () => {
    const returnTo =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search || ""}`
        : ""
    try {
      const token =
        localStorage.getItem("authToken") || sessionStorage.getItem("authToken")
      if (token) {
        await axios.post(
          "/api/auth/logout",
          {},
          { headers: { Authorization: `Bearer ${token}` } }
        )
      }
    } catch {
      /* ignore */
    }
    localStorage.removeItem("authToken")
    sessionStorage.removeItem("authToken")
    const next =
      returnTo && returnTo !== "/login"
        ? `?next=${encodeURIComponent(returnTo)}`
        : ""
    router.push(`/login${next}`)
  }

  const toggleTheme = () => {
    const next = !darkMode
    setDarkMode(next)
    localStorage.setItem("tidyflow-theme", next ? "dark" : "light")
    document.documentElement.classList.toggle("dark", next)
    document.documentElement.classList.toggle("light", !next)
  }

  const initials =
    user?.firstName?.[0] || user?.email?.[0]?.toUpperCase() || "?"
  const displayName = user?.firstName
    ? `${user.firstName}${user.lastName ? ` ${user.lastName}` : ""}`
    : user?.email || "User"

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-950 via-navy-900 to-[#132a45] dark:from-navy-950">
        {desktopMode ? (
          <div className="w-full max-w-sm rounded-2xl border border-amber-500/30 bg-navy-950/70 px-8 py-10 text-center shadow-2xl backdrop-blur">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/logot-transparent.png"
              alt=""
              className="mx-auto mb-4 h-14 w-14 rounded-2xl border border-amber-400/30 bg-navy-900 object-contain"
            />
            <p className="text-[11px] font-extrabold tracking-[0.16em] text-amber-400">{tx("TIDYFLOW DESKTOP")}</p>
            <p className="mt-2 text-lg font-extrabold text-white">{tx("Opening your workspace")}</p>
            <div className="mx-auto mt-6 h-1.5 w-3/4 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-2/5 animate-pulse rounded-full bg-gradient-to-r from-amber-300 to-amber-600" />
            </div>
            <p className="mt-4 text-xs text-slate-400">{tx("Preparing company chrome…")}</p>
          </div>
        ) : (
          <OpsLoader message={tx("Opening company workspace…")} size="lg" />
        )}
      </div>
    )
  }

  return (
    <CurrencyProvider>
    <CompanySetupHost user={user} />
    <div
      className={`flex h-screen overflow-hidden bg-control-canvas font-sans text-slate-800 antialiased dark:bg-control-darkCanvas dark:text-slate-100 ${
        desktopMode ? "flex-row" : ""
      }`}
    >
      {/* Desktop Tauri bridge: menus + native notifications (no-op in browser) */}
      {desktopMode ? <DesktopBridge /> : null}
      {desktopMode ? <DesktopAppNav /> : null}

      <div
        className={`flex min-h-0 min-w-0 flex-1 overflow-hidden ${
          desktopMode ? "flex-col" : "contents"
        }`}
      >
      {!desktopMode && sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-navy-950/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Existing web/mobile sidebar — unchanged; hidden only inside Tauri desktop */}
      {!desktopMode && (
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-shrink-0 flex-col border-r border-amber-900/30 bg-navy-950 text-slate-300 transition-all duration-200 lg:static lg:translate-x-0 ${
          sidebarCollapsed ? "lg:w-[72px]" : "lg:w-64"
        } ${sidebarOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div
          className={`flex h-16 items-center justify-between border-b border-amber-900/30 px-4 ${
            sidebarCollapsed ? "lg:justify-center lg:px-2" : ""
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-2.5 ${
              sidebarCollapsed ? "lg:justify-center lg:gap-0" : ""
            }`}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/logot-transparent.png"
              alt={tx("TidyFlow")}
              className="h-9 w-9 flex-shrink-0 rounded-lg bg-white/5 object-contain p-0.5"
              onError={(e) => {
                const el = e.currentTarget
                if (!el.src.includes("new-icon.png")) {
                  el.src = "/assets/new-icon.png"
                }
              }}
            />
            <div
              className={`min-w-0 leading-tight ${sidebarCollapsed ? "lg:hidden" : ""}`}
            >
              <div className="flex items-center gap-1.5">
                <span className="text-sm font-black tracking-tight text-white">{tx("Tidy")}<span className="text-amber-500">{tx("Flow")}</span>
                </span>
                <span className="rounded border border-amber-500/40 bg-amber-500/20 px-1 py-0.5 font-mono text-[9px] font-bold text-amber-300">{tx("OS")}</span>
              </div>
              <p className="truncate text-[11px] font-medium text-slate-400">
                {companyName || tx("Company workspace")}
              </p>
            </div>
          </div>
          <button className="p-1 text-slate-400 lg:hidden" onClick={() => setSidebarOpen(false)}>
            <X size={18} />
          </button>
        </div>

        <div
          className={`flex items-center justify-between border-b border-amber-900/30 bg-navy-900/80 px-4 py-2 font-mono text-[11px] ${
            sidebarCollapsed ? "lg:hidden" : ""
          }`}
        >
          <div
            className="flex items-center gap-1.5"
            title={
              liveStatus === "live"
                ? "Realtime connected"
                : liveStatus === "connecting"
                  ? tx("Connecting…") : tx("Realtime offline — polling")
            }
          >
            <span
              className={`h-2 w-2 rounded-full ${
                liveStatus === "live"
                  ? "animate-pulse bg-emerald-500"
                  : liveStatus === "connecting"
                    ? "animate-pulse bg-amber-400"
                    : "bg-slate-500"
              }`}
            />
            <span className="text-slate-300">
              {liveStatus === "live" ? t("web.shell.live") : liveStatus === "connecting" ? t("web.shell.sync") : t("web.shell.offline")}
            </span>
          </div>
          <span className="truncate font-bold text-amber-400">
            {tx(String(user?.role || "").replace(/_/g, " "))}
          </span>
        </div>

        <nav
          className={`flex-1 space-y-5 overflow-y-auto px-3 py-4 text-xs font-medium ${
            sidebarCollapsed ? "lg:space-y-1 lg:px-2" : ""
          }`}
        >
          {grouped.map((group) => (
            <div key={group.id}>
              <div
                className={`mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 ${
                  sidebarCollapsed ? "lg:hidden" : ""
                }`}
              >
                {t(`web.group.${group.id}`, { defaultValue: group.label })}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const to = wsHref(item.page)
                  const active = pathname === to || pathname?.startsWith(to + "/")
                  const badges = badgeForPage(item.page)
                  const hasBadge = badges.length > 0
                  const toneCls = (tone: "amber" | "sky" | "rose", isActive: boolean) => {
                    if (isActive) return "bg-white/25 text-white"
                    if (tone === "sky") return "bg-sky-500/20 text-sky-300"
                    if (tone === "rose") return "bg-rose-500/20 text-rose-300"
                    return "bg-amber-500/20 text-amber-300"
                  }
                  return (
                    <Link
                      key={item.page}
                      href={to}
                      title={navHint(item) ? `${navLabel(item)}: ${navHint(item)}` : navLabel(item)}
                      onClick={() => setSidebarOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition ${
                        sidebarCollapsed ? "lg:justify-center lg:gap-0 lg:px-2" : ""
                      } ${
                        active
                          ? "bg-amber-600 font-bold text-white"
                          : "text-slate-300 hover:bg-navy-900 hover:text-white"
                      }`}
                    >
                      <span className="relative shrink-0">
                        <item.icon
                          size={16}
                          className={active ? "text-white" : "text-slate-400"}
                        />
                        {hasBadge && sidebarCollapsed ? (
                          <span className={`absolute -right-1.5 -top-1.5 hidden h-2 w-2 rounded-full ring-2 ring-navy-950 lg:block ${badges[0]?.tone === "rose" ? "bg-rose-500" : badges[0]?.tone === "sky" ? "bg-sky-400" : "bg-amber-400"}`} />
                        ) : null}
                      </span>
                      <span className={`min-w-0 flex-1 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
                        <span className="flex items-center gap-1.5">
                          <span className="truncate">{navLabel(item)}</span>
                          {item.beta ? (
                            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${active ? "bg-white/20 text-white" : "bg-amber-500/20 text-amber-300"}`}>
                              {t("web.shell.beta")}
                            </span>
                          ) : null}
                        </span>
                        {navHint(item) ? (
                          <span
                            className={`mt-0.5 block truncate text-[9px] font-normal normal-case tracking-normal ${
                              active ? "text-amber-100/90" : "text-slate-500"
                            }`}
                          >
                            {navHint(item)}
                          </span>
                        ) : null}
                      </span>
                      {hasBadge ? (
                        <span
                          className={`ml-auto flex shrink-0 items-center gap-1 ${
                            sidebarCollapsed ? "lg:hidden" : ""
                          }`}
                        >
                          {badges.map((b) => (
                            <span
                              key={`${item.page}-${b.title}`}
                              className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums ${toneCls(
                                b.tone,
                                active
                              )}`}
                              title={b.title}
                            >
                              {b.count > 99 ? "99+" : b.count}
                            </span>
                          ))}
                        </span>
                      ) : null}
                    </Link>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>

        <div
          className={`flex items-center justify-between gap-2 border-t border-amber-900/30 p-3 ${
            sidebarCollapsed ? "lg:flex-col lg:items-center" : ""
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-2 ${
              sidebarCollapsed ? "lg:justify-center lg:gap-0" : ""
            }`}
          >
            <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded border border-navy-700 bg-navy-800 text-xs font-bold text-amber-400">
              {user?.profileImage ? (
                <img src={user.profileImage} alt="" className="h-full w-full object-cover" />
              ) : (
                initials
              )}
            </div>
            <div className={`min-w-0 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
              <p className="truncate text-xs font-bold text-white">{displayName}</p>
              <p className="truncate font-mono text-[10px] text-slate-400">{companySlug}</p>
            </div>
          </div>
          <div
            className={`flex items-center gap-1 ${
              sidebarCollapsed ? "lg:flex-col" : ""
            }`}
          >
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              className="hidden rounded-lg p-1.5 text-slate-400 hover:bg-navy-900 hover:text-amber-400 lg:inline-flex"
              title={sidebarCollapsed ? t("web.shell.expandSidebar") : t("web.shell.collapseSidebar")}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-navy-900 hover:text-amber-400"
              title={t("web.shell.toggleTheme")}
            >
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!desktopMode ? <OpenInDesktopBanner /> : null}
        <header className="z-20 flex h-16 flex-shrink-0 items-center justify-between border-b border-control-border bg-white px-4 dark:border-amber-900/30 dark:bg-control-darkCard sm:px-6">
          <div className="flex items-center gap-3">
            {!desktopMode && (
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              className="hidden rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-amber-700 lg:inline-flex dark:hover:bg-navy-900 dark:hover:text-amber-400"
              title={sidebarCollapsed ? t("web.shell.expandSidebar") : t("web.shell.collapseSidebar")}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
            </button>
            )}
            {!desktopMode && (
            <button
              className="rounded-md p-2 text-slate-500 lg:hidden"
              onClick={() => setSidebarOpen(true)}
            >
              <Menu size={22} />
            </button>
            )}
            <div className="relative hidden w-56 sm:block md:w-80">
              <Search
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                size={14}
              />
              <input
                ref={headerSearchRef}
                readOnly
                onFocus={openCommandPalette}
                onClick={openCommandPalette}
                placeholder={t("web.shell.askPlaceholder")}
                className="w-full cursor-pointer rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-12 text-xs font-medium text-slate-800 placeholder-slate-400 focus:border-amber-600 focus:outline-none dark:border-navy-900 dark:bg-navy-950 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={openCommandPalette}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-slate-200 bg-white px-1 font-mono text-[10px] text-slate-400 hover:border-amber-600 hover:text-amber-700 dark:border-navy-800 dark:bg-navy-900"
              >
                ⌘K
              </button>
            </div>
            <button
              type="button"
              onClick={openCommandPalette}
              className="rounded-lg border border-slate-200 px-2 py-1.5 font-mono text-[10px] font-bold text-slate-500 sm:hidden dark:border-navy-800"
              aria-label={t("web.shell.openCommandPalette")}
            >
              ⌘K
            </button>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSwitcher />
            {user &&
              ["OWNER", "COMPANY_ADMIN", "DEVELOPER"].includes(
                String(user.role || "").toUpperCase()
              ) && (
                <Link
                  href="/account/billing?tab=usage"
                  className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-300 dark:hover:border-amber-700/50 dark:hover:bg-navy-900 sm:inline-flex"
                >
                  <CreditCard size={14} className="text-amber-600" />
                  {t("web.nav.billing")}
                </Link>
              )}
            {coownerStatus.enabled ? (
              <button
                type="button"
                onClick={() => {
                  setCoownerSeed("")
                  setCoownerDockOpen(true)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-300"
                title={`${t("web.shell.aiWorkforce")} · ⌘J`}
              >
                <Sparkles size={14} className="text-amber-600" />
                <span className="hidden sm:inline">{t("web.shell.aiWorkforce")}</span>
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-500/20 dark:text-amber-200">{t("web.shell.beta")}</span>
                {(coownerStatus.pendingApprovals || 0) > 0 ? (
                  <span className="rounded-full bg-amber-600 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                    {coownerStatus.pendingApprovals}
                  </span>
                ) : null}
              </button>
            ) : null}
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-amber-300 hover:bg-amber-50 dark:border-navy-800 dark:bg-navy-950 dark:text-slate-300 dark:hover:border-amber-700/40"
              title={t("web.shell.toggleTheme")}
              aria-label={t("web.shell.toggleTheme")}
            >
              {darkMode ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} className="text-navy-700" />}
            </button>
            <HeaderChatBadge />
            <HeaderNotifications />
            <button
              type="button"
              onClick={openCreateJob}
              className="hidden items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-amber-glow transition hover:bg-amber-700 active:scale-95 sm:inline-flex"
            >
              <Plus size={14} strokeWidth={2.5} /> {t("web.shell.newJob")}
            </button>
            <div className="relative">
              <button
                onClick={() => setUserMenu(!userMenu)}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-navy-900"
              >
                <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-navy-200 bg-navy-100 text-sm font-semibold text-navy-800 dark:border-navy-700 dark:bg-navy-800 dark:text-amber-400">
                  {user?.profileImage ? (
                    <img src={user.profileImage} alt="" className="h-full w-full object-cover" />
                  ) : (
                    initials
                  )}
                </div>
                <ChevronDown size={14} className="text-slate-400" />
              </button>
              {userMenu && (
                <>
                  <div className="fixed inset-0 z-10" onClick={() => setUserMenu(false)} />
                  <div className="absolute right-0 z-20 mt-2 w-52 rounded-lg border border-control-border bg-white p-2 shadow-lg dark:border-amber-900/30 dark:bg-control-darkCard">
                    <Link
                      href={wsHref("profile")}
                      onClick={() => setUserMenu(false)}
                      className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-navy-900"
                    >
                      <Settings size={14} /> {t("web.shell.profile")}
                    </Link>
                    <Link
                      href={`${wsHref("profile")}#settings`}
                      onClick={() => setUserMenu(false)}
                      className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-navy-900"
                    >
                      <Settings size={14} /> {tx("Settings")}
                    </Link>
                    {user &&
                      ["OWNER", "COMPANY_ADMIN", "DEVELOPER"].includes(
                        String(user.role || "").toUpperCase()
                      ) && (
                        <Link
                          href="/account/billing?tab=usage"
                          onClick={() => setUserMenu(false)}
                          className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-navy-900 sm:hidden"
                        >
                          <CreditCard size={14} /> {t("web.nav.billing")}
                        </Link>
                      )}
                    <button
                      onClick={logout}
                      className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                    >
                      <LogOut size={14} /> {t("web.shell.signOut")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-3 sm:p-6">
          <div className="mx-auto max-w-[1600px] space-y-4 sm:space-y-6">
            <SubscriptionLock>
              <OpsCriticalBanner />
              <PlanLimitBanner />
              <ImpersonationBanner />
              <OpsOnboardingCard />
              <OpsStatusLegend compact />
              {children}
              <WorkspaceAppFooter />
            </SubscriptionLock>
          </div>
        </main>
      </div>
      </div>

      {/* ⌘K / Ctrl+K command palette */}
      <SosEmergencyOverlay />
      <ProductFeedbackPrompt />

      {coownerStatus.enabled ? (
        <CoownerDock
          open={coownerDockOpen}
          seedPrompt={coownerSeed}
          onClose={() => {
            setCoownerDockOpen(false)
            setCoownerSeed("")
          }}
        />
      ) : null}

      {cmdOpen && (
        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-navy-950/50 pt-[12vh] backdrop-blur-[2px]">
          <div
            className="fixed inset-0"
            onClick={closeCommandPalette}
            aria-hidden
          />
          <div className="relative z-10 mx-2 w-full max-w-lg overflow-hidden rounded-xl border border-control-border bg-white shadow-2xl dark:border-amber-900/30 dark:bg-control-darkCard">
            <div className="flex items-center gap-2 border-b border-control-border px-4 dark:border-amber-900/30">
              <Search size={16} className="text-amber-600" />
              <input
                ref={cmdInputRef}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={onCmdKeyDown}
                placeholder={tx("Ask: unassigned tomorrow · bill client · job #42…")}
                className="w-full bg-transparent py-3.5 text-sm font-medium text-navy-900 outline-none placeholder:text-slate-400 dark:text-white"
              />
              <kbd className="hidden rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline dark:border-navy-800 dark:bg-navy-950">{tx("ESC")}</kbd>
            </div>
            <div className="max-h-80 overflow-y-auto py-2">
              {flatCmd.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-slate-400">{tx("Try “unassigned today”, “create invoice”, or a page name")}</p>
              ) : (
                <>
                  {cmdEntries.ask.length > 0 && (
                    <div className="mb-1">
                      <div className="flex items-center justify-between gap-2 px-4 py-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600">
                          {cmdEntries.aiAskUsed ? tx("Ask TidyFlow · AI config") : tx("Ask TidyFlow")}
                        </span>
                        {cmdEntries.aiAskLoading && (
                          <span className="font-mono text-[9px] text-slate-400">{tx("thinking…")}</span>
                        )}
                      </div>
                      {cmdEntries.ask.map((item) => {
                        const idx = flatCmd.findIndex((f) => f.id === item.id)
                        const active = idx === cmdIndex
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setCmdIndex(idx)}
                            onClick={() => jumpToHref(item.href)}
                            className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm ${
                              active
                                ? "bg-amber-50 text-navy-900 dark:bg-amber-950/30 dark:text-white"
                                : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-navy-900"
                            }`}
                          >
                            <span className="min-w-0">
                              <span className="flex items-center gap-2.5 font-semibold">
                                <Sparkles
                                  size={15}
                                  className={active ? "text-amber-600" : "text-amber-500/70"}
                                />
                                {item.label}
                              </span>
                              {item.detail && (
                                <span className="mt-0.5 block pl-7 text-[11px] font-normal text-slate-400">
                                  {item.detail}
                                </span>
                              )}
                            </span>
                            {active && (
                              <CornerDownLeft size={14} className="shrink-0 text-amber-600" />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {cmdEntries.actions.length > 0 && (
                    <div className="mb-1">
                      <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {t("web.shell.actions")}
                      </div>
                      {cmdEntries.actions.map((item) => {
                        const idx = flatCmd.indexOf(item)
                        const active = idx === cmdIndex
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setCmdIndex(idx)}
                            onClick={() => jumpToHref(item.href)}
                            className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm ${
                              active
                                ? "bg-amber-50 text-navy-900 dark:bg-amber-950/30 dark:text-white"
                                : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-navy-900"
                            }`}
                          >
                            <span className="flex items-center gap-2.5 font-semibold">
                              <item.icon
                                size={15}
                                className={active ? "text-amber-600" : "text-slate-400"}
                              />
                              {item.name}
                            </span>
                            {active && (
                              <CornerDownLeft size={14} className="text-amber-600" />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                  {cmdEntries.pages.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        {t("web.shell.pages")}
                      </div>
                      {cmdEntries.pages.map((item) => {
                        const idx = flatCmd.indexOf(item)
                        const active = idx === cmdIndex
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseEnter={() => setCmdIndex(idx)}
                            onClick={() => jumpToHref(item.href)}
                            className={`flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm ${
                              active
                                ? "bg-amber-50 text-navy-900 dark:bg-amber-950/30 dark:text-white"
                                : "text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-navy-900"
                            }`}
                          >
                            <span className="flex items-center gap-2.5 font-semibold">
                              <item.icon
                                size={15}
                                className={active ? "text-amber-600" : "text-slate-400"}
                              />
                              {item.name}
                            </span>
                            {active && (
                              <CornerDownLeft size={14} className="text-amber-600" />
                            )}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="flex items-center gap-3 border-t border-control-border bg-slate-50 px-4 py-2 font-mono text-[10px] text-slate-400 dark:border-amber-900/30 dark:bg-navy-950">
              <span>{tx("↑↓ navigate")}</span>
              <span>{tx("↵ open")}</span>
              <span className="ml-auto">{tx("natural language · esc")}</span>
            </div>
          </div>
        </div>
      )}
    </div>
    </CurrencyProvider>
  )
}

function ImpersonationBanner() {
  const tx = useTx()
  const [info, setInfo] = useState<{ companyName?: string; asEmail?: string } | null>(null)

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("tidyflow_impersonation")
      if (!raw) return
      const parsed = JSON.parse(raw)
      if (parsed?.companyName || parsed?.asEmail) setInfo(parsed)
    } catch {
      /* ignore */
    }
  }, [])

  if (!info) return null

  return (
    <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <p className="font-medium">
          {tx("Platform admin view · logged in as")}{" "}
          <strong>{info.asEmail || tx("company user")}</strong>
          {info.companyName ? ` · ${info.companyName}` : ""}
        </p>
        <button
          type="button"
          onClick={() => {
            sessionStorage.removeItem("tidyflow_impersonation")
            localStorage.removeItem("authToken")
            sessionStorage.removeItem("authToken")
            localStorage.removeItem("userData")
            sessionStorage.removeItem("userData")
            window.location.href = "/admin/control-center"
          }}
          className="rounded-md border border-amber-400 bg-white px-2.5 py-1 text-xs font-bold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/50 dark:text-amber-100"
        >{tx("End company session")}</button>
      </div>
    </div>
  )
}
