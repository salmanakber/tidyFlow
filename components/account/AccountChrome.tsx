"use client"

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import axios from "axios"
import {
  clearAdminSession,
  clearCustomerSession,
  getAccountAccessToken,
  getCustomerUser,
  storeAdminSession,
} from "@/lib/customer-account"
import { getAndroidPlayStoreUrl, getIosAppStoreUrl } from "@/lib/app-store-links"
import { AUTH } from "@/components/auth/AuthScreen"

type AccountPage = "billing" | "settings"

const WORKSPACE_ROLES = new Set([
  "OWNER",
  "MANAGER",
  "COMPANY_ADMIN",
  "DEVELOPER",
  "SUPER_ADMIN",
  "ADMIN_UNIQUE",
])

export default function AccountChrome({
  title,
  subtitle,
  active,
  extraActions,
  children,
}: {
  title: string
  subtitle?: string
  active: AccountPage
  extraActions?: ReactNode
  children: ReactNode
}) {
  const stored = getCustomerUser()
  const [profileImage, setProfileImage] = useState(stored?.profileImage || "")
  const [firstName, setFirstName] = useState(stored?.firstName || "")
  const [lastName, setLastName] = useState(stored?.lastName || "")
  const [email, setEmail] = useState(stored?.email || "")
  const [role, setRole] = useState(String(stored?.role || "").toUpperCase())
  const [openingWorkspace, setOpeningWorkspace] = useState(false)
  const [workspaceError, setWorkspaceError] = useState("")
  const [showMore, setShowMore] = useState(false)

  useEffect(() => {
    const token = getAccountAccessToken()
    if (!token) return
    axios
      .get("/api/auth/me", { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        const user = res.data?.data?.user
        if (!user) return
        setProfileImage(user.profileImage || "")
        setFirstName(user.firstName || "")
        setLastName(user.lastName || "")
        setEmail(user.email || "")
        setRole(String(user.role || "").toUpperCase())
      })
      .catch(() => null)
  }, [])

  const canOpenWorkspace = !role || WORKSPACE_ROLES.has(role)
  const ios = getIosAppStoreUrl()
  const android = getAndroidPlayStoreUrl()
  const initials = `${(firstName || email || "T").slice(0, 1)}${(lastName || "").slice(0, 1)}`.toUpperCase()
  const displayName = [firstName, lastName].filter(Boolean).join(" ") || email || "Your account"

  const openWorkspace = async () => {
    const token = getAccountAccessToken()
    if (!token) {
      window.location.href = "/login"
      return
    }
    try {
      setOpeningWorkspace(true)
      setWorkspaceError("")
      const res = await axios.post(
        "/api/auth/open-workspace",
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      )
      if (!res.data?.success) {
        setWorkspaceError(res.data?.message || "Could not open workspace")
        return
      }
      const { token: adminToken, user, company, path } = res.data.data
      storeAdminSession(adminToken, user, true, { keepCustomer: true })
      try {
        localStorage.setItem("customerAuthToken", adminToken)
        localStorage.setItem("customerUserData", JSON.stringify(user || {}))
      } catch {
        /* ignore */
      }
      if (company?.id) localStorage.setItem("selectedCompanyId", String(company.id))
      window.location.href = path || "/login"
    } catch (e: any) {
      setWorkspaceError(e.response?.data?.message || e.message || "Could not open workspace")
    } finally {
      setOpeningWorkspace(false)
    }
  }

  const signOut = async () => {
    clearCustomerSession()
    clearAdminSession()
    try {
      await axios.post("/api/auth/clear-admin-session").catch(() => null)
    } catch {
      /* ignore */
    }
    window.location.href = "/login"
  }

  return (
    <main className="acct-shell">
      <style dangerouslySetInnerHTML={{ __html: ACCT_CSS }} />

      <header className="acct-top">
        <div className="acct-top-inner">
          <div className="acct-identity">
            <Link href="/account/settings" className="acct-avatar" aria-label="Settings">
              {profileImage ? <img src={profileImage} alt="" /> : <span>{initials}</span>}
            </Link>
            <div style={{ minWidth: 0 }}>
              <p className="acct-eyebrow">TidyFlow account</p>
              <h1 className="acct-title">{title}</h1>
              <p className="acct-sub">{subtitle || displayName}</p>
            </div>
          </div>

          <nav className="acct-nav">
            <NavLink href="/account/billing" label="Billing" current={active === "billing"} />
            <NavLink href="/account/settings" label="Settings" current={active === "settings"} />
          </nav>
        </div>
      </header>

      <div className="acct-go">
        {canOpenWorkspace ? (
          <button type="button" className="acct-go-primary" disabled={openingWorkspace} onClick={openWorkspace}>
            {openingWorkspace ? "Opening…" : "Open web dashboard"}
          </button>
        ) : (
          <Link href="/login" className="acct-go-primary">
            Open web dashboard
          </Link>
        )}
        <a href={ios} target="_blank" rel="noreferrer" className="acct-go-secondary">
          App Store
        </a>
        <a href={android} target="_blank" rel="noreferrer" className="acct-go-secondary">
          Google Play
        </a>
      </div>

      {workspaceError ? <p className="acct-error">{workspaceError}</p> : null}

      <div className="acct-actions-bar">
        <button type="button" className="acct-more" onClick={() => setShowMore((v) => !v)}>
          {showMore ? "Hide actions" : "More actions"}
        </button>
        <div className={`acct-actions${showMore ? " is-open" : ""}`}>
          {extraActions}
          <button type="button" onClick={signOut} className="acct-signout">
            Sign out
          </button>
        </div>
      </div>

      <div className="acct-body">{children}</div>
    </main>
  )
}

function NavLink({ href, label, current }: { href: string; label: string; current: boolean }) {
  return (
    <Link href={href} className={`acct-nav-link${current ? " is-current" : ""}`}>
      {label}
    </Link>
  )
}

const ACCT_CSS = `
  .acct-shell {
    min-height: 100vh;
    min-height: 100dvh;
    background: ${AUTH.bg};
    color: ${AUTH.ink};
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif;
  }
  .acct-top {
    background: ${AUTH.panel};
    border-bottom: 1px solid ${AUTH.line};
  }
  .acct-top-inner {
    max-width: 1100px;
    margin: 0 auto;
    padding: 18px 16px 0;
    display: grid;
    gap: 14px;
  }
  .acct-identity {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }
  .acct-avatar {
    width: 48px;
    height: 48px;
    flex-shrink: 0;
    border: 1px solid ${AUTH.line};
    background: ${AUTH.panelAlt};
    color: ${AUTH.ink};
    display: grid;
    place-items: center;
    font-weight: 800;
    text-decoration: none;
    overflow: hidden;
  }
  .acct-avatar img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .acct-eyebrow {
    margin: 0;
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: ${AUTH.accent};
  }
  .acct-title {
    margin: 4px 0 0;
    font-size: 22px;
    font-weight: 900;
    letter-spacing: -0.03em;
    line-height: 1.15;
  }
  .acct-sub {
    margin: 4px 0 0;
    font-size: 13px;
    color: ${AUTH.inkMid};
    word-break: break-word;
  }
  .acct-nav {
    display: flex;
    gap: 0;
    border-top: 1px solid ${AUTH.line};
  }
  .acct-nav-link {
    padding: 12px 16px;
    font-size: 13px;
    font-weight: 800;
    color: ${AUTH.inkMid};
    text-decoration: none;
    border-bottom: 2px solid transparent;
  }
  .acct-nav-link.is-current {
    color: ${AUTH.ink};
    border-bottom-color: ${AUTH.accent};
  }
  .acct-go {
    max-width: 1100px;
    margin: 0 auto;
    padding: 0 16px;
    display: grid;
    grid-template-columns: 1.2fr 1fr 1fr;
    gap: 1px;
    background: ${AUTH.line};
    border: 1px solid ${AUTH.line};
    border-top: none;
  }
  .acct-go-primary,
  .acct-go-secondary {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 48px;
    padding: 12px 10px;
    font-size: 13px;
    font-weight: 800;
    text-decoration: none;
    border: none;
    cursor: pointer;
    text-align: center;
  }
  .acct-go-primary {
    background: ${AUTH.accent};
    color: ${AUTH.ink};
  }
  .acct-go-primary:disabled { opacity: 0.65; cursor: wait; }
  .acct-go-secondary {
    background: ${AUTH.panel};
    color: ${AUTH.ink};
  }
  .acct-error {
    max-width: 1100px;
    margin: 10px auto 0;
    padding: 0 16px;
    color: ${AUTH.danger};
    font-size: 12px;
    font-weight: 700;
  }
  .acct-actions-bar {
    max-width: 1100px;
    margin: 0 auto;
    padding: 12px 16px 0;
  }
  .acct-more {
    border: none;
    background: transparent;
    color: ${AUTH.inkMid};
    font-size: 12px;
    font-weight: 800;
    cursor: pointer;
    padding: 0;
  }
  .acct-actions {
    display: none;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 10px;
  }
  .acct-actions.is-open { display: flex; }
  .acct-actions > * {
    flex: 1 1 calc(50% - 4px);
    min-height: 42px;
    justify-content: center;
  }
  .acct-signout {
    border: 1px solid ${AUTH.line};
    background: ${AUTH.panel};
    color: ${AUTH.inkMid};
    font-weight: 700;
    font-size: 13px;
    padding: 10px 14px;
    cursor: pointer;
  }
  .acct-body {
    max-width: 1100px;
    margin: 0 auto;
    padding: 16px 16px 48px;
    display: grid;
    gap: 14px;
  }
  @media (min-width: 820px) {
    .acct-top-inner {
      padding: 22px 24px 0;
      grid-template-columns: 1fr auto;
      align-items: end;
    }
    .acct-title { font-size: 28px; }
    .acct-go {
      padding: 0 24px;
      grid-template-columns: 1.4fr 1fr 1fr;
    }
    .acct-actions-bar {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 24px 0;
    }
    .acct-more { display: none; }
    .acct-actions {
      display: flex !important;
      margin-top: 0;
      justify-content: flex-end;
    }
    .acct-actions > * { flex: 0 0 auto; }
    .acct-body { padding: 20px 24px 56px; gap: 16px; }
  }
`
